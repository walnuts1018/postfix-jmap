import { Paperclip, Search, Star } from "lucide-react";

import type { JMAPEmail } from "#/shared/api";

import { cn, formatRelativeDate } from "#/shared/lib";
import { Input } from "#/shared/ui";

export type ListFilterMode = "all" | "unread" | "flagged" | "attachment";

export interface ThreadListProps {
  emails: JMAPEmail[];
  isLoading: boolean;
  selectedEmailId: string | null;
  searchQuery: string;
  filterMode: ListFilterMode;
  onSearchChange: (q: string) => void;
  onFilterModeChange: (mode: ListFilterMode) => void;
  onSelect: (email: JMAPEmail) => void;
}

const FILTER_OPTIONS: Array<{ value: ListFilterMode; label: string }> = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "flagged", label: "Starred" },
  { value: "attachment", label: "Files" },
];

export function ThreadList({
  emails,
  isLoading,
  selectedEmailId,
  searchQuery,
  filterMode,
  onSearchChange,
  onFilterModeChange,
  onSelect,
}: ThreadListProps) {
  return (
    <section
      aria-label="Messages"
      className="flex h-full min-h-0 flex-col border-r border-border bg-surface"
    >
      <div className="space-y-2 border-b border-border p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search mail"
            aria-label="Search mail"
            className="pl-8"
          />
        </div>
        <fieldset className="flex gap-1 border-0 p-0" aria-label="Filter messages">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onFilterModeChange(opt.value)}
              aria-pressed={filterMode === opt.value}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                filterMode === opt.value
                  ? "bg-ink text-white"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              {opt.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={isLoading}>
        {isLoading ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2">
                <div className="h-3.5 w-2/3 rounded bg-surface-muted" />
                <div className="h-3 w-full rounded bg-surface-muted" />
              </div>
            ))}
          </div>
        ) : emails.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-ink-subtle">
            Empty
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
                      "w-full px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
                      selected ? "bg-surface-muted" : "hover:bg-surface-muted/50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-sm",
                          unread ? "font-semibold text-ink" : "font-normal text-ink-muted",
                        )}
                      >
                        {sender}
                      </span>
                      <span className="shrink-0 text-xs text-ink-subtle tabular-nums">
                        {formatRelativeDate(email.receivedAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span
                        className={cn(
                          "truncate text-sm",
                          unread ? "font-medium text-ink" : "text-ink-muted",
                        )}
                      >
                        {email.subject || "(no subject)"}
                      </span>
                      {flagged ? (
                        <Star
                          className="size-3.5 shrink-0 fill-amber-400 text-amber-500"
                          aria-label="Starred"
                        />
                      ) : null}
                      {email.hasAttachment ? (
                        <Paperclip
                          className="size-3.5 shrink-0 text-ink-subtle"
                          aria-label="Has attachment"
                        />
                      ) : null}
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-pretty text-ink-subtle">
                      {email.preview}
                    </p>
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
