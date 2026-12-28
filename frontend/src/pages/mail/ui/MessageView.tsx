import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Forward,
  Image as ImageIcon,
  Mail,
  MailOpen,
  Reply,
  Star,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";

import { downloadBlobUrl, type JMAPAddress, type JMAPEmail } from "#/shared/api";
import {
  buildSandboxedSrcDoc,
  formatBytes,
  formatFullDateTime,
  sanitizeEmailHtml,
} from "#/shared/lib";
import { Button } from "#/shared/ui";

export interface MessageViewProps {
  accountId: string;
  email: JMAPEmail | null;
  isLoading?: boolean;
  isDeleting?: boolean;
  readOnly?: boolean;
  onReply: (email: JMAPEmail) => void;
  onForward: (email: JMAPEmail) => void;
  onToggleFlag: (email: JMAPEmail) => void;
  onToggleRead: (email: JMAPEmail) => void;
  onDelete: (email: JMAPEmail) => void;
}

function getInitials(name: string, emailAddress: string): string {
  const source = (name || emailAddress).trim();
  if (!source) {
    return "?";
  }
  return source.charAt(0).toUpperCase();
}

function formatAddresses(addresses: JMAPAddress[]): string {
  return addresses.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", ");
}

export function MessageView({
  accountId,
  email,
  isLoading = false,
  isDeleting = false,
  readOnly = false,
  onReply,
  onForward,
  onToggleFlag,
  onToggleRead,
  onDelete,
}: MessageViewProps) {
  const [allowImagesFor, setAllowImagesFor] = useState<string | null>(null);
  const allowExternalImages = email !== null && allowImagesFor === email.id;

  const htmlPart = email?.htmlBody[0];
  const rawHtml = htmlPart?.partId ? email?.bodyValues[htmlPart.partId]?.value : undefined;
  const textPart = email?.textBody[0];
  const rawText = textPart?.partId ? email?.bodyValues[textPart.partId]?.value : undefined;

  const { data: cidMap = {} } = useQuery({
    queryKey: ["inline-images", accountId, email?.id],
    enabled: Boolean(email),
    queryFn: async () => {
      const entries = await Promise.all(
        (email?.attachments ?? [])
          .filter(
            (att) =>
              att.cid &&
              att.blobId &&
              att.size <= 5 * 1024 * 1024 &&
              /^image\/(png|jpeg|gif|webp|avif)$/i.test(att.type),
          )
          .map(async (att) => {
            try {
              const response = await fetch(
                downloadBlobUrl(accountId, att.blobId!, att.name ?? att.cid!, att.type),
              );
              if (!response.ok) return null;
              const blob = await response.blob();
              if (blob.size > 5 * 1024 * 1024) return null;
              const data = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") resolve(reader.result);
                  else reject(new Error("Invalid image data"));
                };
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(new Blob([blob], { type: att.type }));
              });
              return [att.cid!, data] as const;
            } catch {
              return null;
            }
          }),
      );
      return Object.fromEntries(entries.filter((entry) => entry !== null));
    },
  });

  const sanitized = useMemo(() => {
    if (!rawHtml) {
      return null;
    }
    return sanitizeEmailHtml(rawHtml, { allowExternalImages, cidMap });
  }, [rawHtml, allowExternalImages, cidMap]);

  if (isLoading) {
    return (
      <section aria-label="Loading message" className="flex h-full flex-col bg-surface p-6">
        <div className="space-y-4 border-b border-border pb-5">
          <div className="h-6 w-2/3 animate-pulse rounded bg-surface-muted" />
          <div className="flex items-center gap-3">
            <div className="size-9 animate-pulse rounded-full bg-surface-muted" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-48 animate-pulse rounded bg-surface-muted" />
              <div className="h-3 w-32 animate-pulse rounded bg-surface-muted" />
            </div>
          </div>
        </div>
        <div className="mt-6 space-y-3">
          <div className="h-3.5 w-full animate-pulse rounded bg-surface-muted" />
          <div className="h-3.5 w-11/12 animate-pulse rounded bg-surface-muted" />
          <div className="h-3.5 w-4/5 animate-pulse rounded bg-surface-muted" />
        </div>
      </section>
    );
  }

  if (!email) {
    return (
      <section
        aria-label="Message detail"
        className="flex h-full flex-col items-center justify-center gap-4 bg-canvas p-6 text-center"
      >
        <div className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-ink-subtle">
          <Mail className="size-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-ink-muted">Select a message</p>
        <div className="hidden flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-ink-subtle lg:flex">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              J
            </kbd>
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              K
            </kbd>
            <span className="ml-0.5">Navigate</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              C
            </kbd>
            Compose
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              R
            </kbd>
            Reply
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              S
            </kbd>
            Star
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              #
            </kbd>
            Trash
          </span>
        </div>
      </section>
    );
  }

  const flagged = Boolean(email.keywords["$flagged"]);
  const seen = Boolean(email.keywords["$seen"]);
  const primarySender = email.from[0];
  const fromStr = formatAddresses(email.from);
  const toStr = formatAddresses(email.to);
  const ccStr = formatAddresses(email.cc);

  return (
    <article
      aria-label={email.subject || "Message"}
      className="flex h-full min-h-0 flex-col bg-surface"
    >
      <header className="shrink-0 space-y-4 border-b border-border px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl leading-snug font-semibold text-balance text-ink">
            {email.subject || "(no subject)"}
          </h2>

          <div
            role="toolbar"
            aria-label="Message actions"
            className="flex shrink-0 items-center gap-1"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label={flagged ? "Remove star" : "Star message"}
              aria-pressed={flagged}
              aria-keyshortcuts="s"
              title={flagged ? "Remove star (S)" : "Star (S)"}
              onClick={() => onToggleFlag(email)}
            >
              <Star
                className={flagged ? "size-4 fill-current text-star" : "size-4"}
                aria-hidden="true"
              />
            </Button>
            {!readOnly ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={seen ? "Mark as unread" : "Mark as read"}
                title={seen ? "Mark as unread" : "Mark as read"}
                onClick={() => onToggleRead(email)}
              >
                {seen ? (
                  <MailOpen className="size-4" aria-hidden="true" />
                ) : (
                  <Mail className="size-4" aria-hidden="true" />
                )}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Reply"
              aria-keyshortcuts="r"
              title="Reply (R)"
              onClick={() => onReply(email)}
            >
              <Reply className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Forward"
              aria-keyshortcuts="f"
              title="Forward (F)"
              onClick={() => onForward(email)}
            >
              <Forward className="size-4" aria-hidden="true" />
            </Button>
            {!readOnly ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete message"
                aria-keyshortcuts="#"
                title="Trash (#)"
                disabled={isDeleting}
                className="hover:bg-danger-soft hover:text-danger"
                onClick={() => onDelete(email)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex items-start gap-3">
          <div
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-ink"
          >
            {getInitials(primarySender?.name ?? "", primarySender?.email ?? "")}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span translate="no" className="truncate text-sm font-medium text-ink">
                {fromStr || "(unknown)"}
              </span>
              <time
                dateTime={email.receivedAt}
                className="shrink-0 text-xs text-ink-subtle tabular-nums"
              >
                {formatFullDateTime(email.receivedAt)}
              </time>
            </div>
            <div translate="no" className="truncate text-xs text-ink-muted">
              To {toStr || "—"}
            </div>
            {ccStr ? (
              <div translate="no" className="truncate text-xs text-ink-muted">
                Cc {ccStr}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {sanitized?.hasBlockedImages ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-accent-soft/60 px-6 py-2">
          <span className="flex items-center gap-2 text-xs font-medium text-ink-muted">
            <ImageIcon className="size-3.5 text-accent-ink" aria-hidden="true" />
            External images blocked
          </span>
          <Button variant="secondary" size="sm" onClick={() => setAllowImagesFor(email.id)}>
            Load images
          </Button>
        </div>
      ) : null}

      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        {sanitized ? (
          <iframe
            title={email.subject || "Message content"}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={buildSandboxedSrcDoc(sanitized.html, allowExternalImages)}
            className="block size-full min-h-96 border-0 bg-surface"
          />
        ) : (
          <pre className="max-w-[72ch] p-6 font-sans text-sm leading-relaxed text-pretty whitespace-pre-wrap text-ink">
            {rawText ?? email.preview}
          </pre>
        )}
      </div>

      {email.attachments.length > 0 ? (
        <footer className="shrink-0 border-t border-border bg-canvas px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <ul className="flex flex-wrap gap-2">
            {email.attachments.map((att) =>
              att.blobId ? (
                <li key={att.partId ?? att.blobId}>
                  <a
                    href={downloadBlobUrl(
                      accountId,
                      att.blobId,
                      att.name ?? "attachment",
                      att.type,
                    )}
                    className="inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Download className="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                    <span className="max-w-52 truncate">{att.name ?? "attachment"}</span>
                    <span className="shrink-0 text-ink-subtle tabular-nums">
                      {formatBytes(att.size)}
                    </span>
                  </a>
                </li>
              ) : null,
            )}
          </ul>
        </footer>
      ) : null}
    </article>
  );
}
