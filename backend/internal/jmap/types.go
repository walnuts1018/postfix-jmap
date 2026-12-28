package jmap

import "encoding/json"

// Capability URIs defined by RFC 8620, 8621, and 8887.
const (
	CapCore       = "urn:ietf:params:jmap:core"
	CapMail       = "urn:ietf:params:jmap:mail"
	CapSubmission = "urn:ietf:params:jmap:submission"
	CapWebSocket  = "urn:ietf:params:jmap:websocket"
)

// Request represents an RFC 8620 JMAP HTTP/WS Request object.
type Request struct {
	Using       []string          `json:"using"`
	MethodCalls []Invocation      `json:"methodCalls"`
	CreatedIDs  map[string]string `json:"createdIds,omitempty"`
}

// Response represents an RFC 8620 JMAP Response object.
type Response struct {
	MethodResponses []Invocation      `json:"methodResponses"`
	CreatedIDs      map[string]string `json:"createdIds,omitempty"`
	SessionState    string            `json:"sessionState"`
}

// Invocation is the 3-tuple [name, args, callId].
type Invocation struct {
	Name   string
	Args   map[string]any
	CallID string
}

// MarshalJSON encodes an Invocation as [name, args, callId].
func (inv Invocation) MarshalJSON() ([]byte, error) {
	return json.Marshal([]any{inv.Name, inv.Args, inv.CallID})
}

// UnmarshalJSON decodes an Invocation from [name, args, callId].
func (inv *Invocation) UnmarshalJSON(data []byte) error {
	var raw []json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	if len(raw) != 3 {
		return json.Unmarshal(data, &struct{}{})
	}
	if err := json.Unmarshal(raw[0], &inv.Name); err != nil {
		return err
	}
	if err := json.Unmarshal(raw[1], &inv.Args); err != nil {
		return err
	}
	if inv.Args == nil {
		inv.Args = map[string]any{}
	}
	return json.Unmarshal(raw[2], &inv.CallID)
}

// SetError describes a per-object error in */set responses.
type SetError struct {
	Type        string `json:"type"`
	Description string `json:"description,omitempty"`
}

func errorInvocation(callID, errType, desc string) Invocation {
	args := map[string]any{"type": errType}
	if desc != "" {
		args["description"] = desc
	}
	return Invocation{Name: "error", Args: args, CallID: callID}
}

func getStringArg(args map[string]any, key string) string {
	v, ok := args[key].(string)
	if !ok {
		return ""
	}
	return v
}

func getStringSliceArg(args map[string]any, key string) ([]string, bool) {
	raw, exists := args[key]
	if !exists || raw == nil {
		return nil, false
	}
	arr, ok := raw.([]any)
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out, true
}

func getIntArg(args map[string]any, key string, fallback int) int {
	v, ok := args[key].(float64)
	if !ok {
		return fallback
	}
	return int(v)
}

func getBoolArg(args map[string]any, key string) bool {
	v, ok := args[key].(bool)
	return ok && v
}

func getMapArg(args map[string]any, key string) map[string]any {
	v, ok := args[key].(map[string]any)
	if !ok {
		return nil
	}
	return v
}
