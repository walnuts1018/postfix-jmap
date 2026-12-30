import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/mail/all/inbox/$accountId/$threadId")({
  ssr: false,
  component: () => null,
});
