package jmap

import (
	"testing"
	"unicode/utf8"
)

func TestTruncateUTF8(t *testing.T) {
	for i := range len("日本語") + 1 {
		got := truncateUTF8("日本語", i)
		if !utf8.ValidString(got) || len(got) > i {
			t.Fatalf("limit %d: %q", i, got)
		}
	}
}

func TestHighlightTermEscapesHTML(t *testing.T) {
	got := highlightTerm("İ <Hello>", "hello")
	if got != "İ &lt;<mark>Hello</mark>&gt;" {
		t.Fatalf("unexpected snippet: %v", got)
	}
}
