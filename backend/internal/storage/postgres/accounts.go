package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/aarondl/opt/omit"
	"github.com/aarondl/opt/omitnull"
	"github.com/stephenafamo/bob/dialect/psql/im"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	"github.com/stephenafamo/bob/dialect/psql/um"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/dberrors"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// CreateAccount provisions a new @walnuts.dev account with its 5 standard mailboxes and owner grant.
func (db *DB) CreateAccount(ctx context.Context, address, displayName, ownerSub string) (domain.Account, error) {
	addr := strings.ToLower(strings.TrimSpace(address))
	tx, err := db.BeginTx(ctx)
	if err != nil {
		return domain.Account{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	acctModel, err := models.Accounts.Insert(&models.AccountSetter{
		Address:     omit.From(addr),
		DisplayName: omit.From(displayName),
		StateSeq:    omit.From(int64(1)),
	}).One(ctx, tx)
	if err != nil {
		if dberrors.AccountErrors.ErrUniqueAccountsAddressKey.Is(err) {
			return domain.Account{}, ErrConflict
		}
		return domain.Account{}, fmt.Errorf("insert account: %w", err)
	}

	if _, err := models.AccountGrants.Insert(&models.AccountGrantSetter{
		AccountID:  omit.From(acctModel.ID),
		ZitadelSub: omit.From(ownerSub),
		Role:       omit.From(string(domain.GrantOwner)),
	}).Exec(ctx, tx); err != nil {
		return domain.Account{}, fmt.Errorf("insert owner grant: %w", err)
	}

	for _, spec := range domain.StandardMailboxes {
		if _, err := models.Mailboxes.Insert(&models.MailboxSetter{
			AccountID:     omit.From(acctModel.ID),
			Name:          omit.From(spec.Name),
			Role:          omitnull.From(spec.Role),
			SortOrder:     omit.From(int32(spec.SortOrder)),
			CreatedModseq: omit.From(int64(1)),
			UpdatedModseq: omit.From(int64(1)),
		}).Exec(ctx, tx); err != nil {
			return domain.Account{}, fmt.Errorf("insert standard mailbox %s: %w", spec.Role, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.Account{}, err
	}
	return toDomainAccount(acctModel, domain.GrantOwner), nil
}

// GetActiveAccountByAddress looks up an active (non-deleted) account by email address.
func (db *DB) GetActiveAccountByAddress(ctx context.Context, address string) (domain.Account, error) {
	acctModel, err := models.Accounts.Query(
		models.SelectWhere.Accounts.Address.EQ(strings.ToLower(strings.TrimSpace(address))),
		models.SelectWhere.Accounts.DeletedAt.IsNull(),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return domain.Account{}, ErrNotFound
	}
	if err != nil {
		return domain.Account{}, err
	}
	return toDomainAccount(acctModel, ""), nil
}

// ListAccountsForPrincipal returns all active accounts accessible to zitadelSub.
func (db *DB) ListAccountsForPrincipal(ctx context.Context, zitadelSub string) ([]domain.Account, error) {
	grants, err := models.AccountGrants.Query(
		models.SelectWhere.AccountGrants.ZitadelSub.EQ(zitadelSub),
		models.SelectJoins.AccountGrants.InnerJoin.Account,
		models.SelectWhere.Accounts.DeletedAt.IsNull(),
		sm.OrderBy(models.Accounts.Columns.CreatedAt).Asc(),
		models.Preload.AccountGrant.Account(),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}

	out := make([]domain.Account, 0, len(grants))
	for _, g := range grants {
		if g.R.Account == nil || g.R.Account.DeletedAt.IsValue() {
			continue
		}
		out = append(out, toDomainAccount(g.R.Account, domain.GrantRole(g.Role)))
	}
	return out, nil
}

// GetAccountForPrincipal returns a single active account along with the caller's grant role.
func (db *DB) GetAccountForPrincipal(ctx context.Context, accountID, zitadelSub string) (domain.Account, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return domain.Account{}, err
	}
	grant, err := models.AccountGrants.Query(
		models.SelectWhere.AccountGrants.AccountID.EQ(acctUUID),
		models.SelectWhere.AccountGrants.ZitadelSub.EQ(zitadelSub),
		models.SelectJoins.AccountGrants.InnerJoin.Account,
		models.SelectWhere.Accounts.DeletedAt.IsNull(),
		models.Preload.AccountGrant.Account(),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return domain.Account{}, ErrNotFound
	}
	if err != nil {
		return domain.Account{}, err
	}
	if grant.R.Account == nil || grant.R.Account.DeletedAt.IsValue() {
		return domain.Account{}, ErrNotFound
	}
	return toDomainAccount(grant.R.Account, domain.GrantRole(grant.Role)), nil
}

// UpdateAccountDisplayName updates an account's display name.
func (db *DB) UpdateAccountDisplayName(ctx context.Context, accountID, displayName string) (domain.Account, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return domain.Account{}, err
	}
	acctModel, err := models.Accounts.Update(
		models.UpdateWhere.Accounts.ID.EQ(acctUUID),
		models.UpdateWhere.Accounts.DeletedAt.IsNull(),
		(&models.AccountSetter{DisplayName: omit.From(displayName)}).UpdateMod(),
		um.Returning(models.Accounts.Columns),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return domain.Account{}, ErrNotFound
	}
	if err != nil {
		return domain.Account{}, err
	}
	return toDomainAccount(acctModel, ""), nil
}

// SoftDeleteAccount marks an account as deleted while keeping its address permanently reserved.
func (db *DB) SoftDeleteAccount(ctx context.Context, accountID string) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	rows, err := models.Accounts.Update(
		models.UpdateWhere.Accounts.ID.EQ(acctUUID),
		models.UpdateWhere.Accounts.DeletedAt.IsNull(),
		(&models.AccountSetter{DeletedAt: omitnull.From(time.Now().UTC())}).UpdateMod(),
	).Exec(ctx, db.bobDB)
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// ListGrants lists all sharing grants for an account.
func (db *DB) ListGrants(ctx context.Context, accountID string) ([]domain.AccountGrant, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return nil, err
	}
	grants, err := models.AccountGrants.Query(
		models.SelectWhere.AccountGrants.AccountID.EQ(acctUUID),
		sm.OrderBy(models.AccountGrants.Columns.CreatedAt).Asc(),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}
	out := make([]domain.AccountGrant, 0, len(grants))
	for _, g := range grants {
		out = append(out, domain.AccountGrant{
			AccountID:  g.AccountID.String(),
			ZitadelSub: g.ZitadelSub,
			Role:       domain.GrantRole(g.Role),
			CreatedAt:  g.CreatedAt,
		})
	}
	return out, nil
}

// UpsertGrant grants or updates a user's access role on an account.
func (db *DB) UpsertGrant(ctx context.Context, accountID, zitadelSub string, role domain.GrantRole) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	_, err = models.AccountGrants.Insert(
		&models.AccountGrantSetter{
			AccountID:  omit.From(acctUUID),
			ZitadelSub: omit.From(zitadelSub),
			Role:       omit.From(string(role)),
		},
		im.OnConflict(
			models.AccountGrants.Columns.AccountID.Name(),
			models.AccountGrants.Columns.ZitadelSub.Name(),
		).DoUpdate(
			im.SetExcluded(models.AccountGrants.Columns.Role.Name()),
		),
	).Exec(ctx, db.bobDB)
	return err
}

// DeleteGrant removes a user's grant on an account.
func (db *DB) DeleteGrant(ctx context.Context, accountID, zitadelSub string) error {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return err
	}
	rows, err := models.AccountGrants.Delete(
		models.DeleteWhere.AccountGrants.AccountID.EQ(acctUUID),
		models.DeleteWhere.AccountGrants.ZitadelSub.EQ(zitadelSub),
	).Exec(ctx, db.bobDB)
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// CanSystemSendFrom checks whether a system principal has owner, delegate, or sender_only grant for address.
func (db *DB) CanSystemSendFrom(ctx context.Context, zitadelSub, address string) (bool, *string, error) {
	grant, err := models.AccountGrants.Query(
		models.SelectWhere.AccountGrants.ZitadelSub.EQ(zitadelSub),
		models.SelectJoins.AccountGrants.InnerJoin.Account,
		models.SelectWhere.Accounts.Address.EQ(strings.ToLower(strings.TrimSpace(address))),
		models.SelectWhere.Accounts.DeletedAt.IsNull(),
		models.Preload.AccountGrant.Account(),
	).One(ctx, db.bobDB)
	if errors.Is(err, ErrNotFound) || isSQLNoRows(err) {
		return false, nil, nil
	}
	if err != nil {
		return false, nil, err
	}
	r := domain.GrantRole(grant.Role)
	if r == domain.GrantOwner || r == domain.GrantDelegate || r == domain.GrantSenderOnly {
		id := grant.AccountID.String()
		return true, &id, nil
	}
	return false, nil, nil
}

func toDomainAccount(m *models.Account, role domain.GrantRole) domain.Account {
	var deletedAt *time.Time
	if t, ok := m.DeletedAt.Get(); ok {
		deletedAt = &t
	}
	return domain.Account{
		ID:          m.ID.String(),
		Address:     m.Address,
		DisplayName: m.DisplayName,
		StateSeq:    m.StateSeq,
		QuotaBytes:  m.QuotaBytes,
		UsedBytes:   m.UsedBytes,
		Role:        role,
		CreatedAt:   m.CreatedAt,
		DeletedAt:   deletedAt,
	}
}
