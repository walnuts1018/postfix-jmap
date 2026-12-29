import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bell,
  Keyboard,
  LogOut,
  Mail,
  MailPlus,
  Menu,
  PenSquare,
  Settings,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type EmailQueryFilter,
  destroyEmail,
  destroyEmails,
  getEmailDetail,
  type JMAPEmail,
  listAccounts,
  listMailboxes,
  moveEmailToMailbox,
  moveEmailsToMailbox,
  queryEmails,
  updateEmailKeywords,
  updateEmailsKeywords,
} from "#/shared/api";
import { LanguageSwitcher } from "#/shared/i18n";
import { Button } from "#/shared/ui";

import { useMailNotifications } from "../model/useMailNotifications.ts";
import { AccountSwitcher } from "./AccountSwitcher.tsx";
import { Composer } from "./Composer.tsx";
import { CreateAccountDialog } from "./CreateAccountDialog.tsx";
import { FolderTree, getMailboxLabel } from "./FolderTree.tsx";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog.tsx";
import { MessageView } from "./MessageView.tsx";
import { type ListFilterMode, ThreadList } from "./ThreadList.tsx";

function getMessageBody(email: JMAPEmail): string {
  const textPart = email.textBody[0];
  if (textPart?.partId) return email.bodyValues[textPart.partId]?.value ?? email.preview;
  const htmlPart = email.htmlBody[0];
  const html = htmlPart?.partId ? email.bodyValues[htmlPart.partId]?.value : "";
  if (!html) return email.preview;
  const document = new DOMParser().parseFromString(html, "text/html");
  return document.body.textContent.trim() || email.preview;
}

function formatQuotedMessage(email: JMAPEmail, body: string): string {
  const sender = email.from
    .map((address) => (address.name ? `${address.name} <${address.email}>` : address.email))
    .join(", ");
  return `\n\nOn ${email.receivedAt}, ${sender} wrote:\n${body
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n")}`;
}

function replyDefaults(email: JMAPEmail) {
  return {
    to: email.from[0]?.email ?? "",
    cc: "",
    bcc: "",
    subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
    body: formatQuotedMessage(email, getMessageBody(email)),
    attachments: [] as Array<{ blobId: string; name: string; type: string; size: number }>,
    draftId: undefined as string | undefined,
  };
}

function forwardDefaults(email: JMAPEmail) {
  return {
    to: "",
    cc: "",
    bcc: "",
    subject: email.subject.startsWith("Fwd:") ? email.subject : `Fwd: ${email.subject}`,
    body: `\n\n---------- Forwarded message ----------\nFrom: ${email.from.map((a) => a.email).join(", ")}\nDate: ${email.receivedAt}\nSubject: ${email.subject}\nTo: ${email.to.map((a) => a.email).join(", ")}\n\n${getMessageBody(email)}`,
    attachments: [] as Array<{ blobId: string; name: string; type: string; size: number }>,
    draftId: undefined as string | undefined,
  };
}

export function MailPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const routeSearch = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const selectedAccountId = routeSearch.account ?? "";
  const selectedMailboxId = routeSearch.mailbox ?? null;
  const selectedEmailId = routeSearch.email ?? null;
  const searchQuery = routeSearch.q ?? "";
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);
  const filterMode: ListFilterMode = routeSearch.filter ?? "all";
  const mobilePanel = routeSearch.panel ?? "messages";
  const [selectedEmailIds, setSelectedEmailIds] = useState<Set<string>>(() => new Set());

  const updateRouteSearch = useCallback(
    (patch: Partial<typeof routeSearch>, replace = false) => {
      void navigate({
        search: (previous) => ({ ...previous, ...patch }),
        replace,
      });
    },
    [navigate],
  );

  const setSelectedAccountId = useCallback(
    (account: string) => {
      setSelectedEmailIds(new Set());
      updateRouteSearch({ account: account || undefined, mailbox: undefined, email: undefined });
    },
    [setSelectedEmailIds, updateRouteSearch],
  );

  const setSelectedMailboxId = useCallback(
    (mailbox: string | null) => {
      setSelectedEmailIds(new Set());
      updateRouteSearch({ mailbox: mailbox ?? undefined, email: undefined });
    },
    [setSelectedEmailIds, updateRouteSearch],
  );

  const setSelectedEmailId = useCallback(
    (email: string | null) => {
      updateRouteSearch({ email: email ?? undefined });
    },
    [updateRouteSearch],
  );

  const setSearchQuery = useCallback(
    (query: string) => {
      setSelectedEmailIds(new Set());
      updateRouteSearch({ q: query || undefined }, true);
    },
    [setSelectedEmailIds, updateRouteSearch],
  );

  const setFilterMode = useCallback(
    (filter: ListFilterMode) => {
      setSelectedEmailIds(new Set());
      updateRouteSearch({ filter: filter === "all" ? undefined : filter });
    },
    [setSelectedEmailIds, updateRouteSearch],
  );

  const setMobilePanel = useCallback(
    (panel: "folders" | "messages" | "detail") => {
      updateRouteSearch({ panel: panel === "messages" ? undefined : panel }, true);
    },
    [updateRouteSearch],
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [composeDefaults, setComposeDefaults] = useState({
    to: "",
    cc: "",
    bcc: "",
    subject: "",
    body: "",
    attachments: [] as Array<{ blobId: string; name: string; type: string; size: number }>,
    draftId: undefined as string | undefined,
  });

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 280);
    return () => window.clearTimeout(timeout);
  }, [searchQuery]);

  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: listAccounts,
  });

  const accounts = accountsQuery.data ?? [];
  const activeAccountId =
    selectedAccountId && selectedAccountId !== "all" ? selectedAccountId : (accounts[0]?.id ?? "");
  const activeAccount = accounts.find((a) => a.id === activeAccountId) ?? null;
  const isReadOnly = activeAccount?.role === "read_only";

  const mailboxesQuery = useQuery({
    queryKey: ["mailboxes", activeAccountId],
    queryFn: () => listMailboxes(activeAccountId),
    enabled: Boolean(activeAccountId),
  });

  const mailboxes = mailboxesQuery.data ?? [];
  const effectiveMailboxId =
    selectedMailboxId && mailboxes.some((m) => m.id === selectedMailboxId)
      ? selectedMailboxId
      : (mailboxes.find((m) => m.role === "inbox")?.id ?? mailboxes[0]?.id ?? null);
  const activeMailbox = mailboxes.find((m) => m.id === effectiveMailboxId) ?? null;
  const activeMailboxLabel = activeMailbox ? getMailboxLabel(activeMailbox, t) : null;
  const inboxMailboxId = mailboxes.find((mailbox) => mailbox.role === "inbox")?.id ?? null;
  const totalUnread = mailboxes.reduce((total, mailbox) => total + mailbox.unreadEmails, 0);
  const openNotifiedEmail = useCallback(
    (emailId: string) => {
      setSelectedEmailId(emailId);
      setMobilePanel("detail");
      void updateEmailKeywords(activeAccountId, emailId, { $seen: true }).then(() =>
        queryClient.invalidateQueries({ queryKey: ["emails", activeAccountId] }),
      );
    },
    [activeAccountId, queryClient, setMobilePanel, setSelectedEmailId],
  );
  const mailNotifications = useMailNotifications(
    activeAccountId,
    inboxMailboxId,
    totalUnread,
    openNotifiedEmail,
  );

  useEffect(() => {
    const appName = t("common.appName");
    if (!activeMailbox || !activeMailboxLabel) {
      document.title = appName;
      return;
    }
    const prefix = totalUnread > 0 ? `(${totalUnread}) ` : "";
    document.title = `${prefix}${activeMailboxLabel} | ${appName}`;
  }, [activeMailbox, activeMailboxLabel, totalUnread, t]);

  const filter: EmailQueryFilter = useMemo(() => {
    const f: EmailQueryFilter = {};
    if (effectiveMailboxId) {
      f.inMailbox = effectiveMailboxId;
    }
    if (debouncedSearchQuery.trim()) {
      f.text = debouncedSearchQuery.trim();
    }
    if (filterMode === "unread") {
      f.notKeyword = "$seen";
    } else if (filterMode === "flagged") {
      f.hasKeyword = "$flagged";
    } else if (filterMode === "attachment") {
      f.hasAttachment = true;
    }
    return f;
  }, [effectiveMailboxId, debouncedSearchQuery, filterMode]);

  const emailsQuery = useInfiniteQuery({
    queryKey: ["emails", activeAccountId, filter],
    queryFn: ({ pageParam }) => queryEmails(activeAccountId, filter, 50, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === 50 ? allPages.length * 50 : undefined,
    enabled: Boolean(activeAccountId && effectiveMailboxId),
  });

  const emails = useMemo(
    () => emailsQuery.data?.pages.flatMap((page) => page) ?? [],
    [emailsQuery.data],
  );

  const detailQuery = useQuery({
    queryKey: ["email", activeAccountId, selectedEmailId],
    queryFn: () => (selectedEmailId ? getEmailDetail(activeAccountId, selectedEmailId) : null),
    enabled: Boolean(activeAccountId && selectedEmailId),
  });

  const invalidateMail = () => {
    void queryClient.invalidateQueries({ queryKey: ["emails", activeAccountId] });
    void queryClient.invalidateQueries({ queryKey: ["mailboxes", activeAccountId] });
    void queryClient.invalidateQueries({ queryKey: ["email", activeAccountId] });
  };

  const flagMutation = useMutation({
    mutationFn: (email: JMAPEmail) =>
      updateEmailKeywords(activeAccountId, email.id, {
        $flagged: !email.keywords["$flagged"],
      }),
    onSuccess: invalidateMail,
  });

  const readMutation = useMutation({
    mutationFn: (email: JMAPEmail) =>
      updateEmailKeywords(activeAccountId, email.id, {
        $seen: !email.keywords["$seen"],
      }),
    onSuccess: invalidateMail,
  });

  const deleteMutation = useMutation({
    mutationFn: (email: JMAPEmail) => {
      if (activeMailbox?.role === "trash") {
        return destroyEmail(activeAccountId, email.id);
      }
      const trash = mailboxes.find((m) => m.role === "trash");
      if (!trash) {
        return Promise.resolve();
      }
      return moveEmailToMailbox(activeAccountId, email.id, trash.id);
    },
    onSuccess: () => {
      setSelectedEmailId(null);
      setMobilePanel("messages");
      invalidateMail();
    },
  });

  const moveMutation = useMutation({
    mutationFn: ({ email, mailboxId }: { email: JMAPEmail; mailboxId: string }) =>
      moveEmailToMailbox(activeAccountId, email.id, mailboxId),
    onSuccess: () => {
      setSelectedEmailId(null);
      setMobilePanel("messages");
      invalidateMail();
    },
  });

  const bulkMarkReadMutation = useMutation({
    mutationFn: () => updateEmailsKeywords(activeAccountId, [...selectedEmailIds], { $seen: true }),
    onSuccess: () => {
      setSelectedEmailIds(new Set());
      invalidateMail();
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: () => {
      if (activeMailbox?.role === "trash") {
        return destroyEmails(activeAccountId, [...selectedEmailIds]);
      }
      const trash = mailboxes.find((mailbox) => mailbox.role === "trash");
      return trash
        ? moveEmailsToMailbox(activeAccountId, [...selectedEmailIds], trash.id)
        : Promise.resolve();
    },
    onSuccess: () => {
      setSelectedEmailIds(new Set());
      setSelectedEmailId(null);
      setMobilePanel("messages");
      invalidateMail();
    },
  });

  const bulkMoveMutation = useMutation({
    mutationFn: (mailboxId: string) =>
      moveEmailsToMailbox(activeAccountId, [...selectedEmailIds], mailboxId),
    onSuccess: () => {
      setSelectedEmailIds(new Set());
      setSelectedEmailId(null);
      invalidateMail();
    },
  });

  // Subscribe to SSE StateChange events via BFF proxy for realtime updates.
  useEffect(() => {
    if (!activeAccountId) {
      return;
    }
    const es = new EventSource("/proxy/jmap/eventsource?types=Email,Mailbox,Thread&ping=30");
    es.addEventListener("state", () => {
      void queryClient.invalidateQueries({ queryKey: ["emails"] });
      void queryClient.invalidateQueries({ queryKey: ["mail-notifications", activeAccountId] });
      void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
    });
    return () => es.close();
  }, [activeAccountId, queryClient]);

  // Keyboard shortcuts: j/k navigate, c compose, r reply, f forward, s star, # trash, Esc back.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (createOpen || composeOpen || shortcutsOpen || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.key === "Escape" && mobilePanel === "detail") {
        setMobilePanel("messages");
      } else if (e.key === "c") {
        e.preventDefault();
        setComposeDefaults({
          to: "",
          cc: "",
          bcc: "",
          subject: "",
          body: "",
          attachments: [],
          draftId: undefined,
        });
        setComposeOpen(true);
      } else if (e.key === "j" && emails.length > 0) {
        const idx = emails.findIndex((m) => m.id === selectedEmailId);
        const next = emails[Math.min(idx + 1, emails.length - 1)];
        if (next) {
          setSelectedEmailId(next.id);
        }
      } else if (e.key === "k" && emails.length > 0) {
        const idx = emails.findIndex((m) => m.id === selectedEmailId);
        const prev = emails[Math.max(idx - 1, 0)];
        if (prev) {
          setSelectedEmailId(prev.id);
        }
      } else if (e.key === "r" && detailQuery.data) {
        e.preventDefault();
        setComposeDefaults(replyDefaults(detailQuery.data));
        setComposeOpen(true);
      } else if (e.key === "f" && detailQuery.data) {
        e.preventDefault();
        setComposeDefaults(forwardDefaults(detailQuery.data));
        setComposeOpen(true);
      } else if (e.key === "s" && detailQuery.data && !isReadOnly) {
        flagMutation.mutate(detailQuery.data);
      } else if (e.key === "#" && detailQuery.data && !isReadOnly) {
        deleteMutation.mutate(detailQuery.data);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    emails,
    selectedEmailId,
    detailQuery.data,
    deleteMutation,
    flagMutation,
    createOpen,
    composeOpen,
    shortcutsOpen,
    mobilePanel,
    isReadOnly,
    setSelectedEmailId,
    setMobilePanel,
  ]);

  async function handleSelectEmail(email: JMAPEmail) {
    setSelectedEmailId(email.id);
    setMobilePanel("detail");
    if (!email.keywords["$seen"]) {
      await updateEmailKeywords(activeAccountId, email.id, { $seen: true });
      invalidateMail();
    }
  }

  function openCompose(
    defaults = {
      to: "",
      cc: "",
      bcc: "",
      subject: "",
      body: "",
      attachments: [] as Array<{ blobId: string; name: string; type: string; size: number }>,
      draftId: undefined as string | undefined,
    },
  ) {
    setComposeDefaults(defaults);
    setComposeOpen(true);
  }

  function handleReply(email: JMAPEmail) {
    openCompose(replyDefaults(email));
  }

  function handleReplyAll(email: JMAPEmail) {
    const selfAddress = activeAccount?.address.toLowerCase();
    const recipients = [...email.from, ...email.to].filter(
      (address) => address.email.toLowerCase() !== selfAddress,
    );
    const unique = [
      ...new Map(
        recipients.map((address) => [address.email.toLowerCase(), address.email]),
      ).values(),
    ];
    const cc = [
      ...new Map(
        email.cc
          .filter((address) => address.email.toLowerCase() !== selfAddress)
          .map((address) => [address.email.toLowerCase(), address.email]),
      ).values(),
    ];
    openCompose({
      to: unique.join(", "),
      cc: cc.join(", "),
      bcc: "",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: formatQuotedMessage(email, getMessageBody(email)),
      attachments: [],
      draftId: undefined,
    });
  }

  function handleForward(email: JMAPEmail) {
    openCompose(forwardDefaults(email));
  }

  function handleEditDraft(email: JMAPEmail) {
    const text = getMessageBody(email);
    setComposeDefaults({
      to: email.to.map((a) => a.email).join(", "),
      cc: email.cc.map((a) => a.email).join(", "),
      bcc: email.bcc?.map((a) => a.email).join(", ") ?? "",
      subject: email.subject,
      body: text,
      attachments: email.attachments.flatMap((att) =>
        att.blobId
          ? [
              {
                blobId: att.blobId,
                name: att.name ?? t("mail.attachmentFallback"),
                type: att.type,
                size: att.size,
              },
            ]
          : [],
      ),
      draftId: email.id,
    });
    setComposeOpen(true);
  }

  if (accountsQuery.isPending) {
    return (
      <main className="grid h-dvh grid-cols-1 bg-canvas md:grid-cols-[232px_minmax(0,1fr)] lg:grid-cols-[240px_360px_minmax(0,1fr)]">
        <div className="hidden border-r border-border bg-surface p-3 md:block">
          <div className="mb-4 h-7 w-28 animate-pulse rounded-md bg-surface-muted" />
          <div className="mb-4 h-9 w-full animate-pulse rounded-md bg-surface-muted" />
          <div className="space-y-2">
            <div className="h-7 w-full animate-pulse rounded-md bg-surface-muted" />
            <div className="h-7 w-4/5 animate-pulse rounded-md bg-surface-muted" />
          </div>
        </div>
        <div className="border-r border-border bg-surface p-4">
          <div className="mb-4 h-9 w-full animate-pulse rounded-md bg-surface-muted" />
          <div className="space-y-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2">
                <div className="h-3.5 w-1/2 animate-pulse rounded bg-surface-muted" />
                <div className="h-3 w-full animate-pulse rounded bg-surface-muted" />
              </div>
            ))}
          </div>
        </div>
        <div className="hidden bg-canvas lg:block" />
      </main>
    );
  }

  if (accountsQuery.isError) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6 text-center">
        <p role="alert" className="text-sm font-medium text-ink">
          {t("mail.couldNotLoadAccounts")}
        </p>
        <Button onClick={() => void accountsQuery.refetch()}>{t("common.tryAgain")}</Button>
      </main>
    );
  }

  if (accounts.length === 0) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-5 bg-canvas p-6 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Mail className="size-6" aria-hidden="true" />
        </div>
        <h1 translate="no" className="text-xl font-semibold text-balance text-ink">
          {t("common.appName")}
        </h1>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <MailPlus className="size-4" aria-hidden="true" />
          {t("mail.issueAddress")}
        </Button>
        <LanguageSwitcher />
        <CreateAccountDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(acct) => setSelectedAccountId(acct.id)}
        />
      </main>
    );
  }

  return (
    <div className="grid h-dvh min-h-0 grid-cols-1 overflow-hidden overscroll-none bg-canvas md:grid-cols-[232px_minmax(0,1fr)] lg:grid-cols-[240px_360px_minmax(0,1fr)]">
      <aside
        className={`${mobilePanel === "folders" ? "flex" : "hidden"} min-h-0 flex-col border-r border-border bg-surface md:flex`}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-6 items-center justify-center rounded-md bg-accent-soft text-accent">
              <Mail className="size-3.5" aria-hidden="true" />
            </span>
            <h1 translate="no" className="text-sm font-semibold text-ink">
              {t("common.appName")}
            </h1>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={t("mail.backToMessages")}
            onClick={() => setMobilePanel("messages")}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="p-2.5 pb-1">
          <Button
            variant="primary"
            className="w-full"
            aria-keyshortcuts="c"
            onClick={() => {
              openCompose();
              setMobilePanel("messages");
            }}
          >
            <PenSquare className="size-4" aria-hidden="true" />
            {t("mail.compose")}
          </Button>
        </div>

        <AccountSwitcher
          accounts={accounts}
          selectedAccountId={activeAccountId}
          onSelect={(id) => {
            setSelectedAccountId(id);
            setSelectedMailboxId(null);
            setSelectedEmailId(null);
          }}
          onOpenCreate={() => setCreateOpen(true)}
        />

        {mailboxesQuery.isError ? (
          <div role="alert" className="space-y-2 p-3 text-sm text-ink-muted">
            <p>{t("mail.couldNotLoadFolders")}</p>
            <Button size="sm" onClick={() => void mailboxesQuery.refetch()}>
              {t("common.tryAgain")}
            </Button>
          </div>
        ) : (
          <FolderTree
            mailboxes={mailboxes}
            selectedMailboxId={effectiveMailboxId}
            onSelect={(id) => {
              setSelectedMailboxId(id);
              setSelectedEmailId(null);
              setMobilePanel("messages");
            }}
          />
        )}

        <div className="shrink-0 space-y-2 border-t border-border px-2.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-1">
            <Link
              to="/accounts"
              className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Settings className="size-3.5" aria-hidden="true" />
              {t("mail.accounts")}
            </Link>
            <form method="post" action="/auth/logout">
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-ink-muted"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                {t("common.signOut")}
              </Button>
            </form>
          </div>
          <div className="flex items-center justify-between gap-1 px-1">
            <LanguageSwitcher />
            {!mailNotifications.pushSupported ? (
              <span className="text-xs text-ink-subtle">{t("mail.notificationsUnsupported")}</span>
            ) : mailNotifications.permission === "denied" ? (
              <span className="text-xs text-ink-subtle">{t("mail.notificationsBlocked")}</span>
            ) : mailNotifications.pushSubscribed ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-ink-muted"
                disabled={mailNotifications.pushBusy}
                onClick={() => void mailNotifications.disableNotifications()}
              >
                <Bell className="size-3.5" aria-hidden="true" />
                {t("mail.disableNotifications")}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-ink-muted"
                disabled={mailNotifications.pushBusy}
                onClick={() => void mailNotifications.enableNotifications()}
              >
                <Bell className="size-3.5" aria-hidden="true" />
                {t("mail.enableNotifications")}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-ink-subtle"
              aria-label={t("mail.shortcuts.open")}
              aria-keyshortcuts="?"
              title={t("mail.shortcuts.open")}
              onClick={() => setShortcutsOpen(true)}
            >
              <Keyboard className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </aside>

      <div
        className={`${mobilePanel === "messages" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col ${mobilePanel === "detail" ? "md:hidden lg:flex" : "md:flex"}`}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-r border-b border-border bg-surface px-2 md:hidden">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMobilePanel("folders")}
            aria-label={t("mail.openFolders")}
          >
            <Menu className="size-4" aria-hidden="true" />
            <span className="truncate font-semibold text-ink">
              {activeMailboxLabel ?? t("mail.folders")}
            </span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("mail.compose")}
            onClick={() => openCompose()}
          >
            <PenSquare className="size-4" aria-hidden="true" />
          </Button>
        </div>

        {emailsQuery.isError ? (
          <div
            role="alert"
            className="flex h-full flex-col items-center justify-center gap-3 border-r border-border bg-surface p-6 text-center text-sm text-ink-muted"
          >
            <p>{t("mail.couldNotLoadMessages")}</p>
            <Button size="sm" onClick={() => void emailsQuery.refetch()}>
              {t("common.tryAgain")}
            </Button>
          </div>
        ) : !mailboxesQuery.isError ? (
          <ThreadList
            folderName={activeMailboxLabel ?? t("mail.messages")}
            emails={emails}
            mailboxes={mailboxes}
            activeMailboxId={activeMailbox?.id ?? null}
            selectedEmailIds={selectedEmailIds}
            readOnly={isReadOnly}
            isTrash={activeMailbox?.role === "trash"}
            isLoading={emailsQuery.isLoading || mailboxesQuery.isLoading}
            isFetching={emailsQuery.isFetching}
            hasMore={emailsQuery.hasNextPage}
            isLoadingMore={emailsQuery.isFetchingNextPage}
            onLoadMore={() => void emailsQuery.fetchNextPage()}
            selectedEmailId={selectedEmailId}
            searchQuery={searchQuery}
            filterMode={filterMode}
            onSearchChange={setSearchQuery}
            onFilterModeChange={setFilterMode}
            onClearFilters={() => {
              setSearchQuery("");
              setFilterMode("all");
            }}
            onRefresh={invalidateMail}
            onSelect={(email) => void handleSelectEmail(email)}
            onToggleSelection={(emailId) =>
              setSelectedEmailIds((current) => {
                const next = new Set(current);
                if (next.has(emailId)) next.delete(emailId);
                else next.add(emailId);
                return next;
              })
            }
            onToggleSelectVisible={() =>
              setSelectedEmailIds((current) => {
                if (emails.length > 0 && emails.every((email) => current.has(email.id))) {
                  const next = new Set(current);
                  for (const email of emails) next.delete(email.id);
                  return next;
                }
                return new Set([...current, ...emails.map((email) => email.id)]);
              })
            }
            onBulkMarkRead={() => bulkMarkReadMutation.mutate()}
            onBulkDelete={() => bulkDeleteMutation.mutate()}
            onBulkMove={(mailboxId) => bulkMoveMutation.mutate(mailboxId)}
          />
        ) : null}
      </div>

      <main
        className={`${mobilePanel === "detail" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col bg-surface lg:flex`}
      >
        <div className="flex h-12 shrink-0 items-center border-b border-border bg-surface px-2 lg:hidden">
          <Button variant="ghost" size="sm" onClick={() => setMobilePanel("messages")}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>{activeMailboxLabel ?? t("mail.messages")}</span>
          </Button>
        </div>

        {detailQuery.isError ? (
          <div
            role="alert"
            className="flex h-full flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-sm text-ink-muted"
          >
            <p>{t("mail.couldNotLoadMessage")}</p>
            <Button size="sm" onClick={() => void detailQuery.refetch()}>
              {t("common.tryAgain")}
            </Button>
          </div>
        ) : (
          <MessageView
            accountId={activeAccountId}
            mailboxChoices={mailboxes.map((mailbox) => ({
              id: mailbox.id,
              name: getMailboxLabel(mailbox, t),
            }))}
            isTrash={activeMailbox?.role === "trash"}
            email={detailQuery.data ?? null}
            isLoading={Boolean(selectedEmailId) && detailQuery.isLoading}
            isDeleting={deleteMutation.isPending}
            readOnly={isReadOnly}
            onReply={handleReply}
            onReplyAll={handleReplyAll}
            onForward={handleForward}
            onMove={(email, mailboxId) => moveMutation.mutate({ email, mailboxId })}
            onEditDraft={
              activeMailbox?.role === "drafts" && !isReadOnly ? handleEditDraft : undefined
            }
            onToggleFlag={(email) => flagMutation.mutate(email)}
            onToggleRead={(email) => readMutation.mutate(email)}
            onDelete={(email) => deleteMutation.mutate(email)}
          />
        )}
      </main>

      <CreateAccountDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(acct) => setSelectedAccountId(acct.id)}
      />

      <KeyboardShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {composeOpen ? (
        <Composer
          open={composeOpen}
          accounts={accounts}
          defaultAccountId={activeAccountId}
          initialTo={composeDefaults.to}
          initialCc={composeDefaults.cc}
          initialBcc={composeDefaults.bcc}
          initialSubject={composeDefaults.subject}
          initialBody={composeDefaults.body}
          initialAttachments={composeDefaults.attachments}
          initialDraftId={composeDefaults.draftId}
          onClose={() => setComposeOpen(false)}
          onSent={invalidateMail}
        />
      ) : null}
      {mailNotifications.toast ? (
        <div className="fixed right-4 bottom-4 z-30 max-w-sm">
          <div aria-live="polite" aria-atomic="true">
            <button
              type="button"
              onClick={() => {
                openNotifiedEmail(mailNotifications.toast!.emailId);
                mailNotifications.clearToast();
              }}
              className="w-full rounded-xl border border-border-strong bg-surface p-4 text-left shadow-xl transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="block text-xs font-medium text-accent-ink">
                {t("mail.newMessage")}
              </span>
              <span className="mt-1 block truncate text-sm font-semibold text-ink">
                {mailNotifications.toast.sender}
              </span>
              <span className="mt-0.5 block truncate text-sm text-ink-muted">
                {mailNotifications.toast.subject || t("common.noSubject")}
              </span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
