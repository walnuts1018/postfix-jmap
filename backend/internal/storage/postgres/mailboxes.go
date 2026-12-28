package postgres

import (
	"context"
	"strings"

	"github.com/gofrs/uuid/v5"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/fm"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	"github.com/stephenafamo/scan"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// ListMailboxes returns active mailboxes (optionally filtered by ids) with aggregated counts.
func (db *DB) ListMailboxes(ctx context.Context, accountID string, ids []string) ([]domain.Mailbox, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}

	// Build queries via bob SelectQuery using generated models.
	q := models.Mailboxes.Query(
		models.SelectWhere.Mailboxes.AccountID.EQ(acctUUID),
		models.SelectWhere.Mailboxes.DeletedModseq.IsNull(),
		sm.OrderBy(models.Mailboxes.Columns.SortOrder).Asc(),
		sm.OrderBy(models.Mailboxes.Columns.Name).Asc(),
	)
	if ids != nil {
		uuids := make([]uuid.UUID, 0, len(ids))
		for _, id := range ids {
			if u, err := uuid.FromString(id); err == nil {
				uuids = append(uuids, u)
			}
		}
		if len(uuids) == 0 {
			return []domain.Mailbox{}, nil
		}
		q.Apply(models.SelectWhere.Mailboxes.ID.In(uuids...))
	}

	mbs, err := q.All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}

	type counts struct {
		MailboxID     uuid.UUID `db:"mailbox_id"`
		TotalEmails   int       `db:"total_emails"`
		UnreadEmails  int       `db:"unread_emails"`
		TotalThreads  int       `db:"total_threads"`
		UnreadThreads int       `db:"unread_threads"`
	}
	em := models.EmailMailboxes.Columns
	e := models.Emails.Columns
	unread := psql.Not(psql.Arg("$seen").EQ(psql.Any(e.Keywords)))
	query := psql.Select(
		sm.Columns(em.MailboxID, psql.F("count", e.ID)(fm.As("total_emails")), psql.F("count", e.ID)(fm.Filter(unread), fm.As("unread_emails")), psql.F("count", e.ThreadID)(fm.Distinct(), fm.As("total_threads")), psql.F("count", e.ThreadID)(fm.Distinct(), fm.Filter(unread), fm.As("unread_threads"))),
		sm.From(models.EmailMailboxes.Name()),
		sm.InnerJoin(models.Emails.Name()).On(em.EmailID.EQ(e.ID)),
		sm.Where(e.AccountID.EQ(psql.Arg(acctUUID))),
		sm.Where(e.DeletedModseq.IsNull()),
		sm.GroupBy(em.MailboxID),
	)
	rows, err := bob.All(ctx, db.bobDB, query, scan.StructMapper[counts]())
	if err != nil {
		return nil, err
	}
	stats := make(map[uuid.UUID]counts, len(rows))
	for _, row := range rows {
		stats[row.MailboxID] = row
	}

	out := make([]domain.Mailbox, 0, len(mbs))
	for _, m := range mbs {
		var parentID *string
		if p, ok := m.ParentID.Get(); ok {
			s := p.String()
			parentID = &s
		}
		var role *string
		if r, ok := m.Role.Get(); ok {
			role = &r
		}
		var dMod *int64
		if d, ok := m.DeletedModseq.Get(); ok {
			dMod = &d
		}
		c := stats[m.ID]
		out = append(out, domain.Mailbox{
			ID:            m.ID.String(),
			AccountID:     m.AccountID.String(),
			ParentID:      parentID,
			Name:          m.Name,
			Role:          role,
			SortOrder:     int(m.SortOrder),
			TotalEmails:   c.TotalEmails,
			UnreadEmails:  c.UnreadEmails,
			TotalThreads:  c.TotalThreads,
			UnreadThreads: c.UnreadThreads,
			CreatedModseq: m.CreatedModseq,
			UpdatedModseq: m.UpdatedModseq,
			DeletedModseq: dMod,
		})
	}
	return out, nil
}

// GetMailboxByRoleTx looks up a system mailbox by role within a bob transaction.
func GetMailboxByRoleTx(ctx context.Context, exec bob.Executor, accountID, role string) (string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return "", err
	}
	mb, err := models.Mailboxes.Query(
		models.SelectWhere.Mailboxes.AccountID.EQ(acctUUID),
		models.SelectWhere.Mailboxes.Role.EQ(role),
		models.SelectWhere.Mailboxes.DeletedModseq.IsNull(),
	).One(ctx, exec)
	if isSQLNoRows(err) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return mb.ID.String(), nil
}

// CreateMailboxTx inserts a new mailbox row inside exec and returns its ID.
func CreateMailboxTx(ctx context.Context, exec bob.Executor, accountID string, parentID *string, name string, sortOrder int, modseq int64) (string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return "", err
	}
	setter := &models.MailboxSetter{
		AccountID:     omitFrom(acctUUID),
		Name:          omitFrom(name),
		SortOrder:     omitFrom(int32(sortOrder)),
		CreatedModseq: omitFrom(modseq),
		UpdatedModseq: omitFrom(modseq),
	}
	if parentID != nil && *parentID != "" {
		pu, err := parseUUID(*parentID)
		if err != nil {
			return "", err
		}
		setter.ParentID = omitNullFrom(pu)
	}
	mb, err := models.Mailboxes.Insert(setter).One(ctx, exec)
	if err != nil {
		return "", err
	}
	return mb.ID.String(), nil
}

// UpdateMailboxTx updates mailbox fields inside exec.
func UpdateMailboxTx(ctx context.Context, exec bob.Executor, accountID, mailboxID string, name *string, sortOrder *int, parentID *string, setParent bool, modseq int64) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	mbUUID, err := parseUUID(mailboxID)
	if err != nil {
		return err
	}
	setter := &models.MailboxSetter{
		UpdatedModseq: omitFrom(modseq),
	}
	if name != nil {
		setter.Name = omitFrom(*name)
	}
	if sortOrder != nil {
		setter.SortOrder = omitFrom(int32(*sortOrder))
	}
	if setParent {
		if parentID == nil || *parentID == "" {
			setter.ParentID = omitNullVal[uuid.UUID]()
		} else {
			pu, err := parseUUID(*parentID)
			if err != nil {
				return err
			}
			setter.ParentID = omitNullFrom(pu)
		}
	}
	_, err = models.Mailboxes.Update(
		models.UpdateWhere.Mailboxes.ID.EQ(mbUUID),
		models.UpdateWhere.Mailboxes.AccountID.EQ(acctUUID),
		models.UpdateWhere.Mailboxes.DeletedModseq.IsNull(),
		setter.UpdateMod(),
	).Exec(ctx, exec)
	return err
}

// GetMailboxRoleTx returns the mailbox role (nil for custom folders) or ErrNotFound.
func GetMailboxRoleTx(ctx context.Context, exec bob.Executor, accountID, mailboxID string) (*string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}
	mbUUID, err := parseUUID(mailboxID)
	if err != nil {
		return nil, err
	}
	mb, err := models.Mailboxes.Query(
		models.SelectWhere.Mailboxes.ID.EQ(mbUUID),
		models.SelectWhere.Mailboxes.AccountID.EQ(acctUUID),
		models.SelectWhere.Mailboxes.DeletedModseq.IsNull(),
	).One(ctx, exec)
	if isSQLNoRows(err) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if r, ok := mb.Role.Get(); ok {
		return &r, nil
	}
	return nil, nil
}

// SoftDeleteMailboxTx sets deleted_modseq on a mailbox inside exec.
func SoftDeleteMailboxTx(ctx context.Context, exec bob.Executor, accountID, mailboxID string, modseq int64) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	mbUUID, err := parseUUID(mailboxID)
	if err != nil {
		return err
	}
	_, err = models.Mailboxes.Update(
		models.UpdateWhere.Mailboxes.ID.EQ(mbUUID),
		models.UpdateWhere.Mailboxes.AccountID.EQ(acctUUID),
		(&models.MailboxSetter{
			DeletedModseq: omitNullFrom(modseq),
			UpdatedModseq: omitFrom(modseq),
		}).UpdateMod(),
	).Exec(ctx, exec)
	return err
}

// MailboxChanges returns created, updated, and destroyed mailbox IDs since sinceState.
func (db *DB) MailboxChanges(ctx context.Context, accountID string, since int64, maxChanges int) (created, updated, destroyed []string, hasMore bool, err error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, nil, nil, false, err
	}
	rows, err := models.Mailboxes.Query(
		models.SelectWhere.Mailboxes.AccountID.EQ(acctUUID),
		sm.Where(psql.Or(
			models.Mailboxes.Columns.UpdatedModseq.GT(psql.Arg(since)),
			models.Mailboxes.Columns.DeletedModseq.GT(psql.Arg(since)),
		)),
		sm.OrderBy(models.Mailboxes.Columns.UpdatedModseq).Asc(),
		sm.Limit(int64(maxChanges+1)),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, nil, nil, false, err
	}

	for i, m := range rows {
		if i >= maxChanges {
			hasMore = true
			break
		}
		dMod, hasDeleted := m.DeletedModseq.Get()
		switch {
		case m.CreatedModseq > since && !hasDeleted:
			created = append(created, m.ID.String())
		case m.CreatedModseq <= since && hasDeleted && dMod > since:
			destroyed = append(destroyed, m.ID.String())
		case m.CreatedModseq <= since && m.UpdatedModseq > since && !hasDeleted:
			updated = append(updated, m.ID.String())
		}
	}
	return created, updated, destroyed, hasMore, nil
}

// QueryMailboxes filters and sorts mailbox IDs.
func (db *DB) QueryMailboxes(ctx context.Context, accountID string, parentID *string, hasParentFilter bool, name, role string, sortBy, sortDir string) ([]string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}
	q := models.Mailboxes.Query(
		models.SelectWhere.Mailboxes.AccountID.EQ(acctUUID),
		models.SelectWhere.Mailboxes.DeletedModseq.IsNull(),
	)
	if hasParentFilter {
		if parentID == nil {
			q.Apply(models.SelectWhere.Mailboxes.ParentID.IsNull())
		} else {
			pu, err := parseUUID(*parentID)
			if err != nil {
				return nil, err
			}
			q.Apply(models.SelectWhere.Mailboxes.ParentID.EQ(pu))
		}
	}
	if name != "" {
		q.Apply(models.SelectWhere.Mailboxes.Name.ILike("%" + name + "%"))
	}
	if role != "" {
		q.Apply(models.SelectWhere.Mailboxes.Role.EQ(role))
	}

	orderCol := models.Mailboxes.Columns.SortOrder
	if sortBy == "name" {
		orderCol = models.Mailboxes.Columns.Name
	}
	if strings.EqualFold(sortDir, "desc") {
		q.Apply(sm.OrderBy(orderCol).Desc(), sm.OrderBy(models.Mailboxes.Columns.ID).Asc())
	} else {
		q.Apply(sm.OrderBy(orderCol).Asc(), sm.OrderBy(models.Mailboxes.Columns.ID).Asc())
	}

	rows, err := q.All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(rows))
	for _, m := range rows {
		ids = append(ids, m.ID.String())
	}
	return ids, nil
}
