import { Inbox, Mail, Paperclip, RefreshCw, Search, Star, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { JMAPEmail, JMAPMailbox } from "#/shared/api";

import { cn, formatRelativeDate } from "#/shared/lib";
import { Button, Input } from "#/shared/ui";

export type ListFilterMode = "all" | "unread" | "flagged" | "attachment";

export interface ThreadListProps {
  folderName: string;
  emails: JMAPEmail[];
  mailboxes: JMAPMailbox[];
  activeMailboxId: string | null;
  selectedEmailIds: Set<string>;
  readOnly: boolean;
  isTrash: boolean;
  isLoading: boolean;
  isFetching?: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  selectedEmailId: string | null;
  searchQuery: string;
  filterMode: ListFilterMode;
  onSearchChange: (q: string) => void;
  onFilterModeChange: (mode: ListFilterMode) => void;
  onClearFilters: () => void;
  onRefresh?: () => void;
  onLoadMore?: () => void;
  onSelect: (email: JMAPEmail) => void;
  onToggleSelection: (emailId: string) => void;
  onToggleSelectVisible: () => void;
  onBulkMarkRead: () => void;
  onBulkDelete: () => void;
  onBulkMove: (mailboxId: string) => void;
}

const FILTER_OPTIONS: ListFilterMode[] = ["all", "unread", "flagged", "attachment"];

export function ThreadList({
  folderName,
  emails,
  mailboxes,
  activeMailboxId,
  selectedEmailIds,
  readOnly,
  isTrash,
  isLoading,
  isFetching = false,
  hasMore = false,
  isLoadingMore = false,
  selectedEmailId,
  searchQuery,
  filterMode,
  onSearchChange,
  onFilterModeChange,
  onClearFilters,
  onRefresh,
  onLoadMore,
  onSelect,
  onToggleSelection,
  onToggleSelectVisible,
  onBulkMarkRead,
  onBulkDelete,
  onBulkMove,
}: ThreadListProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const hasFilters = Boolean(searchQuery.trim()) || filterMode !== "all";
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedEmailId || !listRef.current) {
      return;
    }
    const row = listRef.current.querySelector<HTMLButtonElement>(
      `button[data-email-id="${CSS.escape(selectedEmailId)}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedEmailId]);

  return (
    <section
      aria-label={t("mail.messages")}
      className="flex h-full min-h-0 flex-col border-r border-border bg-surface"
    >
      <div className="shrink-0 space-y-2.5 border-b border-border px-3 pt-3 pb-2.5">
        <div className="hidden items-center justify-between gap-2 px-0.5 md:flex">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="truncate text-sm font-semibold text-ink">{folderName}</h2>
            <span className="shrink-0 text-xs text-ink-subtle tabular-nums">
              {isLoading ? "" : emails.length}
            </span>
          </div>
          {onRefresh ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t("mail.refreshMessages")}
              title={t("mail.refresh")}
              onClick={onRefresh}
            >
              <RefreshCw
                className={cn("size-3.5", isFetching ? "motion-safe:animate-spin" : "")}
                aria-hidden="true"
              />
            </Button>
          ) : null}
        </div>

        <search className="relative block">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <Input
            type="search"
            name="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("mail.searchPlaceholder")}
            aria-label={t("mail.searchLabel")}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className={cn("h-8 pl-8 text-sm", searchQuery ? "pr-8" : "")}
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label={t("mail.clearSearch")}
              onClick={() => onSearchChange("")}
              className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-ink-subtle transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </search>

        <fieldset className="flex flex-wrap items-center gap-1 border-0 p-0">
          <legend className="sr-only">{t("mail.filterLabel")}</legend>
          {FILTER_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onFilterModeChange(value)}
              aria-pressed={filterMode === value}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                filterMode === value
                  ? "bg-accent-soft text-accent-ink"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              {t(`mail.filters.${value}`)}
            </button>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={emails.length > 0 && emails.every((email) => selectedEmailIds.has(email.id))}
              onChange={onToggleSelectVisible}
              aria-label={t("mail.selectVisibleMessages")}
              className="size-4 accent-accent"
            />
            {t("mail.selectVisibleMessages")}
          </label>
          {selectedEmailIds.size > 0 && !readOnly ? (
            <div role="toolbar" aria-label={t("mail.bulkActions")} className="flex flex-wrap gap-1">
              <span className="self-center px-1 text-xs text-ink-muted">
                {t("mail.selectedMessages", { count: selectedEmailIds.size })}
              </span>
              <Button variant="secondary" size="sm" onClick={onBulkMarkRead}>
                <Mail className="size-3.5" aria-hidden="true" />
                {t("mail.markSelectedRead")}
              </Button>
              <label className="sr-only" htmlFor="bulk-move-mailbox">
                {t("mail.moveSelectedToFolder")}
              </label>
              <select
                id="bulk-move-mailbox"
                defaultValue=""
                onChange={(event) => {
                  if (event.currentTarget.value) onBulkMove(event.currentTarget.value);
                }}
                className="min-h-8 rounded-md border border-border bg-surface px-2 text-xs text-ink focus-visible:outline-2 focus-visible:outline-accent"
              >
                <option value="">{t("mail.moveSelectedToFolder")}</option>
                {mailboxes
                  .filter((mailbox) => mailbox.id !== activeMailboxId)
                  .map((mailbox) => (
                    <option key={mailbox.id} value={mailbox.id}>
                      {mailbox.name}
                    </option>
                  ))}
              </select>
              <Button variant="secondary" size="sm" onClick={onBulkDelete}>
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t(isTrash ? "mail.deletePermanently" : "mail.moveSelectedToTrash")}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <div
        ref={listRef}
        className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
        aria-busy={isLoading}
      >
        {isLoading ? (
          <div className="divide-y divide-border">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="space-y-2 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-surface-muted" />
                  <div className="h-3 w-10 animate-pulse rounded bg-surface-muted" />
                </div>
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-surface-muted" />
                <div className="h-3 w-full animate-pulse rounded bg-surface-muted" />
              </div>
            ))}
          </div>
        ) : emails.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-surface-muted text-ink-subtle">
              <Inbox className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm text-ink-muted">
              {hasFilters ? t("mail.noMatchingMessages") : t("mail.noMessages")}
            </p>
            {hasFilters ? (
              <Button variant="secondary" size="sm" onClick={onClearFilters}>
                {t("mail.clearFilters")}
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {emails.map((email) => {
              const unread = !email.keywords["$seen"];
              const flagged = Boolean(email.keywords["$flagged"]);
              const selected = selectedEmailId === email.id;
              const sender = email.from[0]?.name || email.from[0]?.email || t("common.unknown");

              return (
                <li key={email.id}>
                  <div className="flex items-stretch">
                    <label className="flex cursor-pointer items-start px-2 pt-3">
                      <input
                        type="checkbox"
                        checked={selectedEmailIds.has(email.id)}
                        onChange={() => onToggleSelection(email.id)}
                        aria-label={t("mail.selectMessage", {
                          subject: email.subject || t("common.noSubject"),
                        })}
                        className="size-4 accent-accent"
                      />
                    </label>
                    <button
                      type="button"
                      data-email-id={email.id}
                      onClick={() => onSelect(email)}
                      aria-current={selected ? "true" : undefined}
                      className={cn(
                        "flex min-w-0 flex-1 cursor-pointer items-start gap-2 p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
                        selected ? "bg-accent-soft" : "hover:bg-surface-hover",
                      )}
                    >
                      <span className="mt-1.5 flex w-2 shrink-0 justify-center">
                        {unread ? (
                          <>
                            <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
                            <span className="sr-only">{t("mail.unreadIndicator")}</span>
                          </>
                        ) : null}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span
                            translate="no"
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-semibold text-ink" : "font-normal text-ink-muted",
                            )}
                          >
                            {sender}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 text-xs tabular-nums",
                              unread ? "font-medium text-accent-ink" : "text-ink-subtle",
                            )}
                          >
                            {formatRelativeDate(email.receivedAt, locale)}
                          </span>
                        </span>

                        <span className="mt-0.5 flex items-center gap-1.5">
                          <span
                            className={cn(
                              "truncate text-sm",
                              unread ? "font-medium text-ink" : "text-ink-muted",
                            )}
                          >
                            {email.subject || t("common.noSubject")}
                          </span>
                          {flagged ? (
                            <>
                              <Star
                                className="size-3.5 shrink-0 fill-current text-star"
                                aria-hidden="true"
                              />
                              <span className="sr-only">{t("mail.starred")}</span>
                            </>
                          ) : null}
                          {email.hasAttachment ? (
                            <>
                              <Paperclip
                                className="size-3.5 shrink-0 text-ink-subtle"
                                aria-hidden="true"
                              />
                              <span className="sr-only">{t("mail.hasAttachment")}</span>
                            </>
                          ) : null}
                        </span>

                        <span className="mt-1 line-clamp-1 text-xs text-pretty text-ink-subtle">
                          {email.preview}
                        </span>
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {!isLoading && hasMore && onLoadMore ? (
          <div className="flex justify-center border-t border-border p-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={onLoadMore}
              disabled={isLoadingMore}
              aria-busy={isLoadingMore}
            >
              {isLoadingMore ? t("mail.loadingOlderMessages") : t("mail.loadOlderMessages")}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
