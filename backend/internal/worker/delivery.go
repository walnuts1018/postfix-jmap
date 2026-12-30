package worker

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"time"

	"github.com/emersion/go-smtp"
	amqp "github.com/rabbitmq/amqp091-go"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	mailmime "github.com/walnuts1018/postfix-jmap/internal/mime"
	"github.com/walnuts1018/postfix-jmap/internal/mq"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
	"github.com/walnuts1018/postfix-jmap/internal/telemetry"
)

// DeliveryWorker consumes mail.outbound.delivery and relays messages to internal Postfix (:10025).
type DeliveryWorker struct {
	db         *postgres.DB
	s3Store    *s3.Store
	relayAddr  string
	mailDomain string
	ch         *amqp.Channel
	metrics    *telemetry.Metrics
}

// NewDeliveryWorker constructs a DeliveryWorker.
func NewDeliveryWorker(db *postgres.DB, s3Store *s3.Store, relayAddr, mailDomain string, ch *amqp.Channel, metrics *telemetry.Metrics) *DeliveryWorker {
	return &DeliveryWorker{
		db:         db,
		s3Store:    s3Store,
		relayAddr:  relayAddr,
		mailDomain: mailDomain,
		ch:         ch,
		metrics:    metrics,
	}
}

// Run consumes delivery messages until ctx is cancelled.
func (w *DeliveryWorker) Run(ctx context.Context) error {
	if err := w.ch.Qos(10, 0, false); err != nil {
		return fmt.Errorf("set qos: %w", err)
	}
	msgs, err := w.ch.Consume(mq.QueueOutbound, "", false, false, false, false, nil)
	if err != nil {
		return fmt.Errorf("consume %s: %w", mq.QueueOutbound, err)
	}

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case msg, open := <-msgs:
			if !open {
				return fmt.Errorf("rabbitmq delivery channel closed")
			}
			w.handleMessage(ctx, msg)
		}
	}
}

func (w *DeliveryWorker) handleMessage(ctx context.Context, msg amqp.Delivery) {
	var evt domain.OutboundDeliveryEvent
	if err := json.Unmarshal(msg.Body, &evt); err != nil || evt.SubmissionID == "" {
		slog.Error("invalid outbound delivery payload", "err", err)
		_ = msg.Nack(false, false)
		return
	}

	maxAttempts := len(mq.RetryTiers) + 1
	sub, claimed, err := w.db.ClaimSubmissionForSending(ctx, evt.SubmissionID, maxAttempts)
	if err != nil {
		slog.Error("claim submission failed", "submissionId", evt.SubmissionID, "err", err)
		_ = msg.Nack(false, true)
		return
	}
	if !claimed {
		current, err := w.db.GetSubmission(ctx, evt.SubmissionID)
		if err != nil {
			slog.Error("failed to inspect unclaimed submission", "submissionId", evt.SubmissionID, "err", err)
			_ = msg.Nack(false, true)
			return
		}
		if current.Status == domain.SubmissionSending {
			if current.AttemptCount >= maxAttempts && submissionLeaseExpired(current.UpdatedAt, time.Now()) {
				w.handleFailure(ctx, msg, current, current.AttemptCount, fmt.Errorf("delivery lease expired after %d attempts", current.AttemptCount))
				return
			}
			if err := mq.PublishJSON(ctx, w.ch, mq.ExchangeOutboundDLX, mq.RetryTiers[2].Key, evt); err != nil {
				slog.Error("failed to defer active submission", "submissionId", evt.SubmissionID, "err", err)
				_ = msg.Nack(false, true)
				return
			}
		}
		_ = msg.Ack(false)
		return
	}

	attempt := sub.AttemptCount

	raw, _, err := w.s3Store.GetBytes(ctx, sub.RawBlobSHA256)
	if err != nil {
		w.handleFailure(ctx, msg, sub, attempt, fmt.Errorf("load raw blob: %w", err))
		return
	}

	if err := sendPlainRelay(ctx, w.relayAddr, sub.EnvelopeFrom, sub.EnvelopeTo, raw); err != nil {
		w.handleFailure(ctx, msg, sub, attempt, fmt.Errorf("smtp relay to %s: %w", w.relayAddr, err))
		return
	}

	if err := w.db.UpdateSubmissionStatus(ctx, sub.ID, domain.SubmissionSent, attempt, nil); err != nil {
		slog.Error("failed to mark submission sent", "submissionId", sub.ID, "err", err)
	}
	if w.metrics != nil {
		w.metrics.OutboundDelivery.Add(ctx, 1, metric.WithAttributes(attribute.String("status", "sent")))
	}
	_ = msg.Ack(false)
}

func submissionLeaseExpired(updatedAt, now time.Time) bool {
	return !updatedAt.Add(domain.SubmissionLeaseTTL).After(now)
}

func (w *DeliveryWorker) handleFailure(ctx context.Context, msg amqp.Delivery, sub domain.EmailSubmission, attempt int, deliveryErr error) {
	errStr := deliveryErr.Error()
	slog.Warn("outbound delivery attempt failed", "submissionId", sub.ID, "attempt", attempt, "err", errStr)

	if attempt <= len(mq.RetryTiers) {
		tier := mq.RetryTiers[attempt-1]
		_ = w.db.UpdateSubmissionStatus(ctx, sub.ID, domain.SubmissionPending, attempt, &errStr)
		if err := mq.PublishJSON(ctx, w.ch, mq.ExchangeOutboundDLX, tier.Key, domain.OutboundDeliveryEvent{SubmissionID: sub.ID}); err != nil {
			slog.Error("failed to enqueue retry", "submissionId", sub.ID, "tier", tier.Key, "err", err)
			_ = msg.Nack(false, true)
			return
		}
		if w.metrics != nil {
			w.metrics.OutboundDelivery.Add(ctx, 1, metric.WithAttributes(attribute.String("status", "retry")))
		}
		_ = msg.Ack(false)
		return
	}

	// Permanent failure after exhausting all retry tiers.
	_ = w.db.UpdateSubmissionStatus(ctx, sub.ID, domain.SubmissionFailed, attempt, &errStr)
	_ = mq.PublishJSON(ctx, w.ch, mq.ExchangeOutboundDLX, mq.RoutingDead, domain.OutboundDeliveryEvent{SubmissionID: sub.ID})
	w.insertDSN(ctx, sub, errStr)
	if w.metrics != nil {
		w.metrics.OutboundDelivery.Add(ctx, 1, metric.WithAttributes(attribute.String("status", "failed")))
	}
	_ = msg.Ack(false)
}

func sendPlainRelay(ctx context.Context, addr, from string, to []string, msg []byte) error {
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return err
	}
	if err := conn.SetDeadline(time.Now().Add(60 * time.Second)); err != nil {
		_ = conn.Close()
		return err
	}
	c := smtp.NewClient(conn)
	defer func() { _ = c.Close() }()

	if err := c.Mail(from, nil); err != nil {
		return err
	}
	for _, rcpt := range to {
		if err := c.Rcpt(rcpt, nil); err != nil {
			return err
		}
	}
	wc, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := io.Copy(wc, bytes.NewReader(msg)); err != nil {
		_ = wc.Close()
		return err
	}
	if err := wc.Close(); err != nil {
		return err
	}
	return c.Quit()
}

func (w *DeliveryWorker) insertDSN(ctx context.Context, sub domain.EmailSubmission, reason string) {
	if sub.AccountID == nil {
		return
	}
	dom := w.mailDomain
	if dom == "" {
		dom = "walnuts.dev"
	}
	body := fmt.Sprintf("Delivery to %v failed after %d attempts.\n\nLast error:\n%s\n", sub.EnvelopeTo, sub.AttemptCount+1, reason)
	raw, msgID, err := mailmime.Build(mailmime.BuildInput{
		From:     []domain.EmailAddress{{Email: "mailer-daemon@" + dom}},
		To:       []domain.EmailAddress{{Email: sub.EnvelopeFrom}},
		Subject:  "Undelivered Mail Returned to Sender",
		TextBody: body,
		Date:     time.Now().UTC(),
		Domain:   dom,
	})
	if err != nil {
		return
	}
	digest, size, err := w.s3Store.PutProtected(ctx, w.db, raw, "message/rfc822")
	if err != nil {
		return
	}
	parsed, _ := mailmime.Parse(raw)

	tx, err := w.db.BeginTx(ctx)
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	modseq, err := postgres.NextModseq(ctx, tx, *sub.AccountID)
	if err != nil {
		return
	}
	blobID, err := postgres.RegisterBlobTx(ctx, tx, *sub.AccountID, digest, "message/rfc822", size)
	if err != nil {
		return
	}
	inboxID, err := postgres.GetMailboxByRoleTx(ctx, tx, *sub.AccountID, "inbox")
	if err != nil {
		return
	}
	threadID, err := postgres.ResolveOrCreateThreadTx(ctx, tx, *sub.AccountID, modseq, nil)
	if err != nil {
		return
	}
	now := time.Now().UTC()
	_, err = postgres.InsertEmailTx(ctx, tx, postgres.InsertEmailParams{
		AccountID:     *sub.AccountID,
		ThreadID:      threadID,
		RawBlobID:     blobID,
		MailboxIDs:    []string{inboxID},
		Keywords:      []string{},
		MessageID:     &msgID,
		From:          parsed.From,
		To:            parsed.To,
		Subject:       parsed.Subject,
		Preview:       parsed.Preview,
		TextBody:      parsed.TextBody,
		BodyStructure: parsed.BodyStructure,
		HasAttachment: false,
		SizeBytes:     size,
		SentAt:        &now,
		ReceivedAt:    now,
		Modseq:        modseq,
	})
	if err != nil {
		return
	}
	_ = postgres.EnqueueStateChange(ctx, tx, *sub.AccountID, modseq, "Email", "Thread", "Mailbox")
	_ = tx.Commit(ctx)
}
