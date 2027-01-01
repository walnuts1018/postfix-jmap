package mq

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

const (
	ExchangeOutbound    = "mail.outbound"
	ExchangeOutboundDLX = "mail.outbound.dlx"
	QueueOutbound       = "mail.outbound.delivery"
	QueueOutboundDead   = "mail.outbound.dead"
	RoutingOutbound     = "delivery"
	RoutingDead         = "dead"

	ExchangeEvents = "mail.events"
	RoutingState   = "state.change"

	QueuePush   = "mail.push"
	RoutingPush = "push.notify"
)

// RetryTier defines a delayed retry queue routed back to the delivery queue via DLX.
type RetryTier struct {
	Queue string
	Key   string
	TTL   time.Duration
}

// RetryTiers implements the exponential backoff schedule: 10s -> 60s -> 5m -> 30m -> 2h.
var RetryTiers = []RetryTier{
	{Queue: "mail.outbound.retry.10s", Key: "retry.10s", TTL: 10 * time.Second},
	{Queue: "mail.outbound.retry.60s", Key: "retry.60s", TTL: 60 * time.Second},
	{Queue: "mail.outbound.retry.5m", Key: "retry.5m", TTL: 5 * time.Minute},
	{Queue: "mail.outbound.retry.30m", Key: "retry.30m", TTL: 30 * time.Minute},
	{Queue: "mail.outbound.retry.2h", Key: "retry.2h", TTL: 2 * time.Hour},
}

// Client wraps an AMQP connection with topology declaration helpers.
type Client struct {
	url string
}

// NewClient stores the RabbitMQ connection URL.
func NewClient(url string) *Client {
	return &Client{url: url}
}

// Dial opens a new AMQP connection.
func (c *Client) Dial() (*amqp.Connection, error) {
	return amqp.Dial(c.url)
}

// DeclareTopology creates all exchanges, durable queues, retry tiers, and DLQ idempotently.
func DeclareTopology(ch *amqp.Channel) error {
	if err := ch.ExchangeDeclare(ExchangeOutbound, "direct", true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare exchange %s: %w", ExchangeOutbound, err)
	}
	if err := ch.ExchangeDeclare(ExchangeOutboundDLX, "direct", true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare exchange %s: %w", ExchangeOutboundDLX, err)
	}
	if err := ch.ExchangeDeclare(ExchangeEvents, "topic", true, false, false, false, nil); err != nil {
		return fmt.Errorf("declare exchange %s: %w", ExchangeEvents, err)
	}

	if _, err := ch.QueueDeclare(QueueOutbound, true, false, false, false, quorumQueueArgs(nil)); err != nil {
		return fmt.Errorf("declare queue %s: %w", QueueOutbound, err)
	}
	if err := ch.QueueBind(QueueOutbound, RoutingOutbound, ExchangeOutbound, false, nil); err != nil {
		return fmt.Errorf("bind queue %s: %w", QueueOutbound, err)
	}

	if _, err := ch.QueueDeclare(QueueOutboundDead, true, false, false, false, quorumQueueArgs(nil)); err != nil {
		return fmt.Errorf("declare queue %s: %w", QueueOutboundDead, err)
	}
	if err := ch.QueueBind(QueueOutboundDead, RoutingDead, ExchangeOutboundDLX, false, nil); err != nil {
		return fmt.Errorf("bind queue %s: %w", QueueOutboundDead, err)
	}

	if _, err := ch.QueueDeclare(QueuePush, true, false, false, false, quorumQueueArgs(nil)); err != nil {
		return fmt.Errorf("declare queue %s: %w", QueuePush, err)
	}
	if err := ch.QueueBind(QueuePush, RoutingPush, ExchangeEvents, false, nil); err != nil {
		return fmt.Errorf("bind queue %s: %w", QueuePush, err)
	}

	for _, tier := range RetryTiers {
		args := quorumQueueArgs(amqp.Table{
			"x-message-ttl":             tier.TTL.Milliseconds(),
			"x-dead-letter-exchange":    ExchangeOutbound,
			"x-dead-letter-routing-key": RoutingOutbound,
		})
		if _, err := ch.QueueDeclare(tier.Queue, true, false, false, false, args); err != nil {
			return fmt.Errorf("declare retry queue %s: %w", tier.Queue, err)
		}
		if err := ch.QueueBind(tier.Queue, tier.Key, ExchangeOutboundDLX, false, nil); err != nil {
			return fmt.Errorf("bind retry queue %s: %w", tier.Queue, err)
		}
	}
	return nil
}

func quorumQueueArgs(base amqp.Table) amqp.Table {
	args := amqp.Table{"x-queue-type": "quorum"}
	for k, v := range base {
		args[k] = v
	}
	return args
}

// PublishJSON publishes a persistent JSON payload to the specified exchange and routing key.
func PublishJSON(ctx context.Context, ch *amqp.Channel, exchange, routingKey string, v any) error {
	body, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return ch.PublishWithContext(ctx, exchange, routingKey, false, false, amqp.Publishing{
		ContentType:  "application/json",
		DeliveryMode: amqp.Persistent,
		Timestamp:    time.Now().UTC(),
		Body:         body,
	})
}

// BindStateChangeQueue creates an exclusive auto-delete queue for an API pod.
// Quorum queues do not support exclusive, auto-delete, or non-durable queues.
func BindStateChangeQueue(ch *amqp.Channel, podName string) (string, error) {
	queueName := fmt.Sprintf("mail.events.api.%s", podName)
	q, err := ch.QueueDeclare(queueName, false, true, true, false, amqp.Table{"x-queue-type": "classic"})
	if err != nil {
		return "", fmt.Errorf("declare state queue %s: %w", queueName, err)
	}
	if err := ch.QueueBind(q.Name, "state.#", ExchangeEvents, false, nil); err != nil {
		return "", fmt.Errorf("bind state queue %s: %w", q.Name, err)
	}
	return q.Name, nil
}

// PublishStateChange emits a StateChangeEvent to the topic exchange.
func PublishStateChange(ctx context.Context, ch *amqp.Channel, evt domain.StateChangeEvent) error {
	return PublishJSON(ctx, ch, ExchangeEvents, RoutingState, evt)
}
