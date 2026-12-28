package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"testing"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

func TestVerifyProjectAudienceAndRoles(t *testing.T) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := json.Marshal(map[string]string{"kty": "OKP", "crv": "Ed25519", "x": base64.RawURLEncoding.EncodeToString(public), "kid": "test"})
	if err != nil {
		t.Fatal(err)
	}
	keys, err := keyfunc.NewJWKJSON(jwk)
	if err != nil {
		t.Fatal(err)
	}
	verifier := JWTVerifier{jwks: keys, issuer: "https://issuer", projectID: "mail"}
	for _, tc := range []struct {
		name, audience, claim string
		valid                 bool
	}{
		{"valid", "mail", "urn:zitadel:iam:org:project:mail:roles", true},
		{"other audience", "other", "urn:zitadel:iam:org:project:mail:roles", false},
		{"generic roles", "mail", genericRolesClaim, false},
		{"other roles", "mail", "urn:zitadel:iam:org:project:other:roles", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			token := jwt.NewWithClaims(jwt.SigningMethodEdDSA, jwt.MapClaims{"iss": "https://issuer", "sub": "user", "aud": tc.audience, "exp": time.Now().Add(time.Hour).Unix(), tc.claim: map[string]any{"mail_user": map[string]any{}}})
			token.Header["kid"] = "test"
			signed, err := token.SignedString(private)
			if err != nil {
				t.Fatal(err)
			}
			_, err = verifier.Verify(signed)
			if (err == nil) != tc.valid {
				t.Fatalf("Verify error = %v", err)
			}
		})
	}
}
