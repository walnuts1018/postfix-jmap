import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/all/inbox/$accountId/$threadId")({
  ssr: false,
  component: AllInboxThreadRoute,
});

function AllInboxThreadRoute() {
  const { accountId, threadId } = Route.useParams();
  return <MailWorkspacePage mode="all-inbox" accountId={accountId} threadId={threadId} />;
}
