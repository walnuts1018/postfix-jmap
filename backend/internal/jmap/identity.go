package jmap

import (
	"context"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

func (s *Server) identityGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	ident := map[string]any{
		"id":            acct.ID,
		"name":          acct.DisplayName,
		"email":         acct.Address,
		"replyTo":       []domain.EmailAddress{},
		"bcc":           []domain.EmailAddress{},
		"textSignature": "",
		"htmlSignature": "",
		"mayDelete":     false,
	}
	ids, present := getStringSliceArg(args, "ids")
	list := []map[string]any{}
	notFound := []string{}
	if !present {
		list = append(list, ident)
	} else {
		for _, id := range ids {
			if id == acct.ID {
				list = append(list, ident)
			} else {
				notFound = append(notFound, id)
			}
		}
	}
	return Invocation{
		Name: "Identity/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"state":     stateStr(acct.StateSeq),
			"list":      list,
			"notFound":  notFound,
		},
		CallID: callID,
	}
}

func (s *Server) identitySet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, true)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	updated := map[string]any{}
	notUpdated := map[string]SetError{}
	if updateMap := getMapArg(args, "update"); updateMap != nil {
		for id, rawPatch := range updateMap {
			if id != acct.ID {
				notUpdated[id] = SetError{Type: "notFound"}
				continue
			}
			patch, ok := rawPatch.(map[string]any)
			if !ok {
				notUpdated[id] = SetError{Type: "invalidPatch"}
				continue
			}
			if _, hasEmail := patch["email"]; hasEmail {
				notUpdated[id] = SetError{Type: "forbidden", Description: "cannot change identity email address"}
				continue
			}
			if name, ok := patch["name"].(string); ok {
				if _, err := s.db.UpdateAccountDisplayName(ctx, acct.ID, name); err != nil {
					notUpdated[id] = SetError{Type: "serverFail", Description: err.Error()}
					continue
				}
			}
			updated[id] = nil
		}
	}
	return Invocation{
		Name: "Identity/set",
		Args: map[string]any{
			"accountId":  acct.ID,
			"oldState":   stateStr(acct.StateSeq),
			"newState":   stateStr(acct.StateSeq),
			"updated":    updated,
			"notUpdated": emptyToNil(notUpdated),
		},
		CallID: callID,
	}
}
