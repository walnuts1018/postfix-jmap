package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/valkey-io/valkey-go"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

// PATVerifier validates ZITADEL Machine User PATs via Introspection and caches results in Valkey.
type PATVerifier struct {
	introspectURL string
	clientID      string
	clientSecret  string
	adminAPIURL   string
	adminToken    string
	projectID     string
	cacheTTL      time.Duration
	valkey        valkey.Client
	httpClient    *http.Client
}

// NewPATVerifier constructs a PATVerifier. valkeyClient may be nil (disables L2 cache).
func NewPATVerifier(
	introspectURL, clientID, clientSecret, adminAPIURL, adminToken, projectID string,
	cacheTTL time.Duration,
	valkeyClient valkey.Client,
) *PATVerifier {
	if cacheTTL <= 0 {
		cacheTTL = 60 * time.Second
	}
	return &PATVerifier{
		introspectURL: introspectURL,
		clientID:      clientID,
		clientSecret:  clientSecret,
		adminAPIURL:   strings.TrimRight(adminAPIURL, "/"),
		adminToken:    adminToken,
		projectID:     projectID,
		cacheTTL:      cacheTTL,
		valkey:        valkeyClient,
		httpClient:    &http.Client{Timeout: 5 * time.Second},
	}
}

type cachedPrincipal struct {
	Sub         string   `json:"sub"`
	Kind        string   `json:"kind"`
	Roles       []string `json:"roles"`
	AllowedFrom []string `json:"allowedFrom"`
}

func (c cachedPrincipal) toDomain() domain.Principal {
	roles := make(map[string]struct{}, len(c.Roles))
	for _, r := range c.Roles {
		roles[r] = struct{}{}
	}
	allowed := make(map[string]struct{}, len(c.AllowedFrom))
	for _, a := range c.AllowedFrom {
		allowed[a] = struct{}{}
	}
	return domain.Principal{
		Sub:         c.Sub,
		Kind:        domain.PrincipalKind(c.Kind),
		Roles:       roles,
		AllowedFrom: allowed,
	}
}

func fromDomainPrincipal(p domain.Principal) cachedPrincipal {
	roles := make([]string, 0, len(p.Roles))
	for r := range p.Roles {
		roles = append(roles, r)
	}
	allowed := make([]string, 0, len(p.AllowedFrom))
	for a := range p.AllowedFrom {
		allowed = append(allowed, a)
	}
	return cachedPrincipal{
		Sub:         p.Sub,
		Kind:        string(p.Kind),
		Roles:       roles,
		AllowedFrom: allowed,
	}
}

// Verify checks a ZITADEL Personal Access Token and returns the owning Principal.
func (v *PATVerifier) Verify(ctx context.Context, pat string) (domain.Principal, error) {
	pat = strings.TrimSpace(pat)
	if pat == "" {
		return domain.Principal{}, errors.New("empty PAT")
	}

	sum := sha256.Sum256([]byte(pat))
	cacheKey := "pat:v1:" + hex.EncodeToString(sum[:])

	if v.valkey != nil {
		if raw, err := v.valkey.Do(ctx, v.valkey.B().Get().Key(cacheKey).Build()).ToString(); err == nil && raw != "" {
			var cp cachedPrincipal
			if err := json.Unmarshal([]byte(raw), &cp); err == nil && cp.Sub != "" {
				return cp.toDomain(), nil
			}
		}
	}

	intro, err := v.introspect(ctx, pat)
	if err != nil {
		return domain.Principal{}, err
	}
	if !intro.Active || strings.TrimSpace(intro.Sub) == "" {
		return domain.Principal{}, errors.New("PAT is inactive")
	}

	roles := make(map[string]struct{})
	for _, r := range intro.roles(v.projectID) {
		roles[r] = struct{}{}
	}
	allowedFrom := intro.allowedFrom()

	// If ZITADEL introspection did not include roles or mail_allowed_from, query Management API.
	if v.adminAPIURL != "" && v.adminToken != "" {
		if len(roles) == 0 {
			fetchedRoles, err := v.fetchUserRoles(ctx, intro.Sub)
			if err == nil {
				for _, r := range fetchedRoles {
					roles[r] = struct{}{}
				}
			}
		}
		if len(allowedFrom) == 0 {
			fetchedFrom, err := v.fetchAllowedFrom(ctx, intro.Sub)
			if err == nil {
				for _, a := range fetchedFrom {
					allowedFrom[a] = struct{}{}
				}
			}
		}
	}

	p := domain.Principal{
		Sub:         intro.Sub,
		Kind:        domain.PrincipalSystem,
		Roles:       roles,
		AllowedFrom: allowedFrom,
	}

	if v.valkey != nil {
		if b, err := json.Marshal(fromDomainPrincipal(p)); err == nil {
			_ = v.valkey.Do(ctx, v.valkey.B().Set().Key(cacheKey).Value(string(b)).Ex(v.cacheTTL).Build()).Error()
		}
	}

	return p, nil
}

type introspectResponse struct {
	Active bool           `json:"active"`
	Sub    string         `json:"sub"`
	Raw    map[string]any `json:"-"`
}

func (r introspectResponse) roles(projectID string) []string {
	var out []string
	keys := []string{genericRolesClaim}
	if projectID != "" {
		keys = append([]string{"urn:zitadel:iam:org:project:" + projectID + ":roles"}, keys...)
	}
	for _, k := range keys {
		m, ok := r.Raw[k].(map[string]any)
		if !ok {
			continue
		}
		for roleKey := range m {
			out = append(out, roleKey)
		}
	}
	return out
}

func (r introspectResponse) allowedFrom() map[string]struct{} {
	out := make(map[string]struct{})
	s, ok := r.Raw["mail_allowed_from"].(string)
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

func (v *PATVerifier) introspect(ctx context.Context, token string) (introspectResponse, error) {
	if v.introspectURL == "" {
		return introspectResponse{}, errors.New("ZITADEL introspect URL is not configured")
	}

	form := url.Values{}
	form.Set("token", token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.introspectURL, strings.NewReader(form.Encode()))
	if err != nil {
		return introspectResponse{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if v.clientID != "" {
		req.SetBasicAuth(v.clientID, v.clientSecret)
	}

	resp, err := v.httpClient.Do(req)
	if err != nil {
		return introspectResponse{}, fmt.Errorf("zitadel introspect request: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return introspectResponse{}, fmt.Errorf("zitadel introspect status %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return introspectResponse{}, err
	}

	var parsed introspectResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return introspectResponse{}, fmt.Errorf("decode introspect response: %w", err)
	}
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err == nil {
		parsed.Raw = raw
	}
	return parsed, nil
}

func (v *PATVerifier) fetchUserRoles(ctx context.Context, userID string) ([]string, error) {
	u, err := url.Parse(v.adminAPIURL + "/management/v1/users/grants/_search")
	if err != nil {
		return nil, err
	}
	queries := []map[string]any{
		{"userIdQuery": map[string]string{"userId": userID}},
	}
	if v.projectID != "" {
		queries = append(queries, map[string]any{
			"projectIdQuery": map[string]string{"projectId": v.projectID},
		})
	}
	payload, err := json.Marshal(map[string]any{"queries": queries})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), strings.NewReader(string(payload)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+v.adminToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := v.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("zitadel grants status %d", resp.StatusCode)
	}
	var out struct {
		Result []struct {
			RoleKeys []string `json:"roleKeys"`
		} `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return nil, err
	}
	var roles []string
	for _, item := range out.Result {
		roles = append(roles, item.RoleKeys...)
	}
	return roles, nil
}

func (v *PATVerifier) fetchAllowedFrom(ctx context.Context, userID string) ([]string, error) {
	u, err := url.Parse(v.adminAPIURL + "/management/v1/users/" + url.PathEscape(userID) + "/metadata/mail_allowed_from")
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+v.adminToken)

	resp, err := v.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("zitadel metadata status %d", resp.StatusCode)
	}
	var out struct {
		Metadata struct {
			Value string `json:"value"`
		} `json:"metadata"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return nil, err
	}
	decoded, err := base64.StdEncoding.DecodeString(out.Metadata.Value)
	if err != nil {
		decoded = []byte(out.Metadata.Value)
	}
	var addrs []string
	for part := range strings.SplitSeq(string(decoded), ",") {
		addr := strings.ToLower(strings.TrimSpace(part))
		if addr != "" {
			addrs = append(addrs, addr)
		}
	}
	return addrs, nil
}
