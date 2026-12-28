package jmap

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

// Hub manages active WebSocket and SSE subscribers on a single API pod.
type Hub struct {
	mu      sync.RWMutex
	clients map[*subscriber]struct{}
}

type subscriber struct {
	sub      string
	accounts map[string]struct{}
	ch       chan domain.StateChangeEvent
}

// NewHub creates an empty push notification hub.
func NewHub() *Hub {
	return &Hub{clients: make(map[*subscriber]struct{})}
}

func (h *Hub) register(sub string, accounts map[string]struct{}) *subscriber {
	s := &subscriber{
		sub:      sub,
		accounts: accounts,
		ch:       make(chan domain.StateChangeEvent, 64),
	}
	h.mu.Lock()
	h.clients[s] = struct{}{}
	h.mu.Unlock()
	return s
}

func (h *Hub) unregister(s *subscriber) {
	h.mu.Lock()
	delete(h.clients, s)
	close(s.ch)
	h.mu.Unlock()
}

// Broadcast delivers a StateChangeEvent to all connected subscribers authorized for the account.
func (h *Hub) Broadcast(evt domain.StateChangeEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for s := range h.clients {
		if _, ok := s.accounts[evt.AccountID]; !ok {
			continue
		}
		select {
		case s.ch <- evt:
		default:
			slog.Warn("dropping slow subscriber state change", "sub", s.sub, "accountId", evt.AccountID)
		}
	}
}

func (s *Server) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		Subprotocols:       []string{"jmap"},
		InsecureSkipVerify: true,
	})
	if err != nil {
		return
	}
	defer func() { _ = conn.CloseNow() }()

	if s.metrics != nil {
		s.metrics.WSActiveConnections.Add(r.Context(), 1)
		defer s.metrics.WSActiveConnections.Add(context.WithoutCancel(r.Context()), -1)
	}

	accounts, err := s.db.ListAccountsForPrincipal(r.Context(), p.Sub)
	if err != nil {
		return
	}
	acctSet := make(map[string]struct{}, len(accounts))
	for _, a := range accounts {
		acctSet[a.ID] = struct{}{}
	}

	sub := s.hub.register(p.Sub, acctSet)
	defer s.hub.unregister(sub)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var writeMu sync.Mutex
	writeJSON := func(v any) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		return wsjson.Write(ctx, conn, v)
	}

	pushEnabled := false
	var pushMu sync.Mutex

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case evt, open := <-sub.ch:
				if !open {
					return
				}
				pushMu.Lock()
				enabled := pushEnabled
				pushMu.Unlock()
				if !enabled {
					continue
				}
				changedTypes := make(map[string]string, len(evt.Types))
				for _, t := range evt.Types {
					changedTypes[t] = evt.State
				}
				msg := map[string]any{
					"@type": "StateChange",
					"changed": map[string]any{
						evt.AccountID: changedTypes,
					},
				}
				if err := writeJSON(msg); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var env map[string]json.RawMessage
		if err := json.Unmarshal(data, &env); err != nil {
			continue
		}
		var msgType string
		if rawType, ok := env["@type"]; ok {
			_ = json.Unmarshal(rawType, &msgType)
		}
		switch msgType {
		case "WebSocketPushEnable":
			pushMu.Lock()
			pushEnabled = true
			pushMu.Unlock()
		case "WebSocketPushDisable":
			pushMu.Lock()
			pushEnabled = false
			pushMu.Unlock()
		case "Request":
			var req Request
			if err := json.Unmarshal(data, &req); err != nil {
				continue
			}
			var requestID string
			if rawID, ok := env["id"]; ok {
				_ = json.Unmarshal(rawID, &requestID)
			}
			resp := s.executeRequest(ctx, p, req)
			out := map[string]any{
				"@type":           "Response",
				"methodResponses": resp.MethodResponses,
				"createdIds":      resp.CreatedIDs,
				"sessionState":    resp.SessionState,
			}
			if requestID != "" {
				out["id"] = requestID
			}
			if err := writeJSON(out); err != nil {
				return
			}
		}
	}
}

func (s *Server) handleEventSource(w http.ResponseWriter, r *http.Request) {
	p, ok := auth.PrincipalFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	accounts, err := s.db.ListAccountsForPrincipal(r.Context(), p.Sub)
	if err != nil {
		http.Error(w, "failed to load accounts", http.StatusInternalServerError)
		return
	}
	acctSet := make(map[string]struct{}, len(accounts))
	for _, a := range accounts {
		acctSet[a.ID] = struct{}{}
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	sub := s.hub.register(p.Sub, acctSet)
	defer s.hub.unregister(sub)

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	closeAfterState := r.URL.Query().Get("closeafter") == "state"

	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			_, _ = w.Write([]byte("event: ping\ndata: {\"interval\":30}\n\n"))
			flusher.Flush()
		case evt, open := <-sub.ch:
			if !open {
				return
			}
			changedTypes := make(map[string]string, len(evt.Types))
			for _, t := range evt.Types {
				changedTypes[t] = evt.State
			}
			payload, err := json.Marshal(map[string]any{
				"@type": "StateChange",
				"changed": map[string]any{
					evt.AccountID: changedTypes,
				},
			})
			if err != nil {
				continue
			}
			_, _ = w.Write([]byte("event: state\ndata: "))
			_, _ = w.Write(payload)
			_, _ = w.Write([]byte("\n\n"))
			flusher.Flush()
			if closeAfterState {
				return
			}
		}
	}
}
