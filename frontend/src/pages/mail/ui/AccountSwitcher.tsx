import { Link } from "@tanstack/react-router";
import { Eye, Plus, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";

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
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-1.5 border-b border-border px-2.5 py-3">
      <div className="flex items-center justify-between px-1.5">
        <span className="text-xs font-medium text-ink-subtle">{t("mail.accounts")}</span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={t("mail.issueAddress")}
            onClick={onOpenCreate}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </Button>
          <Link
            to="/accounts"
            aria-label={t("mail.accountSettings")}
            className="inline-flex size-7 items-center justify-center rounded-md text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Settings className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <ul className="space-y-0.5">
        {accounts.map((acct) => {
          const active = selectedAccountId === acct.id;
          return (
            <li key={acct.id}>
              <button
                type="button"
                onClick={() => onSelect(acct.id)}
                aria-pressed={active}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active
                    ? "bg-accent-soft font-medium text-accent-ink"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      active ? "bg-accent" : "bg-border-strong",
                    )}
                  />
                  <span translate="no" className="truncate">
                    {acct.address}
                  </span>
                </span>
                {acct.role === "read_only" ? (
                  <>
                    <Eye className="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                    <span className="sr-only">{t("mail.readOnly")}</span>
                  </>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
