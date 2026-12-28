package controlplane

import "testing"

func TestValidateLocalPart(t *testing.T) {
	t.Parallel()
	reserved := map[string]struct{}{
		"admin":      {},
		"postmaster": {},
		"grafana":    {},
	}
	tests := []struct {
		name         string
		input        string
		wantNorm     string
		wantReserved bool
		wantErr      bool
	}{
		{name: "simple", input: "Hoge", wantNorm: "hoge"},
		{name: "single char", input: "a", wantNorm: "a"},
		{name: "dots and dashes", input: "walnuts.mail-1_test", wantNorm: "walnuts.mail-1_test"},
		{name: "empty", input: "  ", wantErr: true},
		{name: "consecutive dots", input: "a..b", wantErr: true},
		{name: "leading dot", input: ".abc", wantErr: true},
		{name: "trailing hyphen", input: "abc-", wantErr: true},
		{name: "invalid char", input: "a+b", wantErr: true},
		{name: "reserved word", input: "ADMIN", wantNorm: "admin", wantReserved: true, wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			got, gotReserved, err := ValidateLocalPart(tc.input, reserved)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr = %v", err, tc.wantErr)
			}
			if gotReserved != tc.wantReserved {
				t.Fatalf("reserved = %v, want %v", gotReserved, tc.wantReserved)
			}
			if !tc.wantErr && got != tc.wantNorm {
				t.Fatalf("norm = %q, want %q", got, tc.wantNorm)
			}
		})
	}
}
