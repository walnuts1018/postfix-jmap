import {
  Button,
  FullScreenDialog,
  Icon,
  IconButton,
  InputChip,
  Menu,
  MenuItem,
  MenuTrigger,
  useWindowSizeClass,
} from "@kyralabs/m3exp-web/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useUndoSnackbar } from "#/app/providers";
import { findMailboxByRole } from "#/entities/mailbox";
import {
  type ComposerAttachment,
  type JMAPMailbox,
  type MailAccount,
  saveDraft,
  sendEmail,
  uploadBlob,
} from "#/shared/api";
import { formatBytes, htmlToPlainText, plainTextToHtml, sanitizeComposerHtml } from "#/shared/lib";

import { RichTextEditor } from "./RichTextEditor.tsx";

import styles from "./ComposerSheet.module.css";

export interface ComposerInitialState {
  accountId?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  htmlBody?: string;
  plainBody?: string;
  inReplyTo?: string[];
  references?: string[];
  titleKey?:
    | "composer.title"
    | "composer.replyTitle"
    | "composer.replyAllTitle"
    | "composer.forwardTitle";
}

interface ComposerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: MailAccount[];
  mailboxesByAccount: Record<string, JMAPMailbox[]>;
  defaultAccountId: string;
  initial?: ComposerInitialState | null;
  onSent?: () => void;
}

interface LocalAttachment extends ComposerAttachment {
  file?: File;
}

function parseAddresses(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("@"));
}

export function ComposerSheet({
  isOpen,
  onClose,
  accounts,
  mailboxesByAccount,
  defaultAccountId,
  initial,
  onSent,
}: ComposerSheetProps) {
  const { t } = useTranslation();
  const { showMessage } = useUndoSnackbar();
  const sizeClass = useWindowSizeClass();
  const isCompact = sizeClass.widthClass === "compact" || sizeClass.widthClass === "medium";

  const sendableAccounts = useMemo(
    () => accounts.filter((a) => a.role !== "read_only"),
    [accounts],
  );
  const initialAccountId =
    sendableAccounts.find((a) => a.id === initial?.accountId)?.id ??
    sendableAccounts.find((a) => a.id === defaultAccountId)?.id ??
    sendableAccounts[0]?.id ??
    "";

  const [accountId, setAccountId] = useState(initialAccountId);
  const [to, setTo] = useState(initial?.to ?? "");
  const [cc, setCc] = useState(initial?.cc ?? "");
  const [bcc, setBcc] = useState(initial?.bcc ?? "");
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initial?.cc || initial?.bcc));
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [editorMode, setEditorMode] = useState<"rich" | "plain">("rich");
  const [htmlBody, setHtmlBody] = useState(
    initial?.htmlBody ?? (initial?.plainBody ? plainTextToHtml(initial.plainBody) : ""),
  );
  const [plainBody, setPlainBody] = useState(initial?.plainBody ?? "");
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const draftIdRef = useRef<string | undefined>(undefined);
  const lastSavedPayloadRef = useRef<string>("");
  const [draftState, setDraftState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const dragDepthRef = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const activeAccount =
    sendableAccounts.find((a) => a.id === accountId) ?? sendableAccounts[0] ?? accounts[0];
  const mailboxes = activeAccount ? mailboxesByAccount[activeAccount.id] : undefined;
  const draftMailbox = findMailboxByRole(mailboxes, "drafts");
  const sentMailbox = findMailboxByRole(mailboxes, "sent");

  // Auto-save draft after 2000ms idle
  useEffect(() => {
    if (!isOpen || !activeAccount || !draftMailbox) return;
    const hasContent = Boolean(to.trim() || subject.trim() || htmlBody.trim() || plainBody.trim());
    if (!hasContent) return;

    const payloadKey = JSON.stringify({
      accountId: activeAccount.id,
      to,
      cc,
      bcc,
      subject,
      editorMode,
      htmlBody,
      plainBody,
      attachments: attachments.map((a) => a.blobId),
    });
    if (payloadKey === lastSavedPayloadRef.current) return;

    if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      setDraftState("saving");
      const sanitizedHtml = editorMode === "rich" ? sanitizeComposerHtml(htmlBody) : undefined;
      const textOut = editorMode === "rich" ? htmlToPlainText(sanitizedHtml ?? "") : plainBody;
      void saveDraft({
        accountId: activeAccount.id,
        fromAddress: activeAccount.address,
        fromName: activeAccount.displayName,
        to: parseAddresses(to),
        cc: parseAddresses(cc),
        bcc: parseAddresses(bcc),
        subject: subject.trim(),
        textBody: textOut,
        ...(sanitizedHtml ? { htmlBody: sanitizedHtml } : {}),
        draftMailboxId: draftMailbox.id,
        ...(draftIdRef.current ? { previousDraftId: draftIdRef.current } : {}),
        attachments: attachments.map(({ blobId, name, type, size }) => ({
          blobId,
          name,
          type,
          size,
        })),
      })
        .then((newId) => {
          if (newId) draftIdRef.current = newId;
          lastSavedPayloadRef.current = payloadKey;
          setDraftState("saved");
        })
        .catch(() => {
          setDraftState("error");
        });
    }, 2000);

    return () => {
      if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    };
  }, [
    activeAccount,
    attachments,
    bcc,
    cc,
    draftMailbox,
    editorMode,
    htmlBody,
    isOpen,
    plainBody,
    subject,
    to,
  ]);

  const handleUploadFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0 || !activeAccount) return;
      setUploading(true);
      setError(null);
      try {
        const results = await Promise.all(
          Array.from(files).map(async (file) => {
            const uploaded = await uploadBlob(activeAccount.id, file);
            return {
              blobId: uploaded.blobId,
              name: file.name,
              type: uploaded.type,
              size: uploaded.size,
              file,
            };
          }),
        );
        setAttachments((prev) => [...prev, ...results]);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("composer.uploadFailed"));
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [activeAccount, t],
  );

  const handleAccountChange = useCallback(
    async (nextId: string) => {
      if (nextId === accountId) return;
      setAccountId(nextId);
      draftIdRef.current = undefined;
      lastSavedPayloadRef.current = "";
      setDraftState("idle");

      if (attachments.length === 0) return;
      setUploading(true);
      setError(null);
      try {
        const reuploaded: LocalAttachment[] = [];
        let dropped = 0;
        for (const att of attachments) {
          if (!att.file) {
            dropped += 1;
            continue;
          }
          const uploaded = await uploadBlob(nextId, att.file);
          reuploaded.push({
            blobId: uploaded.blobId,
            name: att.name,
            type: uploaded.type,
            size: uploaded.size,
            file: att.file,
          });
        }
        setAttachments(reuploaded);
        if (dropped > 0) {
          showMessage(t("composer.uploadFailed"));
        }
      } catch (err) {
        setAttachments([]);
        setError(err instanceof Error ? err.message : t("composer.uploadFailed"));
      } finally {
        setUploading(false);
      }
    },
    [accountId, attachments, showMessage, t],
  );

  const handleSend = useCallback(async () => {
    if (!activeAccount || !draftMailbox || !sentMailbox) {
      setError(t("composer.mailboxesNotReady"));
      return;
    }
    const toList = parseAddresses(to);
    if (toList.length === 0) {
      setError(t("composer.recipientRequired"));
      return;
    }
    setSending(true);
    setError(null);
    if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    try {
      const sanitizedHtml = editorMode === "rich" ? sanitizeComposerHtml(htmlBody) : undefined;
      const textOut = editorMode === "rich" ? htmlToPlainText(sanitizedHtml ?? "") : plainBody;
      await sendEmail({
        accountId: activeAccount.id,
        fromAddress: activeAccount.address,
        fromName: activeAccount.displayName,
        to: toList,
        cc: parseAddresses(cc),
        bcc: parseAddresses(bcc),
        subject: subject.trim(),
        textBody: textOut,
        ...(sanitizedHtml ? { htmlBody: sanitizedHtml } : {}),
        ...(initial?.inReplyTo ? { inReplyTo: initial.inReplyTo } : {}),
        ...(initial?.references ? { references: initial.references } : {}),
        draftMailboxId: draftMailbox.id,
        sentMailboxId: sentMailbox.id,
        ...(draftIdRef.current ? { previousDraftId: draftIdRef.current } : {}),
        attachments: attachments.map(({ blobId, name, type, size }) => ({
          blobId,
          name,
          type,
          size,
        })),
      });
      showMessage(t("mail.undo.sending"));
      onSent?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }, [
    activeAccount,
    attachments,
    bcc,
    cc,
    draftMailbox,
    editorMode,
    htmlBody,
    initial?.inReplyTo,
    initial?.references,
    onClose,
    onSent,
    plainBody,
    sentMailbox,
    showMessage,
    subject,
    t,
    to,
  ]);

  const hasUnsavedContent = Boolean(
    to.trim() || cc.trim() || bcc.trim() || subject.trim() || htmlBody.trim() || plainBody.trim(),
  );

  // Protect unsaved drafts and in-flight sends/uploads from accidental tab close
  useEffect(() => {
    if (!isOpen) return;
    const shouldWarn = sending || uploading || (hasUnsavedContent && draftState !== "saved");
    if (!shouldWarn) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [draftState, hasUnsavedContent, isOpen, sending, uploading]);

  const handleComposerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !sending && !uploading) {
        event.preventDefault();
        void handleSend();
      }
    },
    [handleSend, sending, uploading],
  );

  const handleDragEnter = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFiles(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);
      void handleUploadFiles(event.dataTransfer.files);
    },
    [handleUploadFiles],
  );

  if (!isOpen) return null;

  const title = t(initial?.titleKey ?? "composer.title");

  const draftStatusText =
    draftState === "saving"
      ? t("composer.draftSaving")
      : draftState === "saved"
        ? t("composer.draftSaved")
        : draftState === "error"
          ? t("composer.draftSaveFailed")
          : "";

  const composerContent = (
    <>
      <div className={styles.fields}>
        {sendableAccounts.length > 1 && activeAccount ? (
          <div className={styles.fieldRow}>
            <span className={styles.fieldLabel}>{t("mail.headers.from")}</span>
            <MenuTrigger>
              <button
                type="button"
                className={styles.fromTrigger}
                aria-label={t("mail.headers.from")}
              >
                <span className={styles.fromAddress}>{activeAccount.address}</span>
                <Icon name="expand_more" opticalSize={18} />
              </button>
              <Menu
                aria-label={t("mail.headers.from")}
                selectionMode="single"
                selectedKeys={[activeAccount.id]}
                onAction={(key) => {
                  void handleAccountChange(String(key));
                }}
              >
                {sendableAccounts.map((acc) => (
                  <MenuItem key={acc.id} id={acc.id}>
                    {acc.displayName ? `${acc.displayName} (${acc.address})` : acc.address}
                  </MenuItem>
                ))}
              </Menu>
            </MenuTrigger>
          </div>
        ) : null}
        <div className={styles.fieldRow}>
          <label className={styles.fieldLabel} htmlFor="composer-to">
            {t("composer.to")}
          </label>
          <input
            id="composer-to"
            className={styles.fieldInput}
            type="email"
            placeholder={t("composer.toPlaceholder")}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <Button
            className={styles.ccToggle}
            variant="text"
            size="xs"
            icon={<Icon name={showCcBcc ? "expand_less" : "expand_more"} />}
            onPress={() => setShowCcBcc((prev) => !prev)}
            aria-expanded={showCcBcc}
          >
            Cc/Bcc
          </Button>
        </div>
        {showCcBcc ? (
          <>
            <div className={styles.fieldRow}>
              <label className={styles.fieldLabel} htmlFor="composer-cc">
                {t("composer.cc")}
              </label>
              <input
                id="composer-cc"
                className={styles.fieldInput}
                type="email"
                placeholder={t("composer.toPlaceholder")}
                value={cc}
                onChange={(e) => setCc(e.target.value)}
              />
            </div>
            <div className={styles.fieldRow}>
              <label className={styles.fieldLabel} htmlFor="composer-bcc">
                {t("composer.bcc")}
              </label>
              <input
                id="composer-bcc"
                className={styles.fieldInput}
                type="email"
                placeholder={t("composer.toPlaceholder")}
                value={bcc}
                onChange={(e) => setBcc(e.target.value)}
              />
            </div>
          </>
        ) : null}
        <div className={styles.fieldRow}>
          <label className={styles.fieldLabel} htmlFor="composer-subject">
            {t("composer.subject")}
          </label>
          <input
            id="composer-subject"
            className={styles.fieldInput}
            type="text"
            placeholder={t("composer.subjectPlaceholder")}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
      </div>

      <RichTextEditor
        mode={editorMode}
        onModeChange={(next) => {
          if (next === "plain" && editorMode === "rich") {
            setPlainBody(htmlToPlainText(htmlBody));
          } else if (next === "rich" && editorMode === "plain") {
            setHtmlBody(plainTextToHtml(plainBody));
          }
          setEditorMode(next);
        }}
        htmlValue={htmlBody}
        plainValue={plainBody}
        onHtmlChange={setHtmlBody}
        onPlainChange={setPlainBody}
        onFilesPaste={(files) => void handleUploadFiles(files)}
      />

      {attachments.length > 0 ? (
        <div className={styles.attachments}>
          {attachments.map((att) => (
            <span key={att.blobId} className={styles.attachmentChipWrap}>
              <InputChip leadingIcon={<Icon name="attach_file" />}>
                {`${att.name} (${formatBytes(att.size)})`}
              </InputChip>
              <IconButton
                size="xs"
                variant="standard"
                aria-label={t("composer.removeAttachment", { name: att.name })}
                onPress={() =>
                  setAttachments((prev) => prev.filter((a) => a.blobId !== att.blobId))
                }
              >
                <Icon name="close" />
              </IconButton>
            </span>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className={styles.hiddenFile}
        onChange={(e) => void handleUploadFiles(e.target.files)}
        aria-label={t("composer.attach")}
      />
    </>
  );

  if (isCompact) {
    return (
      <FullScreenDialog
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        headline={title}
        closeLabel={t("common.close")}
        action={
          <Button
            variant="filled"
            size="s"
            isDisabled={sending || uploading}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onPress={() => void handleSend()}
          >
            {sending ? t("composer.sending") : t("composer.send")}
          </Button>
        }
      >
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
        <div
          className={styles.mobileBody}
          onKeyDown={handleComposerKeyDown}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDraggingFiles ? (
            <div className={styles.dropOverlay}>
              <Icon name="upload_file" opticalSize={32} />
              <span>{t("composer.dropFiles")}</span>
            </div>
          ) : null}
          {composerContent}
          <div className={styles.footerLeft}>
            <Button
              variant="outlined"
              size="s"
              icon={<Icon name="attach_file" />}
              isDisabled={uploading}
              onPress={() => fileInputRef.current?.click()}
            >
              {t("composer.attach")}
            </Button>
            {draftStatusText ? (
              <output
                className={[
                  styles.draftStatus,
                  draftState === "error" ? styles.draftStatusError : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {draftStatusText}
              </output>
            ) : null}
          </div>
        </div>
      </FullScreenDialog>
    );
  }

  const sheetClass = [
    styles.docked,
    minimized ? styles.dockedMinimized : "",
    !minimized && expanded ? styles.dockedExpanded : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      className={sheetClass}
      aria-label={title}
      onKeyDown={handleComposerKeyDown}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDraggingFiles ? (
        <div className={styles.dropOverlay}>
          <Icon name="upload_file" opticalSize={32} />
          <span>{t("composer.dropFiles")}</span>
        </div>
      ) : null}
      <div className={styles.header}>
        <span className={styles.headerTitle}>{subject.trim() || title}</span>
        <div className={styles.headerActions}>
          <IconButton
            size="s"
            variant="standard"
            aria-label={t("composer.minimize")}
            onPress={() => setMinimized((v) => !v)}
          >
            <Icon name={minimized ? "expand_less" : "minimize"} />
          </IconButton>
          <IconButton
            size="s"
            variant="standard"
            aria-label={t("composer.expand")}
            onPress={() => {
              setMinimized(false);
              setExpanded((v) => !v);
            }}
          >
            <Icon name="open_in_full" />
          </IconButton>
          <IconButton size="s" variant="standard" aria-label={t("common.close")} onPress={onClose}>
            <Icon name="close" />
          </IconButton>
        </div>
      </div>

      {!minimized ? (
        <>
          <div className={styles.body}>{composerContent}</div>
          <div className={styles.footer}>
            <div className={styles.footerLeft}>
              <Button
                variant="filled"
                size="m"
                icon={<Icon name="send" />}
                isDisabled={sending || uploading}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                onPress={() => void handleSend()}
              >
                {sending ? t("composer.sending") : t("composer.send")}
              </Button>
              <IconButton
                size="m"
                variant="standard"
                aria-label={t("composer.attach")}
                isDisabled={uploading}
                onPress={() => fileInputRef.current?.click()}
              >
                <Icon name="attach_file" />
              </IconButton>
            </div>
            <output
              className={[styles.draftStatus, draftState === "error" ? styles.draftStatusError : ""]
                .filter(Boolean)
                .join(" ")}
            >
              {draftStatusText || (activeAccount?.address ?? "")}
            </output>
          </div>
        </>
      ) : null}
    </section>
  );
}
