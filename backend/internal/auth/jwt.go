package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

const (
	genericRolesClaim = "urn:zitadel:iam:org:project:roles"
)

// JWTVerifier validates ZITADEL-issued JWT access tokens via JWKS.
type JWTVerifier struct {
	jwks      keyfunc.Keyfunc
	issuer    string
	projectID string
}

// NewJWTVerifier creates a verifier backed by an auto-refreshing JWKS client.
func NewJWTVerifier(ctx context.Context, jwksURL, issuer, projectID string) (*JWTVerifier, error) {
	if jwksURL == "" {
		return nil, errors.New("jwks URL is required")
	}
	if projectID == "" {
		return nil, errors.New("project ID is required")
	}
	if issuer == "" {
		return nil, errors.New("issuer is required")
	}
	k, err := keyfunc.NewDefaultCtx(ctx, []string{jwksURL})
	if err != nil {
		return nil, fmt.Errorf("create jwks keyfunc: %w", err)
	}
	return &JWTVerifier{
		jwks:      k,
		issuer:    strings.TrimRight(issuer, "/"),
		projectID: projectID,
	}, nil
}

// Verify parses and validates a Bearer JWT and converts it to a normalized Principal.
func (v *JWTVerifier) Verify(tokenStr string) (domain.Principal, error) {
	if strings.TrimSpace(tokenStr) == "" {
		return domain.Principal{}, errors.New("empty bearer token")
	}

	claims := jwt.MapClaims{}
	opts := []jwt.ParserOption{
		jwt.WithIssuer(v.issuer),
		jwt.WithAudience(v.projectID),
		jwt.WithExpirationRequired(),
		jwt.WithValidMethods([]string{"RS256", "RS384", "RS512", "ES256", "ES384", "EdDSA"}),
	}
	token, err := jwt.ParseWithClaims(tokenStr, claims, v.jwks.Keyfunc, opts...)
	if err != nil || !token.Valid {
		return domain.Principal{}, fmt.Errorf("invalid jwt: %w", err)
	}

	sub, err := claims.GetSubject()
	if err != nil || strings.TrimSpace(sub) == "" {
		return domain.Principal{}, errors.New("jwt missing sub claim")
	}

	roles := extractRoles(claims, v.projectID)
	if len(roles) == 0 {
		return domain.Principal{}, errors.New("jwt missing project roles")
	}
	kind := domain.PrincipalHuman
	if _, isSys := roles[domain.RoleMailSystemSender]; isSys {
		if _, isHuman := roles[domain.RoleMailUser]; !isHuman {
			kind = domain.PrincipalSystem
		}
	}

	allowedFrom := extractAllowedFrom(claims)

	return domain.Principal{
		Sub:         sub,
		Kind:        kind,
		Roles:       roles,
		AllowedFrom: allowedFrom,
	}, nil
}

func extractRoles(claims jwt.MapClaims, projectID string) map[string]struct{} {
	roles := make(map[string]struct{})
	claimKeys := []string{"urn:zitadel:iam:org:project:" + projectID + ":roles"}
	for _, key := range claimKeys {
		raw, ok := claims[key]
		if !ok {
			continue
		}
		m, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		for roleKey := range m {
			if roleKey != "" {
				roles[roleKey] = struct{}{}
			}
		}
	}
	return roles
}

func extractAllowedFrom(claims jwt.MapClaims) map[string]struct{} {
	out := make(map[string]struct{})
	raw, ok := claims["mail_allowed_from"]
	if !ok {
		return out
	}
	s, ok := raw.(string)
	if !ok {
		return out
	}
	for part := range strings.SplitSeq(s, ",") {
		addr := strings.ToLower(strings.TrimSpace(part))
		if addr != "" {
			out[addr] = struct{}{}
		}
	}
	return out
}
