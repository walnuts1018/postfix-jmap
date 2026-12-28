import { useQuery } from "@tanstack/react-query";
import { Download, Forward, Image as ImageIcon, Reply, Star, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { downloadBlobUrl, type JMAPEmail } from "#/shared/api";
import { buildSandboxedSrcDoc, formatBytes, sanitizeEmailHtml } from "#/shared/lib";
import { Button } from "#/shared/ui";

export interface MessageViewProps {
  accountId: string;
  email: JMAPEmail | null;
  onReply: (email: JMAPEmail) => void;
  onForward: (email: JMAPEmail) => void;
  onToggleFlag: (email: JMAPEmail) => void;
  onDelete: (email: JMAPEmail) => void;
}

export function MessageView({
  accountId,
  email,
  onReply,
  onForward,
  onToggleFlag,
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

  if (!email) {
    return (
      <section
        aria-label="Message detail"
        className="flex h-full items-center justify-center bg-canvas text-sm text-ink-subtle"
      >
        Select a message
      </section>
    );
  }

  const flagged = Boolean(email.keywords["$flagged"]);
  const fromStr = email.from.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", ");
  const toStr = email.to.map((a) => a.email).join(", ");

  return (
    <article
      aria-label={email.subject || "Message"}
      className="flex h-full min-h-0 flex-col bg-surface"
    >
      <header className="border-b border-border px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold text-balance text-ink">
            {email.subject || "(no subject)"}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={flagged ? "Remove star" : "Star message"}
              onClick={() => onToggleFlag(email)}
            >
              <Star
                className={flagged ? "size-4 fill-current text-star" : "size-4"}
                aria-hidden="true"
              />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Reply" onClick={() => onReply(email)}>
              <Reply className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Forward"
              onClick={() => onForward(email)}
            >
              <Forward className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete message"
              onClick={() => onDelete(email)}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <dl className="mt-3 space-y-1 text-xs text-ink-muted">
          <div className="flex gap-2">
            <dt className="w-12 shrink-0 text-ink-subtle">From</dt>
            <dd className="truncate font-medium text-ink">{fromStr || "(unknown)"}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-12 shrink-0 text-ink-subtle">To</dt>
            <dd className="truncate">{toStr}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-12 shrink-0 text-ink-subtle">Date</dt>
            <dd className="tabular-nums">{new Date(email.receivedAt).toLocaleString("ja-JP")}</dd>
          </div>
        </dl>
      </header>

      {sanitized?.hasBlockedImages ? (
        <div className="flex items-center justify-between border-b border-border bg-surface-muted px-6 py-2">
          <span className="flex items-center gap-2 text-xs text-ink-muted">
            <ImageIcon className="size-3.5" aria-hidden="true" />
            External images blocked
          </span>
          <Button variant="secondary" size="sm" onClick={() => setAllowImagesFor(email.id)}>
            Show external images
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {sanitized ? (
          <iframe
            title={email.subject || "Message content"}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={buildSandboxedSrcDoc(sanitized.html, allowExternalImages)}
            className="size-full min-h-96 border-0 bg-surface"
          />
        ) : (
          <pre className="p-6 font-sans text-sm leading-relaxed text-pretty whitespace-pre-wrap text-ink">
            {rawText ?? email.preview}
          </pre>
        )}
      </div>

      {email.attachments.length > 0 ? (
        <footer className="border-t border-border bg-canvas px-6 py-3">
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
                    className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Download className="size-3.5 text-ink-subtle" aria-hidden="true" />
                    <span className="max-w-48 truncate">{att.name ?? "attachment"}</span>
                    <span className="text-ink-subtle tabular-nums">{formatBytes(att.size)}</span>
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
