package jmap

import (
	"context"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func (s *Server) blobCopy(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	fromID := getStringArg(args, "fromAccountId")
	toID := getStringArg(args, "accountId")
	if _, errInv := s.authorizeAccount(ctx, p, fromID, false); errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	if _, errInv := s.authorizeAccount(ctx, p, toID, true); errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	blobIDs, _ := getStringSliceArg(args, "blobIds")
	copied := map[string]string{}
	notCopied := map[string]SetError{}
	for _, bid := range blobIDs {
		newID, _, err := s.db.CopyAccountBlob(ctx, fromID, toID, bid)
		if err != nil {
			notCopied[bid] = SetError{Type: "notFound"}
			continue
		}
		copied[bid] = newID
	}

	return Invocation{
		Name: "Blob/copy",
		Args: map[string]any{
			"fromAccountId": fromID,
			"accountId":     toID,
			"copied":        copied,
			"notCopied":     emptyToNil(notCopied),
		},
		CallID: callID,
	}
}
