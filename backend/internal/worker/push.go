package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	amqp "github.com/rabbitmq/amqp091-go"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/mq"
)

// PushStore defines the persistence operations required by PushWorker.
type PushStore interface {
	ListPushSubscriptionsForAccount(ctx context.Context, accountID string) ([]domain.PushSubscription, error)
	DeletePushSubscriptionByEndpoint(ctx context.Context, endpoint string) error
}

// PushWorker consumes mail.push and delivers Web Push notifications via VAPID.
type PushWorker struct {
	store           PushStore
	ch              *amqp.Channel
	vapidPublicKey  string
	vapidPrivateKey string
	subscriber      string
	httpClient      webpush.HTTPClient
}

// NewPushWorker constructs a PushWorker with a 10-second HTTP timeout.
func NewPushWorker(store PushStore, ch *amqp.Channel, vapidPublicKey, vapidPrivateKey, subscriber string) *PushWorker {
	return &PushWorker{
		store:           store,
		ch:              ch,
		vapidPublicKey:  vapidPublicKey,
		vapidPrivateKey: vapidPrivateKey,
		subscriber:      strings.TrimPrefix(strings.TrimSpace(subscriber), "mailto:"),
		httpClient:      &http.Client{Timeout: 10 * time.Second},
	}
}

// Run consumes push notification messages until ctx is cancelled.
func (w *PushWorker) Run(ctx context.Context) error {
	if err := w.ch.Qos(10, 0, false); err != nil {
		return fmt.Errorf("set push qos: %w", err)
	}
	msgs, err := w.ch.Consume(mq.QueuePush, "", false, false, false, false, nil)
	if err != nil {
		return fmt.Errorf("consume %s: %w", mq.QueuePush, err)
	}

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case msg, open := <-msgs:
			if !open {
				return fmt.Errorf("rabbitmq push channel closed")
			}
			w.handleMessage(ctx, msg)
		}
	}
}

func (w *PushWorker) handleMessage(ctx context.Context, msg amqp.Delivery) {
	defer func() { _ = msg.Ack(false) }()

	var evt domain.PushNotifyEvent
	if err := json.Unmarshal(msg.Body, &evt); err != nil || evt.AccountID == "" || evt.EmailID == "" {
		slog.Error("invalid push notify payload", "err", err)
		return
	}
	w.sendEvent(ctx, evt, msg.Body)
}

func (w *PushWorker) sendEvent(ctx context.Context, evt domain.PushNotifyEvent, payload []byte) {
	subs, err := w.store.ListPushSubscriptionsForAccount(ctx, evt.AccountID)
	if err != nil {
		slog.Error("list push subscriptions failed", "accountId", evt.AccountID, "err", err)
		return
	}
	if len(subs) == 0 {
		return
	}

	opts := &webpush.Options{
		HTTPClient:      w.httpClient,
		Subscriber:      w.subscriber,
		VAPIDPublicKey:  w.vapidPublicKey,
		VAPIDPrivateKey: w.vapidPrivateKey,
		TTL:             86400,
		Urgency:         webpush.UrgencyNormal,
	}

	for _, s := range subs {
		sub := &webpush.Subscription{
			Endpoint: s.Endpoint,
			Keys: webpush.Keys{
				P256dh: s.P256DH,
				Auth:   s.Auth,
			},
		}
		resp, err := webpush.SendNotificationWithContext(ctx, payload, sub, opts)
		if resp != nil && resp.Body != nil {
			_ = resp.Body.Close()
		}
		if err != nil {
			slog.Warn("web push send failed", "accountId", evt.AccountID, "endpoint", s.Endpoint, "err", err)
			continue
		}
		if resp == nil {
			continue
		}
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
			if delErr := w.store.DeletePushSubscriptionByEndpoint(ctx, s.Endpoint); delErr != nil {
				slog.Warn("delete expired push subscription failed", "endpoint", s.Endpoint, "err", delErr)
			} else {
				slog.Info("deleted expired push subscription", "status", resp.StatusCode, "endpoint", s.Endpoint)
			}
			continue
		}
		if resp.StatusCode >= 400 {
			slog.Warn("web push returned error status", "accountId", evt.AccountID, "endpoint", s.Endpoint, "status", resp.StatusCode)
		}
	}
}
