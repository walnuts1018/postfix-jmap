package jmap

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/stephenafamo/bob"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
)

func (s *Server) submissionGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	ids, present := getStringSliceArg(args, "ids")
	if !present {
		ids = nil
	}
	subs, err := s.db.ListSubmissions(ctx, acct.ID, ids)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	list := make([]map[string]any, 0, len(subs))
	for _, sub := range subs {
		list = append(list, map[string]any{
			"id":         sub.ID,
			"identityId": acct.ID,
			"emailId":    sub.EmailID,
			"sendAt":     sub.CreatedAt.UTC().Format(time.RFC3339),
			"undoStatus": string(sub.Status),
			"envelope": map[string]any{
				"mailFrom": map[string]any{"email": sub.EnvelopeFrom},
				"rcptTo":   toEnvelopeRecipients(sub.EnvelopeTo),
			},
		})
	}
	return Invocation{
		Name: "EmailSubmission/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"state":     stateStr(acct.StateSeq),
			"list":      list,
			"notFound":  []string{},
		},
		CallID: callID,
	}
}

func (s *Server) submissionChanges(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	since, err := strconv.ParseInt(getStringArg(args, "sinceState"), 10, 64)
	if err != nil {
		return errorInvocation(callID, "cannotCalculateChanges", "invalid sinceState")
	}
	maxChanges := getIntArg(args, "maxChanges", 500)
	created, updated, hasMore, err := s.db.SubmissionChanges(ctx, acct.ID, since, maxChanges)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	return Invocation{
		Name: "EmailSubmission/changes",
		Args: map[string]any{
			"accountId":      acct.ID,
			"oldState":       stateStr(since),
			"newState":       stateStr(acct.StateSeq),
			"hasMoreChanges": hasMore,
			"created":        nonNil(created),
			"updated":        nonNil(updated),
			"destroyed":      []string{},
		},
		CallID: callID,
	}
}

func (s *Server) submissionSet(ctx context.Context, p domain.Principal, args map[string]any, callID string, createdIDs map[string]string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, true)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	if s.rateLimiter != nil {
		minOK, _ := s.rateLimiter.Allow(ctx, "rl:submit:human:min:"+p.Sub, s.cfg.HumanRatePerMin, time.Minute)
		hourOK, _ := s.rateLimiter.Allow(ctx, "rl:submit:human:hour:"+p.Sub, s.cfg.HumanRatePerHour, time.Hour)
		if !minOK || !hourOK {
			return errorInvocation(callID, "rateLimit", "submission rate limit exceeded")
		}
	}

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	defer func() { _ = tx.Rollback(ctx) }()

	newModseq, err := postgres.NextModseq(ctx, tx, acct.ID)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	created := map[string]any{}
	notCreated := map[string]SetError{}
	onSuccessUpdate := getMapArg(args, "onSuccessUpdateEmail")
	onSuccessDestroy, _ := getStringSliceArg(args, "onSuccessDestroyEmail")
	changed := false

	if createMap := getMapArg(args, "create"); createMap != nil {
		for clientID, raw := range createMap {
			obj, ok := raw.(map[string]any)
			if !ok {
				notCreated[clientID] = SetError{Type: "invalidProperties"}
				continue
			}
			emailID := resolveCreationID(getStringArg(obj, "emailId"), createdIDs)
			if emailID == "" {
				notCreated[clientID] = SetError{Type: "invalidProperties", Description: "emailId is required"}
				continue
			}
			emails, _, err := s.db.GetEmails(ctx, acct.ID, []string{emailID})
			if err != nil || len(emails) == 0 {
				notCreated[clientID] = SetError{Type: "invalidEmail", Description: "email not found"}
				continue
			}
			email := emails[0]

			// Enforce that From matches the account address.
			if len(email.From) != 1 || !strings.EqualFold(email.From[0].Email, acct.Address) {
				notCreated[clientID] = SetError{Type: "forbiddenFrom", Description: "From address must match account address"}
				continue
			}

			envFrom := acct.Address
			envTo := collectRecipients(email)
			if env := getMapArg(obj, "envelope"); env != nil {
				if mf := getMapArg(env, "mailFrom"); mf != nil {
					if addr := getStringArg(mf, "email"); addr != "" && !strings.EqualFold(addr, acct.Address) {
						notCreated[clientID] = SetError{Type: "forbiddenFrom", Description: "envelope mailFrom must match account address"}
						continue
					}
				}
				if rawRcpts, ok := env["rcptTo"].([]any); ok && len(rawRcpts) > 0 {
					envTo = nil
					for _, rr := range rawRcpts {
						if rm, ok := rr.(map[string]any); ok {
							if addr := strings.TrimSpace(getStringArg(rm, "email")); addr != "" {
								envTo = append(envTo, addr)
							}
						}
					}
				}
			}
			if len(envTo) == 0 {
				notCreated[clientID] = SetError{Type: "noRecipients", Description: "at least one recipient is required"}
				continue
			}

			digest, _, _, err := s.db.LookupAccountBlob(ctx, acct.ID, email.RawBlobID)
			if err != nil {
				notCreated[clientID] = SetError{Type: "invalidEmail", Description: "email blob missing"}
				continue
			}

			var sub domain.EmailSubmission
			err = postgres.WithSavepoint(ctx, tx, func(exec bob.Executor) error {
				var insertErr error
				sub, insertErr = postgres.InsertSubmissionTx(ctx, exec, postgres.InsertSubmissionParams{
					AccountID:     &acct.ID,
					EmailID:       &email.ID,
					RawBlobSHA256: digest,
					SubmittedBy:   p.Sub,
					EnvelopeFrom:  envFrom,
					EnvelopeTo:    envTo,
					Modseq:        &newModseq,
				})
				if insertErr != nil {
					return insertErr
				}
				if onSuccessUpdate != nil {
					if rawPatch, exists := onSuccessUpdate["#"+clientID]; exists {
						if patch, ok := rawPatch.(map[string]any); ok {
							if err := applyEmailPatch(ctx, s.db, exec, acct.ID, email.ID, newModseq, patch); err != nil {
								return err
							}
						}
					}
				}
				for _, destroyRef := range onSuccessDestroy {
					if destroyRef == "#"+clientID || destroyRef == clientID {
						if err := postgres.SoftDeleteEmailTx(ctx, exec, acct.ID, email.ID, newModseq); err != nil {
							return err
						}
					}
				}
				return nil
			})
			if err != nil {
				notCreated[clientID] = SetError{Type: "serverFail", Description: err.Error()}
				continue
			}
			createdIDs[clientID] = sub.ID
			created[clientID] = map[string]any{
				"id":         sub.ID,
				"undoStatus": string(sub.Status),
				"sendAt":     sub.CreatedAt.UTC().Format(time.RFC3339),
			}
			changed = true
		}
	}

	finalState := acct.StateSeq
	if changed {
		if err := postgres.EnqueueStateChange(ctx, tx, acct.ID, newModseq, "EmailSubmission", "Email", "Mailbox"); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		if err := tx.Commit(ctx); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		finalState = newModseq
	}

	return Invocation{
		Name: "EmailSubmission/set",
		Args: map[string]any{
			"accountId":  acct.ID,
			"oldState":   stateStr(acct.StateSeq),
			"newState":   stateStr(finalState),
			"created":    created,
			"notCreated": emptyToNil(notCreated),
		},
		CallID: callID,
	}
}

func collectRecipients(e domain.Email) []string {
	seen := map[string]struct{}{}
	var out []string
	add := func(list []domain.EmailAddress) {
		for _, a := range list {
			addr := strings.ToLower(strings.TrimSpace(a.Email))
			if addr == "" {
				continue
			}
			if _, ok := seen[addr]; !ok {
				seen[addr] = struct{}{}
				out = append(out, addr)
			}
		}
	}
	add(e.To)
	add(e.Cc)
	add(e.Bcc)
	return out
}

func toEnvelopeRecipients(addrs []string) []map[string]any {
	out := make([]map[string]any, 0, len(addrs))
	for _, a := range addrs {
		out = append(out, map[string]any{"email": a})
	}
	return out
}
