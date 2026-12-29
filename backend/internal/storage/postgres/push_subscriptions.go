package postgres

import (
	"context"
	"time"

	"github.com/aarondl/opt/omit"
	"github.com/stephenafamo/bob/dialect/psql/im"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// UpsertPushSubscription inserts or updates a Web Push subscription keyed by endpoint.
func (db *DB) UpsertPushSubscription(ctx context.Context, sub, endpoint, p256dh, auth, userAgent string) error {
	now := time.Now().UTC()
	_, err := models.PushSubscriptions.Insert(
		&models.PushSubscriptionSetter{
			ZitadelSub: omit.From(sub),
			Endpoint:   omit.From(endpoint),
			P256DH:     omit.From(p256dh),
			Auth:       omit.From(auth),
			UserAgent:  omit.From(userAgent),
			UpdatedAt:  omit.From(now),
		},
		im.OnConflict(models.PushSubscriptions.Columns.Endpoint.Name()).DoUpdate(
			im.SetExcluded(
				models.PushSubscriptions.Columns.ZitadelSub.Name(),
				models.PushSubscriptions.Columns.P256DH.Name(),
				models.PushSubscriptions.Columns.Auth.Name(),
				models.PushSubscriptions.Columns.UserAgent.Name(),
				models.PushSubscriptions.Columns.UpdatedAt.Name(),
			),
		),
	).Exec(ctx, db.bobDB)
	return err
}

// DeletePushSubscription deletes a push subscription owned by the given ZITADEL subject.
func (db *DB) DeletePushSubscription(ctx context.Context, sub, endpoint string) error {
	_, err := models.PushSubscriptions.Delete(
		models.DeleteWhere.PushSubscriptions.ZitadelSub.EQ(sub),
		models.DeleteWhere.PushSubscriptions.Endpoint.EQ(endpoint),
	).Exec(ctx, db.bobDB)
	return err
}

// DeletePushSubscriptionByEndpoint deletes a push subscription regardless of owner,
// used when the push service responds with 404 or 410.
func (db *DB) DeletePushSubscriptionByEndpoint(ctx context.Context, endpoint string) error {
	_, err := models.PushSubscriptions.Delete(
		models.DeleteWhere.PushSubscriptions.Endpoint.EQ(endpoint),
	).Exec(ctx, db.bobDB)
	return err
}

// ListPushSubscriptionsForAccount returns all push subscriptions belonging to principals
// who can read accountID (owner, delegate, or read_only).
func (db *DB) ListPushSubscriptionsForAccount(ctx context.Context, accountID string) ([]domain.PushSubscription, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}

	grants, err := models.AccountGrants.Query(
		models.SelectWhere.AccountGrants.AccountID.EQ(acctUUID),
		models.SelectWhere.AccountGrants.Role.In(
			string(domain.GrantOwner),
			string(domain.GrantDelegate),
			string(domain.GrantReadOnly),
		),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}
	if len(grants) == 0 {
		return nil, nil
	}

	subs := make([]string, 0, len(grants))
	for _, g := range grants {
		subs = append(subs, g.ZitadelSub)
	}

	rows, err := models.PushSubscriptions.Query(
		models.SelectWhere.PushSubscriptions.ZitadelSub.In(subs...),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}

	out := make([]domain.PushSubscription, 0, len(rows))
	for _, r := range rows {
		out = append(out, domain.PushSubscription{
			ID:         r.ID.String(),
			ZitadelSub: r.ZitadelSub,
			Endpoint:   r.Endpoint,
			P256DH:     r.P256DH,
			Auth:       r.Auth,
			UserAgent:  r.UserAgent,
			CreatedAt:  r.CreatedAt,
			UpdatedAt:  r.UpdatedAt,
		})
	}
	return out, nil
}
