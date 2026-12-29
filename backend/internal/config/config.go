package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	defaultReservedLocalParts = "postmaster,abuse,hostmaster,webmaster,admin,administrator,root,noreply,no-reply,mailer-daemon,security,support,info,grafana,zitadel,auth,alert,alerts,system"
)

// Config holds runtime configuration loaded from environment variables.
type Config struct {
	// Common
	DatabaseURL  string
	LogLevel     string
	OTLPEndpoint string

	// S3 / SeaweedFS
	S3Endpoint        string
	S3Region          string
	S3Bucket          string
	S3AccessKeyID     string
	S3SecretAccessKey string
	S3UsePathStyle    bool

	// RabbitMQ
	RabbitMQURL string

	// Valkey
	ValkeyURL string

	// ZITADEL
	ZitadelIssuer             string
	ZitadelJWKSURL            string
	ZitadelProjectID          string
	ZitadelIntrospectURL      string
	ZitadelIntrospectClientID string
	ZitadelIntrospectSecret   string
	ZitadelAdminAPIURL        string
	ZitadelAdminToken         string
	PATCacheTTL               time.Duration

	// Domain & Policy
	MailDomain         string
	PublicJMAPBaseURL  string
	PublicJMAPWSURL    string
	WebOriginHost      string
	ReservedLocalParts map[string]struct{}

	// Web Push (VAPID)
	VAPIDPublicKey  string
	VAPIDPrivateKey string
	VAPIDSubscriber string

	// API Server
	APIListenAddr string

	// Ingress
	LMTPListenAddr       string
	SubmissionListenAddr string
	IngressTLSCertFile   string
	IngressTLSKeyFile    string
	MaxMessageSizeBytes  int64

	// Worker
	PostfixRelayAddr  string
	OutboxPollPeriod  time.Duration
	GCInterval        time.Duration
	BlobGCMinAge      time.Duration
	PodName           string
	HumanRatePerMin   int
	HumanRatePerHour  int
	SystemRatePerMin  int
	SystemRatePerHour int
	CreateAcctPerHour int
}

// Load reads environment variables into Config with safe defaults.
func Load() (Config, error) {
	cfg := Config{
		DatabaseURL:               envOr("DATABASE_URL", ""),
		LogLevel:                  envOr("LOG_LEVEL", "info"),
		OTLPEndpoint:              envOr("OTEL_EXPORTER_OTLP_ENDPOINT", ""),
		S3Endpoint:                envOr("S3_ENDPOINT", ""),
		S3Region:                  envOr("S3_REGION", "us-east-1"),
		S3Bucket:                  envOr("S3_BUCKET", "walnuts-mail-blobs"),
		S3AccessKeyID:             envOr("S3_ACCESS_KEY_ID", ""),
		S3SecretAccessKey:         envOr("S3_SECRET_ACCESS_KEY", ""),
		S3UsePathStyle:            envBool("S3_USE_PATH_STYLE", true),
		RabbitMQURL:               loadRabbitMQURL(),
		ValkeyURL:                 envOr("VALKEY_URL", ""),
		ZitadelIssuer:             strings.TrimRight(envOr("ZITADEL_ISSUER", ""), "/"),
		ZitadelJWKSURL:            envOr("ZITADEL_JWKS_URL", ""),
		ZitadelProjectID:          envOr("ZITADEL_PROJECT_ID", ""),
		ZitadelIntrospectURL:      envOr("ZITADEL_INTROSPECT_URL", ""),
		ZitadelIntrospectClientID: envOr("ZITADEL_INTROSPECT_CLIENT_ID", ""),
		ZitadelIntrospectSecret:   envOr("ZITADEL_INTROSPECT_CLIENT_SECRET", ""),
		ZitadelAdminAPIURL:        strings.TrimRight(envOr("ZITADEL_ADMIN_API_URL", ""), "/"),
		ZitadelAdminToken:         envOr("ZITADEL_ADMIN_TOKEN", ""),
		PATCacheTTL:               envDuration("PAT_CACHE_TTL", 60*time.Second),
		MailDomain:                strings.ToLower(envOr("MAIL_DOMAIN", "walnuts.dev")),
		WebOriginHost:             envOr("WEB_ORIGIN_HOST", "mail.walnuts.dev"),
		PublicJMAPBaseURL:         strings.TrimRight(envOr("PUBLIC_JMAP_BASE_URL", "https://jmap.walnuts.dev"), "/"),
		PublicJMAPWSURL:           envOr("PUBLIC_JMAP_WS_URL", "wss://jmap.walnuts.dev/jmap/ws"),
		ReservedLocalParts:        parseSet(defaultReservedLocalParts),
		VAPIDPublicKey:            envOr("VAPID_PUBLIC_KEY", ""),
		VAPIDPrivateKey:           envOr("VAPID_PRIVATE_KEY", ""),
		VAPIDSubscriber:           envOr("VAPID_SUBSCRIBER", ""),
		APIListenAddr:             envOr("API_LISTEN_ADDR", ":8080"),
		LMTPListenAddr:            envOr("LMTP_LISTEN_ADDR", ":2024"),
		SubmissionListenAddr:      envOr("SUBMISSION_LISTEN_ADDR", ":587"),
		IngressTLSCertFile:        envOr("INGRESS_TLS_CERT_FILE", ""),
		IngressTLSKeyFile:         envOr("INGRESS_TLS_KEY_FILE", ""),
		MaxMessageSizeBytes:       envInt64("MAX_MESSAGE_SIZE_BYTES", 26214400),
		PostfixRelayAddr:          envOr("POSTFIX_RELAY_ADDR", "postfix.mail.svc.cluster.local:10025"),
		OutboxPollPeriod:          envDuration("OUTBOX_POLL_PERIOD", 500*time.Millisecond),
		GCInterval:                envDuration("GC_INTERVAL", 24*time.Hour),
		BlobGCMinAge:              envDuration("BLOB_GC_MIN_AGE", 24*time.Hour),
		PodName:                   envOr("POD_NAME", hostnameOrDefault()),
		HumanRatePerMin:           envInt("RATE_LIMIT_HUMAN_PER_MIN", 30),
		HumanRatePerHour:          envInt("RATE_LIMIT_HUMAN_PER_HOUR", 200),
		SystemRatePerMin:          envInt("RATE_LIMIT_SYSTEM_PER_MIN", 60),
		SystemRatePerHour:         envInt("RATE_LIMIT_SYSTEM_PER_HOUR", 1000),
		CreateAcctPerHour:         envInt("RATE_LIMIT_CREATE_ACCOUNT_PER_HOUR", 20),
	}

	if extra := envOr("RESERVED_LOCAL_PARTS", ""); extra != "" {
		for k := range parseSet(extra) {
			cfg.ReservedLocalParts[k] = struct{}{}
		}
	}

	if cfg.ZitadelJWKSURL == "" && cfg.ZitadelIssuer != "" {
		cfg.ZitadelJWKSURL = cfg.ZitadelIssuer + "/oauth/v2/keys"
	}
	if cfg.ZitadelIntrospectURL == "" && cfg.ZitadelIssuer != "" {
		cfg.ZitadelIntrospectURL = cfg.ZitadelIssuer + "/oauth/v2/introspect"
	}
	if cfg.ZitadelAdminAPIURL == "" && cfg.ZitadelIssuer != "" {
		cfg.ZitadelAdminAPIURL = cfg.ZitadelIssuer
	}

	return cfg, nil
}

func loadRabbitMQURL() string {
	if value := envOr("RABBITMQ_URL", ""); value != "" {
		return value
	}
	username := envOr("RABBITMQ_USERNAME", "")
	password := envOr("RABBITMQ_PASSWORD", "")
	if username == "" || password == "" {
		return ""
	}
	host := envOr("RABBITMQ_HOST", "default.rabbitmq.svc.cluster.local:5672")
	vhost := strings.Trim(envOr("RABBITMQ_VHOST", "/"), "/")
	if vhost == "" {
		vhost = "/"
	}
	return (&url.URL{Scheme: "amqp", User: url.UserPassword(username, password), Host: host, Path: "/" + vhost}).String()
}

// ValidateAPI verifies required configuration for the api subcommand.
func (c Config) ValidateAPI() error {
	var errs []error
	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL is required"))
	}
	if c.S3Bucket == "" {
		errs = append(errs, errors.New("S3_BUCKET is required"))
	}
	if c.ZitadelIssuer == "" {
		errs = append(errs, errors.New("ZITADEL_ISSUER is required"))
	}
	if c.ZitadelProjectID == "" {
		errs = append(errs, errors.New("ZITADEL_PROJECT_ID is required"))
	}
	return errors.Join(errs...)
}

// ValidateIngress verifies required configuration for the ingress subcommand.
func (c Config) ValidateIngress() error {
	var errs []error
	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL is required"))
	}
	if c.S3Bucket == "" {
		errs = append(errs, errors.New("S3_BUCKET is required"))
	}
	if c.ZitadelIssuer == "" {
		errs = append(errs, errors.New("ZITADEL_ISSUER is required"))
	}
	if c.ZitadelProjectID == "" {
		errs = append(errs, errors.New("ZITADEL_PROJECT_ID is required"))
	}
	return errors.Join(errs...)
}

// ValidateWorker verifies required configuration for the worker subcommand.
func (c Config) ValidateWorker() error {
	var errs []error
	if c.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL is required"))
	}
	if c.S3Bucket == "" {
		errs = append(errs, errors.New("S3_BUCKET is required"))
	}
	if c.RabbitMQURL == "" {
		errs = append(errs, errors.New("RABBITMQ_URL is required"))
	}
	return errors.Join(errs...)
}

func envOr(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && strings.TrimSpace(v) != "" {
		return strings.TrimSpace(v)
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	v := envOr(key, "")
	if v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}

func envInt(key string, fallback int) int {
	v := envOr(key, "")
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return n
}

func envInt64(key string, fallback int64) int64 {
	v := envOr(key, "")
	if v == "" {
		return fallback
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return fallback
	}
	return n
}

func envDuration(key string, fallback time.Duration) time.Duration {
	v := envOr(key, "")
	if v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return fallback
	}
	return d
}

func parseSet(csv string) map[string]struct{} {
	out := make(map[string]struct{})
	for part := range strings.SplitSeq(csv, ",") {
		trimmed := strings.ToLower(strings.TrimSpace(part))
		if trimmed != "" {
			out[trimmed] = struct{}{}
		}
	}
	return out
}

func hostnameOrDefault() string {
	h, err := os.Hostname()
	if err != nil || h == "" {
		return fmt.Sprintf("pod-%d", time.Now().UnixNano())
	}
	return h
}
