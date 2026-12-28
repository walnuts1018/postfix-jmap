# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TanStack Start, React, TypeScript, Tailwind CSS, shadcn/ui, Go, PostgreSQL, SeaweedFS, RabbitMQ, Valkey, ZITADEL, Postfix, and Rspamd as specified in the project design brief.

## Users

People using one ZITADEL identity to own or access multiple independent `@walnuts.dev` mailboxes, plus authorized system services sending notification mail.

## Product Purpose

Provide independent mailboxes on `walnuts.dev` with JMAP clients and a custom webmail interface, and deliver system notifications through the same Postfix and Amazon SES outbound path.

## Capabilities and Constraints

- ZITADEL is the only identity provider. Mailbox addresses are independent from ZITADEL profile email addresses.
- Users can issue multiple addresses and share mailboxes with delegated or read-only access.
- Mail is stored in the on-premises PostgreSQL and SeaweedFS services. Email forwarding is not part of the product.
- JMAP is available to web and native clients. System mail uses the internal SMTP submission service.
- Amazon SES is the only external mail relay. All other product services run in the on-premises Kubernetes cluster.
- The browser uses a backend-for-frontend so ZITADEL tokens are not stored in browser local storage.
- The interface must safely render untrusted HTML mail and block external images by default.
- Open implementation decisions include the exact supported browser floor and operational production rollout sequence.

## Evidence on Hand

The product behavior and technical constraints are specified in `~/Downloads/walnuts_mail_design.md`. No approved visual mockup, customer testimonial, or product logo was supplied.

## Product Principles

- One identity can access multiple independent mailboxes.
- Human and system outbound messages share one delivery pipeline.
- Standard JMAP clients remain supported alongside the custom web interface.
- Mail data stays in the on-premises cluster, with Amazon SES as the external relay.
- Authentication tokens stay on the server side of the webmail boundary.
