package worker

import (
	"context"
	"log/slog"
	"time"

	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
)

// BlobGC deletes unreferenced blobs older than minAge from SeaweedFS and PostgreSQL.
type BlobGC struct {
	db       *postgres.DB
	s3Store  *s3.Store
	interval time.Duration
	minAge   time.Duration
}

// NewBlobGC constructs a BlobGC runner.
func NewBlobGC(db *postgres.DB, s3Store *s3.Store, interval, minAge time.Duration) *BlobGC {
	if interval <= 0 {
		interval = 24 * time.Hour
	}
	if minAge <= 0 {
		minAge = 24 * time.Hour
	}
	return &BlobGC{
		db:       db,
		s3Store:  s3Store,
		interval: interval,
		minAge:   minAge,
	}
}

// Run executes GC periodically until ctx is cancelled.
func (g *BlobGC) Run(ctx context.Context) error {
	ticker := time.NewTicker(g.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			g.collectOnce(ctx)
		}
	}
}

func (g *BlobGC) collectOnce(ctx context.Context) {
	orphans, err := g.db.ListOrphanBlobs(ctx, g.minAge, 500)
	if err != nil {
		slog.Error("gc list orphan blobs failed", "err", err)
		return
	}
	deleted := 0
	for _, digest := range orphans {
		removed := false
		err := g.db.WithBlobLock(ctx, digest, func() error {
			var err error
			removed, err = g.db.DeleteBlobMeta(ctx, digest, g.minAge)
			if err != nil || !removed {
				return err
			}
			return g.s3Store.Delete(ctx, digest)
		})
		if err != nil {
			slog.Error("gc blob delete failed", "digest", digest, "err", err)
			continue
		}
		if !removed {
			continue
		}
		deleted++
	}
	if deleted > 0 {
		slog.Info("gc deleted orphan blobs", "count", deleted)
	}
}
