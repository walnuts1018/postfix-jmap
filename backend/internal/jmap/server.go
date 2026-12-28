package jmap

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
	"github.com/walnuts1018/postfix-jmap/internal/config"
	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
	"github.com/walnuts1018/postfix-jmap/internal/telemetry"
)

// Server implements RFC 8620 / 8621 / 8887 / 9670 / 9728 endpoints.
type Server struct {
	cfg         config.Config
	db          *postgres.DB
	s3Store     *s3.Store
	rateLimiter *auth.RateLimiter
	hub         *Hub
	metrics     *telemetry.Metrics
}

// NewServer creates a JMAP server instance.
func NewServer(cfg config.Config, db *postgres.DB, s3Store *s3.Store, rl *auth.RateLimiter, hub *Hub, metrics *telemetry.Metrics) *Server {
	return &Server{
		cfg:         cfg,
		db:          db,
		s3Store:     s3Store,
		rateLimiter: rl,
		hub:         hub,
		metrics:     metrics,
	}
}

// MountPublic registers unauthenticated discovery endpoints.
func (s *Server) MountPublic(r chi.Router) {
	r.Get("/.well-known/oauth-protected-resource", s.handleOAuthProtectedResource)
	r.Get("/.well-known/jmap", func(w http.ResponseWriter, req *http.Request) {
		http.Redirect(w, req, "/jmap/session", http.StatusMovedPermanently)
	})
}

// MountAuthenticated registers JWT-protected JMAP endpoints.
func (s *Server) MountAuthenticated(r chi.Router) {
	r.Get("/jmap/session", s.handleSession)
	r.Post("/jmap/api", s.handleAPI)
	r.Get("/jmap/ws", s.handleWebSocket)
	r.Post("/jmap/upload/{accountId}", s.handleUpload)
	r.Get("/jmap/download/{accountId}/{blobId}/{name}", s.handleDownload)
	r.Get("/jmap/eventsource", s.handleEventSource)
}

func (s *Server) handleOAuthProtectedResource(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"resource":              s.cfg.PublicJMAPBaseURL,
		"authorization_servers": []string{s.cfg.ZitadelIssuer},
		"scopes_supported": []string{
			"openid",
			"profile",
			"offline_access",
			"urn:zitadel:iam:org:project:roles",
		},
		"bearer_methods_supported": []string{"header"},
		"resource_name":            "walnuts.dev Mail (JMAP)",
	})
}

func (s *Server) handleSession(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accounts, err := s.db.ListAccountsForPrincipal(r.Context(), p.Sub)
	if err != nil {
		http.Error(w, "failed to load accounts", http.StatusInternalServerError)
		return
	}

	acctMap := make(map[string]any, len(accounts))
	primaryAccounts := map[string]string{}
	hasher := sha256.New()
	for _, a := range accounts {
		isPersonal := a.Role == domain.GrantOwner
		isReadOnly := !a.Role.CanWrite()
		acctMap[a.ID] = map[string]any{
			"name":       a.Address,
			"isPersonal": isPersonal,
			"isReadOnly": isReadOnly,
			"accountCapabilities": map[string]any{
				CapMail: map[string]any{
					"maxMailboxesPerEmail":       nil,
					"maxMailboxDepth":            10,
					"maxSizeMailboxName":         255,
					"maxSizeAttachmentsPerEmail": s.cfg.MaxMessageSizeBytes,
					"emailQuerySortOptions":      []string{"receivedAt", "sentAt", "size", "from", "to", "subject"},
					"mayCreateTopLevelMailbox":   !isReadOnly,
				},
				CapSubmission: map[string]any{
					"maxDelayedSend":       0,
					"submissionExtensions": map[string]any{},
				},
			},
		}
		if _, exists := primaryAccounts[CapMail]; !exists && isPersonal {
			primaryAccounts[CapMail] = a.ID
			primaryAccounts[CapSubmission] = a.ID
		}
		_, _ = fmt.Fprintf(hasher, "%s:%s:%s;", a.ID, a.Role, a.DisplayName)
	}

	base := s.cfg.PublicJMAPBaseURL
	session := map[string]any{
		"capabilities": map[string]any{
			CapCore: map[string]any{
				"maxSizeUpload":         s.cfg.MaxMessageSizeBytes,
				"maxConcurrentUpload":   4,
				"maxSizeRequest":        10485760,
				"maxConcurrentRequests": 8,
				"maxCallsInRequest":     32,
				"maxObjectsInGet":       500,
				"maxObjectsInSet":       500,
				"collationAlgorithms":   []string{"i;ascii-casemap", "i;unicode-casemap"},
			},
			CapMail:       map[string]any{},
			CapSubmission: map[string]any{},
			CapWebSocket: map[string]any{
				"url":          s.cfg.PublicJMAPWSURL,
				"supportsPush": true,
			},
		},
		"accounts":        acctMap,
		"primaryAccounts": primaryAccounts,
		"username":        p.Sub,
		"apiUrl":          base + "/jmap/api",
		"downloadUrl":     base + "/jmap/download/{accountId}/{blobId}/{name}?type={type}",
		"uploadUrl":       base + "/jmap/upload/{accountId}",
		"eventSourceUrl":  base + "/jmap/eventsource?types={types}&closeafter={closeafter}&ping={ping}",
		"state":           hex.EncodeToString(hasher.Sum(nil))[:16],
	}
	writeJSON(w, http.StatusOK, session)
}

func (s *Server) handleAPI(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req Request
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 10<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"type":   "urn:ietf:params:jmap:error:notJSON",
			"status": http.StatusBadRequest,
			"detail": err.Error(),
		})
		return
	}
	resp := s.executeRequest(r.Context(), p, req)
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) executeRequest(ctx context.Context, p domain.Principal, req Request) Response {
	createdIDs := make(map[string]string, len(req.CreatedIDs))
	maps.Copy(createdIDs, req.CreatedIDs)

	tracer := otel.Tracer("walnuts-mail/jmap")
	responses := make([]Invocation, 0, len(req.MethodCalls))
	for _, call := range req.MethodCalls {
		spanCtx, span := tracer.Start(ctx, "jmap."+call.Name, trace.WithAttributes(
			attribute.String("jmap.method", call.Name),
			attribute.String("jmap.call_id", call.CallID),
			attribute.String("enduser.id", p.Sub),
		))
		resolvedArgs, err := resolveResultReferences(call.Args, responses)
		if err != nil {
			span.RecordError(err)
			span.SetStatus(codes.Error, err.Error())
			slog.ErrorContext(spanCtx, "jmap invalid result reference",
				"method", call.Name,
				"callId", call.CallID,
				"sub", p.Sub,
				"err", err,
			)
			span.End()
			responses = append(responses, errorInvocation(call.CallID, "invalidResultReference", err.Error()))
			continue
		}

		start := time.Now()
		inv := s.dispatchMethod(spanCtx, p, call.Name, resolvedArgs, call.CallID, createdIDs)
		duration := time.Since(start).Seconds()
		status := "ok"
		if inv.Name == "error" {
			errType := getStringArg(inv.Args, "type")
			desc := getStringArg(inv.Args, "description")
			status = "error"
			span.SetStatus(codes.Error, errType+": "+desc)
			span.SetAttributes(attribute.String("jmap.error.type", errType))
			slog.ErrorContext(spanCtx, "jmap method failed",
				"method", call.Name,
				"callId", call.CallID,
				"sub", p.Sub,
				"errorType", errType,
				"description", desc,
			)
		} else {
			for _, field := range []string{"notCreated", "notUpdated", "notDestroyed"} {
				if m, ok := inv.Args[field].(map[string]SetError); ok && len(m) > 0 {
					status = "partial_error"
					span.SetStatus(codes.Error, field)
					for id, se := range m {
						slog.ErrorContext(spanCtx, "jmap set operation failed",
							"method", call.Name,
							"callId", call.CallID,
							"sub", p.Sub,
							"field", field,
							"id", id,
							"errorType", se.Type,
							"description", se.Description,
						)
					}
				}
			}
		}
		if s.metrics != nil {
			s.metrics.JMAPMethodDuration.Record(spanCtx, duration, metric.WithAttributes(
				attribute.String("method", call.Name),
				attribute.String("status", status),
			))
		}
		span.End()
		responses = append(responses, inv)
	}

	return Response{
		MethodResponses: responses,
		CreatedIDs:      createdIDs,
		SessionState:    s.sessionStateFor(ctx, p.Sub),
	}
}

func (s *Server) dispatchMethod(ctx context.Context, p domain.Principal, name string, args map[string]any, callID string, createdIDs map[string]string) Invocation {
	switch name {
	case "Mailbox/get":
		return s.mailboxGet(ctx, p, args, callID)
	case "Mailbox/changes":
		return s.mailboxChanges(ctx, p, args, callID)
	case "Mailbox/set":
		return s.mailboxSet(ctx, p, args, callID, createdIDs)
	case "Mailbox/query":
		return s.mailboxQuery(ctx, p, args, callID)
	case "Thread/get":
		return s.threadGet(ctx, p, args, callID)
	case "Thread/changes":
		return s.threadChanges(ctx, p, args, callID)
	case "Email/get":
		return s.emailGet(ctx, p, args, callID)
	case "Email/changes":
		return s.emailChanges(ctx, p, args, callID)
	case "Email/query":
		return s.emailQuery(ctx, p, args, callID)
	case "Email/queryChanges":
		return errorInvocation(callID, "cannotCalculateChanges", "Email/queryChanges is not supported; re-run Email/query")
	case "Email/set":
		return s.emailSet(ctx, p, args, callID, createdIDs)
	case "SearchSnippet/get":
		return s.searchSnippetGet(ctx, p, args, callID)
	case "Identity/get":
		return s.identityGet(ctx, p, args, callID)
	case "Identity/set":
		return s.identitySet(ctx, p, args, callID)
	case "EmailSubmission/get":
		return s.submissionGet(ctx, p, args, callID)
	case "EmailSubmission/changes":
		return s.submissionChanges(ctx, p, args, callID)
	case "EmailSubmission/set":
		return s.submissionSet(ctx, p, args, callID, createdIDs)
	case "Blob/copy":
		return s.blobCopy(ctx, p, args, callID)
	default:
		return errorInvocation(callID, "unknownMethod", "unknown method: "+name)
	}
}

func (s *Server) authorizeAccount(ctx context.Context, p domain.Principal, accountID string, requireWrite bool) (domain.Account, *Invocation) {
	if accountID == "" {
		inv := errorInvocation("", "accountNotFound", "accountId is required")
		return domain.Account{}, &inv
	}
	acct, err := s.db.GetAccountForPrincipal(ctx, accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			inv := errorInvocation("", "accountNotFound", "account not found")
			return domain.Account{}, &inv
		}
		inv := errorInvocation("", "serverFail", err.Error())
		return domain.Account{}, &inv
	}
	if !acct.Role.CanRead() {
		inv := errorInvocation("", "accountNotFound", "account not readable")
		return domain.Account{}, &inv
	}
	if requireWrite && !acct.Role.CanWrite() {
		inv := errorInvocation("", "accountReadOnly", "account is read-only")
		return domain.Account{}, &inv
	}
	return acct, nil
}

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	acct, errInv := s.authorizeAccount(r.Context(), p, accountID, true)
	if errInv != nil {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	data, err := io.ReadAll(io.LimitReader(r.Body, s.cfg.MaxMessageSizeBytes+1))
	if err != nil {
		http.Error(w, "failed to read upload", http.StatusBadRequest)
		return
	}
	if int64(len(data)) > s.cfg.MaxMessageSizeBytes {
		http.Error(w, "upload too large", http.StatusRequestEntityTooLarge)
		return
	}
	ct := r.Header.Get("Content-Type")
	if ct == "" {
		ct = "application/octet-stream"
	}

	digest, size, err := s.s3Store.PutProtected(r.Context(), s.db, data, ct)
	if err != nil {
		http.Error(w, "failed to store blob", http.StatusInternalServerError)
		return
	}
	blobID, err := s.db.RegisterAccountBlob(r.Context(), acct.ID, digest, ct, size)
	if err != nil {
		http.Error(w, "failed to register blob", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"accountId": acct.ID,
		"blobId":    blobID,
		"type":      ct,
		"size":      size,
	})
}

func (s *Server) handleDownload(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	blobID := chi.URLParam(r, "blobId")
	name := chi.URLParam(r, "name")
	if _, errInv := s.authorizeAccount(r.Context(), p, accountID, false); errInv != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}

	digest, ct, size, err := s.db.LookupAccountBlob(r.Context(), accountID, blobID)
	if err != nil {
		http.Error(w, "blob not found", http.StatusNotFound)
		return
	}
	rc, _, _, err := s.s3Store.Get(r.Context(), digest)
	if err != nil {
		http.Error(w, "failed to load blob", http.StatusInternalServerError)
		return
	}
	defer func() { _ = rc.Close() }()

	if qType := r.URL.Query().Get("type"); qType != "" {
		if parsed, _, err := mime.ParseMediaType(qType); err == nil {
			ct = parsed
		}
	}
	if parsed, _, err := mime.ParseMediaType(ct); err != nil || isActiveDownloadType(parsed) {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.Header().Set("Content-Security-Policy", "default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": name})
	if disposition == "" {
		disposition = "attachment"
	}
	w.Header().Set("Content-Disposition", disposition)
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, rc)
}

func isActiveDownloadType(mediaType string) bool {
	switch strings.ToLower(mediaType) {
	case "text/html", "application/xhtml+xml", "image/svg+xml", "text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript":
		return true
	default:
		return false
	}
}

func (s *Server) sessionStateFor(ctx context.Context, sub string) string {
	accounts, err := s.db.ListAccountsForPrincipal(ctx, sub)
	if err != nil {
		return "0"
	}
	hasher := sha256.New()
	for _, a := range accounts {
		_, _ = fmt.Fprintf(hasher, "%s:%s:%s;", a.ID, a.Role, a.DisplayName)
	}
	return hex.EncodeToString(hasher.Sum(nil))[:16]
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func stateStr(seq int64) string {
	return strconv.FormatInt(seq, 10)
}
