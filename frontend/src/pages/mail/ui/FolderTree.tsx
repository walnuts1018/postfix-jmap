import { AlertOctagon, Archive, FileEdit, Folder, Inbox, Send, Trash2 } from "lucide-react";

import type { JMAPMailbox } from "#/shared/api";

import { cn } from "#/shared/lib";
import { Badge } from "#/shared/ui";

export interface FolderTreeProps {
  mailboxes: JMAPMailbox[];
  selectedMailboxId: string | null;
  onSelect: (mailboxId: string) => void;
}

function FolderIcon({ role }: { role: string | null }) {
  switch (role) {
    case "inbox":
      return <Inbox className="size-4 shrink-0" aria-hidden="true" />;
    case "drafts":
      return <FileEdit className="size-4 shrink-0" aria-hidden="true" />;
    case "sent":
      return <Send className="size-4 shrink-0" aria-hidden="true" />;
    case "junk":
      return <AlertOctagon className="size-4 shrink-0" aria-hidden="true" />;
    case "trash":
      return <Trash2 className="size-4 shrink-0" aria-hidden="true" />;
    case "archive":
      return <Archive className="size-4 shrink-0" aria-hidden="true" />;
    case null:
    default:
      return <Folder className="size-4 shrink-0" aria-hidden="true" />;
  }
}

export function FolderTree({ mailboxes, selectedMailboxId, onSelect }: FolderTreeProps) {
  return (
    <nav aria-label="Folders" className="flex-1 overflow-y-auto p-3">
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
                  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active
                    ? "bg-surface-muted font-medium text-ink"
                    : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <FolderIcon role={mb.role} />
                  <span className="truncate">{mb.name}</span>
                </span>
                {mb.unreadEmails > 0 ? <Badge>{mb.unreadEmails}</Badge> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
