import { Inbox, Paperclip, RefreshCw, Search, Star, X } from "lucide-react";

import type { JMAPEmail } from "#/shared/api";

import { cn, formatRelativeDate } from "#/shared/lib";
import { Button, Input } from "#/shared/ui";

export type ListFilterMode = "all" | "unread" | "flagged" | "attachment";

export interface ThreadListProps {
  folderName: string;
  emails: JMAPEmail[];
  isLoading: boolean;
  isFetching?: boolean;
  selectedEmailId: string | null;
  searchQuery: string;
  filterMode: ListFilterMode;
  onSearchChange: (q: string) => void;
  onFilterModeChange: (mode: ListFilterMode) => void;
  onClearFilters: () => void;
  onRefresh?: () => void;
  onSelect: (email: JMAPEmail) => void;
}

const FILTER_OPTIONS: Array<{ value: ListFilterMode; label: string }> = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "flagged", label: "Starred" },
  { value: "attachment", label: "Files" },
];

export function ThreadList({
  folderName,
  emails,
  isLoading,
  isFetching = false,
  selectedEmailId,
  searchQuery,
  filterMode,
  onSearchChange,
  onFilterModeChange,
  onClearFilters,
  onRefresh,
  onSelect,
}: ThreadListProps) {
  const hasFilters = Boolean(searchQuery.trim()) || filterMode !== "all";

  return (
    <section
      aria-label="Messages"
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
              aria-label="Refresh messages"
              title="Refresh"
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
            placeholder="Search mail…"
            aria-label="Search mail"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className={cn("h-8 pl-8 text-sm", searchQuery ? "pr-8" : "")}
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange("")}
              className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-ink-subtle transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </search>

        <fieldset className="flex flex-wrap items-center gap-1 border-0 p-0">
          <legend className="sr-only">Filter messages</legend>
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onFilterModeChange(opt.value)}
              aria-pressed={filterMode === opt.value}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                filterMode === opt.value
                  ? "bg-accent-soft text-accent-ink"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              {opt.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div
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
              {hasFilters ? "No matching messages" : "No messages"}
            </p>
            {hasFilters ? (
              <Button variant="secondary" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {emails.map((email) => {
              const unread = !email.keywords["$seen"];
              const flagged = Boolean(email.keywords["$flagged"]);
              const selected = selectedEmailId === email.id;
              const sender = email.from[0]?.name || email.from[0]?.email || "(unknown)";

              return (
                <li key={email.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(email)}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-2 p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
                      selected ? "bg-accent-soft" : "hover:bg-surface-hover",
                    )}
                  >
                    <span className="mt-1.5 flex w-2 shrink-0 justify-center">
                      {unread ? (
                        <>
                          <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
                          <span className="sr-only">Unread: </span>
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
                          {formatRelativeDate(email.receivedAt)}
                        </span>
                      </span>

                      <span className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className={cn(
                            "truncate text-sm",
                            unread ? "font-medium text-ink" : "text-ink-muted",
                          )}
                        >
                          {email.subject || "(no subject)"}
                        </span>
                        {flagged ? (
                          <>
                            <Star
                              className="size-3.5 shrink-0 fill-current text-star"
                              aria-hidden="true"
                            />
                            <span className="sr-only">Starred</span>
                          </>
                        ) : null}
                        {email.hasAttachment ? (
                          <>
                            <Paperclip
                              className="size-3.5 shrink-0 text-ink-subtle"
                              aria-hidden="true"
                            />
                            <span className="sr-only">Has attachment</span>
                          </>
                        ) : null}
                      </span>

                      <span className="mt-1 line-clamp-1 text-xs text-pretty text-ink-subtle">
                        {email.preview}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
