package postgres

import (
	"context"
	"encoding/json"
	"time"

	"github.com/aarondl/opt/omitnull"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql/sm"

	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

// OutboxEvent represents a row in outbox_events pending publication to RabbitMQ.
type OutboxEvent struct {
	ID        int64
	Topic     string
	Payload   json.RawMessage
	CreatedAt time.Time
}

// FetchUnpublishedOutbox retrieves up to limit unpublished events ordered by ID.
func FetchUnpublishedOutbox(ctx context.Context, exec bob.Executor, limit int) ([]OutboxEvent, error) {
	rows, err := models.OutboxEvents.Query(
		models.SelectWhere.OutboxEvents.PublishedAt.IsNull(),
		sm.OrderBy(models.OutboxEvents.Columns.ID).Asc(),
		sm.Limit(int64(limit)),
		sm.ForUpdate().SkipLocked(),
	).All(ctx, exec)
	if err != nil {
		return nil, err
	}
	out := make([]OutboxEvent, 0, len(rows))
	for _, r := range rows {
		out = append(out, OutboxEvent{
			ID:        r.ID,
			Topic:     r.Topic,
			Payload:   r.Payload.Val,
			CreatedAt: r.CreatedAt,
		})
	}
	return out, nil
}

// MarkOutboxPublished marks the given outbox event IDs as published.
func MarkOutboxPublished(ctx context.Context, exec bob.Executor, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := models.OutboxEvents.Update(
		models.UpdateWhere.OutboxEvents.ID.In(ids...),
		(&models.OutboxEventSetter{
			PublishedAt: omitnull.From(time.Now().UTC()),
		}).UpdateMod(),
	).Exec(ctx, exec)
	return err
}
