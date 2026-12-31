import {
  Button,
  FilterChip,
  FloatingToolbar,
  Icon,
  IconButton,
  LoadingIndicator,
  Menu,
  MenuItem,
  MenuTrigger,
  PullToRefresh,
  SearchBar,
} from "@kyralabs/m3exp-web/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type {
  DensityMode,
  JMAPMailbox,
  MailAccount,
  SwipeAction,
  ThreadListItemData,
} from "#/shared/api";

import { getAccountBadgeTone, getAccountShortLabel } from "#/entities/account";
import { EmptyState } from "#/shared/ui";

import { ThreadListItem } from "./ThreadListItem.tsx";

import styles from "./ThreadListPane.module.css";

export type QuickFilter = "unread" | "flagged" | "hasAttachment";

interface ThreadListPaneProps {
  title: string;
  items: ThreadListItemData[];
  allAccounts: MailAccount[];
  showAccountBadge: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isError: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  activeThreadKey?: string;
  focusedIndex: number | null;
  selectedCount: number;
  isItemSelected: (accountId: string, threadId: string) => boolean;
  searchQuery: string;
  activeFilters: Set<QuickFilter>;
  density: DensityMode;
  swipeRightAction: SwipeAction;
  swipeLeftAction: SwipeAction;
  isTrashFolder?: boolean;
  showMenuButton?: boolean;
  showRefreshButton?: boolean;
  activeAccountId?: string;
  onOpenMenu?: () => void;
  onSelectAccount?: (accountId: string) => void;
  onManageAccounts?: () => void;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onToggleFilter: (filter: QuickFilter) => void;
  onRefresh: () => void;
  onLoadMore?: () => void;
  onOpenThread: (item: ThreadListItemData) => void;
  onToggleSelect: (item: ThreadListItemData) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleStar: (item: ThreadListItemData) => void;
  onSwipeAction: (item: ThreadListItemData, action: SwipeAction) => void;
  onBulkMarkRead: () => void;
  onBulkMarkUnread: () => void;
  onBulkArchive: () => void;
  onBulkTrash: () => void;
  moveTargets?: JMAPMailbox[];
  onBulkMoveToMailbox?: (mailboxId: string) => void;
}

export function ThreadListPane({
  title,
  items,
  allAccounts,
  showAccountBadge,
  isLoading,
  isRefreshing,
  isError,
  hasMore = false,
  isLoadingMore = false,
  activeThreadKey,
  focusedIndex,
  selectedCount,
  isItemSelected,
  searchQuery,
  activeFilters,
  density,
  swipeRightAction,
  swipeLeftAction,
  isTrashFolder = false,
  showMenuButton = false,
  showRefreshButton = true,
  activeAccountId = "all",
  onOpenMenu,
  onSelectAccount,
  onManageAccounts,
  onSearchChange,
  onSearchSubmit,
  onToggleFilter,
  onRefresh,
  onLoadMore,
  onOpenThread,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onToggleStar,
  onSwipeAction,
  onBulkMarkRead,
  onBulkMarkUnread,
  onBulkArchive,
  onBulkTrash,
  moveTargets,
  onBulkMoveToMailbox,
}: ThreadListPaneProps) {
  const { t } = useTranslation();
  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [paneWidth, setPaneWidth] = useState(400);

  useEffect(() => {
    const el = paneRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setPaneWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const toolbarDensity = paneWidth >= 440 ? "wide" : paneWidth >= 360 ? "medium" : "narrow";

  const hasUnreadSelected = useMemo(
    () =>
      selectedCount > 0 &&
      items.some(
        (item) =>
          isItemSelected(item.accountId, item.email.threadId) && !item.email.keywords["$seen"],
      ),
    [isItemSelected, items, selectedCount],
  );

  const focusedItem = focusedIndex !== null ? items[focusedIndex] : undefined;
  const focusedKey = focusedItem ? `${focusedItem.accountId}::${focusedItem.email.threadId}` : null;

  useEffect(() => {
    if (!focusedKey) return;
    const container = scrollRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-focused="true"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [focusedKey]);

  const hasMoveTargets = Boolean(moveTargets && moveTargets.length > 0 && onBulkMoveToMailbox);

  return (
    <div ref={paneRef} className={styles.pane}>
      <div className={styles.header}>
        <div className={styles.searchRow}>
          {showMenuButton ? (
            <IconButton
              className={styles.searchActionBtn}
              variant="standard"
              aria-label={t("nav.openMenu")}
              onPress={() => onOpenMenu?.()}
            >
              <Icon name="menu" />
            </IconButton>
          ) : null}
          <SearchBar
            className={styles.searchBar}
            variant="docked"
            value={searchQuery}
            onChange={onSearchChange}
            onSearch={onSearchSubmit}
            placeholder={t("mail.searchPlaceholder")}
            aria-label={t("mail.searchLabel")}
          />
          {showRefreshButton ? (
            <IconButton
              className={styles.searchActionBtn}
              variant="standard"
              aria-label={t("mail.refreshMessages")}
              onPress={onRefresh}
            >
              <Icon name="refresh" />
            </IconButton>
          ) : null}
          {allAccounts.length > 0 && onSelectAccount ? (
            <MenuTrigger>
              <button
                type="button"
                className={styles.accountAvatarBtn}
                style={(() => {
                  const current =
                    activeAccountId !== "all"
                      ? allAccounts.find((a) => a.id === activeAccountId)
                      : undefined;
                  if (!current) return undefined;
                  const tone = getAccountBadgeTone(current.id, allAccounts);
                  return { backgroundColor: tone.bg, color: tone.fg };
                })()}
                aria-label={t("nav.switchAccount")}
                title={t("nav.switchAccount")}
              >
                {(() => {
                  const current =
                    activeAccountId !== "all"
                      ? allAccounts.find((a) => a.id === activeAccountId)
                      : undefined;
                  if (!current) return <Icon name="person" opticalSize={20} />;
                  return (current.displayName || current.address).charAt(0).toUpperCase();
                })()}
              </button>
              <Menu
                aria-label={t("nav.switchAccount")}
                onAction={(key) => {
                  const id = String(key);
                  if (id === "__manage__") {
                    onManageAccounts?.();
                  } else {
                    onSelectAccount(id);
                  }
                }}
              >
                <MenuItem id="all">{t("nav.allInboxes")}</MenuItem>
                {allAccounts.map((acc) => (
                  <MenuItem key={acc.id} id={acc.id}>
                    {acc.displayName
                      ? `${acc.displayName} (${acc.address})`
                      : getAccountShortLabel(acc.address)}
                  </MenuItem>
                ))}
                <MenuItem id="__manage__">{t("nav.manageAccounts")}</MenuItem>
              </Menu>
            </MenuTrigger>
          ) : null}
        </div>

        <div className={styles.titleRow}>
          <h2 className={styles.title}>{title}</h2>
        </div>

        <div className={styles.chipRow} role="toolbar" aria-label={t("mail.filterLabel")}>
          <FilterChip
            isExpressive
            isSelected={activeFilters.has("unread")}
            onChange={() => onToggleFilter("unread")}
          >
            {t("mail.filters.unread")}
          </FilterChip>
          <FilterChip
            isExpressive
            isSelected={activeFilters.has("flagged")}
            onChange={() => onToggleFilter("flagged")}
          >
            {t("mail.filters.flagged")}
          </FilterChip>
          <FilterChip
            isExpressive
            isSelected={activeFilters.has("hasAttachment")}
            onChange={() => onToggleFilter("hasAttachment")}
          >
            {t("mail.filters.attachment")}
          </FilterChip>
        </div>
      </div>

      <PullToRefresh
        isRefreshing={isRefreshing}
        onRefresh={onRefresh}
        indicator="loading-indicator"
        indicatorLabel={t("mail.refreshMessages")}
        className={styles.scrollArea}
      >
        <div ref={scrollRef} className={styles.scrollInner}>
          {isLoading ? (
            <div className={styles.centerState}>
              <LoadingIndicator aria-label={t("mail.loadingMessage")} />
            </div>
          ) : isError ? (
            <EmptyState
              icon="error"
              title={t("mail.couldNotLoadMessages")}
              action={
                <Button variant="tonal" onPress={onRefresh}>
                  {t("common.tryAgain")}
                </Button>
              }
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon="inbox"
              title={
                activeFilters.size > 0 || searchQuery.trim()
                  ? t("mail.noMatchingMessages")
                  : t("mail.noMessages")
              }
              action={
                activeFilters.size > 0 || searchQuery.trim() ? (
                  <Button
                    variant="tonal"
                    onPress={() => {
                      onSearchChange("");
                      for (const f of activeFilters) onToggleFilter(f);
                    }}
                  >
                    {t("mail.clearFilters")}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className={styles.listStack} aria-label={title}>
              {items.map((item, idx) => {
                const key = `${item.accountId}::${item.email.threadId}`;
                return (
                  <li
                    key={`${item.accountId}::${item.email.threadId}`}
                    data-focused={idx === focusedIndex ? "true" : undefined}
                  >
                    <ThreadListItem
                      item={item}
                      allAccounts={allAccounts}
                      showAccountBadge={showAccountBadge}
                      isActive={activeThreadKey === key}
                      isSelected={isItemSelected(item.accountId, item.email.threadId)}
                      isFocused={idx === focusedIndex}
                      density={density}
                      swipeRightAction={swipeRightAction}
                      swipeLeftAction={swipeLeftAction}
                      isTrashFolder={isTrashFolder}
                      onOpen={onOpenThread}
                      onToggleSelect={onToggleSelect}
                      onToggleStar={onToggleStar}
                      onSwipeAction={onSwipeAction}
                    />
                  </li>
                );
              })}

              {hasMore && onLoadMore ? (
                <li className={styles.loadMore}>
                  <Button variant="outlined" isDisabled={isLoadingMore} onPress={onLoadMore}>
                    {isLoadingMore ? t("mail.loadingOlderMessages") : t("mail.loadOlderMessages")}
                  </Button>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      </PullToRefresh>

      {selectedCount > 0 ? (
        <div className={styles.floatingWrap}>
          <FloatingToolbar
            aria-label={t("mail.bulkActions")}
            colorStyle="vibrant"
            leading={
              <span className={styles.selectedCount}>
                {toolbarDensity === "wide"
                  ? t("mail.selectedMessages", { count: selectedCount })
                  : toolbarDensity === "medium"
                    ? t("mail.selectedMessagesCompact", { count: selectedCount })
                    : String(selectedCount)}
              </span>
            }
          >
            {toolbarDensity === "wide" ? (
              <>
                <IconButton aria-label={t("mail.selectAll")} onPress={onSelectAll}>
                  <Icon name="check_circle" />
                </IconButton>
                <IconButton aria-label={t("mail.markSelectedRead")} onPress={onBulkMarkRead}>
                  <Icon name="mark_email_read" />
                </IconButton>
                <IconButton aria-label={t("mail.markSelectedUnread")} onPress={onBulkMarkUnread}>
                  <Icon name="mark_email_unread" />
                </IconButton>
              </>
            ) : null}

            {toolbarDensity === "medium" ? (
              <IconButton
                aria-label={
                  hasUnreadSelected ? t("mail.markSelectedRead") : t("mail.markSelectedUnread")
                }
                onPress={hasUnreadSelected ? onBulkMarkRead : onBulkMarkUnread}
              >
                <Icon name={hasUnreadSelected ? "mark_email_read" : "mark_email_unread"} />
              </IconButton>
            ) : null}

            <IconButton aria-label={t("mail.actions.archive")} onPress={onBulkArchive}>
              <Icon name="archive" />
            </IconButton>

            {toolbarDensity === "wide" && hasMoveTargets && moveTargets && onBulkMoveToMailbox ? (
              <MenuTrigger>
                <IconButton aria-label={t("mail.moveSelectedToFolder")}>
                  <Icon name="drive_file_move" />
                </IconButton>
                <Menu
                  aria-label={t("mail.moveSelectedToFolder")}
                  onAction={(key) => onBulkMoveToMailbox(String(key))}
                >
                  {moveTargets.map((mb) => (
                    <MenuItem key={mb.id} id={mb.id}>
                      {mb.role
                        ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name })
                        : mb.name}
                    </MenuItem>
                  ))}
                </Menu>
              </MenuTrigger>
            ) : null}

            <IconButton
              aria-label={
                isTrashFolder ? t("mail.deletePermanently") : t("mail.moveSelectedToTrash")
              }
              onPress={onBulkTrash}
            >
              <Icon name={isTrashFolder ? "delete_forever" : "delete"} />
            </IconButton>

            {toolbarDensity !== "wide" ? (
              <MenuTrigger>
                <IconButton aria-label={t("mail.actions.moreActions")}>
                  <Icon name="more_vert" />
                </IconButton>
                <Menu
                  aria-label={t("mail.actions.moreActions")}
                  onAction={(key) => {
                    const action = String(key);
                    if (action === "__selectAll__") onSelectAll();
                    else if (action === "__markRead__") onBulkMarkRead();
                    else if (action === "__markUnread__") onBulkMarkUnread();
                    else if (action.startsWith("mb:") && onBulkMoveToMailbox) {
                      onBulkMoveToMailbox(action.slice(3));
                    }
                  }}
                >
                  <MenuItem id="__selectAll__">{t("mail.selectAll")}</MenuItem>
                  <MenuItem id="__markRead__">{t("mail.markSelectedRead")}</MenuItem>
                  <MenuItem id="__markUnread__">{t("mail.markSelectedUnread")}</MenuItem>
                  {hasMoveTargets && moveTargets
                    ? moveTargets.map((mb) => (
                        <MenuItem key={mb.id} id={`mb:${mb.id}`}>
                          {`${t("mail.moveToFolder")}: ${mb.role ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name }) : mb.name}`}
                        </MenuItem>
                      ))
                    : null}
                </Menu>
              </MenuTrigger>
            ) : null}

            <IconButton aria-label={t("mail.clearSelection")} onPress={onClearSelection}>
              <Icon name="close" />
            </IconButton>
          </FloatingToolbar>
        </div>
      ) : null}
    </div>
  );
}
