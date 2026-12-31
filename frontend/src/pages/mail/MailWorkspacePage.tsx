import {
  ListDetailPaneScaffold,
  LoadingIndicator,
  useListDetailPaneScaffoldNavigator,
  useWindowSizeClass,
} from "@kyralabs/m3exp-web/react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAccountsQuery } from "#/entities/account";
import {
  allInboxesQueryKey,
  buildReplyHeaders,
  mailboxThreadsQueryKey,
  searchThreadsQueryKey,
  THREAD_DETAIL_QUERY_KEY,
  threadMessagesQueryKey,
  THREADS_QUERY_KEY,
  useJmapEventSource,
} from "#/entities/mail";
import { useAllMailboxesQuery } from "#/entities/mailbox";
import { KeyboardShortcutsDialog, useMailKeyboardShortcuts } from "#/features/keyboard-shortcuts";
import { useOptimisticMailActions } from "#/features/mail-actions";
import {
  buildFilterFromSearch,
  parseSearchQuery,
  serializeFilterKey,
} from "#/features/mail-search";
import { useMailSelection } from "#/features/mail-selection";
import { useAppearancePrefs, useThemeMode } from "#/features/theme-switch";
import {
  type EmailQueryFilter,
  getThreadMessagesFull,
  type JMAPEmail,
  queryAllAccountsMail,
  queryThreadsWithEmails,
  type SwipeAction,
  type ThreadListItemData,
} from "#/shared/api";
import { parseMailtoUri } from "#/shared/lib";
import { EmptyState } from "#/shared/ui";
import { MailAppShell } from "#/widgets/app-shell";
import { type ComposerInitialState, ComposerSheet } from "#/widgets/composer";
import { ThreadConversationPane } from "#/widgets/thread-conversation";
import { type QuickFilter, ThreadListPane } from "#/widgets/thread-list";

import styles from "./MailWorkspacePage.module.css";

export type MailViewMode = "all-inbox" | "mailbox" | "all-search" | "account-search";

export interface MailWorkspacePageProps {
  mode: MailViewMode;
  accountId?: string;
  mailboxId?: string;
  threadId?: string;
  initialSearch?: string;
  initialFilter?: QuickFilter;
  launchMailto?: string;
  launchCompose?: string;
  shareTitle?: string;
  shareText?: string;
  shareUrl?: string;
}

export function MailWorkspacePage({
  mode,
  accountId,
  mailboxId,
  threadId,
  initialSearch = "",
  initialFilter,
  launchMailto,
  launchCompose,
  shareTitle,
  shareText,
  shareUrl,
}: MailWorkspacePageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sizeClass = useWindowSizeClass();
  const isSinglePane = sizeClass.widthClass === "compact" || sizeClass.widthClass === "medium";
  const navigator = useListDetailPaneScaffoldNavigator<string>();
  const navigatorRef = useRef(navigator);
  useEffect(() => {
    navigatorRef.current = navigator;
  }, [navigator]);

  const { isDark } = useThemeMode();
  const { density, swipeRight, swipeLeft, shortcutsEnabled } = useAppearancePrefs();

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [activeFilters, setActiveFilters] = useState<Set<QuickFilter>>(() =>
    initialFilter ? new Set([initialFilter]) : new Set(),
  );
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerSessionId, setComposerSessionId] = useState(0);
  const [composerInitial, setComposerInitial] = useState<ComposerInitialState | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const selection = useMailSelection();

  useEffect(() => {
    setSearchInput(initialSearch);
    setDebouncedSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (searchInput === debouncedSearch) return;
    if (searchInput === "") {
      setDebouncedSearch("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, searchInput]);

  useJmapEventSource(true);

  const accountsQuery = useAccountsQuery();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountIds = useMemo(() => accounts.map((a) => a.id), [accounts]);
  const mailboxesQuery = useAllMailboxesQuery(accountIds);
  const mailboxesByAccount = useMemo(() => mailboxesQuery.data ?? {}, [mailboxesQuery.data]);

  const actions = useOptimisticMailActions(mailboxesByAccount);

  const effectiveFilter = useMemo<EmailQueryFilter>(() => {
    const parsed = parseSearchQuery(debouncedSearch);
    const filter = buildFilterFromSearch({
      ...parsed,
      ...(activeFilters.has("unread") ? { unread: true } : {}),
      ...(activeFilters.has("flagged") ? { flagged: true } : {}),
      ...(activeFilters.has("hasAttachment") ? { hasAttachment: true } : {}),
    });
    if (mode === "mailbox" && mailboxId) {
      filter.inMailbox = mailboxId;
    }
    return filter;
  }, [activeFilters, debouncedSearch, mailboxId, mode]);

  const filterKey = useMemo(() => serializeFilterKey(effectiveFilter), [effectiveFilter]);

  const activeAccount = useMemo(
    () => (accountId ? accounts.find((a) => a.id === accountId) : accounts[0]),
    [accountId, accounts],
  );

  const PAGE_SIZE = 50;
  const listQuery = useInfiniteQuery({
    queryKey:
      mode === "all-inbox"
        ? allInboxesQueryKey(filterKey)
        : mode === "mailbox" && accountId && mailboxId
          ? mailboxThreadsQueryKey(accountId, mailboxId, filterKey)
          : searchThreadsQueryKey(mode === "account-search" ? (accountId ?? "") : "all", filterKey),
    enabled: accounts.length > 0 && mailboxesQuery.isSuccess,
    initialPageParam: 0,
    queryFn: async ({
      pageParam,
    }): Promise<{
      items: ThreadListItemData[];
      total: number | null;
      nextPosition: number | null;
    }> => {
      if (mode === "all-inbox" || mode === "all-search") {
        const items = await queryAllAccountsMail(
          accounts,
          mailboxesByAccount,
          effectiveFilter,
          40,
          mode === "all-inbox" ? "inbox" : "all",
        );
        return { items, total: items.length, nextPosition: null };
      }
      if (!activeAccount) return { items: [], total: 0, nextPosition: null };
      const res = await queryThreadsWithEmails(
        activeAccount,
        effectiveFilter,
        PAGE_SIZE,
        pageParam,
      );
      const loaded = pageParam + res.items.length;
      const nextPosition =
        res.total !== null && loaded < res.total && res.items.length > 0 ? loaded : null;
      return { items: res.items, total: res.total, nextPosition };
    },
    getNextPageParam: (lastPage) => lastPage.nextPosition,
  });

  const items = useMemo(
    () => listQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [listQuery.data],
  );
  const clampedFocusedIndex =
    focusedIndex === null || items.length === 0 ? null : Math.min(focusedIndex, items.length - 1);
  const hasMore = listQuery.hasNextPage;

  const currentMailbox = useMemo(() => {
    if (mode !== "mailbox" || !activeAccount || !mailboxId) return undefined;
    return (mailboxesByAccount[activeAccount.id] ?? []).find((m) => m.id === mailboxId);
  }, [activeAccount, mailboxId, mailboxesByAccount, mode]);
  const isTrashFolder = currentMailbox?.role === "trash" || currentMailbox?.role === "junk";

  const detailAccountId = accountId ?? activeAccount?.id ?? "";
  const detailQuery = useQuery({
    queryKey: threadMessagesQueryKey(detailAccountId, threadId ?? ""),
    enabled: Boolean(detailAccountId && threadId),
    queryFn: () => getThreadMessagesFull(detailAccountId, threadId!),
  });

  const detailMessages = detailQuery.data ?? [];
  const detailAccount = accounts.find((a) => a.id === detailAccountId);
  const detailMailboxes = mailboxesByAccount[detailAccountId] ?? [];

  // Keep ListDetailPaneScaffold synchronized with route threadId
  useEffect(() => {
    const nav = navigatorRef.current;
    if (threadId) {
      if (nav.currentDestination?.contentKey !== threadId) {
        nav.navigateTo("detail", threadId);
      }
    } else if (isSinglePane && nav.canNavigateBack()) {
      nav.navigateBack();
    }
  }, [isSinglePane, threadId]);

  const handleOpenThread = useCallback(
    (item: ThreadListItemData) => {
      setFocusedIndex(null);
      if (mode === "all-inbox") {
        void navigate({
          to: "/mail/all/inbox/$accountId/$threadId",
          params: { accountId: item.accountId, threadId: item.email.threadId },
        });
      } else if (mode === "mailbox" && mailboxId) {
        void navigate({
          to: "/mail/$accountId/$mailboxId/$threadId",
          params: {
            accountId: item.accountId,
            mailboxId,
            threadId: item.email.threadId,
          },
        });
      } else if (mode === "all-search") {
        void navigate({
          to: "/mail/all/search",
          search: { q: searchInput, accountId: item.accountId, threadId: item.email.threadId },
        });
      } else {
        void navigate({
          to: "/mail/$accountId/search",
          params: { accountId: item.accountId },
          search: { q: searchInput, threadId: item.email.threadId },
        });
      }
      if (!item.email.keywords["$seen"]) {
        void actions.setKeywords(item.accountId, item.threadEmailIds, { $seen: true });
      }
    },
    [actions, mailboxId, mode, navigate, searchInput],
  );

  const handleBackToList = useCallback(() => {
    selection.clear();
    if (mode === "all-inbox") {
      void navigate({ to: "/mail/all/inbox" });
    } else if (mode === "mailbox" && accountId && mailboxId) {
      void navigate({ to: "/mail/$accountId/$mailboxId", params: { accountId, mailboxId } });
    } else if (mode === "all-search") {
      void navigate({ to: "/mail/all/search", search: { q: searchInput } });
    } else if (accountId) {
      void navigate({
        to: "/mail/$accountId/search",
        params: { accountId },
        search: { q: searchInput },
      });
    }
  }, [accountId, mailboxId, mode, navigate, searchInput, selection]);

  const handleSelectNavKey = useCallback(
    (key: string) => {
      selection.clear();
      if (key === "all-inbox") {
        void navigate({ to: "/mail/all/inbox" });
      } else if (key === "search") {
        void navigate({ to: "/mail/all/search", search: { q: "" } });
      } else if (key === "settings") {
        void navigate({ to: "/settings/accounts" });
      } else if (key.startsWith("mb:")) {
        const [, accId, mbId] = key.split(":");
        if (accId && mbId) {
          void navigate({
            to: "/mail/$accountId/$mailboxId",
            params: { accountId: accId, mailboxId: mbId },
          });
        }
      }
    },
    [navigate, selection],
  );

  const selectedNavKey = useMemo(() => {
    if (mode === "all-inbox") return "all-inbox";
    if (mode === "all-search" || mode === "account-search") return "search";
    if (accountId && mailboxId) return `mb:${accountId}:${mailboxId}`;
    return "all-inbox";
  }, [accountId, mailboxId, mode]);

  const handleToggleFilter = useCallback((filter: QuickFilter) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(filter)) next.delete(filter);
      else next.add(filter);
      return next;
    });
  }, []);

  const removeEmails = useCallback(
    (grouped: Map<string, string[]>, onDone?: () => void) => {
      if (isTrashFolder) {
        actions.deletePermanently(grouped, onDone);
      } else {
        actions.trashEmails(grouped, onDone);
      }
    },
    [actions, isTrashFolder],
  );

  const handleSwipeAction = useCallback(
    (item: ThreadListItemData, action: SwipeAction) => {
      setFocusedIndex(null);
      const grouped = new Map([[item.accountId, item.threadEmailIds]]);
      const isCurrentThread =
        item.accountId === detailAccountId && item.email.threadId === threadId;
      const afterRemove = isCurrentThread ? handleBackToList : undefined;
      switch (action) {
        case "archive":
          actions.archiveEmails(grouped, afterRemove);
          break;
        case "trash":
          removeEmails(grouped, afterRemove);
          break;
        case "toggleRead":
          void actions.setKeywords(item.accountId, item.threadEmailIds, {
            $seen: !item.email.keywords["$seen"],
          });
          break;
        case "toggleStar":
          void actions.setKeywords(item.accountId, [item.email.id], {
            $flagged: !item.email.keywords["$flagged"],
          });
          break;
        case "none":
          break;
      }
    },
    [actions, detailAccountId, handleBackToList, removeEmails, threadId],
  );

  const openComposer = useCallback((init?: ComposerInitialState) => {
    setComposerInitial(init ?? null);
    setComposerSessionId((id) => id + 1);
    setComposerOpen(true);
  }, []);

  const hasHandledLaunchRef = useRef<string | null>(null);
  useEffect(() => {
    const launchKey = JSON.stringify({
      launchMailto,
      launchCompose,
      shareTitle,
      shareText,
      shareUrl,
    });
    if (!launchMailto && !launchCompose && !shareTitle && !shareText && !shareUrl) {
      hasHandledLaunchRef.current = null;
      return;
    }
    if (accounts.length === 0 || hasHandledLaunchRef.current === launchKey) return;
    hasHandledLaunchRef.current = launchKey;

    if (launchMailto) {
      const parsed = parseMailtoUri(launchMailto);
      if (parsed) {
        openComposer({
          accountId: detailAccountId,
          to: parsed.to,
          cc: parsed.cc,
          bcc: parsed.bcc,
          subject: parsed.subject,
          plainBody: parsed.body,
        });
      }
    } else if (shareTitle || shareText || shareUrl) {
      const bodyParts = [shareText, shareUrl].filter((v): v is string => Boolean(v?.trim()));
      openComposer({
        accountId: detailAccountId,
        subject: shareTitle,
        plainBody: bodyParts.join("\n"),
      });
    } else if (launchCompose) {
      openComposer({ accountId: detailAccountId });
    }

    void navigate({ to: "/mail/all/inbox", search: {}, replace: true });
  }, [
    accounts.length,
    detailAccountId,
    launchCompose,
    launchMailto,
    navigate,
    openComposer,
    shareText,
    shareTitle,
    shareUrl,
  ]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("walnuts-mail");
      channel.addEventListener("message", (event: MessageEvent<unknown>) => {
        if (
          typeof event.data === "object" &&
          event.data !== null &&
          "type" in event.data &&
          event.data.type === "invalidate"
        ) {
          void queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
          void queryClient.invalidateQueries({ queryKey: THREAD_DETAIL_QUERY_KEY });
        }
      });
    } catch {
      return;
    }
    return () => channel.close();
  }, [queryClient]);

  const totalUnread = useMemo(() => {
    let sum = 0;
    for (const mbs of Object.values(mailboxesByAccount)) {
      const inbox = mbs.find((mb) => mb.role === "inbox");
      if (inbox) sum += inbox.unreadEmails;
    }
    return sum;
  }, [mailboxesByAccount]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const nav = window.navigator;
      if (totalUnread > 0 && typeof nav.setAppBadge === "function") {
        void nav.setAppBadge(totalUnread);
      } else if (totalUnread === 0 && typeof nav.clearAppBadge === "function") {
        void nav.clearAppBadge();
      }
    } catch {
      // Badging API is optional and may fail in unsupported contexts.
    }
  }, [totalUnread]);

  const handleReplyPopout = useCallback(
    (replyMode: "reply" | "replyAll" | "forward", email: JMAPEmail, draftText?: string) => {
      const subject = email.subject || "";
      if (replyMode === "forward") {
        openComposer({
          accountId: detailAccountId,
          subject: /^fwd:/i.test(subject) ? subject : `Fwd: ${subject}`,
          plainBody: draftText ?? "",
          titleKey: "composer.forwardTitle",
        });
        return;
      }
      const fromAddr = email.from[0]?.email ?? "";
      const ccList =
        replyMode === "replyAll"
          ? [...email.to, ...email.cc]
              .map((a) => a.email)
              .filter((e) => e && e !== detailAccount?.address && e !== fromAddr)
          : [];
      openComposer({
        accountId: detailAccountId,
        to: fromAddr,
        cc: ccList.join(", "),
        subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
        plainBody: draftText ?? "",
        ...buildReplyHeaders(email),
        titleKey: replyMode === "replyAll" ? "composer.replyAllTitle" : "composer.replyTitle",
      });
    },
    [detailAccount?.address, detailAccountId, openComposer],
  );

  const invalidateCaches = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
  }, [queryClient]);

  const handleManualRefresh = useCallback(() => {
    setIsManualRefreshing(true);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ["mailboxes"] }),
    ]).finally(() => {
      setIsManualRefreshing(false);
    });
  }, [queryClient]);

  const pageTitle = useMemo(() => {
    if (mode === "all-inbox") return t("mail.allInboxes");
    if (mode === "all-search") return t("mail.searchAllAccounts");
    if (mode === "account-search") return activeAccount?.address ?? t("nav.search");
    if (activeAccount && mailboxId) {
      const mb = (mailboxesByAccount[activeAccount.id] ?? []).find((m) => m.id === mailboxId);
      if (mb) {
        return mb.role ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name }) : mb.name;
      }
    }
    return t("mail.messages");
  }, [activeAccount, mailboxId, mailboxesByAccount, mode, t]);

  useMailKeyboardShortcuts({
    enabled: shortcutsEnabled && !composerOpen && !shortcutsOpen,
    onNext: () =>
      setFocusedIndex((i) =>
        items.length === 0 ? null : Math.min(items.length - 1, i === null ? 0 : i + 1),
      ),
    onPrev: () =>
      setFocusedIndex((i) => (items.length === 0 ? null : Math.max(0, i === null ? 0 : i - 1))),
    onOpen: () => {
      const target = clampedFocusedIndex !== null ? items[clampedFocusedIndex] : undefined;
      if (target) handleOpenThread(target);
    },
    onBack: () => {
      if (selection.selectedCount > 0) selection.clear();
      else if (threadId) handleBackToList();
    },
    onToggleSelect: () => {
      const target = clampedFocusedIndex !== null ? items[clampedFocusedIndex] : undefined;
      if (target) selection.toggle(target.accountId, target.email.threadId, target.threadEmailIds);
    },
    onCompose: () => openComposer({ accountId: detailAccountId }),
    onReply: () => {
      const latest = detailMessages[detailMessages.length - 1];
      if (latest) handleReplyPopout("reply", latest);
    },
    onReplyAll: () => {
      const latest = detailMessages[detailMessages.length - 1];
      if (latest) handleReplyPopout("replyAll", latest);
    },
    onForward: () => {
      const latest = detailMessages[detailMessages.length - 1];
      if (latest) handleReplyPopout("forward", latest);
    },
    onArchive: () => {
      if (selection.selectedCount > 0) {
        actions.archiveEmails(selection.groupedByAccount, () => selection.clear());
      } else if (threadId && detailMessages.length > 0) {
        actions.archiveEmails(
          new Map([[detailAccountId, detailMessages.map((m) => m.id)]]),
          handleBackToList,
        );
      } else {
        const target = clampedFocusedIndex !== null ? items[clampedFocusedIndex] : undefined;
        if (target) actions.archiveEmails(new Map([[target.accountId, target.threadEmailIds]]));
      }
    },
    onTrash: () => {
      if (selection.selectedCount > 0) {
        removeEmails(selection.groupedByAccount, () => selection.clear());
      } else if (threadId && detailMessages.length > 0) {
        removeEmails(
          new Map([[detailAccountId, detailMessages.map((m) => m.id)]]),
          handleBackToList,
        );
      } else {
        const target = clampedFocusedIndex !== null ? items[clampedFocusedIndex] : undefined;
        if (target) removeEmails(new Map([[target.accountId, target.threadEmailIds]]));
      }
    },
    onToggleStar: () => {
      const target = clampedFocusedIndex !== null ? items[clampedFocusedIndex] : undefined;
      if (target) {
        void actions.setKeywords(target.accountId, [target.email.id], {
          $flagged: !target.email.keywords["$flagged"],
        });
      }
    },
    onMarkRead: () => {
      for (const [accId, ids] of selection.groupedByAccount.entries()) {
        void actions.setKeywords(accId, ids, { $seen: true });
      }
      selection.clear();
    },
    onMarkUnread: () => {
      for (const [accId, ids] of selection.groupedByAccount.entries()) {
        void actions.setKeywords(accId, ids, { $seen: false });
      }
      selection.clear();
    },
    onFocusSearch: () => {
      const input = document.querySelector<HTMLInputElement>("input[type='search']");
      input?.focus();
    },
    onOpenHelp: () => setShortcutsOpen(true),
  });

  const detailSubject = detailMessages[detailMessages.length - 1]?.subject;
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prefix = totalUnread > 0 ? `(${totalUnread}) ` : "";
    if (threadId && detailSubject) {
      document.title = `${prefix}${detailSubject} | walnuts-mail`;
    } else {
      document.title = `${prefix}${pageTitle} | walnuts-mail`;
    }
  }, [detailSubject, pageTitle, threadId, totalUnread]);

  if (accountsQuery.isLoading) {
    return (
      <div className={styles.emptyPane}>
        <LoadingIndicator aria-label={t("mail.loadingMessage")} />
      </div>
    );
  }

  if (accountsQuery.isError) {
    return (
      <div className={styles.emptyPane}>
        <EmptyState icon="error" title={t("mail.couldNotLoadAccounts")} />
      </div>
    );
  }

  const activeThreadKey =
    detailAccountId && threadId ? `${detailAccountId}::${threadId}` : undefined;
  const moveTargets =
    mode === "mailbox" && activeAccount ? mailboxesByAccount[activeAccount.id] : undefined;

  return (
    <MailAppShell
      accounts={accounts}
      mailboxesByAccount={mailboxesByAccount}
      activeAccountId={
        mode === "all-inbox" || mode === "all-search" ? "all" : (activeAccount?.id ?? "all")
      }
      selectedNavKey={selectedNavKey}
      onSelectNavKey={handleSelectNavKey}
      onCompose={() => openComposer({ accountId: detailAccountId })}
      mobileDrawerOpen={mobileDrawerOpen}
      onMobileDrawerOpenChange={setMobileDrawerOpen}
      accountSheetOpen={accountSheetOpen}
      onAccountSheetOpenChange={setAccountSheetOpen}
    >
      <main className={styles.scaffold}>
        <ListDetailPaneScaffold
          className={styles.scaffold}
          navigator={navigator}
          hasDragHandle
          preferredWidths={{ list: 390, detail: 560 }}
          anchors={[{ proportion: 0.34 }, { proportion: 0.4 }, { proportion: 0.46 }]}
          listPane={
            <ThreadListPane
              title={pageTitle}
              items={items}
              allAccounts={accounts}
              showAccountBadge={mode === "all-inbox" || mode === "all-search"}
              isLoading={listQuery.isLoading || mailboxesQuery.isLoading}
              isRefreshing={isManualRefreshing}
              isError={listQuery.isError}
              hasMore={hasMore}
              isLoadingMore={listQuery.isFetchingNextPage}
              activeThreadKey={activeThreadKey}
              focusedIndex={clampedFocusedIndex}
              selectedCount={selection.selectedCount}
              isItemSelected={selection.isSelected}
              searchQuery={searchInput}
              activeFilters={activeFilters}
              density={density}
              swipeRightAction={swipeRight}
              swipeLeftAction={swipeLeft}
              isTrashFolder={isTrashFolder}
              showMenuButton={isSinglePane}
              showRefreshButton={!isSinglePane}
              activeAccountId={
                mode === "all-inbox" || mode === "all-search" ? "all" : (activeAccount?.id ?? "all")
              }
              onOpenMenu={() => setMobileDrawerOpen(true)}
              onSelectAccount={(targetAccountId) => {
                selection.clear();
                if (targetAccountId === "all") {
                  void navigate({ to: "/mail/all/inbox" });
                  return;
                }
                const mbs = mailboxesByAccount[targetAccountId] ?? [];
                const inbox = mbs.find((mb) => mb.role === "inbox") ?? mbs[0];
                if (inbox) {
                  void navigate({
                    to: "/mail/$accountId/$mailboxId",
                    params: { accountId: targetAccountId, mailboxId: inbox.id },
                  });
                }
              }}
              onManageAccounts={() => void navigate({ to: "/settings/accounts" })}
              onSearchChange={setSearchInput}
              onSearchSubmit={(q) => {
                setDebouncedSearch(q);
                void navigate({
                  to: "/mail/all/search",
                  search: { q },
                });
              }}
              onToggleFilter={handleToggleFilter}
              onRefresh={handleManualRefresh}
              onLoadMore={() => {
                void listQuery.fetchNextPage();
              }}
              onOpenThread={handleOpenThread}
              onToggleSelect={(item) => {
                setFocusedIndex(null);
                selection.toggle(item.accountId, item.email.threadId, item.threadEmailIds);
              }}
              onSelectAll={() =>
                selection.selectAll(
                  items.map((i) => ({
                    accountId: i.accountId,
                    threadId: i.email.threadId,
                    emailIds: i.threadEmailIds,
                  })),
                )
              }
              onClearSelection={selection.clear}
              onToggleStar={(item) => {
                void actions.setKeywords(item.accountId, [item.email.id], {
                  $flagged: !item.email.keywords["$flagged"],
                });
              }}
              onSwipeAction={handleSwipeAction}
              onBulkMarkRead={() => {
                for (const [accId, ids] of selection.groupedByAccount.entries()) {
                  void actions.setKeywords(accId, ids, { $seen: true });
                }
                selection.clear();
              }}
              onBulkMarkUnread={() => {
                for (const [accId, ids] of selection.groupedByAccount.entries()) {
                  void actions.setKeywords(accId, ids, { $seen: false });
                }
                selection.clear();
              }}
              onBulkArchive={() => {
                actions.archiveEmails(selection.groupedByAccount, () => selection.clear());
              }}
              onBulkTrash={() => {
                removeEmails(selection.groupedByAccount, () => selection.clear());
              }}
              moveTargets={moveTargets}
              onBulkMoveToMailbox={(targetMbId) => {
                if (!activeAccount) return;
                const ids = selection.groupedByAccount.get(activeAccount.id) ?? [];
                actions.moveToMailbox(activeAccount.id, ids, targetMbId, () => selection.clear());
              }}
            />
          }
          detailPane={
            <ThreadConversationPane
              key={activeThreadKey ?? "empty"}
              account={detailAccount}
              mailboxes={detailMailboxes}
              messages={detailMessages}
              isLoading={Boolean(threadId) && detailQuery.isLoading}
              isError={Boolean(threadId) && detailQuery.isError}
              isDarkTheme={isDark}
              isTrashFolder={isTrashFolder}
              hasSelectedThread={Boolean(threadId)}
              showBackButton={isSinglePane}
              onBack={handleBackToList}
              onArchive={(ids) =>
                actions.archiveEmails(new Map([[detailAccountId, ids]]), handleBackToList)
              }
              onTrash={(ids) => removeEmails(new Map([[detailAccountId, ids]]), handleBackToList)}
              onToggleUnread={(ids, markUnread) => {
                void actions.setKeywords(detailAccountId, ids, { $seen: !markUnread });
              }}
              onToggleStar={(emailId, starred) => {
                void actions.setKeywords(detailAccountId, [emailId], { $flagged: starred });
              }}
              onMoveToMailbox={(ids, mbId) =>
                actions.moveToMailbox(detailAccountId, ids, mbId, handleBackToList)
              }
              onReplyPopout={handleReplyPopout}
              onSent={invalidateCaches}
            />
          }
        />
      </main>

      {composerOpen && (
        <ComposerSheet
          key={composerSessionId}
          isOpen={composerOpen}
          onClose={() => setComposerOpen(false)}
          accounts={accounts}
          mailboxesByAccount={mailboxesByAccount}
          defaultAccountId={detailAccountId || accounts[0]?.id || ""}
          initial={composerInitial}
          onSent={invalidateCaches}
        />
      )}

      <KeyboardShortcutsDialog isOpen={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </MailAppShell>
  );
}
