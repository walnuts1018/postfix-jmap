import { createFileRoute } from "@tanstack/react-router";

import { AccountsSettingsPage } from "#/pages/settings";

export const Route = createFileRoute("/settings/accounts")({
  ssr: false,
  component: AccountsSettingsPage,
});
