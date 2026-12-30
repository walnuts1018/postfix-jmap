import { useQuery } from "@tanstack/react-query";

import { type JMAPMailbox, listAllMailboxes, listMailboxes } from "#/shared/api";

export const ALL_MAILBOXES_QUERY_KEY = ["mailboxes", "all"] as const;

export function mailboxesQueryKey(accountId: string) {
  return ["mailboxes", accountId] as const;
}

const ROLE_ORDER = ["inbox", "drafts", "sent", "archive", "junk", "trash"];

export function sortMailboxes(mailboxes: JMAPMailbox[]): JMAPMailbox[] {
  return mailboxes.toSorted((a, b) => {
    const aIdx = a.role ? ROLE_ORDER.indexOf(a.role) : -1;
    const bIdx = b.role ? ROLE_ORDER.indexOf(b.role) : -1;
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });
}

export function getMailboxIcon(role: string | null): string {
  switch (role) {
    case "inbox":
      return "inbox";
    case "drafts":
      return "drafts";
    case "sent":
      return "send";
    case "archive":
      return "archive";
    case "junk":
      return "report";
    case "trash":
      return "delete";
    case null:
    default:
      return "folder";
  }
}

export function findMailboxByRole(
  mailboxes: JMAPMailbox[] | undefined,
  role: string,
): JMAPMailbox | undefined {
  return mailboxes?.find((mb) => mb.role === role);
}

export function useMailboxesQuery(accountId: string) {
  return useQuery({
    queryKey: mailboxesQueryKey(accountId),
    queryFn: () => listMailboxes(accountId),
    enabled: Boolean(accountId),
    staleTime: 30_000,
  });
}

export function useAllMailboxesQuery(accountIds: string[]) {
  const key = accountIds.toSorted().join(",");
  return useQuery({
    queryKey: [...ALL_MAILBOXES_QUERY_KEY, key],
    queryFn: () => listAllMailboxes(accountIds),
    enabled: accountIds.length > 0,
    staleTime: 30_000,
  });
}
