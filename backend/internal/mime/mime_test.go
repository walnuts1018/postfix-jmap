package mime

import (
	"testing"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func TestBuildAndParseRoundTrip(t *testing.T) {
	t.Parallel()
	name := "Walnuts"
	raw, msgID, err := Build(BuildInput{
		From:     []domain.EmailAddress{{Name: &name, Email: "from@walnuts.dev"}},
		To:       []domain.EmailAddress{{Email: "to@walnuts.dev"}},
		Subject:  "こんにちは walnuts-mail",
		TextBody: "日本語の本文テストです。",
		HTMLBody: "<p>HTML本文</p>",
		Attachments: []BuildAttachment{
			{Filename: "note.txt", ContentType: "text/plain", Data: []byte("hello attachment")},
		},
		Domain: "walnuts.dev",
	})
	if err != nil {
		t.Fatalf("Build failed: %v", err)
	}
	if msgID == "" {
		t.Fatal("expected generated Message-ID")
	}

	parsed, err := Parse(raw)
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}
	if parsed.Subject != "こんにちは walnuts-mail" {
		t.Fatalf("subject = %q", parsed.Subject)
	}
	if !parsed.HasAttachment || len(parsed.Attachments) != 1 {
		t.Fatalf("expected 1 attachment, got %d", len(parsed.Attachments))
	}
	if parsed.Attachments[0].Filename != "note.txt" {
		t.Fatalf("attachment filename = %q", parsed.Attachments[0].Filename)
	}
	if parsed.TextBody == "" || parsed.HTMLBody == "" {
		t.Fatalf("expected both text and html bodies, got text=%q html=%q", parsed.TextBody, parsed.HTMLBody)
	}
}

func TestCandidateMessageIDs(t *testing.T) {
	t.Parallel()
	irt := "<abc@walnuts.dev>"
	refs := []string{"<first@walnuts.dev>", "<abc@walnuts.dev>", "second@walnuts.dev"}
	got := CandidateMessageIDs(&irt, refs)
	if len(got) != 3 || got[0] != "abc@walnuts.dev" || got[1] != "first@walnuts.dev" || got[2] != "second@walnuts.dev" {
		t.Fatalf("unexpected candidates: %v", got)
	}
}

func TestJapaneseEncodedHeaders(t *testing.T) {
	for _, encoded := range []string{"=?ISO-2022-JP?B?GyRCRnxLXDhsGyhC?=", "=?Shift_JIS?B?k/qWe4zq?="} {
		raw := "From: " + encoded + " <sender@example.com>\r\nSubject: " + encoded + "\r\nMIME-Version: 1.0\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=\"" + encoded + "\"\r\n\r\nbody"
		msg, err := Parse([]byte(raw))
		if err != nil {
			t.Fatal(err)
		}
		if msg.Subject != "日本語" || len(msg.From) != 1 || msg.From[0].Name == nil || *msg.From[0].Name != "日本語" || len(msg.Attachments) != 1 || msg.Attachments[0].Filename != "日本語" {
			t.Fatalf("decoded headers: subject=%q from=%v attachments=%v", msg.Subject, msg.From, msg.Attachments)
		}
	}
}
