import type { InfiniteData } from "@tanstack/react-query";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useUndoSnackbar } from "#/app/providers";
import { THREADS_QUERY_KEY, THREAD_DETAIL_QUERY_KEY } from "#/entities/mail";
import {
  destroyEmails,
  type JMAPMailbox,
  moveEmailsToMailbox,
  type ThreadListItemData,
  updateEmailsKeywords,
} from "#/shared/api";

interface ThreadInfinitePage {
  items: ThreadListItemData[];
  total: number | null;
  nextPosition: number | null;
}

function isThreadInfiniteData(value: unknown): value is InfiniteData<ThreadInfinitePage> {
  if (typeof value !== "object" || value === null) return false;
  if (!("pages" in value) || !("pageParams" in value)) return false;
  return Array.isArray(value.pages) && Array.isArray(value.pageParams);
}

function itemMatchesTargetSet(item: ThreadListItemData, targetSet: Set<string>): boolean {
  if (targetSet.has(`${item.accountId}::${item.email.id}`)) return true;
  for (const id of item.threadEmailIds) {
    if (targetSet.has(`${item.accountId}::${id}`)) return true;
  }
  return false;
}

function removeIdsFromCache(
  queryClient: ReturnType<typeof useQueryClient>,
  targets: Map<string, string[]>,
): Array<[readonly unknown[], unknown]> {
  const snapshots: Array<[readonly unknown[], unknown]> = [];
  const targetSet = new Set<string>();
  for (const [accountId, ids] of targets.entries()) {
    for (const id of ids) targetSet.add(`${accountId}::${id}`);
  }

  for (const [key, data] of queryClient.getQueriesData({ queryKey: THREADS_QUERY_KEY })) {
    if (!data) continue;
    snapshots.push([key, data]);
    if (isThreadInfiniteData(data)) {
      let removedTotal = 0;
      const pages = data.pages.map((page) => {
        const filtered = page.items.filter((item) => !itemMatchesTargetSet(item, targetSet));
        removedTotal += page.items.length - filtered.length;
        return { ...page, items: filtered };
      });
      const updatedPages = pages.map((page) =>
        page.total !== null ? { ...page, total: Math.max(0, page.total - removedTotal) } : page,
      );
      queryClient.setQueryData(key, { ...data, pages: updatedPages });
    }
  }
  return snapshots;
}

function patchKeywordsInCache(
  queryClient: ReturnType<typeof useQueryClient>,
  accountId: string,
  emailIds: string[],
  patch: Record<string, boolean>,
): void {
  const idSet = new Set(emailIds);
  const updateItem = (item: ThreadListItemData): ThreadListItemData => {
    if (item.accountId !== accountId) return item;
    const matches = idSet.has(item.email.id) || item.threadEmailIds.some((id) => idSet.has(id));
    if (!matches) return item;
    const nextKeywords = { ...item.email.keywords };
    for (const [k, v] of Object.entries(patch)) {
      if (v) nextKeywords[k] = true;
      else delete nextKeywords[k];
    }
    return { ...item, email: { ...item.email, keywords: nextKeywords } };
  };

  for (const [key, data] of queryClient.getQueriesData({ queryKey: THREADS_QUERY_KEY })) {
    if (!data) continue;
    if (isThreadInfiniteData(data)) {
      queryClient.setQueryData(key, {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map(updateItem),
        })),
      });
    }
  }
}

const MAIL_SYNC_CHANNEL = "walnuts-mail";

export function notifyMailTabsInvalidate(): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(MAIL_SYNC_CHANNEL);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel.postMessage({ type: "invalidate" });
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts.
  }
}

export function useOptimisticMailActions(mailboxesByAccount: Record<string, JMAPMailbox[]>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { scheduleUndoableAction, showMessage } = useUndoSnackbar();

  const invalidateAll = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
    void queryClient.invalidateQueries({ queryKey: THREAD_DETAIL_QUERY_KEY });
    notifyMailTabsInvalidate();
  }, [queryClient]);

  const setKeywords = useCallback(
    async (accountId: string, emailIds: string[], patch: Record<string, boolean>) => {
      if (emailIds.length === 0) return;
      patchKeywordsInCache(queryClient, accountId, emailIds, patch);
      try {
        await updateEmailsKeywords(accountId, emailIds, patch);
        void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
        void queryClient.invalidateQueries({ queryKey: THREAD_DETAIL_QUERY_KEY });
        notifyMailTabsInvalidate();
      } catch (err) {
        invalidateAll();
        showMessage(err instanceof Error ? err.message : "Failed to update messages");
      }
    },
    [invalidateAll, queryClient, showMessage],
  );

  const archiveEmails = useCallback(
    (grouped: Map<string, string[]>, onDone?: () => void) => {
      let totalCount = 0;
      for (const ids of grouped.values()) totalCount += ids.length;
      if (totalCount === 0) return;

      let snapshots: Array<[readonly unknown[], unknown]> = [];
      scheduleUndoableAction({
        message: t("mail.undo.archived", { count: totalCount }),
        onOptimistic: () => {
          snapshots = removeIdsFromCache(queryClient, grouped);
          onDone?.();
        },
        onUndo: () => {
          for (const [key, data] of snapshots) {
            queryClient.setQueryData(key, data);
          }
        },
        onCommit: async () => {
          for (const [accountId, ids] of grouped.entries()) {
            const mbs = mailboxesByAccount[accountId] ?? [];
            const archiveMb = mbs.find((mb) => mb.role === "archive");
            if (archiveMb) {
              await moveEmailsToMailbox(accountId, ids, archiveMb.id);
            }
          }
          invalidateAll();
        },
      });
    },
    [invalidateAll, mailboxesByAccount, queryClient, scheduleUndoableAction, t],
  );

  const trashEmails = useCallback(
    (grouped: Map<string, string[]>, onDone?: () => void) => {
      let totalCount = 0;
      for (const ids of grouped.values()) totalCount += ids.length;
      if (totalCount === 0) return;

      let snapshots: Array<[readonly unknown[], unknown]> = [];
      scheduleUndoableAction({
        message: t("mail.undo.trashed", { count: totalCount }),
        onOptimistic: () => {
          snapshots = removeIdsFromCache(queryClient, grouped);
          onDone?.();
        },
        onUndo: () => {
          for (const [key, data] of snapshots) {
            queryClient.setQueryData(key, data);
          }
        },
        onCommit: async () => {
          for (const [accountId, ids] of grouped.entries()) {
            const mbs = mailboxesByAccount[accountId] ?? [];
            const trashMb = mbs.find((mb) => mb.role === "trash");
            if (trashMb) {
              await moveEmailsToMailbox(accountId, ids, trashMb.id);
            } else {
              await destroyEmails(accountId, ids);
            }
          }
          invalidateAll();
        },
      });
    },
    [invalidateAll, mailboxesByAccount, queryClient, scheduleUndoableAction, t],
  );

  const moveToMailbox = useCallback(
    (accountId: string, emailIds: string[], targetMailboxId: string, onDone?: () => void) => {
      if (emailIds.length === 0) return;
      const grouped = new Map([[accountId, emailIds]]);
      let snapshots: Array<[readonly unknown[], unknown]> = [];
      scheduleUndoableAction({
        message: t("mail.undo.moved", { count: emailIds.length }),
        onOptimistic: () => {
          snapshots = removeIdsFromCache(queryClient, grouped);
          onDone?.();
        },
        onUndo: () => {
          for (const [key, data] of snapshots) {
            queryClient.setQueryData(key, data);
          }
        },
        onCommit: async () => {
          await moveEmailsToMailbox(accountId, emailIds, targetMailboxId);
          invalidateAll();
        },
      });
    },
    [invalidateAll, queryClient, scheduleUndoableAction, t],
  );

  const deletePermanently = useCallback(
    (grouped: Map<string, string[]>, onDone?: () => void) => {
      let totalCount = 0;
      for (const ids of grouped.values()) totalCount += ids.length;
      if (totalCount === 0) return;

      let snapshots: Array<[readonly unknown[], unknown]> = [];
      scheduleUndoableAction({
        message: t("mail.undo.deleted", { count: totalCount }),
        onOptimistic: () => {
          snapshots = removeIdsFromCache(queryClient, grouped);
          onDone?.();
        },
        onUndo: () => {
          for (const [key, data] of snapshots) {
            queryClient.setQueryData(key, data);
          }
        },
        onCommit: async () => {
          for (const [accountId, ids] of grouped.entries()) {
            await destroyEmails(accountId, ids);
          }
          invalidateAll();
        },
      });
    },
    [invalidateAll, queryClient, scheduleUndoableAction, t],
  );

  return {
    setKeywords,
    archiveEmails,
    trashEmails,
    moveToMailbox,
    deletePermanently,
    invalidateAll,
  };
}
