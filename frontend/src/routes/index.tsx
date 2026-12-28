import { createFileRoute } from "@tanstack/react-router";

import { MailPage } from "#/pages/mail";

function parseListFilter(value: unknown): MailRouteSearch["filter"] {
  switch (value) {
    case "all":
    case "unread":
    case "flagged":
    case "attachment":
      return value;
    default:
      return undefined;
  }
}

function parseMobilePanel(value: unknown): MailRouteSearch["panel"] {
  switch (value) {
    case "folders":
    case "messages":
    case "detail":
      return value;
    default:
      return undefined;
  }
}

export type MailRouteSearch = {
  account?: string;
  mailbox?: string;
  email?: string;
  q?: string;
  filter?: "all" | "unread" | "flagged" | "attachment";
  panel?: "folders" | "messages" | "detail";
};

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): MailRouteSearch => ({
    account: typeof search.account === "string" ? search.account : undefined,
    mailbox: typeof search.mailbox === "string" ? search.mailbox : undefined,
    email: typeof search.email === "string" ? search.email : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    filter: parseListFilter(search.filter),
    panel: parseMobilePanel(search.panel),
  }),
  component: MailPage,
});
