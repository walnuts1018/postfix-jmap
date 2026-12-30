import { useQuery } from "@tanstack/react-query";

import { listAccounts, type MailAccount } from "#/shared/api";

export const ACCOUNTS_QUERY_KEY = ["accounts"] as const;

export interface AccountBadgeTone {
  bg: string;
  fg: string;
}

const ACCOUNT_TONE_VARS: AccountBadgeTone[] = [
  { bg: "var(--m3e-sys-color-primary-container)", fg: "var(--m3e-sys-color-on-primary-container)" },
  {
    bg: "var(--m3e-sys-color-tertiary-container)",
    fg: "var(--m3e-sys-color-on-tertiary-container)",
  },
  {
    bg: "var(--m3e-sys-color-secondary-container)",
    fg: "var(--m3e-sys-color-on-secondary-container)",
  },
  { bg: "var(--walnuts-badge-teal-bg)", fg: "var(--walnuts-badge-teal-fg)" },
  { bg: "var(--walnuts-badge-amber-bg)", fg: "var(--walnuts-badge-amber-fg)" },
  { bg: "var(--walnuts-badge-plum-bg)", fg: "var(--walnuts-badge-plum-fg)" },
];

export function getAccountBadgeTone(
  accountId: string,
  allAccounts: MailAccount[],
): AccountBadgeTone {
  const index = allAccounts.findIndex((a) => a.id === accountId);
  const slot =
    index >= 0
      ? index % ACCOUNT_TONE_VARS.length
      : hashString(accountId) % ACCOUNT_TONE_VARS.length;
  return ACCOUNT_TONE_VARS[slot] ?? ACCOUNT_TONE_VARS[0]!;
}

export function getAccountShortLabel(address: string): string {
  const local = address.split("@")[0] ?? address;
  return local.length > 14 ? `${local.slice(0, 12)}…` : local;
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function useAccountsQuery() {
  return useQuery({
    queryKey: ACCOUNTS_QUERY_KEY,
    queryFn: listAccounts,
    staleTime: 60_000,
  });
}
