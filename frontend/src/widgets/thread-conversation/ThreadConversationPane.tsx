import {
  Button,
  ButtonGroup,
  ButtonGroupItem,
  Card,
  Icon,
  IconButton,
  LoadingIndicator,
  Menu,
  MenuItem,
  MenuTrigger,
  TopAppBar,
  useWindowSizeClass,
} from "@kyralabs/m3exp-web/react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useUndoSnackbar } from "#/app/providers";
import { buildReplyHeaders } from "#/entities/mail";
import { findMailboxByRole } from "#/entities/mailbox";
import {
  downloadBlobUrl,
  type JMAPEmail,
  type JMAPMailbox,
  type MailAccount,
  sendEmail,
} from "#/shared/api";
import { formatBytes, formatFullDateTime } from "#/shared/lib";
import { EmptyState } from "#/shared/ui";

import { HtmlEmailFrame } from "./HtmlEmailFrame.tsx";

import styles from "./ThreadConversationPane.module.css";

interface ThreadConversationPaneProps {
  account: MailAccount | undefined;
  mailboxes: JMAPMailbox[];
  messages: JMAPEmail[];
  isLoading: boolean;
  isError: boolean;
  isDarkTheme: boolean;
  isTrashFolder?: boolean;
  hasSelectedThread?: boolean;
  showBackButton: boolean;
  onBack: () => void;
  onArchive: (emailIds: string[]) => void;
  onTrash: (emailIds: string[]) => void;
  onToggleUnread: (emailIds: string[], markUnread: boolean) => void;
  onToggleStar: (emailId: string, starred: boolean) => void;
  onMoveToMailbox: (emailIds: string[], mailboxId: string) => void;
  onReplyPopout: (
    mode: "reply" | "replyAll" | "forward",
    email: JMAPEmail,
    draftText?: string,
  ) => void;
  onSent?: () => void;
}

function MessageHtmlBody({
  accountId,
  attachments,
  rawHtml,
  isDarkTheme,
  forceLightBg,
}: {
  accountId: string | undefined;
  attachments: JMAPEmail["attachments"];
  rawHtml: string;
  isDarkTheme: boolean;
  forceLightBg: boolean;
}) {
  const inlineParts = useMemo(
    () =>
      attachments.filter((att): att is typeof att & { cid: string; blobId: string } =>
        Boolean(att.cid && att.blobId && att.type.startsWith("image/")),
      ),
    [attachments],
  );
  const [cidMap, setCidMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!accountId || inlineParts.length === 0) {
      setCidMap({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      inlineParts.map(async (part) => {
        try {
          const url = downloadBlobUrl(accountId, part.blobId, part.name || part.cid, part.type);
          const res = await fetch(url, { credentials: "same-origin" });
          if (!res.ok) return null;
          const blob = await res.blob();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === "string") resolve(reader.result);
              else reject(new Error("Invalid reader result"));
            };
            reader.onerror = () => reject(new Error("Failed to read inline image"));
            reader.readAsDataURL(blob);
          });
          return [part.cid.replace(/^<|>$/g, ""), dataUrl] as const;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const map: Record<string, string> = {};
      for (const entry of entries) {
        if (entry) map[entry[0]] = entry[1];
      }
      setCidMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, inlineParts]);

  return (
    <HtmlEmailFrame
      rawHtml={rawHtml}
      isDarkTheme={isDarkTheme}
      forceLightBg={forceLightBg}
      cidMap={cidMap}
    />
  );
}

export function ThreadConversationPane({
  account,
  mailboxes,
  messages,
  isLoading,
  isError,
  isDarkTheme,
  isTrashFolder = false,
  hasSelectedThread = false,
  showBackButton,
  onBack,
  onArchive,
  onTrash,
  onToggleUnread,
  onToggleStar,
  onMoveToMailbox,
  onReplyPopout,
  onSent,
}: ThreadConversationPaneProps) {
  const { i18n, t } = useTranslation();
  const { showMessage } = useUndoSnackbar();
  const sizeClass = useWindowSizeClass();
  const isCompact = sizeClass.widthClass === "compact";
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [lightBgIds, setLightBgIds] = useState<Set<string>>(() => new Set());
  const [inlineReplyOpen, setInlineReplyOpen] = useState(false);
  const [inlineReplyText, setInlineReplyText] = useState("");
  const [inlineSending, setInlineSending] = useState(false);

  if (isLoading) {
    return (
      <div className={styles.pane}>
        <div className={styles.centerState}>
          <LoadingIndicator aria-label={t("mail.loadingMessage")} />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={styles.pane}>
        <div className={styles.centerState}>
          <EmptyState icon="error" title={t("mail.couldNotLoadMessage")} />
        </div>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className={styles.pane}>
        <div className={styles.centerState}>
          {hasSelectedThread ? (
            <EmptyState icon="error" title={t("mail.couldNotLoadMessage")} />
          ) : (
            <EmptyState icon="mail" title={t("mail.selectMessagePrompt")} />
          )}
        </div>
      </div>
    );
  }

  const latest = messages[messages.length - 1]!;
  const allIds = messages.map((m) => m.id);
  const isStarred = Boolean(latest.keywords["$flagged"]);
  const subject = latest.subject || t("common.noSubject");

  const labelNames = new Set<string>();
  for (const msg of messages) {
    for (const [mbId, active] of Object.entries(msg.mailboxIds)) {
      if (!active) continue;
      const mb = mailboxes.find((m) => m.id === mbId);
      if (mb) {
        labelNames.add(
          mb.role ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name }) : mb.name,
        );
      }
    }
  }

  const toggleExpand = (id: string, currentlyExpanded: boolean) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (currentlyExpanded) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLightBg = (id: string) => {
    setLightBgIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleInlineSend = async () => {
    if (!account || !inlineReplyText.trim()) return;
    const draftMb = findMailboxByRole(mailboxes, "drafts");
    const sentMb = findMailboxByRole(mailboxes, "sent");
    if (!draftMb || !sentMb) return;
    const recipient = latest.from[0]?.email;
    if (!recipient) return;

    setInlineSending(true);
    try {
      await sendEmail({
        accountId: account.id,
        fromAddress: account.address,
        fromName: account.displayName,
        to: [recipient],
        subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
        textBody: inlineReplyText,
        ...buildReplyHeaders(latest),
        draftMailboxId: draftMb.id,
        sentMailboxId: sentMb.id,
      });
      setInlineReplyText("");
      setInlineReplyOpen(false);
      showMessage(t("mail.undo.sending"));
      onSent?.();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : "Failed to send reply");
    } finally {
      setInlineSending(false);
    }
  };

  const handleCopyAddress = async (email: string) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      showMessage(t("mail.addressCopied"));
    } catch {
      showMessage(t("mail.addressCopyFailed"));
    }
  };

  return (
    <div className={styles.pane}>
      <div className={styles.appBarWrap}>
        <TopAppBar
          variant="small"
          title=""
          navigationIcon={
            showBackButton ? (
              <IconButton aria-label={t("mail.backToMessages")} onPress={onBack}>
                <Icon name="arrow_back" />
              </IconButton>
            ) : undefined
          }
          actions={
            <>
              <IconButton aria-label={t("mail.actions.archive")} onPress={() => onArchive(allIds)}>
                <Icon name="archive" />
              </IconButton>
              <IconButton
                aria-label={isTrashFolder ? t("mail.deletePermanently") : t("mail.actions.delete")}
                onPress={() => onTrash(allIds)}
              >
                <Icon name={isTrashFolder ? "delete_forever" : "delete"} />
              </IconButton>
              <IconButton
                aria-label={t("mail.actions.markUnread")}
                onPress={() => onToggleUnread(allIds, true)}
              >
                <Icon name="mark_email_unread" />
              </IconButton>
              <IconButton
                aria-label={isStarred ? t("mail.actions.unstar") : t("mail.actions.star")}
                onPress={() => onToggleStar(latest.id, !isStarred)}
              >
                <Icon name="star" fill={isStarred} />
              </IconButton>
              {isCompact ? (
                <MenuTrigger>
                  <IconButton aria-label={t("mail.actions.moreActions")}>
                    <Icon name="more_vert" />
                  </IconButton>
                  <Menu
                    aria-label={t("mail.actions.moreActions")}
                    onAction={(key) => {
                      const action = String(key);
                      if (action === "__print__") window.print();
                      else if (action.startsWith("mb:")) onMoveToMailbox(allIds, action.slice(3));
                    }}
                  >
                    <MenuItem id="__print__">{t("mail.actions.print")}</MenuItem>
                    {mailboxes.map((mb) => (
                      <MenuItem key={mb.id} id={`mb:${mb.id}`}>
                        {`${t("mail.moveToFolder")}: ${
                          mb.role
                            ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name })
                            : mb.name
                        }`}
                      </MenuItem>
                    ))}
                  </Menu>
                </MenuTrigger>
              ) : (
                <>
                  <IconButton aria-label={t("mail.actions.print")} onPress={() => window.print()}>
                    <Icon name="print" />
                  </IconButton>
                  {mailboxes.length > 0 ? (
                    <MenuTrigger>
                      <IconButton aria-label={t("mail.moveToFolder")}>
                        <Icon name="drive_file_move" />
                      </IconButton>
                      <Menu
                        aria-label={t("mail.moveToFolder")}
                        onAction={(key) => onMoveToMailbox(allIds, String(key))}
                      >
                        {mailboxes.map((mb) => (
                          <MenuItem key={mb.id} id={mb.id}>
                            {mb.role
                              ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name })
                              : mb.name}
                          </MenuItem>
                        ))}
                      </Menu>
                    </MenuTrigger>
                  ) : null}
                </>
              )}
            </>
          }
        />
      </div>

      <div className={styles.scrollArea}>
        <div className={styles.subjectHeader}>
          <h1 className={styles.subject}>{subject}</h1>
          {Array.from(labelNames).map((name) => (
            <span key={name} className={styles.labelChip}>
              {name}
            </span>
          ))}
        </div>

        <div className={styles.messages}>
          {messages.map((msg, idx) => {
            const isLatest = idx === messages.length - 1;
            const isUnread = !msg.keywords["$seen"];
            const isExpanded = isLatest || isUnread || expandedIds.has(msg.id);
            const sender = msg.from[0]?.name || msg.from[0]?.email || t("common.unknown");
            const initial = (sender.trim()[0] ?? "?").toUpperCase();
            const htmlPart = msg.htmlBody[0];
            const textPart = msg.textBody[0];
            const htmlContent = htmlPart?.partId
              ? msg.bodyValues[htmlPart.partId]?.value
              : undefined;
            const textContent = textPart?.partId
              ? msg.bodyValues[textPart.partId]?.value
              : undefined;
            const forceLightBg = lightBgIds.has(msg.id);

            return (
              <Card key={msg.id} as="article" variant="outlined" className={styles.messageCard}>
                <div className={styles.messageHeader}>
                  <button
                    type="button"
                    className={styles.headerToggleBtn}
                    onClick={() => toggleExpand(msg.id, isExpanded)}
                    aria-expanded={isExpanded}
                  >
                    <span className={styles.avatar}>{initial}</span>
                    <div className={styles.senderMeta}>
                      <span className={styles.senderName}>{sender}</span>
                      <span className={styles.recipientLine}>
                        {isExpanded
                          ? `${t("mail.headers.to")}: ${msg.to.map((a) => a.name || a.email).join(", ")}`
                          : msg.preview}
                      </span>
                    </div>
                  </button>
                  {msg.from[0]?.email ? (
                    <IconButton
                      size="xs"
                      variant="standard"
                      className={styles.copyEmailBtn}
                      aria-label={`${t("mail.headers.from")}: ${msg.from[0].email}`}
                      onPress={() => void handleCopyAddress(msg.from[0]!.email)}
                    >
                      <Icon name="content_copy" opticalSize={16} />
                    </IconButton>
                  ) : null}

                  <div className={styles.headerRight}>
                    <span className={styles.timestamp}>
                      {formatFullDateTime(msg.receivedAt, i18n.language)}
                    </span>
                    {isExpanded && htmlContent && isDarkTheme ? (
                      <IconButton
                        size="s"
                        variant="standard"
                        aria-label={
                          forceLightBg
                            ? t("mail.showDarkBackground")
                            : t("mail.showLightBackground")
                        }
                        onPress={() => toggleLightBg(msg.id)}
                      >
                        <Icon name={forceLightBg ? "dark_mode" : "light_mode"} />
                      </IconButton>
                    ) : null}
                  </div>
                </div>

                {isExpanded ? (
                  <>
                    <div className={styles.bodyArea}>
                      {htmlContent ? (
                        <MessageHtmlBody
                          accountId={account?.id}
                          attachments={msg.attachments}
                          rawHtml={htmlContent}
                          isDarkTheme={isDarkTheme}
                          forceLightBg={forceLightBg}
                        />
                      ) : (
                        <pre className={styles.plainBody}>{textContent ?? msg.preview}</pre>
                      )}
                    </div>

                    {(() => {
                      const visibleAttachments = msg.attachments.filter((att) => {
                        if (!att.blobId) return false;
                        if (
                          htmlContent &&
                          att.cid &&
                          att.disposition === "inline" &&
                          htmlContent
                            .toLowerCase()
                            .includes(`cid:${att.cid.replace(/^<|>$/g, "").toLowerCase()}`)
                        ) {
                          return false;
                        }
                        return true;
                      });
                      if (visibleAttachments.length === 0 || !account) return null;
                      return (
                        <div className={styles.attachments}>
                          {visibleAttachments.map((att) => {
                            if (!att.blobId) return null;
                            const name = att.name || t("mail.attachmentFallback");
                            return (
                              <a
                                key={`${att.blobId}-${att.partId ?? name}`}
                                href={downloadBlobUrl(account.id, att.blobId, name, att.type)}
                                className={styles.attachmentLink}
                                download={name}
                              >
                                <Icon name="download" opticalSize={18} />
                                <span>{`${name} (${formatBytes(att.size)})`}</span>
                              </a>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </>
                ) : null}
              </Card>
            );
          })}
        </div>

        <div className={styles.actionRow}>
          {isCompact ? (
            <>
              <Button
                variant="tonal"
                size="s"
                icon={<Icon name="reply" />}
                onPress={() => setInlineReplyOpen(true)}
              >
                {t("mail.actions.reply")}
              </Button>
              <Button
                variant="tonal"
                size="s"
                icon={<Icon name="reply_all" />}
                onPress={() => onReplyPopout("replyAll", latest)}
              >
                {t("mail.actions.replyAll")}
              </Button>
              <Button
                variant="tonal"
                size="s"
                icon={<Icon name="forward" />}
                onPress={() => onReplyPopout("forward", latest)}
              >
                {t("mail.actions.forward")}
              </Button>
            </>
          ) : (
            <ButtonGroup variant="standard" size="m" buttonVariant="tonal">
              <ButtonGroupItem
                id="reply"
                icon={<Icon name="reply" />}
                onPress={() => setInlineReplyOpen(true)}
              >
                {t("mail.actions.reply")}
              </ButtonGroupItem>
              <ButtonGroupItem
                id="replyAll"
                icon={<Icon name="reply_all" />}
                onPress={() => onReplyPopout("replyAll", latest)}
              >
                {t("mail.actions.replyAll")}
              </ButtonGroupItem>
              <ButtonGroupItem
                id="forward"
                icon={<Icon name="forward" />}
                onPress={() => onReplyPopout("forward", latest)}
              >
                {t("mail.actions.forward")}
              </ButtonGroupItem>
            </ButtonGroup>
          )}
        </div>

        {inlineReplyOpen ? (
          <div className={styles.inlineReply}>
            <div className={styles.inlineReplyHeader}>
              <span>
                {t("mail.actions.reply")}: {latest.from[0]?.name || latest.from[0]?.email || ""}
              </span>
              <IconButton
                size="s"
                variant="standard"
                aria-label={t("composer.popOut")}
                onPress={() => {
                  onReplyPopout("reply", latest, inlineReplyText);
                  setInlineReplyOpen(false);
                  setInlineReplyText("");
                }}
              >
                <Icon name="open_in_full" />
              </IconButton>
            </div>
            <textarea
              className={styles.inlineReplyTextarea}
              value={inlineReplyText}
              onChange={(e) => setInlineReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  (e.metaKey || e.ctrlKey) &&
                  e.key === "Enter" &&
                  !inlineSending &&
                  inlineReplyText.trim()
                ) {
                  e.preventDefault();
                  void handleInlineSend();
                }
              }}
              placeholder={t("composer.messagePlaceholder")}
              aria-label={t("composer.message")}
            />
            <div className={styles.inlineReplyFooter}>
              <Button variant="text" size="s" onPress={() => setInlineReplyOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="filled"
                size="s"
                icon={<Icon name="send" />}
                isDisabled={inlineSending || !inlineReplyText.trim()}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                onPress={() => void handleInlineSend()}
              >
                {inlineSending ? t("composer.sending") : t("composer.send")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
