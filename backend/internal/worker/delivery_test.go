package worker

import (
	"testing"
	"time"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func TestSubmissionLeaseExpired(t *testing.T) {
	now := time.Date(2026, time.December, 29, 0, 0, 0, 0, time.UTC)

	if submissionLeaseExpired(now.Add(-10*time.Second), now) {
		t.Fatal("active lease reported expired")
	}
	if !submissionLeaseExpired(now.Add(-domain.SubmissionLeaseTTL-time.Second), now) {
		t.Fatal("expired lease reported active")
	}
}
