package jmap

import (
	"context"
	"encoding/json"
	"html"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
	mailmime "github.com/walnuts1018/postfix-jmap/internal/mime"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres/models"
)

func (s *Server) emailGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	ids, _ := getStringSliceArg(args, "ids")
	if ids == nil {
		return errorInvocation(callID, "requestTooLarge", "Email/get requires explicit ids")
	}
	fetchText := getBoolArg(args, "fetchTextBodyValues")
	fetchHTML := getBoolArg(args, "fetchHTMLBodyValues")
	fetchAll := getBoolArg(args, "fetchAllBodyValues")
	maxBytes := getIntArg(args, "maxBodyValueBytes", 0)

	emails, notFound, err := s.db.GetEmails(ctx, acct.ID, ids)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	list := make([]map[string]any, 0, len(emails))
	for _, e := range emails {
		textBodyParts, htmlBodyParts, attachments := classifyBodyParts(e.BodyStructure)
		bodyValues := map[string]any{}

		if fetchText || fetchHTML || fetchAll {
			digest, _, _, err := s.db.LookupAccountBlob(ctx, acct.ID, e.RawBlobID)
			if err == nil {
				if raw, _, err := s.s3Store.GetBytes(ctx, digest); err == nil {
					if parsed, err := mailmime.Parse(raw); err == nil {
						for _, part := range textBodyParts {
							if fetchText || fetchAll {
								val := parsed.PartContents[part.PartID]
								truncated := false
								if maxBytes > 0 && len(val) > maxBytes {
									val = truncateUTF8(val, maxBytes)
									truncated = true
								}
								bodyValues[part.PartID] = map[string]any{
									"value":             val,
									"isEncodingProblem": false,
									"isTruncated":       truncated,
								}
							}
						}
						for _, part := range htmlBodyParts {
							if fetchHTML || fetchAll {
								val := parsed.PartContents[part.PartID]
								truncated := false
								if maxBytes > 0 && len(val) > maxBytes {
									val = truncateUTF8(val, maxBytes)
									truncated = true
								}
								bodyValues[part.PartID] = map[string]any{
									"value":             val,
									"isEncodingProblem": false,
									"isTruncated":       truncated,
								}
							}
						}
					}
				}
			}
		}

		obj := map[string]any{
			"id":            e.ID,
			"blobId":        e.RawBlobID,
			"threadId":      e.ThreadID,
			"mailboxIds":    e.MailboxIDsMap(),
			"keywords":      e.KeywordsMap(),
			"size":          e.Size,
			"receivedAt":    e.ReceivedAt.UTC().Format(time.RFC3339),
			"messageId":     stringToSlice(e.MessageID),
			"inReplyTo":     stringToSlice(e.InReplyTo),
			"references":    emptySliceIfNil(e.ReferencesIDs),
			"from":          emptyAddrSlice(e.From),
			"sender":        emptyAddrSlice(e.Sender),
			"replyTo":       emptyAddrSlice(e.ReplyTo),
			"to":            emptyAddrSlice(e.To),
			"cc":            emptyAddrSlice(e.Cc),
			"bcc":           emptyAddrSlice(e.Bcc),
			"subject":       e.Subject,
			"sentAt":        formatTimePtr(e.SentAt),
			"hasAttachment": e.HasAttachment,
			"preview":       e.Preview,
			"bodyStructure": e.BodyStructure,
			"bodyValues":    bodyValues,
			"textBody":      textBodyParts,
			"htmlBody":      htmlBodyParts,
			"attachments":   attachments,
		}
		list = append(list, obj)
	}

	return Invocation{
		Name: "Email/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"state":     stateStr(acct.StateSeq),
			"list":      list,
			"notFound":  nonNil(notFound),
		},
		CallID: callID,
	}
}

func (s *Server) emailChanges(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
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
	created, updated, destroyed, hasMore, err := s.db.EmailChanges(ctx, acct.ID, since, maxChanges)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	return Invocation{
		Name: "Email/changes",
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

func (s *Server) emailQuery(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	var filterExpr bob.Expression
	if filter := getMapArg(args, "filter"); filter != nil {
		filterExpr = compileEmailFilter(filter)
	}

	sorts := compileEmailSort(args["sort"])
	collapseThreads := getBoolArg(args, "collapseThreads")
	position := getIntArg(args, "position", 0)
	limit := getIntArg(args, "limit", 50)
	calculateTotal := getBoolArg(args, "calculateTotal")

	res, err := s.db.QueryEmails(ctx, acct.ID, filterExpr, sorts, collapseThreads, position, limit, calculateTotal)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}

	out := map[string]any{
		"accountId":           acct.ID,
		"queryState":          stateStr(acct.StateSeq),
		"canCalculateChanges": false,
		"position":            res.Position,
		"ids":                 res.IDs,
	}
	if res.Total != nil {
		out["total"] = *res.Total
	}
	return Invocation{Name: "Email/query", Args: out, CallID: callID}
}

func compileEmailFilter(f map[string]any) bob.Expression {
	if op, ok := f["operator"].(string); ok {
		rawConds, _ := f["conditions"].([]any)
		var parts []bob.Expression
		for _, rc := range rawConds {
			cm, ok := rc.(map[string]any)
			if !ok {
				continue
			}
			if sub := compileEmailFilter(cm); sub != nil {
				parts = append(parts, sub)
			}
		}
		if len(parts) == 0 {
			return nil
		}
		switch strings.ToUpper(op) {
		case "OR":
			return psql.Or(parts...)
		case "NOT":
			return psql.Not(psql.And(parts...))
		default:
			return psql.And(parts...)
		}
	}

	var conds []bob.Expression
	if mb := getStringArg(f, "inMailbox"); mb != "" {
		conds = append(conds, postgres.EmailInMailboxExpr(mb))
	}
	if mbs, ok := getStringSliceArg(f, "inMailboxOtherThan"); ok && len(mbs) > 0 {
		if expr := postgres.EmailInMailboxOtherThanExpr(mbs); expr != nil {
			conds = append(conds, expr)
		}
	}
	if before := getStringArg(f, "before"); before != "" {
		if t, err := time.Parse(time.RFC3339, before); err == nil {
			conds = append(conds, models.Emails.Columns.ReceivedAt.LT(psql.Arg(t)))
		}
	}
	if after := getStringArg(f, "after"); after != "" {
		if t, err := time.Parse(time.RFC3339, after); err == nil {
			conds = append(conds, models.Emails.Columns.ReceivedAt.GTE(psql.Arg(t)))
		}
	}
	if v, ok := f["minSize"].(float64); ok {
		conds = append(conds, models.Emails.Columns.SizeBytes.GTE(psql.Arg(int64(v))))
	}
	if v, ok := f["maxSize"].(float64); ok {
		conds = append(conds, models.Emails.Columns.SizeBytes.LTE(psql.Arg(int64(v))))
	}
	if kw := getStringArg(f, "hasKeyword"); kw != "" {
		conds = append(conds, postgres.EmailHasKeywordExpr(kw))
	}
	if kw := getStringArg(f, "notKeyword"); kw != "" {
		conds = append(conds, psql.Not(postgres.EmailHasKeywordExpr(kw)))
	}
	if rawAtt, exists := f["hasAttachment"]; exists {
		if b, ok := rawAtt.(bool); ok {
			conds = append(conds, models.Emails.Columns.HasAttachment.EQ(psql.Arg(b)))
		}
	}
	if text := getStringArg(f, "text"); text != "" {
		conds = append(conds, postgres.EmailTextSearchExpr(text))
	}
	if subj := getStringArg(f, "subject"); subj != "" {
		conds = append(conds, models.Emails.Columns.Subject.ILike(psql.Arg("%"+subj+"%")))
	}
	if body := getStringArg(f, "body"); body != "" {
		conds = append(conds, models.Emails.Columns.TextBody.ILike(psql.Arg("%"+body+"%")))
	}
	if from := getStringArg(f, "from"); from != "" {
		conds = append(conds, psql.Cast(models.Emails.Columns.FromAddr, "text").ILike(psql.Arg("%"+from+"%")))
	}
	if to := getStringArg(f, "to"); to != "" {
		conds = append(conds, psql.Cast(models.Emails.Columns.ToAddr, "text").ILike(psql.Arg("%"+to+"%")))
	}
	if cc := getStringArg(f, "cc"); cc != "" {
		conds = append(conds, psql.Cast(models.Emails.Columns.CCAddr, "text").ILike(psql.Arg("%"+cc+"%")))
	}
	if bcc := getStringArg(f, "bcc"); bcc != "" {
		conds = append(conds, psql.Cast(models.Emails.Columns.BCCAddr, "text").ILike(psql.Arg("%"+bcc+"%")))
	}
	if len(conds) == 0 {
		return nil
	}
	return psql.And(conds...)
}

func compileEmailSort(raw any) []postgres.EmailSortSpec {
	arr, ok := raw.([]any)
	if !ok || len(arr) == 0 {
		return nil
	}
	out := make([]postgres.EmailSortSpec, 0, len(arr))
	for _, item := range arr {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		isAsc := false
		if asc, ok := m["isAscending"].(bool); ok && asc {
			isAsc = true
		}
		if prop := getStringArg(m, "property"); prop != "" {
			out = append(out, postgres.EmailSortSpec{Property: prop, IsAscending: isAsc})
		}
	}
	return out
}

func (s *Server) emailSet(ctx context.Context, p domain.Principal, args map[string]any, callID string, createdIDs map[string]string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, true)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}

	mailboxes, err := s.db.ListMailboxes(ctx, acct.ID, nil)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	validMailboxes := make(map[string]struct{}, len(mailboxes))
	for _, mailbox := range mailboxes {
		validMailboxes[mailbox.ID] = struct{}{}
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
			result, emailID, setErr := s.createEmail(ctx, tx, acct, validMailboxes, newModseq, createdIDs, raw)
			if setErr != nil {
				notCreated[clientID] = *setErr
				continue
			}
			createdIDs[clientID] = emailID
			created[clientID] = result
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
			valid := true
			if values, ok := patch["mailboxIds"].(map[string]any); ok {
				for mailboxID, enabled := range values {
					if enabled == true {
						if _, exists := validMailboxes[mailboxID]; !exists {
							valid = false
						}
					}
				}
			}
			for key, enabled := range patch {
				if mailboxID, ok := strings.CutPrefix(key, "mailboxIds/"); ok && enabled == true {
					if _, exists := validMailboxes[mailboxID]; !exists {
						valid = false
					}
				}
			}
			if !valid {
				notUpdated[id] = SetError{Type: "invalidProperties", Description: "invalid mailboxIds"}
				continue
			}
			if err := applyEmailPatch(ctx, tx, acct.ID, id, newModseq, patch); err != nil {
				notUpdated[id] = SetError{Type: "notFound", Description: err.Error()}
				continue
			}
			updated[id] = nil
			changed = true
		}
	}

	if destroyIDs, ok := getStringSliceArg(args, "destroy"); ok {
		for _, id := range destroyIDs {
			if err := postgres.SoftDeleteEmailTx(ctx, tx, acct.ID, id, newModseq); err != nil {
				notDestroyed[id] = SetError{Type: "notFound"}
				continue
			}
			destroyed = append(destroyed, id)
			changed = true
		}
	}

	finalState := acct.StateSeq
	if changed {
		if err := postgres.EnqueueStateChange(ctx, tx, acct.ID, newModseq, "Email", "Thread", "Mailbox"); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		if err := tx.Commit(ctx); err != nil {
			return errorInvocation(callID, "serverFail", err.Error())
		}
		finalState = newModseq
	}

	return Invocation{
		Name: "Email/set",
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

func (s *Server) searchSnippetGet(ctx context.Context, p domain.Principal, args map[string]any, callID string) Invocation {
	accountID := getStringArg(args, "accountId")
	acct, errInv := s.authorizeAccount(ctx, p, accountID, false)
	if errInv != nil {
		errInv.CallID = callID
		return *errInv
	}
	ids, _ := getStringSliceArg(args, "emailIds")
	filter := getMapArg(args, "filter")
	term := ""
	if filter != nil {
		term = firstNonEmpty(getStringArg(filter, "text"), getStringArg(filter, "subject"), getStringArg(filter, "body"))
	}

	emails, notFound, err := s.db.GetEmails(ctx, acct.ID, ids)
	if err != nil {
		return errorInvocation(callID, "serverFail", err.Error())
	}
	list := make([]map[string]any, 0, len(emails))
	for _, e := range emails {
		list = append(list, map[string]any{
			"emailId": e.ID,
			"subject": highlightTerm(e.Subject, term),
			"preview": highlightTerm(e.Preview, term),
		})
	}
	return Invocation{
		Name: "SearchSnippet/get",
		Args: map[string]any{
			"accountId": acct.ID,
			"list":      list,
			"notFound":  nonNil(notFound),
		},
		CallID: callID,
	}
}

func truncateUTF8(s string, limit int) string {
	if len(s) <= limit {
		return s
	}
	for limit > 0 && !utf8.RuneStart(s[limit]) {
		limit--
	}
	return s[:limit]
}

func highlightTerm(src, term string) any {
	if term == "" || src == "" {
		return nil
	}
	match := regexp.MustCompile("(?i)" + regexp.QuoteMeta(term)).FindStringIndex(src)
	if match == nil {
		return nil
	}
	return html.EscapeString(src[:match[0]]) + "<mark>" + html.EscapeString(src[match[0]:match[1]]) + "</mark>" + html.EscapeString(src[match[1]:])
}

func classifyBodyParts(root domain.BodyPart) (textParts, htmlParts, attachments []domain.BodyPart) {
	textParts = []domain.BodyPart{}
	htmlParts = []domain.BodyPart{}
	attachments = []domain.BodyPart{}
	var walk func(part domain.BodyPart)
	walk = func(part domain.BodyPart) {
		if len(part.SubParts) > 0 {
			for _, child := range part.SubParts {
				walk(child)
			}
			return
		}
		isAtt := part.Disposition != nil && *part.Disposition == "attachment"
		if !isAtt && part.Type == "text/plain" && part.Name == nil {
			textParts = append(textParts, part)
			return
		}
		if !isAtt && part.Type == "text/html" && part.Name == nil {
			htmlParts = append(htmlParts, part)
			return
		}
		attachments = append(attachments, part)
	}
	walk(root)
	return textParts, htmlParts, attachments
}

func assignBlobID(part *domain.BodyPart, targetPartID, blobID string) bool {
	if part.PartID == targetPartID {
		part.BlobID = blobID
		return true
	}
	for i := range part.SubParts {
		if assignBlobID(&part.SubParts[i], targetPartID, blobID) {
			return true
		}
	}
	return false
}

func decodeEmailAddresses(raw any) []domain.EmailAddress {
	if raw == nil {
		return []domain.EmailAddress{}
	}
	b, err := json.Marshal(raw)
	if err != nil {
		return []domain.EmailAddress{}
	}
	var out []domain.EmailAddress
	_ = json.Unmarshal(b, &out)
	return out
}

func extractBodyValue(rawParts any, bodyValues map[string]any) string {
	arr, ok := rawParts.([]any)
	if !ok || bodyValues == nil {
		return ""
	}
	var parts []string
	for _, item := range arr {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		pid := getStringArg(m, "partId")
		if bv, ok := bodyValues[pid].(map[string]any); ok {
			parts = append(parts, getStringArg(bv, "value"))
		}
	}
	return strings.Join(parts, "\n")
}

func stringToSlice(s *string) []string {
	if s == nil || *s == "" {
		return []string{}
	}
	return []string{*s}
}

func emptySliceIfNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func emptyAddrSlice(s []domain.EmailAddress) []domain.EmailAddress {
	if s == nil {
		return []domain.EmailAddress{}
	}
	return s
}

func formatTimePtr(t *time.Time) any {
	if t == nil {
		return nil
	}
	return t.UTC().Format(time.RFC3339)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func (s *Server) createEmail(
	ctx context.Context,
	tx bob.Executor,
	acct domain.Account,
	validMailboxes map[string]struct{},
	newModseq int64,
	createdIDs map[string]string,
	raw any,
) (map[string]any, string, *SetError) {
	obj, ok := raw.(map[string]any)
	if !ok {
		return nil, "", &SetError{Type: "invalidProperties"}
	}

	mbMap := getMapArg(obj, "mailboxIds")
	var mailboxIDs []string
	for id, enabled := range mbMap {
		if b, ok := enabled.(bool); ok && b {
			mailboxIDs = append(mailboxIDs, resolveCreationID(id, createdIDs))
		}
	}
	valid := len(mailboxIDs) > 0
	for _, id := range mailboxIDs {
		if _, ok := validMailboxes[id]; !ok {
			valid = false
		}
	}
	if !valid {
		return nil, "", &SetError{Type: "invalidProperties", Description: "invalid mailboxIds"}
	}
	kwMap := getMapArg(obj, "keywords")
	var keywords []string
	for kw, enabled := range kwMap {
		if b, ok := enabled.(bool); ok && b {
			keywords = append(keywords, kw)
		}
	}

	from := decodeEmailAddresses(obj["from"])
	if len(from) == 0 {
		var namePtr *string
		if acct.DisplayName != "" {
			n := acct.DisplayName
			namePtr = &n
		}
		from = []domain.EmailAddress{{Name: namePtr, Email: acct.Address}}
	}
	to := decodeEmailAddresses(obj["to"])
	cc := decodeEmailAddresses(obj["cc"])
	bcc := decodeEmailAddresses(obj["bcc"])
	replyTo := decodeEmailAddresses(obj["replyTo"])
	subject := getStringArg(obj, "subject")
	inReplyTo := ""
	if irt, ok := getStringSliceArg(obj, "inReplyTo"); ok && len(irt) > 0 {
		inReplyTo = irt[0]
	}
	refs, _ := getStringSliceArg(obj, "references")

	bodyValues := getMapArg(obj, "bodyValues")
	textBody := extractBodyValue(obj["textBody"], bodyValues)
	htmlBody := extractBodyValue(obj["htmlBody"], bodyValues)

	buildAtts := s.loadBuildAttachments(ctx, acct.ID, obj["attachments"])

	rawBytes, msgID, err := mailmime.Build(mailmime.BuildInput{
		InReplyTo:   inReplyTo,
		References:  refs,
		From:        from,
		To:          to,
		Cc:          cc,
		Bcc:         bcc,
		ReplyTo:     replyTo,
		Subject:     subject,
		TextBody:    textBody,
		HTMLBody:    htmlBody,
		Attachments: buildAtts,
		Domain:      s.cfg.MailDomain,
	})
	if err != nil {
		return nil, "", &SetError{Type: "serverFail", Description: err.Error()}
	}

	digest, size, err := s.s3Store.PutProtected(ctx, s.db, rawBytes, "message/rfc822")
	if err != nil {
		return nil, "", &SetError{Type: "serverFail", Description: err.Error()}
	}
	rawBlobID, err := postgres.RegisterBlobTx(ctx, tx, acct.ID, digest, "message/rfc822", size)
	if err != nil {
		return nil, "", &SetError{Type: "serverFail", Description: err.Error()}
	}

	parsed, _ := mailmime.Parse(rawBytes)
	for i := range parsed.Attachments {
		att := parsed.Attachments[i]
		aDigest, aSize, err := s.s3Store.PutProtected(ctx, s.db, att.Data, att.ContentType)
		if err != nil {
			continue
		}
		aBlobID, err := postgres.RegisterBlobTx(ctx, tx, acct.ID, aDigest, att.ContentType, aSize)
		if err != nil {
			continue
		}
		assignBlobID(&parsed.BodyStructure, att.PartID, aBlobID)
	}

	candidates := mailmime.CandidateMessageIDs(parsed.InReplyTo, parsed.References)
	threadID, err := postgres.ResolveOrCreateThreadTx(ctx, tx, acct.ID, newModseq, candidates)
	if err != nil {
		return nil, "", &SetError{Type: "serverFail", Description: err.Error()}
	}

	now := time.Now().UTC()
	emailID, err := postgres.InsertEmailTx(ctx, tx, postgres.InsertEmailParams{
		AccountID:     acct.ID,
		ThreadID:      threadID,
		RawBlobID:     rawBlobID,
		MailboxIDs:    mailboxIDs,
		Keywords:      keywords,
		MessageID:     &msgID,
		InReplyTo:     parsed.InReplyTo,
		ReferencesIDs: parsed.References,
		From:          from,
		ReplyTo:       replyTo,
		To:            to,
		Cc:            cc,
		Bcc:           bcc,
		Subject:       subject,
		Preview:       parsed.Preview,
		TextBody:      parsed.TextBody,
		BodyStructure: parsed.BodyStructure,
		HasAttachment: len(buildAtts) > 0,
		SizeBytes:     size,
		SentAt:        &now,
		ReceivedAt:    now,
		Modseq:        newModseq,
	})
	if err != nil {
		return nil, "", &SetError{Type: "serverFail", Description: err.Error()}
	}

	return map[string]any{
		"id":       emailID,
		"blobId":   rawBlobID,
		"threadId": threadID,
		"size":     size,
	}, emailID, nil
}

func (s *Server) loadBuildAttachments(ctx context.Context, accountID string, raw any) []mailmime.BuildAttachment {
	rawAtts, ok := raw.([]any)
	if !ok {
		return nil
	}
	var buildAtts []mailmime.BuildAttachment
	for _, ra := range rawAtts {
		am, ok := ra.(map[string]any)
		if !ok {
			continue
		}
		blobID := getStringArg(am, "blobId")
		if blobID == "" {
			continue
		}
		digest, ct, _, err := s.db.LookupAccountBlob(ctx, accountID, blobID)
		if err != nil {
			continue
		}
		data, _, err := s.s3Store.GetBytes(ctx, digest)
		if err != nil {
			continue
		}
		buildAtts = append(buildAtts, mailmime.BuildAttachment{
			Filename:    getStringArg(am, "name"),
			ContentType: firstNonEmpty(getStringArg(am, "type"), ct),
			CID:         getStringArg(am, "cid"),
			Data:        data,
		})
	}
	return buildAtts
}

// applyEmailPatch updates mailboxIds and keywords on an email inside tx using JMAP JSON patch semantics.
func applyEmailPatch(ctx context.Context, tx bob.Executor, accountID, emailID string, modseq int64, patch map[string]any) error {
	emails, _, err := postgres.GetEmailsTx(ctx, tx, accountID, []string{emailID})
	if err != nil || len(emails) == 0 {
		return postgres.ErrNotFound
	}
	e := emails[0]
	mailboxes := slices.Clone(e.MailboxIDs)
	keywords := slices.Clone(e.Keywords)
	replaceMB := false
	replaceKW := false

	if rawMB, ok := patch["mailboxIds"].(map[string]any); ok {
		replaceMB = true
		mailboxes = nil
		for id, enabled := range rawMB {
			if b, ok := enabled.(bool); ok && b {
				mailboxes = append(mailboxes, id)
			}
		}
	}
	if rawKW, ok := patch["keywords"].(map[string]any); ok {
		replaceKW = true
		keywords = nil
		for kw, enabled := range rawKW {
			if b, ok := enabled.(bool); ok && b {
				keywords = append(keywords, kw)
			}
		}
	}

	for k, v := range patch {
		if after, ok := strings.CutPrefix(k, "mailboxIds/"); ok {
			replaceMB = true
			enabled, _ := v.(bool)
			mailboxes = toggleItem(mailboxes, after, enabled)
		} else if after, ok := strings.CutPrefix(k, "keywords/"); ok {
			replaceKW = true
			enabled, _ := v.(bool)
			keywords = toggleItem(keywords, after, enabled)
		}
	}

	return postgres.UpdateEmailMailboxesAndKeywordsTx(ctx, tx, accountID, emailID, modseq, mailboxes, replaceMB, keywords, replaceKW)
}

func toggleItem(list []string, item string, present bool) []string {
	idx := slices.Index(list, item)
	if present && idx < 0 {
		return append(list, item)
	}
	if !present && idx >= 0 {
		return slices.Delete(list, idx, idx+1)
	}
	return list
}
