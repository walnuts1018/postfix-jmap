package auth

import (
	"context"
	"fmt"
	"time"

	"github.com/valkey-io/valkey-go"
)

// RateLimiter applies fixed-window counters in Valkey with fail-open fallback.
type RateLimiter struct {
	valkey valkey.Client
}

// NewRateLimiter creates a RateLimiter. If client is nil, all checks allow traffic.
func NewRateLimiter(client valkey.Client) *RateLimiter {
	return &RateLimiter{valkey: client}
}

// Allow increments key and returns true when count <= limit within window.
// When Valkey is unavailable or unconfigured, it fails open so mail flow continues.
func (r *RateLimiter) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, error) {
	if r == nil || r.valkey == nil || limit <= 0 {
		return true, nil
	}
	count, err := r.valkey.Do(ctx, r.valkey.B().Incr().Key(key).Build()).AsInt64()
	if err != nil {
		return true, fmt.Errorf("valkey rate limit incr: %w", err)
	}
	if err := r.valkey.Do(ctx, r.valkey.B().Expire().Key(key).Seconds(int64(window.Seconds())).Nx().Build()).Error(); err != nil {
		return true, fmt.Errorf("valkey rate limit expire: %w", err)
	}
	return count <= int64(limit), nil
}
