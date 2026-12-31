package jmap

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

// resolveResultReferences resolves RFC 8620 §3.7 "#property" references in args using prior responses.
func resolveResultReferences(args map[string]any, prior []Invocation) (map[string]any, error) {
	resolved := make(map[string]any, len(args))
	for k, v := range args {
		if !strings.HasPrefix(k, "#") {
			resolved[k] = v
			continue
		}
		targetKey := strings.TrimPrefix(k, "#")
		refMap, ok := v.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("invalid result reference for %s", k)
		}
		resultOf, _ := refMap["resultOf"].(string)
		name, _ := refMap["name"].(string)
		path, _ := refMap["path"].(string)
		val, err := evalResultReference(prior, resultOf, name, path)
		if err != nil {
			return nil, err
		}
		resolved[targetKey] = val
	}
	return resolved, nil
}

func evalResultReference(prior []Invocation, resultOf, name, path string) (any, error) {
	var match *Invocation
	for i := range prior {
		if prior[i].CallID == resultOf && prior[i].Name == name {
			match = &prior[i]
			break
		}
	}
	if match == nil {
		return nil, fmt.Errorf("result reference target %s (%s) not found", resultOf, name)
	}

	raw, err := json.Marshal(match.Args)
	if err != nil {
		return nil, err
	}
	var current any
	if err := json.Unmarshal(raw, &current); err != nil {
		return nil, err
	}

	trimmed := strings.TrimPrefix(path, "/")
	if trimmed == "" {
		return current, nil
	}
	tokens := strings.SplitSeq(trimmed, "/")
	for tok := range tokens {
		tok = strings.ReplaceAll(strings.ReplaceAll(tok, "~1", "/"), "~0", "~")
		if tok == "*" {
			arr, ok := current.([]any)
			if !ok {
				return nil, fmt.Errorf("wildcard applied to non-array at %s", tok)
			}
			// Collect remaining path segments from each element.
			current = arr
			continue
		}
		switch node := current.(type) {
		case map[string]any:
			next, exists := node[tok]
			if !exists {
				return nil, fmt.Errorf("path segment %s not found", tok)
			}
			current = next
		case []any:
			if idx, err := strconv.Atoi(tok); err == nil && idx >= 0 && idx < len(node) {
				current = node[idx]
				continue
			}
			// Support projection after wildcard (e.g. /list/*/id, /list/*/emailIds).
			// Per RFC 8620 §3.7, nested arrays produced by projection are flattened.
			projected := make([]any, 0, len(node))
			for _, elem := range node {
				if m, ok := elem.(map[string]any); ok {
					if v, exists := m[tok]; exists {
						if sub, isArr := v.([]any); isArr {
							projected = append(projected, sub...)
						} else {
							projected = append(projected, v)
						}
					}
				}
			}
			current = projected
		default:
			return nil, fmt.Errorf("cannot traverse segment %s", tok)
		}
	}
	return current, nil
}

// resolveCreationID maps a "#tempId" creation reference to a concrete ID from createdIDs.
func resolveCreationID(id string, createdIDs map[string]string) string {
	if key, ok := strings.CutPrefix(id, "#"); ok {
		if realID, exists := createdIDs[key]; exists {
			return realID
		}
	}
	return id
}
