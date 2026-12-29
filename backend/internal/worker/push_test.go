package worker

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"testing"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

type fakePushStore struct {
	subs    []domain.PushSubscription
	deleted []string
}

func (f *fakePushStore) ListPushSubscriptionsForAccount(_ context.Context, _ string) ([]domain.PushSubscription, error) {
	return f.subs, nil
}

func (f *fakePushStore) DeletePushSubscriptionByEndpoint(_ context.Context, endpoint string) error {
	f.deleted = append(f.deleted, endpoint)
	return nil
}

func generateSubscriptionKeys(t *testing.T) (p256dh, auth string) {
	t.Helper()
	priv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ecdh key: %v", err)
	}
	authBytes := make([]byte, 16)
	if _, err := rand.Read(authBytes); err != nil {
		t.Fatalf("generate auth secret: %v", err)
	}
	return base64.RawURLEncoding.EncodeToString(priv.PublicKey().Bytes()), base64.RawURLEncoding.EncodeToString(authBytes)
}

func TestPushWorkerSendEvent(t *testing.T) {
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		t.Fatalf("generate vapid keys: %v", err)
	}
	p256dh, auth := generateSubscriptionKeys(t)

	var gotAuthHeader, gotTTL, gotUrgency string
	okSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuthHeader = r.Header.Get("Authorization")
		gotTTL = r.Header.Get("TTL")
		gotUrgency = r.Header.Get("Urgency")
		w.WriteHeader(http.StatusCreated)
	}))
	defer okSrv.Close()

	goneSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusGone)
	}))
	defer goneSrv.Close()

	store := &fakePushStore{
		subs: []domain.PushSubscription{
			{Endpoint: okSrv.URL, P256DH: p256dh, Auth: auth},
			{Endpoint: goneSrv.URL, P256DH: p256dh, Auth: auth},
		},
	}

	w := NewPushWorker(store, nil, pub, priv, "admin@walnuts.dev")
	w.sendEvent(t.Context(), domain.PushNotifyEvent{
		AccountID: "acc-1",
		MailboxID: "mb-1",
		EmailID:   "em-1",
		Sender:    "Alice",
		Subject:   "Hello",
	}, []byte(`{"accountId":"acc-1","mailboxId":"mb-1","emailId":"em-1","sender":"Alice","subject":"Hello"}`))

	if gotAuthHeader == "" {
		t.Fatal("expected Authorization header on push request")
	}
	if gotTTL != "86400" {
		t.Fatalf("got TTL %q, want 86400", gotTTL)
	}
	if gotUrgency != "normal" {
		t.Fatalf("got Urgency %q, want normal", gotUrgency)
	}
	if len(store.deleted) != 1 || store.deleted[0] != goneSrv.URL {
		t.Fatalf("expected gone endpoint %q to be deleted, got %v", goneSrv.URL, store.deleted)
	}
}
