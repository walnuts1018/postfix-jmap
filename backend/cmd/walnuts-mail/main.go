package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/SherClockHolmes/webpush-go"
	"github.com/emersion/go-smtp"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stephenafamo/bob"
	"github.com/stephenafamo/bob/dialect/psql"
	"github.com/stephenafamo/bob/dialect/psql/sm"
	bobpgx "github.com/stephenafamo/bob/drivers/pgx"
	"github.com/stephenafamo/scan"
	"github.com/valkey-io/valkey-go"
	"golang.org/x/sync/errgroup"

	"github.com/walnuts1018/postfix-jmap/internal/auth"
	"github.com/walnuts1018/postfix-jmap/internal/config"
	"github.com/walnuts1018/postfix-jmap/internal/controlplane"
	"github.com/walnuts1018/postfix-jmap/internal/domain"
	"github.com/walnuts1018/postfix-jmap/internal/ingress"
	"github.com/walnuts1018/postfix-jmap/internal/jmap"
	"github.com/walnuts1018/postfix-jmap/internal/mq"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
	"github.com/walnuts1018/postfix-jmap/internal/storage/s3"
	"github.com/walnuts1018/postfix-jmap/internal/telemetry"
	"github.com/walnuts1018/postfix-jmap/internal/worker"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: walnuts-mail <api|ingress|worker|migrate|vapid-keygen> [args]")
		os.Exit(2)
	}
	cmd := os.Args[1]
	if cmd == "vapid-keygen" {
		priv, pub, err := webpush.GenerateVAPIDKeys()
		if err != nil {
			fmt.Fprintf(os.Stderr, "generate vapid keys: %v\n", err)
			os.Exit(1)
		}
		_, _ = fmt.Fprintf(os.Stdout, "VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", pub, priv)
		return
	}
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintf(os.Stderr, "load config: %v\n", err)
		os.Exit(1)
	}
	telemetry.NewLogger(cfg.LogLevel, "walnuts-mail-"+cmd)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	switch cmd {
	case "api":
		err = runAPI(ctx, cfg)
	case "ingress":
		err = runIngress(ctx, cfg)
	case "worker":
		err = runWorker(ctx, cfg)
	case "migrate":
		err = runMigrate(ctx, cfg, os.Args[2:])
	default:
		err = fmt.Errorf("unknown subcommand: %s", cmd)
	}
	if err != nil && !errors.Is(err, context.Canceled) {
		slog.Error("fatal error", "cmd", cmd, "err", err)
		os.Exit(1)
	}
}

func runAPI(ctx context.Context, cfg config.Config) error {
	if err := cfg.ValidateAPI(); err != nil {
		return err
	}
	metrics, shutdownOTel, err := telemetry.Setup(ctx, "walnuts-mail-api", cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	defer func() { _ = shutdownOTel(ctx) }()

	db, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()

	s3Store, err := s3.NewStore(ctx, s3.Config{
		Endpoint:        cfg.S3Endpoint,
		Region:          cfg.S3Region,
		Bucket:          cfg.S3Bucket,
		AccessKeyID:     cfg.S3AccessKeyID,
		SecretAccessKey: cfg.S3SecretAccessKey,
		UsePathStyle:    cfg.S3UsePathStyle,
	})
	if err != nil {
		return err
	}

	vk := connectValkeyOptional(cfg.ValkeyURL)
	if vk != nil {
		defer vk.Close()
	}
	rl := auth.NewRateLimiter(vk)

	jwtVerifier, err := auth.NewJWTVerifier(ctx, cfg.ZitadelJWKSURL, cfg.ZitadelIssuer, cfg.ZitadelProjectID)
	if err != nil {
		return err
	}
	authMW := auth.NewMiddleware(jwtVerifier, cfg.PublicJMAPBaseURL, domain.RoleMailUser)

	hub := jmap.NewHub()
	jmapSrv := jmap.NewServer(cfg, db, s3Store, rl, hub, metrics)
	cpSrv := controlplane.NewServer(db, rl, cfg.MailDomain, cfg.ReservedLocalParts, cfg.CreateAcctPerHour)
	if cfg.VAPIDPublicKey != "" && cfg.VAPIDPrivateKey != "" {
		cpSrv.SetVAPIDPublicKey(cfg.VAPIDPublicKey)
	}

	if cfg.RabbitMQURL != "" {
		go subscribeStateChanges(ctx, cfg.RabbitMQURL, cfg.PodName, hub)
	}

	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
	r.Get("/readyz", func(w http.ResponseWriter, req *http.Request) {
		if err := db.Ping(req.Context()); err != nil {
			http.Error(w, "db not ready", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	jmapSrv.MountPublic(r)
	r.Group(func(pr chi.Router) {
		pr.Use(authMW.RequireAuth)
		jmapSrv.MountAuthenticated(pr)
		pr.Route("/api/v1", cpSrv.Mount)
	})

	srv := &http.Server{
		Addr:              cfg.APIListenAddr,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	slog.Info("starting api server", "addr", cfg.APIListenAddr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func runIngress(ctx context.Context, cfg config.Config) error {
	if err := cfg.ValidateIngress(); err != nil {
		return err
	}
	metrics, shutdownOTel, err := telemetry.Setup(ctx, "walnuts-mail-ingress", cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	defer func() { _ = shutdownOTel(ctx) }()

	db, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()

	s3Store, err := s3.NewStore(ctx, s3.Config{
		Endpoint:        cfg.S3Endpoint,
		Region:          cfg.S3Region,
		Bucket:          cfg.S3Bucket,
		AccessKeyID:     cfg.S3AccessKeyID,
		SecretAccessKey: cfg.S3SecretAccessKey,
		UsePathStyle:    cfg.S3UsePathStyle,
	})
	if err != nil {
		return err
	}

	vk := connectValkeyOptional(cfg.ValkeyURL)
	if vk != nil {
		defer vk.Close()
	}
	rl := auth.NewRateLimiter(vk)

	jwtVerifier, err := auth.NewJWTVerifier(ctx, cfg.ZitadelJWKSURL, cfg.ZitadelIssuer, cfg.ZitadelProjectID)
	if err != nil {
		return err
	}
	patVerifier := auth.NewPATVerifier(
		cfg.ZitadelIntrospectURL,
		cfg.ZitadelIntrospectClientID,
		cfg.ZitadelIntrospectSecret,
		cfg.ZitadelAdminAPIURL,
		cfg.ZitadelAdminToken,
		cfg.ZitadelProjectID,
		cfg.PATCacheTTL,
		vk,
	)

	lmtpSrv := smtp.NewServer(ingress.NewLMTPBackend(db, s3Store, metrics))
	lmtpSrv.LMTP = true
	lmtpSrv.Addr = cfg.LMTPListenAddr
	lmtpSrv.Domain = cfg.MailDomain
	lmtpSrv.MaxMessageBytes = cfg.MaxMessageSizeBytes
	lmtpSrv.AllowInsecureAuth = true

	subSrv := smtp.NewServer(ingress.NewSubmissionBackend(cfg, db, s3Store, jwtVerifier, patVerifier, rl))
	subSrv.Addr = cfg.SubmissionListenAddr
	subSrv.Domain = cfg.MailDomain
	subSrv.MaxMessageBytes = cfg.MaxMessageSizeBytes
	if cfg.IngressTLSCertFile != "" && cfg.IngressTLSKeyFile != "" {
		cert, err := tls.LoadX509KeyPair(cfg.IngressTLSCertFile, cfg.IngressTLSKeyFile)
		if err != nil {
			return fmt.Errorf("load ingress tls cert: %w", err)
		}
		subSrv.TLSConfig = &tls.Config{
			Certificates: []tls.Certificate{cert},
			MinVersion:   tls.VersionTLS12,
		}
	} else {
		subSrv.AllowInsecureAuth = true
	}

	var lc net.ListenConfig
	g, gctx := errgroup.WithContext(ctx)
	g.Go(func() error {
		slog.Info("starting lmtp server", "addr", cfg.LMTPListenAddr)
		ln, err := lc.Listen(gctx, "tcp", cfg.LMTPListenAddr)
		if err != nil {
			return err
		}
		go func() {
			<-gctx.Done()
			_ = lmtpSrv.Close()
		}()
		if err := lmtpSrv.Serve(ln); err != nil && !errors.Is(err, smtp.ErrServerClosed) {
			return err
		}
		return nil
	})
	g.Go(func() error {
		slog.Info("starting submission server", "addr", cfg.SubmissionListenAddr)
		ln, err := lc.Listen(gctx, "tcp", cfg.SubmissionListenAddr)
		if err != nil {
			return err
		}
		go func() {
			<-gctx.Done()
			_ = subSrv.Close()
		}()
		if err := subSrv.Serve(ln); err != nil && !errors.Is(err, smtp.ErrServerClosed) {
			return err
		}
		return nil
	})
	return g.Wait()
}

func runWorker(ctx context.Context, cfg config.Config) error {
	if err := cfg.ValidateWorker(); err != nil {
		return err
	}
	metrics, shutdownOTel, err := telemetry.Setup(ctx, "walnuts-mail-worker", cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	defer func() { _ = shutdownOTel(ctx) }()

	db, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()

	s3Store, err := s3.NewStore(ctx, s3.Config{
		Endpoint:        cfg.S3Endpoint,
		Region:          cfg.S3Region,
		Bucket:          cfg.S3Bucket,
		AccessKeyID:     cfg.S3AccessKeyID,
		SecretAccessKey: cfg.S3SecretAccessKey,
		UsePathStyle:    cfg.S3UsePathStyle,
	})
	if err != nil {
		return err
	}

	conn, err := mq.NewClient(cfg.RabbitMQURL).Dial()
	if err != nil {
		return fmt.Errorf("connect rabbitmq: %w", err)
	}
	defer func() { _ = conn.Close() }()

	pubCh, err := conn.Channel()
	if err != nil {
		return err
	}
	defer func() { _ = pubCh.Close() }()
	if err := mq.DeclareTopology(pubCh); err != nil {
		return err
	}

	subCh, err := conn.Channel()
	if err != nil {
		return err
	}
	defer func() { _ = subCh.Close() }()

	outbox := worker.NewOutboxPoller(db, pubCh, cfg.OutboxPollPeriod, metrics)
	delivery := worker.NewDeliveryWorker(db, s3Store, cfg.PostfixRelayAddr, cfg.MailDomain, subCh, metrics)

	blobGC := worker.NewBlobGC(db, s3Store, 6*time.Hour, 24*time.Hour)
	slog.Info("starting worker", "relay", cfg.PostfixRelayAddr)
	g, gctx := errgroup.WithContext(ctx)
	g.Go(func() error { return blobGC.Run(gctx) })
	g.Go(func() error { return outbox.Run(gctx) })
	g.Go(func() error { return delivery.Run(gctx) })
	if cfg.VAPIDPublicKey != "" && cfg.VAPIDPrivateKey != "" {
		pushCh, err := conn.Channel()
		if err != nil {
			return err
		}
		defer func() { _ = pushCh.Close() }()
		pushWorker := worker.NewPushWorker(db, pushCh, cfg.VAPIDPublicKey, cfg.VAPIDPrivateKey, cfg.VAPIDSubscriber)
		slog.Info("starting push worker")
		g.Go(func() error { return pushWorker.Run(gctx) })
	}
	return g.Wait()
}

func runMigrate(ctx context.Context, cfg config.Config, args []string) error {
	if cfg.DatabaseURL == "" {
		return errors.New("DATABASE_URL is required")
	}
	direction := "up"
	if len(args) > 0 {
		direction = args[0]
	}
	db, err := postgres.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()

	lockConn, err := db.Pool().Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire migration lock connection: %w", err)
	}
	lockExecutor := bobpgx.NewPoolConn(lockConn)
	lockQuery := psql.Select(sm.Columns(psql.F("pg_advisory_lock", psql.Arg(int64(0x57414c4e555453)))))
	if _, err := bob.Exec(ctx, lockExecutor, lockQuery); err != nil {
		lockConn.Release()
		return fmt.Errorf("acquire migration lock: %w", err)
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		unlockQuery := psql.Select(sm.Columns(psql.F("pg_advisory_unlock", psql.Arg(int64(0x57414c4e555453)))))
		unlocked, err := bob.One(unlockCtx, lockExecutor, unlockQuery, scan.SingleColumnMapper[bool])
		if err != nil || !unlocked {
			slog.Error("failed to release migration lock", "err", err)
			_ = lockConn.Conn().Close(unlockCtx)
			return
		}
		lockConn.Release()
	}()

	sqlDB := stdlib.OpenDBFromPool(db.Pool())
	defer func() { _ = sqlDB.Close() }()

	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	migrationsDir := os.Getenv("MIGRATIONS_DIR")
	if migrationsDir == "" {
		migrationsDir = "migrations"
	}
	return goose.RunContext(ctx, direction, sqlDB, migrationsDir)
}

func connectValkeyOptional(rawURL string) valkey.Client {
	if rawURL == "" {
		return nil
	}
	opt, err := valkey.ParseURL(rawURL)
	if err != nil {
		slog.Warn("invalid VALKEY_URL; continuing without cache", "err", err)
		return nil
	}
	c, err := valkey.NewClient(opt)
	if err != nil {
		slog.Warn("valkey connect failed; continuing without cache", "err", err)
		return nil
	}
	return c
}

func subscribeStateChanges(ctx context.Context, amqpURL, podName string, hub *jmap.Hub) {
	for {
		if ctx.Err() != nil {
			return
		}
		conn, err := mq.NewClient(amqpURL).Dial()
		if err != nil {
			slog.Warn("state change subscriber dial failed; retrying", "err", err)
			time.Sleep(3 * time.Second)
			continue
		}
		ch, err := conn.Channel()
		if err != nil {
			_ = conn.Close()
			time.Sleep(3 * time.Second)
			continue
		}
		if err := mq.DeclareTopology(ch); err != nil {
			_ = ch.Close()
			_ = conn.Close()
			time.Sleep(3 * time.Second)
			continue
		}
		qName, err := mq.BindStateChangeQueue(ch, podName)
		if err != nil {
			_ = ch.Close()
			_ = conn.Close()
			time.Sleep(3 * time.Second)
			continue
		}
		msgs, err := ch.Consume(qName, "", true, true, false, false, nil)
		if err != nil {
			_ = ch.Close()
			_ = conn.Close()
			time.Sleep(3 * time.Second)
			continue
		}
		for {
			select {
			case <-ctx.Done():
				_ = ch.Close()
				_ = conn.Close()
				return
			case msg, open := <-msgs:
				if !open {
					_ = ch.Close()
					_ = conn.Close()
					goto reconnect
				}
				var evt domain.StateChangeEvent
				if err := json.Unmarshal(msg.Body, &evt); err == nil {
					hub.Broadcast(evt)
				}
			}
		}
	reconnect:
		time.Sleep(time.Second)
	}
}
