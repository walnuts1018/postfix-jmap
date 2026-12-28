package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/aarondl/opt/omit"
	"github.com/gofrs/uuid/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/um"
	bobpgx "github.com/stephenafamo/bob/drivers/pgx"
	"github.com/stephenafamo/bob/types"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// ErrNotFound indicates a requested row does not exist or is soft-deleted.
var ErrNotFound = errors.New("not found")

// ErrConflict indicates a uniqueness constraint violation.
var ErrConflict = errors.New("conflict")

// DB wraps a pgxpool.Pool and a bob.DB executor built from it.
type DB struct {
	pool  *pgxpool.Pool
	bobDB bobpgx.Pool
}

// Connect opens a PostgreSQL connection pool, initializes bob.DB, and pings the database.
func Connect(ctx context.Context, databaseURL string) (*DB, error) {
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return nil, fmt.Errorf("create pgx pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping postgres: %w", err)
	}
	return &DB{
		pool:  pool,
		bobDB: bobpgx.NewPool(pool),
	}, nil
}

// Pool returns the underlying pgxpool.Pool.
func (db *DB) Pool() *pgxpool.Pool {
	return db.pool
}

// Executor returns the bob.Executor backed by the connection pool.
func (db *DB) Executor() bob.Executor {
	return db.bobDB
}

// BeginTx starts a bob transaction.
func (db *DB) BeginTx(ctx context.Context) (bob.Transaction, error) {
	return db.bobDB.Begin(ctx)
}

// Close closes the bob DB wrapper and underlying pool.
func (db *DB) Close() {
	db.pool.Close()
}

// Ping verifies database connectivity.
func (db *DB) Ping(ctx context.Context) error {
	return db.pool.Ping(ctx)
}

func parseUUID(id string) (uuid.UUID, error) {
	u, err := uuid.FromString(id)
	if err != nil {
		return uuid.Nil, fmt.Errorf("invalid uuid %q: %w", id, ErrNotFound)
	}
	return u, nil
}

// NextModseq atomically increments accounts.state_seq inside a bob transaction.
func NextModseq(ctx context.Context, exec bob.Executor, accountID string) (int64, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return 0, err
	}
	acct, err := models.Accounts.Update(
		um.SetCol(models.Accounts.Columns.StateSeq.Name()).To(
			models.Accounts.Columns.StateSeq.Plus(psql.Arg(int64(1))),
		),
		models.UpdateWhere.Accounts.ID.EQ(acctUUID),
		models.UpdateWhere.Accounts.DeletedAt.IsNull(),
		um.Returning(models.Accounts.Columns.StateSeq),
	).One(ctx, exec)
	if errors.Is(err, pgx.ErrNoRows) || isSQLNoRows(err) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("next modseq: %w", err)
	}
	return acct.StateSeq, nil
}

// EnqueueOutbox inserts a transactional outbox event inside exec.
func EnqueueOutbox(ctx context.Context, exec bob.Executor, topic string, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal outbox payload: %w", err)
	}
	_, err = models.OutboxEvents.Insert(&models.OutboxEventSetter{
		Topic:   omit.From(topic),
		Payload: omit.From(types.NewJSON[json.RawMessage](data)),
	}).Exec(ctx, exec)
	if err != nil {
		return fmt.Errorf("insert outbox event: %w", err)
	}
	return nil
}

// EnqueueStateChange writes a StateChange event to outbox_events inside exec.
func EnqueueStateChange(ctx context.Context, exec bob.Executor, accountID string, stateSeq int64, typesList ...string) error {
	return EnqueueOutbox(ctx, exec, domain.TopicStateChange, domain.StateChangeEvent{
		AccountID: accountID,
		State:     fmt.Sprintf("%d", stateSeq),
		Types:     typesList,
	})
}

func isSQLNoRows(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, pgx.ErrNoRows) || err.Error() == "sql: no rows in result set"
}
