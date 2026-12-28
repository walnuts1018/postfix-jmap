import { Link } from "@tanstack/react-router";
import { Inbox, Plus, Settings } from "lucide-react";

import type { MailAccount } from "#/shared/api";

import { cn } from "#/shared/lib";
import { Button } from "#/shared/ui";

export interface AccountSwitcherProps {
  accounts: MailAccount[];
  selectedAccountId: string;
  onSelect: (id: string) => void;
  onOpenCreate: () => void;
}

export function AccountSwitcher({
  accounts,
  selectedAccountId,
  onSelect,
  onOpenCreate,
}: AccountSwitcherProps) {
  return (
    <div className="flex flex-col gap-1 border-b border-border p-3">
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-xs font-semibold text-ink-subtle">Accounts</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Issue address" onClick={onOpenCreate}>
            <Plus className="size-4" aria-hidden="true" />
          </Button>
          <Link
            to="/accounts"
            aria-label="Account settings"
            className="inline-flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Settings className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {accounts.length > 1 ? (
        <button
          type="button"
          onClick={() => onSelect("all")}
          className={cn(
            "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            selectedAccountId === "all"
              ? "bg-surface-muted font-medium text-ink"
              : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
          )}
        >
          <Inbox className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">All inboxes</span>
        </button>
      ) : null}

      <ul className="space-y-0.5">
        {accounts.map((acct) => {
          const active = selectedAccountId === acct.id;
          return (
            <li key={acct.id}>
              <button
                type="button"
                onClick={() => onSelect(acct.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active
                    ? "bg-surface-muted font-medium text-ink"
                    : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("size-2 shrink-0 rounded-full", active ? "bg-accent" : "bg-border")}
                />
                <span className="truncate">{acct.address}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
