import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

interface SearchParams {
  q?: string;
  accountId?: string;
  threadId?: string;
}

export const Route = createFileRoute("/mail/all/search")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    q: typeof search.q === "string" ? search.q : undefined,
    accountId: typeof search.accountId === "string" ? search.accountId : undefined,
    threadId: typeof search.threadId === "string" ? search.threadId : undefined,
  }),
  component: AllSearchRoute,
});

function AllSearchRoute() {
  const search = Route.useSearch();
  return (
    <MailWorkspacePage
      mode="all-search"
      initialSearch={search.q ?? ""}
      accountId={search.accountId}
      threadId={search.threadId}
    />
  );
}
