package worker

import (
	"context"
	"log/slog"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/mq"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/telemetry"
)

// OutboxPoller publishes rows from PostgreSQL outbox_events to RabbitMQ.
type OutboxPoller struct {
	db      *postgres.DB
	ch      *amqp.Channel
	period  time.Duration
	metrics *telemetry.Metrics
}

// NewOutboxPoller creates an OutboxPoller.
func NewOutboxPoller(db *postgres.DB, ch *amqp.Channel, period time.Duration, metrics *telemetry.Metrics) *OutboxPoller {
	if period <= 0 {
		period = 500 * time.Millisecond
	}
	return &OutboxPoller{
		db:      db,
		ch:      ch,
		period:  period,
		metrics: metrics,
	}
}

// Run polls outbox_events until ctx is cancelled.
func (p *OutboxPoller) Run(ctx context.Context) error {
	ticker := time.NewTicker(p.period)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			if err := p.flushOnce(ctx); err != nil {
				slog.Error("outbox flush failed", "err", err)
			}
		}
	}
}

func (p *OutboxPoller) flushOnce(ctx context.Context) error {
	events, err := p.db.FetchUnpublishedOutbox(ctx, 100)
	if err != nil {
		return err
	}
	if len(events) == 0 {
		if p.metrics != nil {
			p.metrics.OutboxLagSeconds.Record(ctx, 0)
		}
		return nil
	}

	if p.metrics != nil {
		lag := time.Since(events[0].CreatedAt).Seconds()
		p.metrics.OutboxLagSeconds.Record(ctx, lag)
	}

	publishedIDs := make([]int64, 0, len(events))
	for _, evt := range events {
		var exchange, routingKey string
		switch evt.Topic {
		case domain.TopicOutboundDelivery:
			exchange = mq.ExchangeOutbound
			routingKey = mq.RoutingOutbound
		case domain.TopicStateChange:
			exchange = mq.ExchangeEvents
			routingKey = mq.RoutingState
		default:
			slog.Warn("unknown outbox topic; marking published", "topic", evt.Topic, "id", evt.ID)
			publishedIDs = append(publishedIDs, evt.ID)
			continue
		}

		err := p.ch.PublishWithContext(ctx, exchange, routingKey, false, false, amqp.Publishing{
			ContentType:  "application/json",
			DeliveryMode: amqp.Persistent,
			Timestamp:    evt.CreatedAt,
			Body:         evt.Payload,
		})
		if err != nil {
			slog.Error("publish outbox event failed", "id", evt.ID, "topic", evt.Topic, "err", err)
			break
		}
		publishedIDs = append(publishedIDs, evt.ID)
	}

	return p.db.MarkOutboxPublished(ctx, publishedIDs)
}
