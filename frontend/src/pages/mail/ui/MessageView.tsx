import { useQuery } from "@tanstack/react-query";
import {
  Download,
  Forward,
  Image as ImageIcon,
  Mail,
  MailOpen,
  PenSquare,
  Reply,
  ReplyAll,
  Star,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { downloadBlobUrl, type JMAPAddress, type JMAPEmail } from "#/shared/api";
import {
  buildSandboxedSrcDoc,
  formatBytes,
  formatFullDateTime,
  sanitizeEmailHtml,
} from "#/shared/lib";
import { Button, Dialog } from "#/shared/ui";

import { ThreadConversation } from "./ThreadConversation.tsx";

export interface MessageViewProps {
  accountId: string;
  mailboxChoices: Array<{ id: string; name: string }>;
  isTrash: boolean;
  email: JMAPEmail | null;
  isLoading?: boolean;
  isDeleting?: boolean;
  readOnly?: boolean;
  onReply: (email: JMAPEmail) => void;
  onReplyAll: (email: JMAPEmail) => void;
  onForward: (email: JMAPEmail) => void;
  onMove: (email: JMAPEmail, mailboxId: string) => void;
  onEditDraft?: (email: JMAPEmail) => void;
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

function readFrameHeight(frame: HTMLIFrameElement | null): number {
  const document = frame?.contentDocument;
  if (!document?.body) return 384;
  return Math.max(
    384,
    document.documentElement.scrollHeight,
    document.documentElement.offsetHeight,
    document.body.scrollHeight,
    document.body.offsetHeight,
  );
}

function useFrameHeight(frame: HTMLIFrameElement | null): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!frame) return () => {};
      let observer: ResizeObserver | undefined;
      const observeDocument = () => {
        observer?.disconnect();
        const document = frame.contentDocument;
        if (!document?.body) return;
        observer = new ResizeObserver(onChange);
        observer.observe(document.documentElement);
        observer.observe(document.body);
        onChange();
      };
      frame.addEventListener("load", observeDocument);
      observeDocument();
      return () => {
        frame.removeEventListener("load", observeDocument);
        observer?.disconnect();
      };
    },
    [frame],
  );
  const getSnapshot = useCallback(() => readFrameHeight(frame), [frame]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function MessageView({
  accountId,
  mailboxChoices,
  isTrash,
  email,
  isLoading = false,
  isDeleting = false,
  readOnly = false,
  onReply,
  onReplyAll,
  onForward,
  onMove,
  onEditDraft,
  onToggleFlag,
  onToggleRead,
  onDelete,
}: MessageViewProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const [allowImagesFor, setAllowImagesFor] = useState<string | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [filePreview, setFilePreview] = useState<
    { name: string; type: "text"; text: string } | { name: string; type: "pdf"; url: string } | null
  >(null);
  const [isFilePreviewLoading, setIsFilePreviewLoading] = useState(false);
  const [filePreviewError, setFilePreviewError] = useState(false);
  const [htmlFrame, setHtmlFrame] = useState<HTMLIFrameElement | null>(null);
  const htmlHeight = useFrameHeight(htmlFrame);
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

  useEffect(() => {
    if (filePreview?.type !== "pdf") return;
    const url = filePreview.url;
    return () => URL.revokeObjectURL(url);
  }, [filePreview]);

  async function openFilePreview(attachment: JMAPEmail["attachments"][number]) {
    const maxBytes = attachment.type === "application/pdf" ? 20 * 1024 * 1024 : 5 * 1024 * 1024;
    if (!attachment.blobId || attachment.size > maxBytes) {
      setFilePreviewError(true);
      setFilePreview(null);
      return;
    }
    setIsFilePreviewLoading(true);
    setFilePreviewError(false);
    try {
      const response = await fetch(
        downloadBlobUrl(
          accountId,
          attachment.blobId,
          attachment.name ?? t("mail.attachmentFallback"),
          attachment.type,
        ),
      );
      if (!response.ok) throw new Error("Attachment preview failed");
      const blob = await response.blob();
      if (blob.size > maxBytes) throw new Error("Attachment preview is too large");
      if (attachment.type === "text/plain") {
        setFilePreview({
          name: attachment.name ?? t("mail.attachmentFallback"),
          type: "text",
          text: await blob.text(),
        });
      } else {
        const pdf = new Blob([blob], { type: "application/pdf" });
        setFilePreview({
          name: attachment.name ?? t("mail.attachmentFallback"),
          type: "pdf",
          url: URL.createObjectURL(pdf),
        });
      }
    } catch {
      setFilePreviewError(true);
      setFilePreview(null);
    } finally {
      setIsFilePreviewLoading(false);
    }
  }

  if (isLoading) {
    return (
      <section
        aria-label={t("mail.loadingMessage")}
        className="flex h-full flex-col bg-surface p-6"
      >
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
        aria-label={t("mail.messageDetail")}
        className="flex h-full flex-col items-center justify-center gap-4 bg-canvas p-6 text-center"
      >
        <div className="flex size-11 items-center justify-center rounded-full bg-surface-muted text-ink-subtle">
          <Mail className="size-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-ink-muted">{t("mail.selectMessage")}</p>
        <div className="hidden flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-ink-subtle lg:flex">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              J
            </kbd>
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              K
            </kbd>
            <span className="ml-0.5">{t("mail.shortcuts.navigate")}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              C
            </kbd>
            {t("mail.shortcuts.compose")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              R
            </kbd>
            {t("mail.shortcuts.reply")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              S
            </kbd>
            {t("mail.shortcuts.star")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border-strong bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-muted">
              #
            </kbd>
            {t("mail.shortcuts.trash")}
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
  const previewableImages = email.attachments.filter(
    (att) => att.blobId && /^image\/(png|jpeg|gif|webp|avif)$/i.test(att.type),
  );
  const visibleAttachments = email.attachments.filter((att) => !att.cid);

  return (
    <article
      aria-label={email.subject || t("mail.messageDetail")}
      className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-y-contain bg-surface"
    >
      <header className="shrink-0 space-y-4 border-b border-border px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl leading-snug font-semibold text-balance text-ink">
            {email.subject || t("common.noSubject")}
          </h2>

          <div
            role="toolbar"
            aria-label={t("mail.messageActions")}
            className="flex shrink-0 items-center gap-1"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label={flagged ? t("mail.actions.unstar") : t("mail.actions.star")}
              aria-pressed={flagged}
              aria-keyshortcuts="s"
              title={flagged ? t("mail.actions.unstarTitle") : t("mail.actions.starTitle")}
              disabled={readOnly}
              onClick={() => onToggleFlag(email)}
            >
              <Star
                className={flagged ? "size-4 fill-current text-star" : "size-4"}
                aria-hidden="true"
              />
            </Button>
            {onEditDraft ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("mail.actions.editDraft")}
                title={t("mail.actions.editDraft")}
                onClick={() => onEditDraft(email)}
              >
                <PenSquare className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            {!readOnly ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={seen ? t("mail.actions.markUnread") : t("mail.actions.markRead")}
                title={seen ? t("mail.actions.markUnread") : t("mail.actions.markRead")}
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
              aria-label={t("mail.actions.reply")}
              aria-keyshortcuts="r"
              title={t("mail.actions.replyTitle")}
              onClick={() => onReply(email)}
            >
              <Reply className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("mail.actions.replyAll")}
              title={t("mail.actions.replyAll")}
              onClick={() => onReplyAll(email)}
            >
              <ReplyAll className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("mail.actions.forward")}
              aria-keyshortcuts="f"
              title={t("mail.actions.forwardTitle")}
              onClick={() => onForward(email)}
            >
              <Forward className="size-4" aria-hidden="true" />
            </Button>
            {!readOnly ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={isTrash ? t("mail.deletePermanently") : t("mail.actions.delete")}
                aria-keyshortcuts="#"
                title={isTrash ? t("mail.deletePermanently") : t("mail.actions.trashTitle")}
                disabled={isDeleting}
                className="hover:bg-danger-soft hover:text-danger"
                onClick={() => onDelete(email)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            {!readOnly && mailboxChoices.length > 1 ? (
              <label className="sr-only" htmlFor="message-move-mailbox">
                {t("mail.moveToFolder")}
              </label>
            ) : null}
            {!readOnly && mailboxChoices.length > 1 ? (
              <select
                id="message-move-mailbox"
                value=""
                aria-label={t("mail.moveToFolder")}
                onChange={(event) => {
                  if (event.target.value) onMove(email, event.target.value);
                }}
                className="h-8 max-w-32 rounded-md border border-border-strong bg-surface px-2 text-xs text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <option value="">{t("mail.moveToFolder")}</option>
                {mailboxChoices.map((mailbox) => (
                  <option key={mailbox.id} value={mailbox.id}>
                    {mailbox.name}
                  </option>
                ))}
              </select>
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
                {fromStr || t("common.unknown")}
              </span>
              <time
                dateTime={email.receivedAt}
                className="shrink-0 text-xs text-ink-subtle tabular-nums"
              >
                {formatFullDateTime(email.receivedAt, locale)}
              </time>
            </div>
            <div translate="no" className="line-clamp-2 text-xs wrap-break-word text-ink-muted">
              {t("mail.headers.to")} {toStr || "—"}
            </div>
            {ccStr ? (
              <div translate="no" className="line-clamp-2 text-xs wrap-break-word text-ink-muted">
                {t("mail.headers.cc")} {ccStr}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <ThreadConversation accountId={accountId} email={email} />

      {sanitized?.hasBlockedImages ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-accent-soft/60 px-6 py-2">
          <span className="flex items-center gap-2 text-xs font-medium text-ink-muted">
            <ImageIcon className="size-3.5 text-accent-ink" aria-hidden="true" />
            {t("mail.externalImagesBlocked")}
          </span>
          <Button variant="secondary" size="sm" onClick={() => setAllowImagesFor(email.id)}>
            {t("mail.loadImages")}
          </Button>
        </div>
      ) : null}

      {sanitized ? (
        <iframe
          ref={setHtmlFrame}
          title={email.subject || t("mail.messageContent")}
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={buildSandboxedSrcDoc(sanitized.html, allowExternalImages, locale)}
          style={{ height: `${htmlHeight}px` }}
          className="block w-full shrink-0 border-0 bg-surface"
        />
      ) : (
        <pre className="max-w-[72ch] shrink-0 p-6 font-sans text-sm leading-relaxed text-pretty whitespace-pre-wrap text-ink">
          {rawText ?? email.preview}
        </pre>
      )}

      {visibleAttachments.length > 0 ? (
        <footer className="shrink-0 border-t border-border bg-canvas px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <ul className="flex flex-wrap gap-3">
            {visibleAttachments.map((att) =>
              att.blobId ? (
                <li key={att.partId ?? att.blobId} className="max-w-full">
                  {/^image\/(png|jpeg|gif|webp|avif)$/i.test(att.type) ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewIndex(
                          previewableImages.findIndex((image) => image.blobId === att.blobId),
                        )
                      }
                      className="group flex max-w-56 flex-col overflow-hidden rounded-lg border border-border-strong bg-surface text-left transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <img
                        src={downloadBlobUrl(
                          accountId,
                          att.blobId,
                          att.name ?? t("mail.attachmentFallback"),
                          att.type,
                        )}
                        alt={att.name ?? t("mail.attachmentFallback")}
                        loading="lazy"
                        className="h-32 w-full bg-canvas object-contain"
                      />
                      <span className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-ink">
                        <span className="truncate">{att.name ?? t("mail.attachmentFallback")}</span>
                        <span className="shrink-0 text-ink-subtle tabular-nums">
                          {formatBytes(att.size)}
                        </span>
                      </span>
                    </button>
                  ) : att.type === "application/pdf" || att.type === "text/plain" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void openFilePreview(att)}
                        disabled={isFilePreviewLoading}
                      >
                        {t("mail.previewAttachment")}
                      </Button>
                      <a
                        href={downloadBlobUrl(
                          accountId,
                          att.blobId,
                          att.name ?? t("mail.attachmentFallback"),
                          att.type,
                        )}
                        className="inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <Download
                          className="size-3.5 shrink-0 text-ink-subtle"
                          aria-hidden="true"
                        />
                        <span className="max-w-52 truncate">
                          {att.name ?? t("mail.attachmentFallback")}
                        </span>
                        <span className="shrink-0 text-ink-subtle tabular-nums">
                          {formatBytes(att.size)}
                        </span>
                      </a>
                    </div>
                  ) : (
                    <a
                      href={downloadBlobUrl(
                        accountId,
                        att.blobId,
                        att.name ?? t("mail.attachmentFallback"),
                        att.type,
                      )}
                      className="inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <Download className="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                      <span className="max-w-52 truncate">
                        {att.name ?? t("mail.attachmentFallback")}
                      </span>
                      <span className="shrink-0 text-ink-subtle tabular-nums">
                        {formatBytes(att.size)}
                      </span>
                    </a>
                  )}
                </li>
              ) : null,
            )}
          </ul>
        </footer>
      ) : null}
      <Dialog
        open={previewIndex !== null}
        onClose={() => setPreviewIndex(null)}
        title={
          previewIndex === null
            ? t("mail.attachmentPreview")
            : (previewableImages[previewIndex]?.name ?? t("mail.attachmentPreview"))
        }
        className="max-w-5xl"
      >
        {previewIndex !== null && previewableImages[previewIndex] ? (
          <div className="space-y-3">
            <div className="flex min-h-64 items-center justify-center rounded-lg bg-canvas p-2">
              <img
                src={downloadBlobUrl(
                  accountId,
                  previewableImages[previewIndex].blobId!,
                  previewableImages[previewIndex].name ?? t("mail.attachmentFallback"),
                  previewableImages[previewIndex].type,
                )}
                alt={previewableImages[previewIndex].name ?? t("mail.attachmentFallback")}
                className="max-h-[70dvh] max-w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                disabled={previewIndex <= 0}
                onClick={() => setPreviewIndex((index) => (index === null ? null : index - 1))}
              >
                {t("mail.previousImage")}
              </Button>
              <span className="text-xs text-ink-muted tabular-nums">
                {previewIndex + 1} / {previewableImages.length}
              </span>
              <Button
                variant="secondary"
                disabled={previewIndex >= previewableImages.length - 1}
                onClick={() => setPreviewIndex((index) => (index === null ? null : index + 1))}
              >
                {t("mail.nextImage")}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
      <Dialog
        open={filePreview !== null || isFilePreviewLoading || filePreviewError}
        onClose={() => {
          setFilePreview(null);
          setFilePreviewError(false);
        }}
        title={filePreview?.name ?? t("mail.attachmentPreview")}
        className="max-w-5xl"
      >
        {isFilePreviewLoading ? (
          <output className="block text-sm text-ink-muted">
            {t("mail.loadingAttachmentPreview")}
          </output>
        ) : filePreviewError ? (
          <p role="alert" className="text-sm text-danger">
            {t("mail.attachmentPreviewUnavailable")}
          </p>
        ) : filePreview?.type === "text" ? (
          <pre className="max-h-[70dvh] overflow-auto text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
            {filePreview.text}
          </pre>
        ) : filePreview?.type === "pdf" ? (
          <iframe
            title={filePreview.name}
            src={filePreview.url}
            sandbox="allow-same-origin"
            className="h-[70dvh] w-full border-0 bg-canvas"
          />
        ) : null}
      </Dialog>
    </article>
  );
}
