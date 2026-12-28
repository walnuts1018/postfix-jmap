import { createFileRoute } from "@tanstack/react-router";

import { AccountsPage } from "#/pages/accounts";

export const Route = createFileRoute("/accounts")({
  head: () => ({
    meta: [{ title: "Accounts | walnuts-mail" }],
  }),
  component: AccountsPage,
});
