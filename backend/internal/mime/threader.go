package mime

import "slices"

// CandidateMessageIDs returns the ordered list of message IDs used to resolve an existing thread.
func CandidateMessageIDs(inReplyTo *string, references []string) []string {
	out := make([]string, 0, len(references)+1)
	if inReplyTo != nil {
		if id := normalizeMsgID(*inReplyTo); id != "" {
			out = append(out, id)
		}
	}
	for _, r := range references {
		id := normalizeMsgID(r)
		if id != "" && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}
