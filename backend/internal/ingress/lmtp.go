package ingress

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"strings"
	"time"

	"github.com/emersion/go-smtp"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	mailmime "github.com/walnuts1018/postfix-jmap/internal/mime"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
	"github.com/walnuts1018/postfix-jmap/internal/telemetry"
)

// LMTPBackend receives inbound mail from Postfix over LMTP (RFC 2033).
type LMTPBackend struct {
	db      *postgres.DB
	s3Store *s3.Store
	metrics *telemetry.Metrics
}

// NewLMTPBackend constructs an LMTPBackend.
func NewLMTPBackend(db *postgres.DB, s3Store *s3.Store, metrics *telemetry.Metrics) *LMTPBackend {
	return &LMTPBackend{
		db:      db,
		s3Store: s3Store,
		metrics: metrics,
	}
}

// NewSession starts an LMTP session.
func (b *LMTPBackend) NewSession(_ *smtp.Conn) (smtp.Session, error) {
	return &lmtpSession{backend: b}, nil
}

type lmtpSession struct {
	backend       *LMTPBackend
	from          string
	recipients    []domain.Account
	rcptAddresses []string
}

func (s *lmtpSession) Mail(from string, _ *smtp.MailOptions) error {
	s.from = strings.ToLower(strings.TrimSpace(from))
	return nil
}

func (s *lmtpSession) Rcpt(to string, _ *smtp.RcptOptions) error {
	addr := strings.ToLower(strings.TrimSpace(to))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	acct, err := s.backend.db.GetActiveAccountByAddress(ctx, addr)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			if s.backend.metrics != nil {
				s.backend.metrics.InboundTotal.Add(ctx, 1, metric.WithAttributes(attribute.String("result", "unknown_user")))
			}
			return &smtp.SMTPError{
				Code:         550,
				EnhancedCode: smtp.EnhancedCode{5, 1, 1},
				Message:      "User unknown",
			}
		}
		slog.Error("lmtp recipient lookup failed", "err", err)
		return &smtp.SMTPError{
			Code:         451,
			EnhancedCode: smtp.EnhancedCode{4, 3, 0},
			Message:      "Temporary lookup failure",
		}
	}
	s.recipients = append(s.recipients, acct)
	s.rcptAddresses = append(s.rcptAddresses, to)
	return nil
}

func (s *lmtpSession) Data(r io.Reader) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	raw, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	return s.backend.Deliver(ctx, raw, s.recipients)
}

func (s *lmtpSession) LMTPData(r io.Reader, status smtp.StatusCollector) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	raw, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	for i, acct := range s.recipients {
		status.SetStatus(s.rcptAddresses[i], s.backend.Deliver(ctx, raw, []domain.Account{acct}))
	}
	return nil
}

func (s *lmtpSession) Reset() {
	s.from = ""
	s.recipients = nil
	s.rcptAddresses = nil
}

func (s *lmtpSession) Logout() error {
	return nil
}

// Deliver stores raw RFC 5322 mail in SeaweedFS CAS and inserts metadata into each recipient account.
func (b *LMTPBackend) Deliver(ctx context.Context, raw []byte, recipients []domain.Account) error {
	if len(recipients) == 0 {
		return nil
	}

	rawDigest, rawSize, err := b.s3Store.PutProtected(ctx, b.db, raw, "message/rfc822")
	if err != nil {
		return err
	}

	parsed, err := mailmime.Parse(raw)
	if err != nil {
		slog.Warn("lmtp mime parse warning; storing raw message", "err", err)
	}

	attDigests := make([]struct {
		partID string
		digest string
		size   int64
		ct     string
	}, 0, len(parsed.Attachments))
	for _, att := range parsed.Attachments {
		d, sz, err := b.s3Store.PutProtected(ctx, b.db, att.Data, att.ContentType)
		if err != nil {
			return err
		}
		attDigests = append(attDigests, struct {
			partID string
			digest string
			size   int64
			ct     string
		}{partID: att.PartID, digest: d, size: sz, ct: att.ContentType})
	}

	targetRole := "inbox"
	if parsed.IsSpam {
		targetRole = "junk"
	}
	now := time.Now().UTC()
	candidates := mailmime.CandidateMessageIDs(parsed.InReplyTo, parsed.References)

	for _, acct := range recipients {
		tx, err := b.db.BeginTx(ctx)
		if err != nil {
			return err
		}

		modseq, err := postgres.NextModseq(ctx, tx, acct.ID)
		if err != nil {
			_ = tx.Rollback(ctx)
			return err
		}

		rawBlobID, err := postgres.RegisterBlobTx(ctx, tx, acct.ID, rawDigest, "message/rfc822", rawSize)
		if err != nil {
			_ = tx.Rollback(ctx)
			return err
		}

		bs := cloneBodyPart(parsed.BodyStructure)
		for _, ad := range attDigests {
			aBlobID, err := postgres.RegisterBlobTx(ctx, tx, acct.ID, ad.digest, ad.ct, ad.size)
			if err != nil {
				_ = tx.Rollback(ctx)
				return err
			}
			assignBlobID(&bs, ad.partID, aBlobID)
		}

		mailboxID, err := postgres.GetMailboxByRoleTx(ctx, tx, acct.ID, targetRole)
		if err != nil {
			mailboxID, err = postgres.GetMailboxByRoleTx(ctx, tx, acct.ID, "inbox")
			if err != nil {
				_ = tx.Rollback(ctx)
				return err
			}
		}

		threadID, err := postgres.ResolveOrCreateThreadTx(ctx, tx, acct.ID, modseq, candidates)
		if err != nil {
			_ = tx.Rollback(ctx)
			return err
		}

		emailID, err := postgres.InsertEmailTx(ctx, tx, postgres.InsertEmailParams{
			AccountID:     acct.ID,
			ThreadID:      threadID,
			RawBlobID:     rawBlobID,
			MailboxIDs:    []string{mailboxID},
			Keywords:      []string{},
			MessageID:     parsed.MessageID,
			InReplyTo:     parsed.InReplyTo,
			ReferencesIDs: parsed.References,
			From:          parsed.From,
			Sender:        parsed.Sender,
			ReplyTo:       parsed.ReplyTo,
			To:            parsed.To,
			Cc:            parsed.Cc,
			Bcc:           parsed.Bcc,
			Subject:       parsed.Subject,
			Preview:       parsed.Preview,
			TextBody:      parsed.TextBody,
			BodyStructure: bs,
			HasAttachment: parsed.HasAttachment,
			SizeBytes:     rawSize,
			SentAt:        parsed.SentAt,
			ReceivedAt:    now,
			Modseq:        modseq,
		})
		if err != nil {
			_ = tx.Rollback(ctx)
			return err
		}

		if err := postgres.EnqueueStateChange(ctx, tx, acct.ID, modseq, "Email", "Thread", "Mailbox"); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}

		if evt, ok := buildPushNotifyEvent(targetRole, acct.ID, mailboxID, emailID, parsed.From, parsed.Subject); ok {
			if err := postgres.EnqueueOutbox(ctx, tx, domain.TopicPushNotify, evt); err != nil {
				_ = tx.Rollback(ctx)
				return err
			}
		}

		if err := tx.Commit(ctx); err != nil {
			return err
		}
		if b.metrics != nil {
			b.metrics.InboundTotal.Add(ctx, 1, metric.WithAttributes(attribute.String("result", targetRole)))
		}
	}
	return nil
}

func assignBlobID(part *domain.BodyPart, targetPartID, blobID string) bool {
	if part.PartID == targetPartID {
		part.BlobID = blobID
		return true
	}
	for i := range part.SubParts {
		if assignBlobID(&part.SubParts[i], targetPartID, blobID) {
			return true
		}
	}
	return false
}

func buildPushNotifyEvent(targetRole, accountID, mailboxID, emailID string, from []domain.EmailAddress, subject string) (domain.PushNotifyEvent, bool) {
	if targetRole != "inbox" {
		return domain.PushNotifyEvent{}, false
	}
	sender := ""
	if len(from) > 0 {
		if from[0].Name != nil && strings.TrimSpace(*from[0].Name) != "" {
			sender = strings.TrimSpace(*from[0].Name)
		} else {
			sender = strings.TrimSpace(from[0].Email)
		}
	}
	return domain.PushNotifyEvent{
		AccountID: accountID,
		MailboxID: mailboxID,
		EmailID:   emailID,
		Sender:    sender,
		Subject:   subject,
	}, true
}

func cloneBodyPart(part domain.BodyPart) domain.BodyPart {
	if part.SubParts != nil {
		parts := make([]domain.BodyPart, len(part.SubParts))
		for i, child := range part.SubParts {
			parts[i] = cloneBodyPart(child)
		}
		part.SubParts = parts
	}
	return part
}
