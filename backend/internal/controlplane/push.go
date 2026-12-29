package controlplane

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
)

const maxPushEndpointLen = 2048

type pushSubscriptionKeys struct {
	P256DH string `json:"p256dh"`
	Auth   string `json:"auth"`
}

type upsertPushSubscriptionRequest struct {
	Endpoint string               `json:"endpoint"`
	Keys     pushSubscriptionKeys `json:"keys"`
}

type deletePushSubscriptionRequest struct {
	Endpoint string `json:"endpoint"`
}

func (s *Server) getVAPIDPublicKey(w http.ResponseWriter, _ *http.Request) {
	if s.vapidPublicKey == "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"enabled":   false,
			"publicKey": "",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":   true,
		"publicKey": s.vapidPublicKey,
	})
}

func (s *Server) upsertPushSubscription(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req upsertPushSubscriptionRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if err := validatePushEndpoint(endpoint); err != "" {
		writeJSONError(w, http.StatusBadRequest, err)
		return
	}
	p256dh := strings.TrimSpace(req.Keys.P256DH)
	authKey := strings.TrimSpace(req.Keys.Auth)
	if p256dh == "" || authKey == "" {
		writeJSONError(w, http.StatusBadRequest, "keys.p256dh and keys.auth are required")
		return
	}
	if err := s.db.UpsertPushSubscription(r.Context(), p.Sub, endpoint, p256dh, authKey, r.UserAgent()); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to save push subscription")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) deletePushSubscription(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req deletePushSubscriptionRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if endpoint == "" {
		writeJSONError(w, http.StatusBadRequest, "endpoint is required")
		return
	}
	if err := s.db.DeletePushSubscription(r.Context(), p.Sub, endpoint); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to delete push subscription")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func validatePushEndpoint(endpoint string) string {
	if endpoint == "" {
		return "endpoint is required"
	}
	if len(endpoint) > maxPushEndpointLen {
		return "endpoint exceeds maximum length"
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return "endpoint must be a valid https URL"
	}
	return ""
}
