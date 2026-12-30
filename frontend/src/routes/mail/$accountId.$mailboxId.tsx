import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/$accountId/$mailboxId")({
  ssr: false,
  component: MailboxRoute,
});

function MailboxRoute() {
  const { accountId, mailboxId } = Route.useParams();
  return <MailWorkspacePage mode="mailbox" accountId={accountId} mailboxId={mailboxId} />;
}
