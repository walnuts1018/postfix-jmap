import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

interface SearchParams {
  q?: string;
  threadId?: string;
}

export const Route = createFileRoute("/mail/$accountId/search")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    q: typeof search.q === "string" ? search.q : undefined,
    threadId: typeof search.threadId === "string" ? search.threadId : undefined,
  }),
  component: AccountSearchRoute,
});

function AccountSearchRoute() {
  const { accountId } = Route.useParams();
  const search = Route.useSearch();
  return (
    <MailWorkspacePage
      mode="account-search"
      accountId={accountId}
      initialSearch={search.q ?? ""}
      threadId={search.threadId}
    />
  );
}
