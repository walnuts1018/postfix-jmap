package config

import (
	"net/url"
	"testing"
)

func TestLoadRabbitMQURLUsesGeneratedCredentialsAndVhost(t *testing.T) {
	t.Setenv("RABBITMQ_URL", "")
	t.Setenv("RABBITMQ_USERNAME", "mail user")
	t.Setenv("RABBITMQ_PASSWORD", "p@ss:/word")
	t.Setenv("RABBITMQ_HOST", "rabbitmq.example:5672")
	t.Setenv("RABBITMQ_VHOST", "walnuts-mail")

	parsed, err := url.Parse(loadRabbitMQURL())
	if err != nil {
		t.Fatal(err)
	}
	if parsed.Scheme != "amqp" || parsed.Host != "rabbitmq.example:5672" || parsed.Path != "/walnuts-mail" {
		t.Fatalf("unexpected RabbitMQ URL: %s", parsed)
	}
	username := parsed.User.Username()
	password, ok := parsed.User.Password()
	if !ok || username != "mail user" || password != "p@ss:/word" {
		t.Fatalf("generated credentials did not round-trip: %q %q", username, password)
	}
}
