import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { getEmailDetail, getThreadMessages, type JMAPEmail } from "#/shared/api";
import { cn, formatFullDateTime, sanitizeEmailHtml } from "#/shared/lib";

interface ThreadConversationProps {
  accountId: string;
  email: JMAPEmail;
}

function getReadableBody(email: JMAPEmail): string {
  const textPart = email.textBody[0];
  if (textPart?.partId) return email.bodyValues[textPart.partId]?.value ?? email.preview;
  const htmlPart = email.htmlBody[0];
  const html = htmlPart?.partId ? email.bodyValues[htmlPart.partId]?.value : "";
  if (!html) return email.preview;
  const safeHtml = sanitizeEmailHtml(html, { allowExternalImages: false, cidMap: {} }).html;
  return (
    new DOMParser().parseFromString(safeHtml, "text/html").body.textContent.trim() || email.preview
  );
}

function ThreadMessage({ accountId, email }: { accountId: string; email: JMAPEmail }) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const detailQuery = useQuery({
    queryKey: ["thread-email", accountId, email.id],
    queryFn: () => getEmailDetail(accountId, email.id),
    enabled: expanded,
  });
  const sender = email.from[0]?.name || email.from[0]?.email || t("common.unknown");
  const date = formatFullDateTime(email.receivedAt, i18n.resolvedLanguage ?? i18n.language);

  return (
    <li className="border-t border-border first:border-t-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        {expanded ? (
          <ChevronDown className="mt-0.5 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        ) : (
          <ChevronRight className="mt-0.5 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="truncate text-sm font-medium text-ink">{sender}</span>
            <span className="text-xs text-ink-subtle">{date}</span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-ink-muted">
            {email.subject || t("common.noSubject")}
          </span>
          {!expanded ? (
            <span className="mt-1 line-clamp-2 text-xs text-ink-subtle">{email.preview}</span>
          ) : null}
        </span>
      </button>
      {expanded ? (
        <div className="border-t border-border bg-canvas px-9 py-3">
          {detailQuery.isLoading ? (
            <output className="block text-xs text-ink-subtle">
              {t("mail.loadingConversationMessage")}
            </output>
          ) : detailQuery.isError ? (
            <p role="alert" className="text-xs text-danger">
              {t("mail.couldNotLoadMessage")}
            </p>
          ) : detailQuery.data ? (
            <pre className="max-w-[72ch] text-sm leading-relaxed wrap-break-word whitespace-pre-wrap text-ink">
              {getReadableBody(detailQuery.data)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function ThreadConversation({ accountId, email }: ThreadConversationProps) {
  const { t } = useTranslation();
  const threadQuery = useQuery({
    queryKey: ["thread-messages", accountId, email.threadId],
    queryFn: () => getThreadMessages(accountId, email.threadId),
    enabled: Boolean(accountId && email.threadId),
  });
  const messages = threadQuery.data?.filter((message) => message.id !== email.id) ?? [];

  if (threadQuery.isLoading || messages.length === 0) return null;

  return (
    <section
      aria-label={t("mail.conversation")}
      className={cn("shrink-0 border-b border-border bg-surface-muted/40")}
    >
      <h3 className="px-3 pt-3 pb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">
        {t("mail.conversation", { count: messages.length + 1 })}
      </h3>
      <ul className="mx-3 mb-3 overflow-hidden rounded-lg border border-border bg-surface">
        {messages.map((message) => (
          <ThreadMessage key={message.id} accountId={accountId} email={message} />
        ))}
      </ul>
    </section>
  );
}
