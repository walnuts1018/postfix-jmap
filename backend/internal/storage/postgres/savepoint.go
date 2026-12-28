package postgres

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/stephenafamo/bob"
	bobpgx "github.com/stephenafamo/bob/drivers/pgx"
)

func WithSavepoint(ctx context.Context, tx bob.Transaction, fn func(bob.Executor) error) error {
	beginner, ok := tx.(interface {
		Begin(context.Context) (pgx.Tx, error)
	})
	if !ok {
		return fmt.Errorf("transaction does not support savepoints")
	}
	nested, err := beginner.Begin(ctx)
	if err != nil {
		return err
	}
	savepoint := bobpgx.NewTx(nested, nil)
	defer func() { _ = savepoint.Rollback(ctx) }()
	if err := fn(savepoint); err != nil {
		return err
	}
	return savepoint.Commit(ctx)
}
