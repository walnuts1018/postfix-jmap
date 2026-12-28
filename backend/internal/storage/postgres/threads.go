package postgres

import (
	"context"

	"github.com/aarondl/opt/null"
	"github.com/aarondl/opt/omit"
	"github.com/aarondl/opt/omitnull"
	"github.com/gofrs/uuid/v5"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/sm"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

func omitFrom[T any](v T) omit.Val[T] {
	return omit.From(v)
}

func omitNullFrom[T any](v T) omitnull.Val[T] {
	return omitnull.From(v)
}

func omitNullVal[T any]() omitnull.Val[T] {
	return omitnull.FromNull(null.Val[T]{})
}

// ResolveOrCreateThreadTx finds an existing thread matching candidate Message-IDs or creates a new one.
func ResolveOrCreateThreadTx(ctx context.Context, exec bob.Executor, accountID string, modseq int64, candidateMsgIDs []string) (string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return "", err
	}
	if len(candidateMsgIDs) > 0 {
		msgIDExprs := make([]bob.Expression, 0, len(candidateMsgIDs))
		for _, id := range candidateMsgIDs {
			msgIDExprs = append(msgIDExprs, psql.Arg(id))
		}
		existing, err := models.Emails.Query(
			models.SelectWhere.Emails.AccountID.EQ(acctUUID),
			models.SelectWhere.Emails.DeletedModseq.IsNull(),
			sm.Where(psql.Or(
				models.Emails.Columns.MessageID.In(msgIDExprs...),
				models.Emails.Columns.InReplyTo.In(msgIDExprs...),
			)),
			sm.OrderBy(models.Emails.Columns.ReceivedAt).Desc(),
			sm.Limit(1),
		).One(ctx, exec)
		if err == nil && existing != nil {
			_, _ = models.Threads.Update(
				models.UpdateWhere.Threads.ID.EQ(existing.ThreadID),
				(&models.ThreadSetter{UpdatedModseq: omit.From(modseq)}).UpdateMod(),
			).Exec(ctx, exec)
			return existing.ThreadID.String(), nil
		}
		if err != nil && !isSQLNoRows(err) {
			return "", err
		}
	}

	th, err := models.Threads.Insert(&models.ThreadSetter{
		AccountID:     omit.From(acctUUID),
		CreatedModseq: omit.From(modseq),
		UpdatedModseq: omit.From(modseq),
	}).One(ctx, exec)
	if err != nil {
		return "", err
	}
	return th.ID.String(), nil
}

// GetThreads fetches threads and their email IDs ordered by received_at ascending.
func (db *DB) GetThreads(ctx context.Context, accountID string, ids []string) ([]domain.Thread, []string, error) {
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
		return []domain.Thread{}, ids, nil
	}

	rows, err := models.Threads.Query(
		models.SelectWhere.Threads.AccountID.EQ(acctUUID),
		models.SelectWhere.Threads.DeletedModseq.IsNull(),
		models.SelectWhere.Threads.ID.In(uuids...),
		models.SelectThenLoad.Thread.Emails(
			models.SelectWhere.Emails.DeletedModseq.IsNull(),
			sm.OrderBy(models.Emails.Columns.ReceivedAt).Asc(),
		),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, nil, err
	}

	found := make(map[string]domain.Thread, len(rows))
	for _, th := range rows {
		emailIDs := make([]string, 0, len(th.R.Emails))
		for _, e := range th.R.Emails {
			emailIDs = append(emailIDs, e.ID.String())
		}
		var dMod *int64
		if d, ok := th.DeletedModseq.Get(); ok {
			dMod = &d
		}
		found[th.ID.String()] = domain.Thread{
			ID:            th.ID.String(),
			AccountID:     th.AccountID.String(),
			EmailIDs:      emailIDs,
			CreatedModseq: th.CreatedModseq,
			UpdatedModseq: th.UpdatedModseq,
			DeletedModseq: dMod,
		}
	}

	list := make([]domain.Thread, 0, len(found))
	var notFound []string
	for _, id := range ids {
		if th, ok := found[id]; ok {
			list = append(list, th)
		} else {
			notFound = append(notFound, id)
		}
	}
	return list, notFound, nil
}

// ThreadChanges returns created, updated, and destroyed thread IDs since sinceState.
func (db *DB) ThreadChanges(ctx context.Context, accountID string, since int64, maxChanges int) (created, updated, destroyed []string, hasMore bool, err error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, nil, nil, false, err
	}
	rows, err := models.Threads.Query(
		models.SelectWhere.Threads.AccountID.EQ(acctUUID),
		sm.Where(psql.Or(
			models.Threads.Columns.UpdatedModseq.GT(psql.Arg(since)),
			models.Threads.Columns.DeletedModseq.GT(psql.Arg(since)),
		)),
		sm.OrderBy(models.Threads.Columns.UpdatedModseq).Asc(),
		sm.Limit(int64(maxChanges+1)),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, nil, nil, false, err
	}

	for i, th := range rows {
		if i >= maxChanges {
			hasMore = true
			break
		}
		dMod, hasDeleted := th.DeletedModseq.Get()
		switch {
		case th.CreatedModseq > since && !hasDeleted:
			created = append(created, th.ID.String())
		case th.CreatedModseq <= since && hasDeleted && dMod > since:
			destroyed = append(destroyed, th.ID.String())
		case th.CreatedModseq <= since && th.UpdatedModseq > since && !hasDeleted:
			updated = append(updated, th.ID.String())
		}
	}
	return created, updated, destroyed, hasMore, nil
}
