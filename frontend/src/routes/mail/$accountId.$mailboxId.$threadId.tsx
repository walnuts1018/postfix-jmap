import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/mail/$accountId/$mailboxId/$threadId")({
  ssr: false,
  component: () => null,
});
