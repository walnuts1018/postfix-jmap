import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/$accountId/$mailboxId/$threadId")({
  ssr: false,
  component: MailboxThreadRoute,
});

function MailboxThreadRoute() {
  const { accountId, mailboxId, threadId } = Route.useParams();
  return (
    <MailWorkspacePage
      mode="mailbox"
      accountId={accountId}
      mailboxId={mailboxId}
      threadId={threadId}
    />
  );
}
