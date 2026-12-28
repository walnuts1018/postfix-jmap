package auth

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

type contextKey struct{}

// WithPrincipal stores the authenticated Principal in context.
func WithPrincipal(ctx context.Context, p domain.Principal) context.Context {
	return context.WithValue(ctx, contextKey{}, p)
}

// PrincipalFromContext retrieves the authenticated Principal from context.
func PrincipalFromContext(ctx context.Context) (domain.Principal, bool) {
	p, ok := ctx.Value(contextKey{}).(domain.Principal)
	return p, ok
}

// Middleware authenticates Bearer JWTs and enforces the required ZITADEL project role.
type Middleware struct {
	verifier         *JWTVerifier
	resourceMetadata string
	requiredRole     string
}

// NewMiddleware creates an HTTP authentication middleware that emits RFC 9728 challenges.
func NewMiddleware(verifier *JWTVerifier, publicBaseURL, requiredRole string) *Middleware {
	return &Middleware{
		verifier:         verifier,
		resourceMetadata: strings.TrimRight(publicBaseURL, "/") + "/.well-known/oauth-protected-resource",
		requiredRole:     requiredRole,
	}
}

// RequireAuth validates the Bearer token and ensures the Principal has the required role.
func (m *Middleware) RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := extractBearerToken(r.Header.Get("Authorization"))
		if token == "" {
			m.writeUnauthorized(w)
			return
		}
		p, err := m.verifier.Verify(token)
		if err != nil {
			slog.Warn("jwt verification failed", "err", err)
			m.writeUnauthorized(w)
			return
		}
		if m.requiredRole != "" && !p.HasRole(m.requiredRole) {
			http.Error(w, "forbidden: missing required role", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r.WithContext(WithPrincipal(r.Context(), p)))
	})
}

func (m *Middleware) writeUnauthorized(w http.ResponseWriter) {
	challenge := fmt.Sprintf(
		`Bearer realm="walnuts-mail", resource_metadata="%s", scope="openid profile urn:zitadel:iam:org:project:roles"`,
		m.resourceMetadata,
	)
	w.Header().Set("WWW-Authenticate", challenge)
	http.Error(w, "unauthorized", http.StatusUnauthorized)
}

func extractBearerToken(header string) string {
	const prefix = "Bearer "
	if len(header) <= len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return ""
	}
	return strings.TrimSpace(header[len(prefix):])
}
