package ingress

import (
	"testing"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func TestCloneBodyPartKeepsRecipientsIndependent(t *testing.T) {
	original := domain.BodyPart{SubParts: []domain.BodyPart{{PartID: "1", SubParts: []domain.BodyPart{{PartID: "2"}}}}}
	first := cloneBodyPart(original)
	second := cloneBodyPart(original)
	assignBlobID(&first, "2", "first")
	assignBlobID(&second, "2", "second")
	if first.SubParts[0].SubParts[0].BlobID != "first" || second.SubParts[0].SubParts[0].BlobID != "second" || original.SubParts[0].SubParts[0].BlobID != "" {
		t.Fatal("body parts share recipient-specific blob IDs")
	}
}

func TestBuildPushNotifyEvent(t *testing.T) {
	name := "Alice"
	evt, ok := buildPushNotifyEvent("inbox", "acc-1", "mb-1", "em-1", []domain.EmailAddress{{Name: &name, Email: "alice@example.com"}}, "Hello")
	if !ok {
		t.Fatal("expected inbox message to enqueue push notification")
	}
	if evt.Sender != "Alice" || evt.Subject != "Hello" || evt.EmailID != "em-1" {
		t.Fatalf("unexpected push event: %+v", evt)
	}

	evt, ok = buildPushNotifyEvent("inbox", "acc-1", "mb-1", "em-2", []domain.EmailAddress{{Email: "bob@example.com"}}, "No Name")
	if !ok || evt.Sender != "bob@example.com" {
		t.Fatalf("expected email fallback sender, got ok=%v evt=%+v", ok, evt)
	}

	if _, ok := buildPushNotifyEvent("junk", "acc-1", "mb-junk", "em-3", []domain.EmailAddress{{Email: "spam@example.com"}}, "Spam"); ok {
		t.Fatal("expected junk message not to enqueue push notification")
	}
}
