package jmap

import (
	"reflect"
	"testing"
)

func TestEvalResultReferenceFlattensArrayProjection(t *testing.T) {
	prior := []Invocation{
		{
			Name:   "Thread/get",
			CallID: "t0",
			Args: map[string]any{
				"list": []any{
					map[string]any{"id": "T1", "emailIds": []any{"E1", "E2"}},
					map[string]any{"id": "T2", "emailIds": []any{"E3"}},
				},
			},
		},
	}

	got, err := evalResultReference(prior, "t0", "Thread/get", "/list/*/emailIds")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []any{"E1", "E2", "E3"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v, want %#v", got, want)
	}
}
