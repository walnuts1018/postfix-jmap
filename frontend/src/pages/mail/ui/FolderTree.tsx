import { type TFunction } from "i18next";
import { AlertOctagon, Archive, FileEdit, Folder, Inbox, Send, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { JMAPMailbox } from "#/shared/api";

import { cn } from "#/shared/lib";
import { Badge } from "#/shared/ui";

export interface FolderTreeProps {
  mailboxes: JMAPMailbox[];
  selectedMailboxId: string | null;
  onSelect: (mailboxId: string) => void;
}

export function getMailboxLabel(mailbox: JMAPMailbox, t: TFunction): string {
  switch (mailbox.role) {
    case "inbox":
      return t("mail.folderRoles.inbox");
    case "drafts":
      return t("mail.folderRoles.drafts");
    case "sent":
      return t("mail.folderRoles.sent");
    case "junk":
      return t("mail.folderRoles.junk");
    case "trash":
      return t("mail.folderRoles.trash");
    case "archive":
      return t("mail.folderRoles.archive");
    case null:
    default:
      return mailbox.name;
  }
}

function FolderIcon({ role, active }: { role: string | null; active: boolean }) {
  const className = cn("size-4 shrink-0", active ? "text-accent" : "text-ink-subtle");
  switch (role) {
    case "inbox":
      return <Inbox className={className} aria-hidden="true" />;
    case "drafts":
      return <FileEdit className={className} aria-hidden="true" />;
    case "sent":
      return <Send className={className} aria-hidden="true" />;
    case "junk":
      return <AlertOctagon className={className} aria-hidden="true" />;
    case "trash":
      return <Trash2 className={className} aria-hidden="true" />;
    case "archive":
      return <Archive className={className} aria-hidden="true" />;
    case null:
    default:
      return <Folder className={className} aria-hidden="true" />;
  }
}

export function FolderTree({ mailboxes, selectedMailboxId, onSelect }: FolderTreeProps) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t("mail.folders")}
      className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-2.5 py-3"
    >
      <div className="mb-1.5 px-1.5 text-xs font-medium text-ink-subtle">{t("mail.folders")}</div>
      <ul className="space-y-0.5">
        {mailboxes.map((mb) => {
          const active = selectedMailboxId === mb.id;
          return (
            <li key={mb.id}>
              <button
                type="button"
                onClick={() => onSelect(mb.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active
                    ? "bg-accent-soft font-medium text-accent-ink"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FolderIcon role={mb.role} active={active} />
                  <span className="truncate">{getMailboxLabel(mb, t)}</span>
                </span>
                {mb.unreadEmails > 0 ? (
                  <Badge variant={active ? "accent" : "neutral"}>{mb.unreadEmails}</Badge>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
