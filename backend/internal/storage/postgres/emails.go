package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/aarondl/opt/omit"
	"github.com/aarondl/opt/omitnull"
	"github.com/gofrs/uuid/v5"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/clause"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/fm"
	"github.com/stephenafamo/bob/dialect/psql/im"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	"github.com/stephenafamo/bob/dialect/psql/um"
	"github.com/stephenafamo/bob/dialect/psql/wm"
	"github.com/stephenafamo/bob/types"
	"github.com/stephenafamo/bob/types/pgtypes"
	"github.com/stephenafamo/scan"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// InsertEmailParams holds parameters for inserting an email row inside a transaction.
type InsertEmailParams struct {
	AccountID     string
	ThreadID      string
	RawBlobID     string
	MailboxIDs    []string
	Keywords      []string
	MessageID     *string
	InReplyTo     *string
	ReferencesIDs []string
	From          []domain.EmailAddress
	Sender        []domain.EmailAddress
	ReplyTo       []domain.EmailAddress
	To            []domain.EmailAddress
	Cc            []domain.EmailAddress
	Bcc           []domain.EmailAddress
	Subject       string
	Preview       string
	TextBody      string
	BodyStructure domain.BodyPart
	HasAttachment bool
	SizeBytes     int64
	SentAt        *time.Time
	ReceivedAt    time.Time
	Modseq        int64
}

// InsertEmailTx inserts an email and its mailbox links inside exec using bob generated models.
func InsertEmailTx(ctx context.Context, exec bob.Executor, p InsertEmailParams) (string, error) {
	acctUUID, err := parseUUID(p.AccountID)
	if err != nil {
		return "", err
	}
	threadUUID, err := parseUUID(p.ThreadID)
	if err != nil {
		return "", err
	}
	blobUUID, err := parseUUID(p.RawBlobID)
	if err != nil {
		return "", err
	}

	fromJSON, _ := json.Marshal(nonNilSlice(p.From))
	senderJSON, _ := json.Marshal(nonNilSlice(p.Sender))
	replyToJSON, _ := json.Marshal(nonNilSlice(p.ReplyTo))
	toJSON, _ := json.Marshal(nonNilSlice(p.To))
	ccJSON, _ := json.Marshal(nonNilSlice(p.Cc))
	bccJSON, _ := json.Marshal(nonNilSlice(p.Bcc))
	bsJSON, err := json.Marshal(p.BodyStructure)
	if err != nil {
		return "", fmt.Errorf("marshal body structure: %w", err)
	}
	if p.ReceivedAt.IsZero() {
		p.ReceivedAt = time.Now().UTC()
	}

	setter := &models.EmailSetter{
		AccountID:     omit.From(acctUUID),
		ThreadID:      omit.From(threadUUID),
		RawBlobID:     omit.From(blobUUID),
		MessageID:     omitnull.FromPtr(p.MessageID),
		InReplyTo:     omitnull.FromPtr(p.InReplyTo),
		ReferencesIds: omit.From(pgtypes.Array[string](nonNilStrings(p.ReferencesIDs))),
		FromAddr:      omit.From(types.NewJSON[json.RawMessage](fromJSON)),
		SenderAddr:    omit.From(types.NewJSON[json.RawMessage](senderJSON)),
		ReplyToAddr:   omit.From(types.NewJSON[json.RawMessage](replyToJSON)),
		ToAddr:        omit.From(types.NewJSON[json.RawMessage](toJSON)),
		CCAddr:        omit.From(types.NewJSON[json.RawMessage](ccJSON)),
		BCCAddr:       omit.From(types.NewJSON[json.RawMessage](bccJSON)),
		Subject:       omit.From(p.Subject),
		Preview:       omit.From(p.Preview),
		TextBody:      omit.From(p.TextBody),
		BodyStructure: omit.From(types.NewJSON[json.RawMessage](bsJSON)),
		Keywords:      omit.From(pgtypes.Array[string](nonNilStrings(p.Keywords))),
		HasAttachment: omit.From(p.HasAttachment),
		SizeBytes:     omit.From(p.SizeBytes),
		SentAt:        omitnull.FromPtr(p.SentAt),
		ReceivedAt:    omit.From(p.ReceivedAt),
		CreatedModseq: omit.From(p.Modseq),
		UpdatedModseq: omit.From(p.Modseq),
	}

	emailModel, err := models.Emails.Insert(setter).One(ctx, exec)
	if err != nil {
		return "", fmt.Errorf("insert email: %w", err)
	}

	for _, mbID := range p.MailboxIDs {
		mbUUID, err := parseUUID(mbID)
		if err != nil {
			continue
		}
		if _, err := models.EmailMailboxes.Insert(
			&models.EmailMailboxSetter{
				EmailID:   omit.From(emailModel.ID),
				AccountID: omit.From(acctUUID),
				MailboxID: omit.From(mbUUID),
			},
			im.OnConflict(
				models.EmailMailboxes.Columns.EmailID.Name(),
				models.EmailMailboxes.Columns.MailboxID.Name(),
			).DoNothing(),
		).Exec(ctx, exec); err != nil {
			return "", fmt.Errorf("link email mailbox: %w", err)
		}
	}

	if _, err := models.Accounts.Update(
		um.SetCol(models.Accounts.Columns.UsedBytes.Name()).To(
			models.Accounts.Columns.UsedBytes.Plus(psql.Arg(p.SizeBytes)),
		),
		models.UpdateWhere.Accounts.ID.EQ(acctUUID),
	).Exec(ctx, exec); err != nil {
		return "", fmt.Errorf("update account used_bytes: %w", err)
	}

	return emailModel.ID.String(), nil
}

// GetEmails fetches emails by ID for an account, preserving requested order in the returned list.
func (db *DB) GetEmails(ctx context.Context, accountID string, ids []string) ([]domain.Email, []string, error) {
	return GetEmailsTx(ctx, db.bobDB, accountID, ids)
}

func GetEmailsTx(ctx context.Context, exec bob.Executor, accountID string, ids []string) ([]domain.Email, []string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, nil, err
	}
	uuids := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if u, err := uuid.FromString(id); err == nil {
			uuids = append(uuids, u)
		}
	}
	if len(uuids) == 0 {
		return []domain.Email{}, ids, nil
	}

	rows, err := models.Emails.Query(
		models.SelectWhere.Emails.AccountID.EQ(acctUUID),
		models.SelectWhere.Emails.DeletedModseq.IsNull(),
		models.SelectWhere.Emails.ID.In(uuids...),
		models.SelectThenLoad.Email.EmailMailboxes(),
	).All(ctx, exec)
	if err != nil {
		return nil, nil, err
	}

	found := make(map[string]domain.Email, len(rows))
	for _, em := range rows {
		e := toDomainEmail(em)
		found[e.ID] = e
	}

	list := make([]domain.Email, 0, len(found))
	var notFound []string
	for _, id := range ids {
		if e, ok := found[id]; ok {
			list = append(list, e)
		} else {
			notFound = append(notFound, id)
		}
	}
	return list, notFound, nil
}

// EmailChanges returns created, updated, and destroyed email IDs since sinceState.
func (db *DB) EmailChanges(ctx context.Context, accountID string, since int64, maxChanges int) (created, updated, destroyed []string, hasMore bool, err error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, nil, nil, false, err
	}
	rows, err := models.Emails.Query(
		models.SelectWhere.Emails.AccountID.EQ(acctUUID),
		sm.Where(psql.Or(
			models.Emails.Columns.UpdatedModseq.GT(psql.Arg(since)),
			models.Emails.Columns.DeletedModseq.GT(psql.Arg(since)),
		)),
		sm.OrderBy(models.Emails.Columns.UpdatedModseq).Asc(),
		sm.Limit(int64(maxChanges+1)),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, nil, nil, false, err
	}

	for i, e := range rows {
		if i >= maxChanges {
			hasMore = true
			break
		}
		dMod, hasDeleted := e.DeletedModseq.Get()
		switch {
		case e.CreatedModseq > since && !hasDeleted:
			created = append(created, e.ID.String())
		case e.CreatedModseq <= since && hasDeleted && dMod > since:
			destroyed = append(destroyed, e.ID.String())
		case e.CreatedModseq <= since && e.UpdatedModseq > since && !hasDeleted:
			updated = append(updated, e.ID.String())
		}
	}
	return created, updated, destroyed, hasMore, nil
}

// EmailQueryResult holds matching email IDs and optional total count.
type EmailQueryResult struct {
	IDs      []string
	Position int
	Total    *int
}

// EmailSortSpec defines a single JMAP Email/query sort comparator.
type EmailSortSpec struct {
	Property    string
	IsAscending bool
}

// QueryEmails executes a type-safe bob query compiled from a JMAP Email/query filter.
func (db *DB) QueryEmails(
	ctx context.Context,
	accountID string,
	filterExpr bob.Expression,
	sorts []EmailSortSpec,
	collapseThreads bool,
	position, limit int,
	calculateTotal bool,
) (EmailQueryResult, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return EmailQueryResult{}, err
	}
	if limit <= 0 {
		limit = 50
	}
	if position < 0 {
		position = 0
	}

	q := models.Emails.Query(
		models.SelectWhere.Emails.AccountID.EQ(acctUUID),
		models.SelectWhere.Emails.DeletedModseq.IsNull(),
	)
	if filterExpr != nil {
		q.Apply(sm.Where(filterExpr))
	}

	if len(sorts) == 0 {
		sorts = []EmailSortSpec{{Property: "receivedAt", IsAscending: false}}
	}
	for _, s := range sorts {
		col := emailSortColumn(s.Property)
		if col == nil {
			continue
		}
		if s.IsAscending {
			q.Apply(sm.OrderBy(col).Asc())
		} else {
			q.Apply(sm.OrderBy(col).Desc())
		}
	}
	q.Apply(sm.OrderBy(models.Emails.Columns.ID).Desc())

	if collapseThreads {
		window := []bob.Mod[*clause.Window]{wm.PartitionBy(models.Emails.Columns.ThreadID)}
		columns := map[string]string{"receivedAt": "received_at", "sentAt": "sent_at", "size": "size_bytes", "subject": "subject", "from": "from_addr", "to": "to_addr"}
		innerColumns := []any{models.Emails.Columns.ID, models.Emails.Columns.ThreadID}
		selected := map[string]bool{"id": true, "thread_id": true}
		for _, sort := range sorts {
			if col := emailSortColumn(sort.Property); col != nil {
				if sort.IsAscending {
					window = append(window, wm.OrderBy(col).Asc())
				} else {
					window = append(window, wm.OrderBy(col).Desc())
				}
				if column := columns[sort.Property]; !selected[column] {
					innerColumns = append(innerColumns, col)
					selected[column] = true
				}
			}
		}
		window = append(window, wm.OrderBy(models.Emails.Columns.ID).Desc())
		inner := psql.Select(
			sm.Columns(append(innerColumns, psql.F("row_number")(fm.Over(window...)).As("rn"))...),
			sm.From(models.Emails.Name()),
			sm.Where(models.Emails.Columns.AccountID.EQ(psql.Arg(acctUUID))),
			sm.Where(models.Emails.Columns.DeletedModseq.IsNull()),
		)
		if filterExpr != nil {
			inner.Apply(sm.Where(filterExpr))
		}
		outer := psql.Select(sm.Columns(psql.Quote("ranked", "id")), sm.From(inner).As("ranked"), sm.Where(psql.Quote("ranked", "rn").EQ(psql.Arg(1))))
		for _, sort := range sorts {
			if column, ok := columns[sort.Property]; ok {
				if sort.IsAscending {
					outer.Apply(sm.OrderBy(psql.Quote("ranked", column)).Asc())
				} else {
					outer.Apply(sm.OrderBy(psql.Quote("ranked", column)).Desc())
				}
			}
		}
		outer.Apply(sm.OrderBy(psql.Quote("ranked", "id")).Desc(), sm.Limit(int64(limit)), sm.Offset(int64(position)))
		var totalPtr *int
		if calculateTotal {
			count := psql.Select(sm.Columns(psql.F("count", models.Emails.Columns.ThreadID)(fm.Distinct())), sm.From(models.Emails.Name()), sm.Where(models.Emails.Columns.AccountID.EQ(psql.Arg(acctUUID))), sm.Where(models.Emails.Columns.DeletedModseq.IsNull()))
			if filterExpr != nil {
				count.Apply(sm.Where(filterExpr))
			}
			total, err := bob.One(ctx, db.bobDB, count, scan.SingleColumnMapper[int])
			if err != nil {
				return EmailQueryResult{}, err
			}
			totalPtr = &total
		}
		values, err := bob.All(ctx, db.bobDB, outer, scan.SingleColumnMapper[uuid.UUID])
		if err != nil {
			return EmailQueryResult{}, err
		}
		ids := make([]string, 0, len(values))
		for _, id := range values {
			ids = append(ids, id.String())
		}
		return EmailQueryResult{IDs: ids, Position: position, Total: totalPtr}, nil
	}

	var totalPtr *int
	if calculateTotal {
		total64, err := q.Count(ctx, db.bobDB)
		if err != nil {
			return EmailQueryResult{}, fmt.Errorf("count emails: %w", err)
		}
		total := int(total64)
		totalPtr = &total
	}

	q.Apply(sm.Limit(int64(limit)), sm.Offset(int64(position)))
	rows, err := q.All(ctx, db.bobDB)
	if err != nil {
		return EmailQueryResult{}, fmt.Errorf("query emails: %w", err)
	}
	ids := make([]string, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID.String())
	}
	return EmailQueryResult{
		IDs:      ids,
		Position: position,
		Total:    totalPtr,
	}, nil
}

func emailSortColumn(prop string) bob.Expression {
	switch prop {
	case "receivedAt":
		return models.Emails.Columns.ReceivedAt
	case "sentAt":
		return models.Emails.Columns.SentAt
	case "size":
		return models.Emails.Columns.SizeBytes
	case "subject":
		return models.Emails.Columns.Subject
	case "from":
		return models.Emails.Columns.FromAddr
	case "to":
		return models.Emails.Columns.ToAddr
	default:
		return nil
	}
}

// UpdateEmailMailboxesAndKeywordsTx replaces mailbox links and/or keywords for an email inside exec.
func UpdateEmailMailboxesAndKeywordsTx(ctx context.Context, exec bob.Executor, accountID, emailID string, modseq int64, mailboxIDs []string, replaceMailboxes bool, keywords []string, replaceKeywords bool) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	emailUUID, err := parseUUID(emailID)
	if err != nil {
		return err
	}

	if replaceMailboxes {
		if _, err := models.EmailMailboxes.Delete(
			models.DeleteWhere.EmailMailboxes.EmailID.EQ(emailUUID),
		).Exec(ctx, exec); err != nil {
			return err
		}
		for _, mbID := range mailboxIDs {
			mbUUID, err := parseUUID(mbID)
			if err != nil {
				continue
			}
			if _, err := models.EmailMailboxes.Insert(
				&models.EmailMailboxSetter{
					EmailID:   omit.From(emailUUID),
					AccountID: omit.From(acctUUID),
					MailboxID: omit.From(mbUUID),
				},
				im.OnConflict(
					models.EmailMailboxes.Columns.EmailID.Name(),
					models.EmailMailboxes.Columns.MailboxID.Name(),
				).DoNothing(),
			).Exec(ctx, exec); err != nil {
				return err
			}
		}
	}

	setter := &models.EmailSetter{
		UpdatedModseq: omit.From(modseq),
	}
	if replaceKeywords {
		setter.Keywords = omit.From(pgtypes.Array[string](nonNilStrings(keywords)))
	}
	_, err = models.Emails.Update(
		models.UpdateWhere.Emails.ID.EQ(emailUUID),
		models.UpdateWhere.Emails.AccountID.EQ(acctUUID),
		models.UpdateWhere.Emails.DeletedModseq.IsNull(),
		setter.UpdateMod(),
	).Exec(ctx, exec)
	return err
}

// SoftDeleteEmailTx marks an email as deleted using modseq.
func SoftDeleteEmailTx(ctx context.Context, exec bob.Executor, accountID, emailID string, modseq int64) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	emailUUID, err := parseUUID(emailID)
	if err != nil {
		return err
	}
	rows, err := models.Emails.Update(
		models.UpdateWhere.Emails.ID.EQ(emailUUID),
		models.UpdateWhere.Emails.AccountID.EQ(acctUUID),
		models.UpdateWhere.Emails.DeletedModseq.IsNull(),
		(&models.EmailSetter{
			DeletedModseq: omitnull.From(modseq),
			UpdatedModseq: omit.From(modseq),
		}).UpdateMod(),
	).Exec(ctx, exec)
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// EmailFilterHelpers exposes type-safe bob expressions for JMAP Email/query filters.
func EmailInMailboxExpr(mailboxID string) bob.Expression {
	mbUUID, err := uuid.FromString(mailboxID)
	if err != nil {
		return psql.Arg(false)
	}
	return psql.Exists(
		psql.Select(
			sm.Columns(models.EmailMailboxes.Columns.EmailID),
			sm.From(models.EmailMailboxes.Name()),
			sm.Where(psql.And(
				models.EmailMailboxes.Columns.EmailID.EQ(models.Emails.Columns.ID),
				models.EmailMailboxes.Columns.MailboxID.EQ(psql.Arg(mbUUID)),
			)),
		),
	)
}

func EmailInMailboxOtherThanExpr(mailboxIDs []string) bob.Expression {
	args := make([]bob.Expression, 0, len(mailboxIDs))
	for _, id := range mailboxIDs {
		if u, err := uuid.FromString(id); err == nil {
			args = append(args, psql.Arg(u))
		}
	}
	if len(args) == 0 {
		return nil
	}
	return psql.Exists(
		psql.Select(
			sm.Columns(models.EmailMailboxes.Columns.EmailID),
			sm.From(models.EmailMailboxes.Name()),
			sm.Where(psql.And(
				models.EmailMailboxes.Columns.EmailID.EQ(models.Emails.Columns.ID),
				psql.Not(models.EmailMailboxes.Columns.MailboxID.In(args...)),
			)),
		),
	)
}

func EmailHasKeywordExpr(kw string) bob.Expression {
	return psql.Arg(kw).EQ(psql.F("ANY", models.Emails.Columns.Keywords))
}

func EmailTextSearchExpr(term string) bob.Expression {
	pattern := "%" + strings.TrimSpace(term) + "%"
	return psql.Or(
		models.Emails.Columns.Subject.ILike(psql.Arg(pattern)),
		models.Emails.Columns.TextBody.ILike(psql.Arg(pattern)),
	)
}

func toDomainEmail(em *models.Email) domain.Email {
	var e domain.Email
	e.ID = em.ID.String()
	e.AccountID = em.AccountID.String()
	e.ThreadID = em.ThreadID.String()
	e.RawBlobID = em.RawBlobID.String()
	if mid, ok := em.MessageID.Get(); ok {
		e.MessageID = &mid
	}
	if irt, ok := em.InReplyTo.Get(); ok {
		e.InReplyTo = &irt
	}
	e.ReferencesIDs = []string(em.ReferencesIds)
	_ = json.Unmarshal(em.FromAddr.Val, &e.From)
	_ = json.Unmarshal(em.SenderAddr.Val, &e.Sender)
	_ = json.Unmarshal(em.ReplyToAddr.Val, &e.ReplyTo)
	_ = json.Unmarshal(em.ToAddr.Val, &e.To)
	_ = json.Unmarshal(em.CCAddr.Val, &e.Cc)
	_ = json.Unmarshal(em.BCCAddr.Val, &e.Bcc)
	_ = json.Unmarshal(em.BodyStructure.Val, &e.BodyStructure)
	e.Subject = em.Subject
	e.Preview = em.Preview
	e.TextBody = em.TextBody
	e.Keywords = []string(em.Keywords)
	e.HasAttachment = em.HasAttachment
	e.Size = em.SizeBytes
	if sa, ok := em.SentAt.Get(); ok {
		e.SentAt = &sa
	}
	e.ReceivedAt = em.ReceivedAt
	e.CreatedModseq = em.CreatedModseq
	e.UpdatedModseq = em.UpdatedModseq
	if dm, ok := em.DeletedModseq.Get(); ok {
		e.DeletedModseq = &dm
	}
	e.MailboxIDs = make([]string, 0, len(em.R.EmailMailboxes))
	for _, mb := range em.R.EmailMailboxes {
		e.MailboxIDs = append(e.MailboxIDs, mb.MailboxID.String())
	}
	return e
}

func nonNilSlice(in []domain.EmailAddress) []domain.EmailAddress {
	if in == nil {
		return []domain.EmailAddress{}
	}
	return in
}

func nonNilStrings(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}
