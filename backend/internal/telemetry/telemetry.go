package telemetry

import (
	"context"
	"log/slog"
	"os"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/propagation"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.37.0"
)

// NewLogger configures structured JSON logging to stdout.
func NewLogger(level string, service string) *slog.Logger {
	var lvl slog.Level
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "debug":
		lvl = slog.LevelDebug
	case "warn", "warning":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		lvl = slog.LevelInfo
	}
	h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: lvl})
	logger := slog.New(h).With("service", service)
	slog.SetDefault(logger)
	return logger
}

// Metrics holds Prometheus/OTLP metrics exposed by walnuts-mail components.
type Metrics struct {
	InboundTotal        metric.Int64Counter
	OutboundDelivery    metric.Int64Counter
	OutboxLagSeconds    metric.Float64Gauge
	JMAPMethodDuration  metric.Float64Histogram
	WSActiveConnections metric.Int64UpDownCounter
}

// Setup configures OTel trace/metric providers when otlpEndpoint is provided.
func Setup(ctx context.Context, serviceName, otlpEndpoint string) (*Metrics, func(context.Context) error, error) {
	noopShutdown := func(context.Context) error { return nil }
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
		propagation.TraceContext{},
		propagation.Baggage{},
	))

	shutdowns := make([]func(context.Context) error, 0, 2)
	if otlpEndpoint != "" {
		res, err := resource.New(ctx,
			resource.WithAttributes(semconv.ServiceName(serviceName)),
		)
		if err != nil {
			return nil, noopShutdown, err
		}

		traceExp, err := otlptracehttp.New(ctx)
		if err != nil {
			return nil, noopShutdown, err
		}
		tp := sdktrace.NewTracerProvider(
			sdktrace.WithBatcher(traceExp),
			sdktrace.WithResource(res),
		)
		otel.SetTracerProvider(tp)
		shutdowns = append(shutdowns, tp.Shutdown)

		metricExp, err := otlpmetrichttp.New(ctx)
		if err != nil {
			return nil, tp.Shutdown, err
		}
		mp := sdkmetric.NewMeterProvider(
			sdkmetric.WithReader(sdkmetric.NewPeriodicReader(metricExp)),
			sdkmetric.WithResource(res),
		)
		otel.SetMeterProvider(mp)
		shutdowns = append(shutdowns, mp.Shutdown)
	}

	meter := otel.Meter("walnuts-mail")
	inboundTotal, err := meter.Int64Counter("mail_inbound_total")
	if err != nil {
		return nil, noopShutdown, err
	}
	outboundDelivery, err := meter.Int64Counter("mail_outbound_delivery_total")
	if err != nil {
		return nil, noopShutdown, err
	}
	outboxLag, err := meter.Float64Gauge("mail_outbox_lag_seconds")
	if err != nil {
		return nil, noopShutdown, err
	}
	jmapDuration, err := meter.Float64Histogram("jmap_method_duration_seconds")
	if err != nil {
		return nil, noopShutdown, err
	}
	wsConns, err := meter.Int64UpDownCounter("ws_active_connections")
	if err != nil {
		return nil, noopShutdown, err
	}

	shutdown := func(sctx context.Context) error {
		var firstErr error
		for _, fn := range shutdowns {
			if err := fn(sctx); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		return firstErr
	}

	return &Metrics{
		InboundTotal:        inboundTotal,
		OutboundDelivery:    outboundDelivery,
		OutboxLagSeconds:    outboxLag,
		JMAPMethodDuration:  jmapDuration,
		WSActiveConnections: wsConns,
	}, shutdown, nil
}
