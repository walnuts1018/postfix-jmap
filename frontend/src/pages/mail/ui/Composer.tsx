import { useMutation, useQuery } from "@tanstack/react-query";
import { LoaderCircle, Paperclip, Send, X } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import {
  type MailAccount,
  callJmap,
  listMailboxes,
  saveDraft,
  sendEmail,
  uploadBlob,
} from "#/shared/api";
import { cn, formatBytes } from "#/shared/lib";
import { Button, Dialog, Input } from "#/shared/ui";

interface UploadedAttachment {
  blobId: string;
  name: string;
  type: string;
  size: number;
}

const EMPTY_ATTACHMENTS: UploadedAttachment[] = [];

export interface ComposerProps {
  open: boolean;
  accounts: MailAccount[];
  defaultAccountId: string;
  initialTo?: string;
  initialCc?: string;
  initialBcc?: string;
  initialSubject?: string;
  initialBody?: string;
  initialAttachments?: UploadedAttachment[];
  initialDraftId?: string;
  onClose: () => void;
  onSent: () => void;
}

export function Composer({
  open,
  accounts,
  defaultAccountId,
  initialTo = "",
  initialCc = "",
  initialBcc = "",
  initialSubject = "",
  initialBody = "",
  initialAttachments = EMPTY_ATTACHMENTS,
  initialDraftId,
  onClose,
  onSent,
}: ComposerProps) {
  const { t } = useTranslation();
  const [fromAccountId, setFromAccountId] = useState(defaultAccountId);
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState(initialBcc);
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>(initialAttachments);
  const [error, setError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<"idle" | "saved" | "failed">("idle");
  const [isDragging, setIsDragging] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const draftIds = useRef<Record<string, string>>(
    initialDraftId ? { [defaultAccountId]: initialDraftId } : {},
  );
  const pendingSave = useRef<Promise<void>>(Promise.resolve());
  const sending = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const dragDepthRef = useRef(0);

  const fromId = useId();
  const toId = useId();
  const toErrId = useId();
  const subjId = useId();
  const bodyId = useId();

  const activeAccount = accounts.find((a) => a.id === fromAccountId) ?? accounts[0];
  const { data: mailboxes = [] } = useQuery({
    queryKey: ["mailboxes", fromAccountId],
    queryFn: () => listMailboxes(fromAccountId),
    enabled: Boolean(fromAccountId),
  });
  const draftMailbox = mailboxes.find((m) => m.role === "drafts");
  const sentMailbox = mailboxes.find((m) => m.role === "sent");

  // Debounced draft autosave (3s) when body or subject is edited.
  useEffect(() => {
    if (!open || !activeAccount || !draftMailbox) {
      return;
    }
    if (!to.trim() && !subject.trim() && !body.trim()) {
      return;
    }
    timerRef.current = window.setTimeout(() => {
      const account = activeAccount;
      const mailbox = draftMailbox;
      pendingSave.current = pendingSave.current
        .then(async () => {
          if (sending.current) return;
          const id = await saveDraft({
            accountId: account.id,
            fromAddress: account.address,
            fromName: account.displayName,
            to: to
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            cc: cc
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            bcc: bcc
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            subject: subject.trim(),
            textBody: body,
            draftMailboxId: mailbox.id,
            previousDraftId: draftIds.current[account.id],
            attachments,
          });
          if (id) draftIds.current[account.id] = id;
          setDraftStatus("saved");
        })
        .catch(() => setDraftStatus("failed"));
    }, 3000);
    return () => window.clearTimeout(timerRef.current);
  }, [open, activeAccount, draftMailbox, to, cc, bcc, subject, body, attachments]);

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!activeAccount || !draftMailbox || !sentMailbox) {
        throw new Error(t("composer.mailboxesNotReady"));
      }
      const recipients = to
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (recipients.length === 0) {
        throw new Error(t("composer.recipientRequired"));
      }
      sending.current = true;
      window.clearTimeout(timerRef.current);
      await pendingSave.current;
      await sendEmail({
        accountId: activeAccount.id,
        fromAddress: activeAccount.address,
        fromName: activeAccount.displayName,
        to: recipients,
        cc: cc
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        bcc: bcc
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        subject: subject.trim(),
        textBody: body,
        draftMailboxId: draftMailbox.id,
        sentMailboxId: sentMailbox.id,
        attachments,
      });
      const draftId = draftIds.current[activeAccount.id];
      if (draftId) {
        await callJmap([
          ["Email/set", { accountId: activeAccount.id, destroy: [draftId] }, "discard"],
        ]);
      }
    },
    onSuccess: () => {
      setTo("");
      setCc("");
      setBcc("");
      setSubject("");
      setBody("");
      setAttachments([]);
      setError(null);
      setToError(null);
      setDraftStatus("idle");
      onSent();
      onClose();
    },
    onError: (err: Error) => {
      sending.current = false;
      setError(err.message);
    },
  });

  async function handleFiles(files: FileList | null) {
    if (!files || !activeAccount) {
      return;
    }
    setError(null);
    for (const file of Array.from(files)) {
      try {
        const uploaded = await uploadBlob(activeAccount.id, file);
        setDraftStatus("idle");
        setAttachments((prev) => [
          ...prev,
          { blobId: uploaded.blobId, name: file.name, type: uploaded.type, size: uploaded.size },
        ]);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("composer.uploadFailed"));
      }
    }
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    void handleFiles(e.dataTransfer.files);
  }

  function triggerSend() {
    const recipients = to
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      setToError(t("composer.recipientRequired"));
      return;
    }
    setToError(null);
    setError(null);
    sendMutation.mutate();
  }

  function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    triggerSend();
  }

  function handleBodyKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !sendMutation.isPending) {
      e.preventDefault();
      triggerSend();
    }
  }

  const draftStatusText =
    draftStatus === "saved"
      ? t("composer.draftSaved")
      : draftStatus === "failed"
        ? t("composer.draftSaveFailed")
        : "";

  function requestClose() {
    const changed =
      to !== initialTo ||
      cc !== initialCc ||
      bcc !== initialBcc ||
      subject !== initialSubject ||
      body !== initialBody ||
      attachments.length !== initialAttachments.length;
    if (changed && draftStatus !== "saved") {
      setConfirmClose(true);
      return;
    }
    onClose();
  }

  return (
    <>
      <Dialog open={open} onClose={requestClose} title={t("composer.title")} className="max-w-2xl">
        <div
          onDragEnter={handleDragEnter}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "rounded-lg transition-colors duration-150",
            isDragging ? "bg-accent-soft/50 outline-2 outline-accent outline-dashed" : "",
          )}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-3">
              <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[4.5rem_1fr] sm:gap-3">
                <label htmlFor={fromId} className="text-xs font-medium text-ink-muted">
                  {t("composer.from")}
                </label>
                <select
                  id={fromId}
                  value={fromAccountId}
                  onChange={(e) => {
                    setFromAccountId(e.target.value);
                    setAttachments([]);
                    setDraftStatus("idle");
                  }}
                  className="h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName ? `${a.displayName} <${a.address}>` : a.address}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 items-start gap-1 sm:grid-cols-[4.5rem_1fr] sm:gap-3">
                <label htmlFor={toId} className="text-xs font-medium text-ink-muted sm:pt-2.5">
                  {t("composer.to")}
                </label>
                <div className="space-y-1">
                  <Input
                    id={toId}
                    name="to"
                    type="text"
                    inputMode="email"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setDraftStatus("idle");
                      if (toError) setToError(null);
                    }}
                    placeholder={t("composer.toPlaceholder")}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    aria-invalid={toError ? "true" : undefined}
                    aria-describedby={toError ? toErrId : undefined}
                  />
                  {toError ? (
                    <p id={toErrId} role="alert" className="text-xs font-medium text-danger">
                      {toError}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[4.5rem_1fr] sm:gap-3">
                <label htmlFor={`${toId}-cc`} className="text-xs font-medium text-ink-muted">
                  {t("composer.cc")}
                </label>
                <Input
                  id={`${toId}-cc`}
                  type="text"
                  inputMode="email"
                  value={cc}
                  onChange={(e) => {
                    setCc(e.target.value);
                    setDraftStatus("idle");
                  }}
                  placeholder={t("composer.toPlaceholder")}
                  autoComplete="off"
                />
              </div>
              <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[4.5rem_1fr] sm:gap-3">
                <label htmlFor={`${toId}-bcc`} className="text-xs font-medium text-ink-muted">
                  {t("composer.bcc")}
                </label>
                <Input
                  id={`${toId}-bcc`}
                  type="text"
                  inputMode="email"
                  value={bcc}
                  onChange={(e) => {
                    setBcc(e.target.value);
                    setDraftStatus("idle");
                  }}
                  placeholder={t("composer.toPlaceholder")}
                  autoComplete="off"
                />
              </div>

              <div className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[4.5rem_1fr] sm:gap-3">
                <label htmlFor={subjId} className="text-xs font-medium text-ink-muted">
                  {t("composer.subject")}
                </label>
                <Input
                  id={subjId}
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setDraftStatus("idle");
                  }}
                  placeholder={t("composer.subjectPlaceholder")}
                />
              </div>
            </div>

            <div>
              <label htmlFor={bodyId} className="sr-only">
                {t("composer.message")}
              </label>
              <textarea
                id={bodyId}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setDraftStatus("idle");
                }}
                onKeyDown={handleBodyKeyDown}
                rows={10}
                placeholder={t("composer.messagePlaceholder")}
                className="min-h-48 w-full resize-y rounded-md border border-border-strong bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-ink-subtle focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
              />
            </div>

            {attachments.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <li
                    key={att.blobId}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-muted px-2.5 py-1 text-xs"
                  >
                    <span className="max-w-44 truncate text-ink">{att.name}</span>
                    <span className="shrink-0 text-ink-subtle tabular-nums">
                      {formatBytes(att.size)}
                    </span>
                    <button
                      type="button"
                      aria-label={t("composer.removeAttachment", { name: att.name })}
                      onClick={() => {
                        setAttachments((prev) => prev.filter((item) => item.blobId !== att.blobId));
                        setDraftStatus("idle");
                      }}
                      className="cursor-pointer rounded p-0.5 text-ink-subtle transition-colors duration-150 hover:bg-border hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {error ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <div className="flex items-center gap-3">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-ink transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-surface-muted">
                  <Paperclip className="size-3.5" aria-hidden="true" />
                  {t("composer.attach")}
                  <input
                    type="file"
                    multiple
                    className="sr-only"
                    onChange={(e) => void handleFiles(e.target.files)}
                  />
                </label>
                <span aria-live="polite" className="text-xs text-ink-subtle">
                  {draftStatusText}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={requestClose}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" variant="primary" disabled={sendMutation.isPending}>
                  {sendMutation.isPending ? (
                    <LoaderCircle
                      className="size-3.5 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Send className="size-3.5" aria-hidden="true" />
                  )}
                  {sendMutation.isPending ? t("composer.sending") : t("composer.send")}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </Dialog>
      <Dialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        title={t("composer.unsavedTitle")}
      >
        <p className="mb-4 text-sm leading-relaxed text-ink-muted">
          {t("composer.unsavedDescription")}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmClose(false)}>
            {t("composer.keepEditing")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setConfirmClose(false);
              onClose();
            }}
          >
            {t("composer.closeWithoutSaving")}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
