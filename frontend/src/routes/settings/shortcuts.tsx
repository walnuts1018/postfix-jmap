import { createFileRoute } from "@tanstack/react-router";

import { ShortcutsSettingsPage } from "#/pages/settings";

export const Route = createFileRoute("/settings/shortcuts")({
  ssr: false,
  component: ShortcutsSettingsPage,
});
