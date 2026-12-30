import { createFileRoute } from "@tanstack/react-router";

import { MailWorkspacePage } from "#/pages/mail";

export const Route = createFileRoute("/mail/all/inbox")({
  ssr: false,
  component: () => <MailWorkspacePage mode="all-inbox" />,
});
