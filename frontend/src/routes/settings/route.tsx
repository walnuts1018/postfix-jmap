import { createFileRoute, Outlet } from "@tanstack/react-router";

import { SettingsShell } from "#/pages/settings";

export const Route = createFileRoute("/settings")({
  ssr: false,
  component: () => (
    <SettingsShell>
      <Outlet />
    </SettingsShell>
  ),
});
