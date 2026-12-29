package controlplane

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
)

var (
	localPartMultiRe  = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9]$`)
	localPartSingleRe = regexp.MustCompile(`^[a-z0-9]$`)
)

// Server handles /api/v1/accounts, /grants, and /push control-plane endpoints.
type Server struct {
	db                *postgres.DB
	rateLimiter       *auth.RateLimiter
	mailDomain        string
	reserved          map[string]struct{}
	createAcctPerHour int
	vapidPublicKey    string
}

// SetVAPIDPublicKey configures the VAPID public key exposed to Web Push clients.
func (s *Server) SetVAPIDPublicKey(key string) {
	s.vapidPublicKey = strings.TrimSpace(key)
}

// NewServer constructs a control plane HTTP handler.
func NewServer(db *postgres.DB, rl *auth.RateLimiter, mailDomain string, reserved map[string]struct{}, createAcctPerHour int) *Server {
	return &Server{
		db:                db,
		rateLimiter:       rl,
		mailDomain:        strings.ToLower(mailDomain),
		reserved:          reserved,
		createAcctPerHour: createAcctPerHour,
	}
}

// Mount registers control-plane routes onto r (expected behind RequireAuth middleware).
func (s *Server) Mount(r chi.Router) {
	r.Get("/accounts", s.listAccounts)
	r.Post("/accounts", s.createAccount)
	r.Patch("/accounts/{accountId}", s.updateAccount)
	r.Delete("/accounts/{accountId}", s.deleteAccount)
	r.Get("/accounts/{accountId}/grants", s.listGrants)
	r.Put("/accounts/{accountId}/grants/{zitadelSub}", s.upsertGrant)
	r.Delete("/accounts/{accountId}/grants/{zitadelSub}", s.deleteGrant)
	r.Get("/push/vapid-public-key", s.getVAPIDPublicKey)
	r.Post("/push/subscriptions", s.upsertPushSubscription)
	r.Delete("/push/subscriptions", s.deletePushSubscription)
}

// ValidateLocalPart normalizes and checks localPart against syntax rules and reserved words.
func ValidateLocalPart(localPart string, reserved map[string]struct{}) (string, bool, error) {
	norm := strings.ToLower(strings.TrimSpace(localPart))
	if norm == "" {
		return "", false, errors.New("localPart is required")
	}
	if strings.Contains(norm, "..") {
		return "", false, errors.New("localPart must not contain consecutive dots")
	}
	if len(norm) == 1 {
		if !localPartSingleRe.MatchString(norm) {
			return "", false, errors.New("invalid localPart characters")
		}
	} else if !localPartMultiRe.MatchString(norm) {
		return "", false, errors.New("invalid localPart format")
	}
	if _, isReserved := reserved[norm]; isReserved {
		return norm, true, fmt.Errorf("localPart %q is reserved", norm)
	}
	return norm, false, nil
}

func (s *Server) listAccounts(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accounts, err := s.db.ListAccountsForPrincipal(r.Context(), p.Sub)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to list accounts")
		return
	}
	if accounts == nil {
		accounts = []domain.Account{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": accounts})
}

type createAccountRequest struct {
	LocalPart   string `json:"localPart"`
	DisplayName string `json:"displayName"`
}

func (s *Server) createAccount(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var req createAccountRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	localPart, isReserved, err := ValidateLocalPart(req.LocalPart, s.reserved)
	if err != nil {
		if isReserved && !p.HasRole(domain.RoleMailAdmin) {
			writeJSONError(w, http.StatusForbidden, err.Error())
			return
		}
		if !isReserved {
			writeJSONError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	if s.rateLimiter != nil && s.createAcctPerHour > 0 {
		allowed, _ := s.rateLimiter.Allow(r.Context(), "rl:create_account:"+p.Sub, s.createAcctPerHour, time.Hour)
		if !allowed {
			writeJSONError(w, http.StatusTooManyRequests, "account creation rate limit exceeded")
			return
		}
	}

	address := localPart + "@" + s.mailDomain
	displayName := strings.TrimSpace(req.DisplayName)
	acct, err := s.db.CreateAccount(r.Context(), address, displayName, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrConflict) {
			writeJSONError(w, http.StatusConflict, "address already exists or is permanently reserved")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to create account")
		return
	}
	writeJSON(w, http.StatusCreated, acct)
}

type updateAccountRequest struct {
	DisplayName string `json:"displayName"`
}

func (s *Server) updateAccount(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	acct, err := s.db.GetAccountForPrincipal(r.Context(), accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "account not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	if !acct.Role.CanManage() {
		writeJSONError(w, http.StatusForbidden, "owner role required")
		return
	}

	var req updateAccountRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	updated, err := s.db.UpdateAccountDisplayName(r.Context(), accountID, strings.TrimSpace(req.DisplayName))
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to update account")
		return
	}
	updated.Role = acct.Role
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) deleteAccount(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	acct, err := s.db.GetAccountForPrincipal(r.Context(), accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "account not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	if !acct.Role.CanManage() {
		writeJSONError(w, http.StatusForbidden, "owner role required")
		return
	}
	if err := s.db.SoftDeleteAccount(r.Context(), accountID); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to delete account")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) listGrants(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	acct, err := s.db.GetAccountForPrincipal(r.Context(), accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "account not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	if !acct.Role.CanManage() {
		writeJSONError(w, http.StatusForbidden, "owner role required")
		return
	}
	grants, err := s.db.ListGrants(r.Context(), accountID)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to list grants")
		return
	}
	if grants == nil {
		grants = []domain.AccountGrant{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"grants": grants})
}

type upsertGrantRequest struct {
	Role string `json:"role"`
}

func (s *Server) upsertGrant(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	targetSub := chi.URLParam(r, "zitadelSub")
	if targetSub == p.Sub {
		writeJSONError(w, http.StatusBadRequest, "cannot change own owner grant")
		return
	}
	acct, err := s.db.GetAccountForPrincipal(r.Context(), accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "account not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	if !acct.Role.CanManage() {
		writeJSONError(w, http.StatusForbidden, "owner role required")
		return
	}

	var req upsertGrantRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	role := domain.GrantRole(req.Role)
	switch role {
	case domain.GrantDelegate, domain.GrantReadOnly:
	case domain.GrantOwner, domain.GrantSenderOnly:
		writeJSONError(w, http.StatusBadRequest, "only delegate or read_only grants may be assigned via API")
		return
	default:
		writeJSONError(w, http.StatusBadRequest, "invalid role")
		return
	}
	if err := s.db.UpsertGrant(r.Context(), accountID, targetSub, role); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to save grant")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"accountId":  accountID,
		"zitadelSub": targetSub,
		"role":       role,
	})
}

func (s *Server) deleteGrant(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := chi.URLParam(r, "accountId")
	targetSub := chi.URLParam(r, "zitadelSub")
	if targetSub == p.Sub {
		writeJSONError(w, http.StatusBadRequest, "cannot revoke own owner grant")
		return
	}
	acct, err := s.db.GetAccountForPrincipal(r.Context(), accountID, p.Sub)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "account not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to load account")
		return
	}
	if !acct.Role.CanManage() {
		writeJSONError(w, http.StatusForbidden, "owner role required")
		return
	}
	if err := s.db.DeleteGrant(r.Context(), accountID, targetSub); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "grant not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "failed to delete grant")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
