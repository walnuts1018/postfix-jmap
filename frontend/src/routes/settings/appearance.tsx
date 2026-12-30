import { createFileRoute } from "@tanstack/react-router";

import { AppearanceSettingsPage } from "#/pages/settings";

export const Route = createFileRoute("/settings/appearance")({
  ssr: false,
  component: AppearanceSettingsPage,
});
