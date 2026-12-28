package ingress

import (
	"context"
	"errors"
	"io"
	"strings"
	"time"

	"github.com/emersion/go-sasl"
	"github.com/emersion/go-smtp"
	"github.com/stephenafamo/bob"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
	"github.com/walnuts1018/postfix-jmap/internal/config"
	"github.com/walnuts1018/postfix-jmap/internal/domain"
	mailmime "github.com/walnuts1018/postfix-jmap/internal/mime"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
)

// SubmissionBackend handles internal system SMTP submission (:587) with OAUTHBEARER and PAT auth.
type SubmissionBackend struct {
	cfg         config.Config
	db          *postgres.DB
	s3Store     *s3.Store
	jwtVerifier *auth.JWTVerifier
	patVerifier *auth.PATVerifier
	rateLimiter *auth.RateLimiter
}

// NewSubmissionBackend constructs a SubmissionBackend.
func NewSubmissionBackend(
	cfg config.Config,
	db *postgres.DB,
	s3Store *s3.Store,
	jwtVerifier *auth.JWTVerifier,
	patVerifier *auth.PATVerifier,
	rl *auth.RateLimiter,
) *SubmissionBackend {
	return &SubmissionBackend{
		cfg:         cfg,
		db:          db,
		s3Store:     s3Store,
		jwtVerifier: jwtVerifier,
		patVerifier: patVerifier,
		rateLimiter: rl,
	}
}

// NewSession starts a new SMTP submission session.
func (b *SubmissionBackend) NewSession(_ *smtp.Conn) (smtp.Session, error) {
	return &submissionSession{backend: b}, nil
}

type submissionSession struct {
	backend   *SubmissionBackend
	principal *domain.Principal
	from      string
	fromAcct  *string
	rcpts     []string
}

func (s *submissionSession) AuthMechanisms() []string {
	return []string{sasl.Plain, sasl.OAuthBearer}
}

func (s *submissionSession) Auth(mech string) (sasl.Server, error) {
	switch mech {
	case sasl.Plain:
		return sasl.NewPlainServer(func(_, _, password string) error {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if s.backend.patVerifier == nil {
				return errors.New("PAT authentication not configured")
			}
			p, err := s.backend.patVerifier.Verify(ctx, password)
			if err != nil {
				return err
			}
			if !p.HasRole(domain.RoleMailSystemSender) {
				return errors.New("missing mail_system_sender role")
			}
			s.principal = &p
			return nil
		}), nil
	case sasl.OAuthBearer:
		return sasl.NewOAuthBearerServer(func(opts sasl.OAuthBearerOptions) *sasl.OAuthBearerError {
			if s.backend.jwtVerifier == nil {
				return &sasl.OAuthBearerError{Status: "invalid_token", Scope: "mail"}
			}
			p, err := s.backend.jwtVerifier.Verify(opts.Token)
			if err != nil {
				return &sasl.OAuthBearerError{Status: "invalid_token", Scope: "mail"}
			}
			if !p.HasRole(domain.RoleMailSystemSender) {
				return &sasl.OAuthBearerError{Status: "insufficient_scope", Scope: domain.RoleMailSystemSender}
			}
			s.principal = &p
			return nil
		}), nil
	default:
		return nil, smtp.ErrAuthUnsupported
	}
}

func (s *submissionSession) Mail(from string, _ *smtp.MailOptions) error {
	if s.principal == nil {
		return smtp.ErrAuthRequired
	}
	addr := strings.ToLower(strings.TrimSpace(from))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	allowed := s.principal.CanSendFrom(addr)
	var acctID *string
	grantAllowed, gAcctID, err := s.backend.db.CanSystemSendFrom(ctx, s.principal.Sub, addr)
	if err == nil && grantAllowed {
		allowed = true
		acctID = gAcctID
	} else if allowed {
		if acct, err := s.backend.db.GetActiveAccountByAddress(ctx, addr); err == nil {
			id := acct.ID
			acctID = &id
		}
	}

	if !allowed {
		return &smtp.SMTPError{
			Code:         550,
			EnhancedCode: smtp.EnhancedCode{5, 7, 1},
			Message:      "Sender address not allowed for this principal",
		}
	}

	s.from = addr
	s.fromAcct = acctID
	return nil
}

func (s *submissionSession) Rcpt(to string, _ *smtp.RcptOptions) error {
	if s.principal == nil {
		return smtp.ErrAuthRequired
	}
	addr := strings.ToLower(strings.TrimSpace(to))
	if addr == "" || !strings.Contains(addr, "@") {
		return &smtp.SMTPError{
			Code:         553,
			EnhancedCode: smtp.EnhancedCode{5, 1, 3},
			Message:      "Invalid recipient address",
		}
	}
	s.rcpts = append(s.rcpts, addr)
	return nil
}

func (s *submissionSession) Data(r io.Reader) error {
	if s.principal == nil {
		return smtp.ErrAuthRequired
	}
	if len(s.rcpts) == 0 {
		return errors.New("no recipients")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	if s.backend.rateLimiter != nil {
		minOK, _ := s.backend.rateLimiter.Allow(ctx, "rl:submit:system:min:"+s.principal.Sub, s.backend.cfg.SystemRatePerMin, time.Minute)
		hourOK, _ := s.backend.rateLimiter.Allow(ctx, "rl:submit:system:hour:"+s.principal.Sub, s.backend.cfg.SystemRatePerHour, time.Hour)
		if !minOK || !hourOK {
			return &smtp.SMTPError{
				Code:         452,
				EnhancedCode: smtp.EnhancedCode{4, 7, 0},
				Message:      "System submission rate limit exceeded",
			}
		}
	}

	raw, err := io.ReadAll(r)
	if err != nil {
		return err
	}
	parsed, err := mailmime.Parse(raw)
	if err != nil || len(parsed.From) != 1 || !strings.EqualFold(parsed.From[0].Email, s.from) {
		return &smtp.SMTPError{
			Code:         550,
			EnhancedCode: smtp.EnhancedCode{5, 7, 1},
			Message:      "From header must match MAIL FROM",
		}
	}

	digest, size, err := s.backend.s3Store.PutProtected(ctx, s.backend.db, raw, "message/rfc822")
	if err != nil {
		return err
	}
	if err := s.backend.db.RegisterBlobMeta(ctx, digest, "message/rfc822", size); err != nil {
		return err
	}

	tx, err := s.backend.db.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var modseq *int64
	var emailID *string

	// If a mailbox account exists for the sender address, save a copy to its Sent folder.
	if s.fromAcct != nil {
		_ = postgres.WithSavepoint(ctx, tx, func(exec bob.Executor) error {
			seq, err := postgres.NextModseq(ctx, exec, *s.fromAcct)
			if err != nil {
				return err
			}
			rawBlobID, err := postgres.RegisterBlobTx(ctx, exec, *s.fromAcct, digest, "message/rfc822", size)
			if err != nil {
				return err
			}
			sentMB, err := postgres.GetMailboxByRoleTx(ctx, exec, *s.fromAcct, "sent")
			if err != nil {
				return err
			}
			threadID, err := postgres.ResolveOrCreateThreadTx(ctx, exec, *s.fromAcct, seq, mailmime.CandidateMessageIDs(parsed.InReplyTo, parsed.References))
			if err != nil {
				return err
			}
			eid, err := postgres.InsertEmailTx(ctx, exec, postgres.InsertEmailParams{
				AccountID:     *s.fromAcct,
				ThreadID:      threadID,
				RawBlobID:     rawBlobID,
				MailboxIDs:    []string{sentMB},
				Keywords:      []string{"$seen"},
				MessageID:     parsed.MessageID,
				InReplyTo:     parsed.InReplyTo,
				ReferencesIDs: parsed.References,
				From:          parsed.From,
				To:            parsed.To,
				Cc:            parsed.Cc,
				Bcc:           parsed.Bcc,
				Subject:       parsed.Subject,
				Preview:       parsed.Preview,
				TextBody:      parsed.TextBody,
				BodyStructure: parsed.BodyStructure,
				HasAttachment: parsed.HasAttachment,
				SizeBytes:     size,
				SentAt:        parsed.SentAt,
				ReceivedAt:    time.Now().UTC(),
				Modseq:        seq,
			})
			if err != nil {
				return err
			}
			if err := postgres.EnqueueStateChange(ctx, exec, *s.fromAcct, seq, "Email", "Thread", "Mailbox"); err != nil {
				return err
			}
			modseq = &seq
			emailID = &eid
			return nil
		})
	}

	_, err = postgres.InsertSubmissionTx(ctx, tx, postgres.InsertSubmissionParams{
		AccountID:     s.fromAcct,
		EmailID:       emailID,
		RawBlobSHA256: digest,
		SubmittedBy:   s.principal.Sub,
		EnvelopeFrom:  s.from,
		EnvelopeTo:    s.rcpts,
		Modseq:        modseq,
	})
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *submissionSession) Reset() {
	s.from = ""
	s.fromAcct = nil
	s.rcpts = nil
}

func (s *submissionSession) Logout() error {
	return nil
}
