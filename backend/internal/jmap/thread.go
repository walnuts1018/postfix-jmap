package jmap

import (
	"context"
	"strconv"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func (s *Server) threadGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	ids, _ := getStringSliceArg(args, "ids")
	if ids == nil {
		return errorInvocation(callID, "requestTooLarge", "Thread/get requires explicit ids")
	}
	list, notFound, err := s.db.GetThreads(ctx, acct.ID, ids)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	if list == nil {
		list = []domain.Thread{}
	}
	return Invocation{
		Name: "Thread/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"state":     stateStr(acct.StateSeq),
			"list":      list,
			"notFound":  nonNil(notFound),
		},
		CallID: callID,
	}
}

func (s *Server) threadChanges(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	since, err := strconv.ParseInt(getStringArg(args, "sinceState"), 10, 64)
	if err != nil {
		return errorInvocation(callID, "cannotCalculateChanges", "invalid sinceState")
	}
	maxChanges := getIntArg(args, "maxChanges", 500)
	created, updated, destroyed, hasMore, err := s.db.ThreadChanges(ctx, acct.ID, since, maxChanges)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	return Invocation{
		Name: "Thread/changes",
		Args: map[string]any{
			"accountId":      acct.ID,
			"oldState":       stateStr(since),
			"newState":       stateStr(acct.StateSeq),
			"hasMoreChanges": hasMore,
			"created":        nonNil(created),
			"updated":        nonNil(updated),
			"destroyed":      nonNil(destroyed),
		},
		CallID: callID,
	}
}
