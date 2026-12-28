package postgres

import (
	"context"
	"time"

	"github.com/aarondl/opt/omit"
	"github.com/aarondl/opt/omitnull"
	"github.com/gofrs/uuid/v5"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	"github.com/stephenafamo/bob/dialect/psql/um"
	"github.com/stephenafamo/bob/types/pgtypes"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// InsertSubmissionParams holds fields for creating an outbound email_submissions row.
type InsertSubmissionParams struct {
	AccountID     *string
	EmailID       *string
	RawBlobSHA256 string
	SubmittedBy   string
	EnvelopeFrom  string
	EnvelopeTo    []string
	Modseq        *int64
}

// InsertSubmissionTx inserts a pending submission and queues its outbound outbox event.
func InsertSubmissionTx(ctx context.Context, exec bob.Executor, p InsertSubmissionParams) (domain.EmailSubmission, error) {
	setter := &models.EmailSubmissionSetter{
		RawBlobSha256: omit.From(p.RawBlobSHA256),
		SubmittedBy:   omit.From(p.SubmittedBy),
		EnvelopeFrom:  omit.From(p.EnvelopeFrom),
		EnvelopeTo:    omit.From(pgtypes.Array[string](nonNilStrings(p.EnvelopeTo))),
		Status:        omit.From(string(domain.SubmissionPending)),
		CreatedModseq: omitnull.FromPtr(p.Modseq),
		UpdatedModseq: omitnull.FromPtr(p.Modseq),
	}
	if p.AccountID != nil && *p.AccountID != "" {
		u, err := parseUUID(*p.AccountID)
		if err != nil {
			return domain.EmailSubmission{}, err
		}
		setter.AccountID = omitnull.From(u)
	}
	if p.EmailID != nil && *p.EmailID != "" {
		u, err := parseUUID(*p.EmailID)
		if err != nil {
			return domain.EmailSubmission{}, err
		}
		setter.EmailID = omitnull.From(u)
	}

	smModel, err := models.EmailSubmissions.Insert(setter).One(ctx, exec)
	if err != nil {
		return domain.EmailSubmission{}, err
	}
	s := toDomainSubmission(smModel)

	if err := EnqueueOutbox(ctx, exec, domain.TopicOutboundDelivery, domain.OutboundDeliveryEvent{
		SubmissionID: s.ID,
	}); err != nil {
		return domain.EmailSubmission{}, err
	}
	return s, nil
}

// GetSubmission fetches a single submission by ID.
func (db *DB) GetSubmission(ctx context.Context, submissionID string) (domain.EmailSubmission, error) {
	subUUID, err := parseUUID(submissionID)
	if err != nil {
		return domain.EmailSubmission{}, err
	}
	m, err := models.EmailSubmissions.Query(
		models.SelectWhere.EmailSubmissions.ID.EQ(subUUID),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return domain.EmailSubmission{}, ErrNotFound
	}
	if err != nil {
		return domain.EmailSubmission{}, err
	}
	return toDomainSubmission(m), nil
}

// ListSubmissions lists submissions for an account, optionally filtered by IDs.
func (db *DB) ListSubmissions(ctx context.Context, accountID string, ids []string) ([]domain.EmailSubmission, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}
	q := models.EmailSubmissions.Query(
		models.SelectWhere.EmailSubmissions.AccountID.EQ(acctUUID),
		sm.OrderBy(models.EmailSubmissions.Columns.CreatedAt).Desc(),
	)
	if ids != nil {
		uuids := make([]uuid.UUID, 0, len(ids))
		for _, id := range ids {
			if u, err := uuid.FromString(id); err == nil {
				uuids = append(uuids, u)
			}
		}
		if len(uuids) == 0 {
			return []domain.EmailSubmission{}, nil
		}
		q.Apply(models.SelectWhere.EmailSubmissions.ID.In(uuids...))
	}

	rows, err := q.All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}
	out := make([]domain.EmailSubmission, 0, len(rows))
	for _, m := range rows {
		out = append(out, toDomainSubmission(m))
	}
	return out, nil
}

// SubmissionChanges returns created and updated submission IDs since sinceState.
func (db *DB) SubmissionChanges(ctx context.Context, accountID string, since int64, maxChanges int) (created, updated []string, hasMore bool, err error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, nil, false, err
	}
	rows, err := models.EmailSubmissions.Query(
		models.SelectWhere.EmailSubmissions.AccountID.EQ(acctUUID),
		models.SelectWhere.EmailSubmissions.UpdatedModseq.GT(since),
		sm.OrderBy(models.EmailSubmissions.Columns.UpdatedModseq).Asc(),
		sm.Limit(int64(maxChanges+1)),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, nil, false, err
	}

	for i, m := range rows {
		if i >= maxChanges {
			hasMore = true
			break
		}
		cMod, _ := m.CreatedModseq.Get()
		if cMod > since {
			created = append(created, m.ID.String())
		} else {
			updated = append(updated, m.ID.String())
		}
	}
	return created, updated, hasMore, nil
}

// ClaimSubmissionForSending atomically transitions a pending submission to sending.
// It returns (submission, true, nil) when the caller wins the claim, and (zero, false, nil)
// when another worker already claimed or finished the submission.
func (db *DB) ClaimSubmissionForSending(ctx context.Context, submissionID string, maxAttempts int) (domain.EmailSubmission, bool, error) {
	subUUID, err := parseUUID(submissionID)
	if err != nil {
		return domain.EmailSubmission{}, false, err
	}
	now := time.Now().UTC()
	leaseExpired := psql.And(
		models.EmailSubmissions.Columns.Status.EQ(psql.Arg(string(domain.SubmissionSending))),
		models.EmailSubmissions.Columns.UpdatedAt.LT(psql.Arg(now.Add(-domain.SubmissionLeaseTTL))),
	)
	m, err := models.EmailSubmissions.Update(
		um.Where(models.EmailSubmissions.Columns.ID.EQ(psql.Arg(subUUID))),
		um.Where(models.EmailSubmissions.Columns.AttemptCount.LT(psql.Arg(int32(maxAttempts)))),
		um.Where(psql.Or(models.EmailSubmissions.Columns.Status.EQ(psql.Arg(string(domain.SubmissionPending))), leaseExpired)),
		(&models.EmailSubmissionSetter{
			Status:    omit.From(string(domain.SubmissionSending)),
			UpdatedAt: omit.From(now),
		}).UpdateMod(),
		um.SetCol(models.EmailSubmissions.Columns.AttemptCount.Name()).To(
			models.EmailSubmissions.Columns.AttemptCount.Plus(psql.Arg(int32(1))),
		),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return domain.EmailSubmission{}, false, nil
	}
	if err != nil {
		return domain.EmailSubmission{}, false, err
	}
	return toDomainSubmission(m), true, nil
}

// UpdateSubmissionStatus records delivery progress, attempts, and optional error text.
func (db *DB) UpdateSubmissionStatus(ctx context.Context, submissionID string, status domain.SubmissionStatus, attemptCount int, lastErr *string) error {
	subUUID, err := parseUUID(submissionID)
	if err != nil {
		return err
	}
	_, err = models.EmailSubmissions.Update(
		models.UpdateWhere.EmailSubmissions.ID.EQ(subUUID),
		(&models.EmailSubmissionSetter{
			Status:       omit.From(string(status)),
			AttemptCount: omit.From(int32(attemptCount)),
			LastError:    omitnull.FromPtr(lastErr),
			UpdatedAt:    omit.From(time.Now().UTC()),
		}).UpdateMod(),
	).Exec(ctx, db.bobDB)
	return err
}

func toDomainSubmission(m *models.EmailSubmission) domain.EmailSubmission {
	s := domain.EmailSubmission{
		ID:            m.ID.String(),
		RawBlobSHA256: m.RawBlobSha256,
		SubmittedBy:   m.SubmittedBy,
		EnvelopeFrom:  m.EnvelopeFrom,
		EnvelopeTo:    []string(m.EnvelopeTo),
		Status:        domain.SubmissionStatus(m.Status),
		AttemptCount:  int(m.AttemptCount),
		CreatedAt:     m.CreatedAt,
		UpdatedAt:     m.UpdatedAt,
	}
	if aid, ok := m.AccountID.Get(); ok {
		str := aid.String()
		s.AccountID = &str
	}
	if eid, ok := m.EmailID.Get(); ok {
		str := eid.String()
		s.EmailID = &str
	}
	if le, ok := m.LastError.Get(); ok {
		s.LastError = &le
	}
	if cm, ok := m.CreatedModseq.Get(); ok {
		s.CreatedModseq = &cm
	}
	if um, ok := m.UpdatedModseq.Get(); ok {
		s.UpdatedModseq = &um
	}
	return s
}
