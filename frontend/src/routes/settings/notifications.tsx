import { createFileRoute } from "@tanstack/react-router";

import { NotificationsSettingsPage } from "#/pages/settings";

export const Route = createFileRoute("/settings/notifications")({
  ssr: false,
  component: NotificationsSettingsPage,
});
