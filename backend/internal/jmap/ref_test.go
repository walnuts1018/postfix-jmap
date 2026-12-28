package jmap

import "testing"

func TestResolveResultReferences(t *testing.T) {
	t.Parallel()
	prior := []Invocation{
		{
			Name:   "Email/query",
			CallID: "q0",
			Args: map[string]any{
				"ids": []any{"id-1", "id-2"},
			},
		},
	}
	args := map[string]any{
		"accountId": "acct-1",
		"#ids": map[string]any{
			"resultOf": "q0",
			"name":     "Email/query",
			"path":     "/ids",
		},
	}
	resolved, err := resolveResultReferences(args, prior)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	ids, ok := resolved["ids"].([]any)
	if !ok || len(ids) != 2 || ids[0] != "id-1" || ids[1] != "id-2" {
		t.Fatalf("unexpected resolved ids: %#v", resolved["ids"])
	}
}
