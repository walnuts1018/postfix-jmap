import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/all/inbox")({
  ssr: false,
  component: AllInboxRoute,
});

function AllInboxRoute() {
  const params = useParams({ strict: false });
  return (
    <>
      <MailWorkspacePage mode="all-inbox" accountId={params.accountId} threadId={params.threadId} />
      <Outlet />
    </>
  );
}
