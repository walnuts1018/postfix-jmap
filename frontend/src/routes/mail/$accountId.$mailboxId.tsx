import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/$accountId/$mailboxId")({
  ssr: false,
  component: MailboxRoute,
});

function MailboxRoute() {
  const { accountId, mailboxId } = Route.useParams();
  const childParams = useParams({ strict: false });
  return (
    <>
      <MailWorkspacePage
        mode="mailbox"
        accountId={accountId}
        mailboxId={mailboxId}
        threadId={childParams.threadId}
      />
      <Outlet />
    </>
  );
}
