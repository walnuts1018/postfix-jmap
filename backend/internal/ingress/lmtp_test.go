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
