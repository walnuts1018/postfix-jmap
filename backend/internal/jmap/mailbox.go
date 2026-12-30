package jmap

import (
	"context"
	"strconv"

	"github.com/stephenafamo/bob"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
)

func (s *Server) mailboxGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	var ids []string
	if parsed, present := getStringSliceArg(args, "ids"); present {
		ids = parsed
	}
	mailboxes, err := s.db.ListMailboxes(ctx, acct.ID, ids)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	foundSet := make(map[string]struct{}, len(mailboxes))
	list := make([]map[string]any, 0, len(mailboxes))
	for _, m := range mailboxes {
		foundSet[m.ID] = struct{}{}
		isReadOnly := !acct.Role.CanWrite()
		list = append(list, map[string]any{
			"id":            m.ID,
			"name":          m.Name,
			"parentId":      m.ParentID,
			"role":          m.Role,
			"sortOrder":     m.SortOrder,
			"totalEmails":   m.TotalEmails,
			"unreadEmails":  m.UnreadEmails,
			"totalThreads":  m.TotalThreads,
			"unreadThreads": m.UnreadThreads,
			"myRights": map[string]bool{
				"mayReadItems":   true,
				"mayAddItems":    !isReadOnly,
				"mayRemoveItems": !isReadOnly,
				"maySetSeen":     !isReadOnly,
				"maySetKeywords": !isReadOnly,
				"mayCreateChild": !isReadOnly,
				"mayRename":      !isReadOnly && m.Role == nil,
				"mayDelete":      !isReadOnly && m.Role == nil,
				"maySubmit":      !isReadOnly,
			},
			"isSubscribed": true,
		})
	}

	notFound := make([]string, 0)
	for _, id := range ids {
		if _, ok := foundSet[id]; !ok {
			notFound = append(notFound, id)
		}
	}

	return Invocation{
		Name: "Mailbox/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"state":     stateStr(acct.StateSeq),
			"list":      list,
			"notFound":  notFound,
		},
		CallID: callID,
	}
}

func (s *Server) mailboxChanges(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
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
	created, updated, destroyed, hasMore, err := s.db.MailboxChanges(ctx, acct.ID, since, maxChanges)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	return Invocation{
		Name: "Mailbox/changes",
		Args: map[string]any{
			"accountId":         acct.ID,
			"oldState":          stateStr(since),
			"newState":          stateStr(acct.StateSeq),
			"hasMoreChanges":    hasMore,
			"created":           nonNil(created),
			"updated":           nonNil(updated),
			"destroyed":         nonNil(destroyed),
			"updatedProperties": nil,
		},
		CallID: callID,
	}
}

func (s *Server) mailboxQuery(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	var parentID *string
	hasParentFilter := false
	var name, role string
	if filter := getMapArg(args, "filter"); filter != nil {
		if raw, exists := filter["parentId"]; exists {
			hasParentFilter = true
			if s, ok := raw.(string); ok {
				parentID = &s
			}
		}
		name = getStringArg(filter, "name")
		role = getStringArg(filter, "role")
	}

	sortBy := "sortOrder"
	sortDir := "asc"
	if rawSort, ok := args["sort"].([]any); ok && len(rawSort) > 0 {
		if first, ok := rawSort[0].(map[string]any); ok {
			if prop := getStringArg(first, "property"); prop != "" {
				sortBy = prop
			}
			if isAsc, ok := first["isAscending"].(bool); ok && !isAsc {
				sortDir = "desc"
			}
		}
	}

	ids, err := s.db.QueryMailboxes(ctx, acct.ID, parentID, hasParentFilter, name, role, sortBy, sortDir)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	return Invocation{
		Name: "Mailbox/query",
		Args: map[string]any{
			"accountId":           acct.ID,
			"queryState":          stateStr(acct.StateSeq),
			"canCalculateChanges": false,
			"position":            0,
			"ids":                 nonNil(ids),
		},
		CallID: callID,
	}
}

func (s *Server) mailboxSet(ctx context.Context, p domain.Principal, args map[string]any, callID string, createdIDs map[string]string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, true)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	tx, err := s.db.BeginTx(ctx)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	defer func() { _ = tx.Rollback(ctx) }()

	newModseq, err := postgres.NextModseq(ctx, tx, acct.ID)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	created := map[string]any{}
	notCreated := map[string]SetError{}
	updated := map[string]any{}
	notUpdated := map[string]SetError{}
	destroyed := make([]string, 0)
	notDestroyed := map[string]SetError{}
	changed := false

	if createMap := getMapArg(args, "create"); createMap != nil {
		for clientID, raw := range createMap {
			obj, ok := raw.(map[string]any)
			if !ok {
				notCreated[clientID] = SetError{Type: "invalidProperties", Description: "expected object"}
				continue
			}
			name := getStringArg(obj, "name")
			if name == "" {
				notCreated[clientID] = SetError{Type: "invalidProperties", Description: "name is required"}
				continue
			}
			var parentID *string
			if pid := getStringArg(obj, "parentId"); pid != "" {
				resolved := resolveCreationID(pid, createdIDs)
				parentID = &resolved
			}
			sortOrder := getIntArg(obj, "sortOrder", 100)
			var id string
			err := postgres.WithSavepoint(ctx, tx, func(exec bob.Executor) error {
				var err error
				id, err = postgres.CreateMailboxTx(ctx, exec, acct.ID, parentID, name, sortOrder, newModseq)
				return err
			})
			if err != nil {
				notCreated[clientID] = SetError{Type: "serverFail", Description: err.Error()}
				continue
			}
			createdIDs[clientID] = id
			created[clientID] = map[string]any{"id": id}
			changed = true
		}
	}

	if updateMap := getMapArg(args, "update"); updateMap != nil {
		for rawID, rawPatch := range updateMap {
			id := resolveCreationID(rawID, createdIDs)
			patch, ok := rawPatch.(map[string]any)
			if !ok {
				notUpdated[id] = SetError{Type: "invalidPatch"}
				continue
			}
			var namePtr *string
			if name, ok := patch["name"].(string); ok {
				namePtr = &name
			}
			var sortPtr *int
			if sortVal, ok := patch["sortOrder"].(float64); ok {
				v := int(sortVal)
				sortPtr = &v
			}
			var parentID *string
			_, hasParent := patch["parentId"]
			if hasParent {
				if ps, ok := patch["parentId"].(string); ok && ps != "" {
					resolved := resolveCreationID(ps, createdIDs)
					parentID = &resolved
				}
			}
			if err := postgres.WithSavepoint(ctx, tx, func(exec bob.Executor) error {
				return postgres.UpdateMailboxTx(ctx, exec, acct.ID, id, namePtr, sortPtr, parentID, hasParent, newModseq)
			}); err != nil {
				notUpdated[id] = SetError{Type: "serverFail", Description: err.Error()}
				continue
			}
			updated[id] = nil
			changed = true
		}
	}

	if destroyIDs, ok := getStringSliceArg(args, "destroy"); ok {
		for _, id := range destroyIDs {
			role, err := postgres.GetMailboxRoleTx(ctx, tx, acct.ID, id)
			if err != nil {
				notDestroyed[id] = SetError{Type: "notFound"}
				continue
			}
			if role != nil {
				notDestroyed[id] = SetError{Type: "forbidden", Description: "cannot destroy system mailbox"}
				continue
			}
			if err := postgres.WithSavepoint(ctx, tx, func(exec bob.Executor) error {
				return postgres.SoftDeleteMailboxTx(ctx, exec, acct.ID, id, newModseq)
			}); err != nil {
				notDestroyed[id] = SetError{Type: "serverFail", Description: err.Error()}
				continue
			}
			destroyed = append(destroyed, id)
			changed = true
		}
	}

	finalState := acct.StateSeq
	if changed {
		if err := postgres.EnqueueStateChange(ctx, tx, acct.ID, newModseq, "Mailbox"); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		if err := tx.Commit(ctx); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		finalState = newModseq
	}

	return Invocation{
		Name: "Mailbox/set",
		Args: map[string]any{
			"accountId":    acct.ID,
			"oldState":     stateStr(acct.StateSeq),
			"newState":     stateStr(finalState),
			"created":      created,
			"updated":      updated,
			"destroyed":    destroyed,
			"notCreated":   emptyToNil(notCreated),
			"notUpdated":   emptyToNil(notUpdated),
			"notDestroyed": emptyToNil(notDestroyed),
		},
		CallID: callID,
	}
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func emptyToNil(m map[string]SetError) any {
	if len(m) == 0 {
		return nil
	}
	return m
}
