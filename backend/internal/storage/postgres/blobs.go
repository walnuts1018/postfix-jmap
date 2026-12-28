package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/aarondl/opt/omit"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/dm"
	"github.com/stephenafamo/bob/dialect/psql/im"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	bobpgx "github.com/stephenafamo/bob/drivers/pgx"
	"github.com/stephenafamo/scan"

	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// WithBlobLock serializes object writes and garbage collection for one CAS digest.
func (db *DB) WithBlobLock(ctx context.Context, digest string, fn func() error) error {
	conn, err := db.pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire blob lock connection: %w", err)
	}
	executor := bobpgx.NewPoolConn(conn)
	lockKey := "walnuts-mail-blob:" + digest
	lock := func(name string) error {
		query := psql.Select(sm.Columns(psql.F(name, psql.F("hashtextextended", psql.Arg(lockKey), psql.Arg(int64(0))))))
		_, err := bob.One(ctx, executor, query, scan.SingleColumnMapper[string])
		return err
	}
	if err := lock("pg_advisory_lock"); err != nil {
		conn.Release()
		return fmt.Errorf("acquire blob lock: %w", err)
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		query := psql.Select(sm.Columns(psql.F("pg_advisory_unlock", psql.F("hashtextextended", psql.Arg(lockKey), psql.Arg(int64(0))))))
		if _, err := bob.One(unlockCtx, executor, query, scan.SingleColumnMapper[bool]); err != nil {
			_ = conn.Conn().Close(unlockCtx)
			return
		}
		conn.Release()
	}()
	return fn()
}

// RegisterBlobTx records blob metadata and creates an account-scoped blobId inside exec.
func RegisterBlobTx(ctx context.Context, exec bob.Executor, accountID string, sha256Digest string, contentType string, sizeBytes int64) (string, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return "", err
	}
	if _, err := models.Blobs.Insert(
		&models.BlobSetter{
			Sha256:      omit.From(sha256Digest),
			ContentType: omit.From(contentType),
			SizeBytes:   omit.From(sizeBytes),
		},
		im.OnConflict(models.Blobs.Columns.Sha256.Name()).DoUpdate(
			im.SetExcluded(models.Blobs.Columns.ContentType.Name()),
			im.SetExcluded(models.Blobs.Columns.SizeBytes.Name()),
			im.SetExcluded(models.Blobs.Columns.CreatedAt.Name()),
		),
	).Exec(ctx, exec); err != nil {
		return "", err
	}
	ab, err := models.AccountBlobs.Insert(&models.AccountBlobSetter{
		AccountID:  omit.From(acctUUID),
		BlobSha256: omit.From(sha256Digest),
	}).One(ctx, exec)
	if err != nil {
		return "", err
	}
	return ab.ID.String(), nil
}

// RegisterBlobMeta records blob metadata without an account_blobs row (used for system send-only mail).
func (db *DB) RegisterBlobMeta(ctx context.Context, sha256Digest string, contentType string, sizeBytes int64) error {
	_, err := models.Blobs.Insert(
		&models.BlobSetter{
			Sha256:      omit.From(sha256Digest),
			ContentType: omit.From(contentType),
			SizeBytes:   omit.From(sizeBytes),
		},
		im.OnConflict(models.Blobs.Columns.Sha256.Name()).DoUpdate(
			im.SetExcluded(models.Blobs.Columns.ContentType.Name()),
			im.SetExcluded(models.Blobs.Columns.SizeBytes.Name()),
			im.SetExcluded(models.Blobs.Columns.CreatedAt.Name()),
		),
	).Exec(ctx, db.bobDB)
	return err
}

// RegisterAccountBlob records blob metadata and issues a JMAP blobId for accountID.
func (db *DB) RegisterAccountBlob(ctx context.Context, accountID string, sha256Digest string, contentType string, sizeBytes int64) (string, error) {
	tx, err := db.BeginTx(ctx)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	id, err := RegisterBlobTx(ctx, tx, accountID, sha256Digest, contentType, sizeBytes)
	if err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

// LookupAccountBlob resolves an account-authorized JMAP blobId to its SHA-256 digest and metadata.
func (db *DB) LookupAccountBlob(ctx context.Context, accountID, blobID string) (string, string, int64, error) {
	acctUUID, err := parseUUID(accountID)
	if err != nil {
		return "", "", 0, err
	}
	blobUUID, err := parseUUID(blobID)
	if err != nil {
		return "", "", 0, err
	}
	ab, err := models.AccountBlobs.Query(
		models.SelectWhere.AccountBlobs.ID.EQ(blobUUID),
		models.SelectWhere.AccountBlobs.AccountID.EQ(acctUUID),
		models.Preload.AccountBlob.BlobSha256Blob(),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return "", "", 0, ErrNotFound
	}
	if err != nil {
		return "", "", 0, err
	}
	if ab.R.BlobSha256Blob == nil {
		return "", "", 0, ErrNotFound
	}
	return ab.R.BlobSha256Blob.Sha256, ab.R.BlobSha256Blob.ContentType, ab.R.BlobSha256Blob.SizeBytes, nil
}

// CopyAccountBlob copies an account_blobs reference between accounts without duplicating object bytes.
func (db *DB) CopyAccountBlob(ctx context.Context, fromAccountID, toAccountID, blobID string) (string, int64, error) {
	fromUUID, err := parseUUID(fromAccountID)
	if err != nil {
		return "", 0, err
	}
	toUUID, err := parseUUID(toAccountID)
	if err != nil {
		return "", 0, err
	}
	blobUUID, err := parseUUID(blobID)
	if err != nil {
		return "", 0, err
	}
	ab, err := models.AccountBlobs.Query(
		models.SelectWhere.AccountBlobs.ID.EQ(blobUUID),
		models.SelectWhere.AccountBlobs.AccountID.EQ(fromUUID),
		models.Preload.AccountBlob.BlobSha256Blob(),
	).One(ctx, db.bobDB)
	if isSQLNoRows(err) {
		return "", 0, ErrNotFound
	}
	if err != nil {
		return "", 0, err
	}
	if ab.R.BlobSha256Blob == nil {
		return "", 0, ErrNotFound
	}
	digest := ab.BlobSha256
	var newID string
	var size int64
	err = db.WithBlobLock(ctx, digest, func() error {
		current, err := models.AccountBlobs.Query(
			models.SelectWhere.AccountBlobs.ID.EQ(blobUUID),
			models.SelectWhere.AccountBlobs.AccountID.EQ(fromUUID),
			models.Preload.AccountBlob.BlobSha256Blob(),
		).One(ctx, db.bobDB)
		if isSQLNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if current.R.BlobSha256Blob == nil {
			return ErrNotFound
		}
		created, err := models.AccountBlobs.Insert(&models.AccountBlobSetter{
			AccountID:  omit.From(toUUID),
			BlobSha256: omit.From(current.BlobSha256),
		}).One(ctx, db.bobDB)
		if err != nil {
			return err
		}
		newID = created.ID.String()
		size = current.R.BlobSha256Blob.SizeBytes
		return nil
	})
	return newID, size, err
}

// ListOrphanBlobs returns SHA-256 digests older than minAge not referenced by account_blobs or email_submissions.
func (db *DB) ListOrphanBlobs(ctx context.Context, minAge time.Duration, limit int) ([]string, error) {
	cutoff := time.Now().UTC().Add(-minAge)
	rows, err := models.Blobs.Query(
		models.SelectWhere.Blobs.CreatedAt.LT(cutoff),
		sm.Where(psql.Not(psql.Exists(
			psql.Select(
				sm.Columns(models.AccountBlobs.Columns.BlobSha256),
				sm.From(models.AccountBlobs.Name()),
				sm.Where(models.AccountBlobs.Columns.BlobSha256.EQ(models.Blobs.Columns.Sha256)),
			),
		))),
		sm.Where(psql.Not(psql.Exists(
			psql.Select(
				sm.Columns(models.EmailSubmissions.Columns.RawBlobSha256),
				sm.From(models.EmailSubmissions.Name()),
				sm.Where(models.EmailSubmissions.Columns.RawBlobSha256.EQ(models.Blobs.Columns.Sha256)),
			),
		))),
		sm.Limit(int64(limit)),
	).All(ctx, db.bobDB)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(rows))
	for _, b := range rows {
		out = append(out, b.Sha256)
	}
	return out, nil
}

// DeleteBlobMeta conditionally deletes an unreferenced blob row older than minAge.
// Callers hold the digest lock while removing the matching object from storage.
func (db *DB) DeleteBlobMeta(ctx context.Context, digest string, minAge time.Duration) (bool, error) {
	cutoff := time.Now().UTC().Add(-minAge)
	affected, err := models.Blobs.Delete(
		models.DeleteWhere.Blobs.Sha256.EQ(digest),
		models.DeleteWhere.Blobs.CreatedAt.LT(cutoff),
		dm.Where(psql.Not(psql.Exists(
			psql.Select(
				sm.Columns(models.AccountBlobs.Columns.BlobSha256),
				sm.From(models.AccountBlobs.Name()),
				sm.Where(models.AccountBlobs.Columns.BlobSha256.EQ(models.Blobs.Columns.Sha256)),
			),
		))),
		dm.Where(psql.Not(psql.Exists(
			psql.Select(
				sm.Columns(models.EmailSubmissions.Columns.RawBlobSha256),
				sm.From(models.EmailSubmissions.Name()),
				sm.Where(models.EmailSubmissions.Columns.RawBlobSha256.EQ(models.Blobs.Columns.Sha256)),
			),
		))),
	).Exec(ctx, db.bobDB)
	if err != nil {
		return false, err
	}
	return affected == 1, nil
}
