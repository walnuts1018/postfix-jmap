import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

interface AllInboxSearch {
  mailto?: string;
  compose?: string;
  shareTitle?: string;
  shareText?: string;
  shareUrl?: string;
}

export const Route = createFileRoute("/mail/all/inbox")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): AllInboxSearch => ({
    mailto: typeof search.mailto === "string" ? search.mailto : undefined,
    compose: typeof search.compose === "string" ? search.compose : undefined,
    shareTitle: typeof search.shareTitle === "string" ? search.shareTitle : undefined,
    shareText: typeof search.shareText === "string" ? search.shareText : undefined,
    shareUrl: typeof search.shareUrl === "string" ? search.shareUrl : undefined,
  }),
  component: AllInboxRoute,
});

function AllInboxRoute() {
  const params = useParams({ strict: false });
  const search = Route.useSearch();
  return (
    <>
      <MailWorkspacePage
        mode="all-inbox"
        accountId={params.accountId}
        threadId={params.threadId}
        launchMailto={search.mailto}
        launchCompose={search.compose}
        shareTitle={search.shareTitle}
        shareText={search.shareText}
        shareUrl={search.shareUrl}
      />
      <Outlet />
    </>
  );
}
