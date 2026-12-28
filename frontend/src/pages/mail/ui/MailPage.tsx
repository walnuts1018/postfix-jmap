import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Keyboard,
  LogOut,
  Mail,
  MailPlus,
  Menu,
  PenSquare,
  Settings,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type EmailQueryFilter,
  getEmailDetail,
  type JMAPEmail,
  listAccounts,
  listMailboxes,
  moveEmailToMailbox,
  queryEmails,
  updateEmailKeywords,
} from "#/shared/api";
import { LanguageSwitcher } from "#/shared/i18n";
import { Button } from "#/shared/ui";

import { AccountSwitcher } from "./AccountSwitcher.tsx";
import { Composer } from "./Composer.tsx";
import { CreateAccountDialog } from "./CreateAccountDialog.tsx";
import { FolderTree, getMailboxLabel } from "./FolderTree.tsx";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog.tsx";
import { MessageView } from "./MessageView.tsx";
import { type ListFilterMode, ThreadList } from "./ThreadList.tsx";

export function MailPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [selectedMailboxId, setSelectedMailboxId] = useState<string | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<ListFilterMode>("all");
  const [mobilePanel, setMobilePanel] = useState<"folders" | "messages" | "detail">("messages");
  const [createOpen, setCreateOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [composeDefaults, setComposeDefaults] = useState({ to: "", subject: "", body: "" });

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

  useEffect(() => {
    const appName = t("common.appName");
    if (!activeMailbox || !activeMailboxLabel) {
      document.title = appName;
      return;
    }
    const prefix = activeMailbox.unreadEmails > 0 ? `(${activeMailbox.unreadEmails}) ` : "";
    document.title = `${prefix}${activeMailboxLabel} | ${appName}`;
  }, [activeMailbox, activeMailboxLabel, t]);

  const filter: EmailQueryFilter = useMemo(() => {
    const f: EmailQueryFilter = {};
    if (effectiveMailboxId) {
      f.inMailbox = effectiveMailboxId;
    }
    if (searchQuery.trim()) {
      f.text = searchQuery.trim();
    }
    if (filterMode === "unread") {
      f.notKeyword = "$seen";
    } else if (filterMode === "flagged") {
      f.hasKeyword = "$flagged";
    } else if (filterMode === "attachment") {
      f.hasAttachment = true;
    }
    return f;
  }, [effectiveMailboxId, searchQuery, filterMode]);

  const emailsQuery = useQuery({
    queryKey: ["emails", activeAccountId, filter],
    queryFn: () => queryEmails(activeAccountId, filter),
    enabled: Boolean(activeAccountId && effectiveMailboxId),
  });

  const emails = useMemo(() => emailsQuery.data ?? [], [emailsQuery.data]);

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

  // Subscribe to SSE StateChange events via BFF proxy for realtime updates.
  useEffect(() => {
    if (!activeAccountId) {
      return;
    }
    const es = new EventSource("/proxy/jmap/eventsource?types=Email,Mailbox,Thread&ping=30");
    es.addEventListener("state", () => {
      void queryClient.invalidateQueries({ queryKey: ["emails"] });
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
        setComposeDefaults({ to: "", subject: "", body: "" });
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
        setComposeDefaults({
          to: detailQuery.data.from[0]?.email ?? "",
          subject: detailQuery.data.subject.startsWith("Re:")
            ? detailQuery.data.subject
            : `Re: ${detailQuery.data.subject}`,
          body: "",
        });
        setComposeOpen(true);
      } else if (e.key === "f" && detailQuery.data) {
        e.preventDefault();
        setComposeDefaults({
          to: "",
          subject: detailQuery.data.subject.startsWith("Fwd:")
            ? detailQuery.data.subject
            : `Fwd: ${detailQuery.data.subject}`,
          body: `\n\n${detailQuery.data.preview}`,
        });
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
  ]);

  async function handleSelectEmail(email: JMAPEmail) {
    setSelectedEmailId(email.id);
    setMobilePanel("detail");
    if (!email.keywords["$seen"]) {
      await updateEmailKeywords(activeAccountId, email.id, { $seen: true });
      invalidateMail();
    }
  }

  function openCompose(defaults = { to: "", subject: "", body: "" }) {
    setComposeDefaults(defaults);
    setComposeOpen(true);
  }

  function handleReply(email: JMAPEmail) {
    openCompose({
      to: email.from[0]?.email ?? "",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: "",
    });
  }

  function handleForward(email: JMAPEmail) {
    openCompose({
      to: "",
      subject: email.subject.startsWith("Fwd:") ? email.subject : `Fwd: ${email.subject}`,
      body: `\n\n${email.preview}`,
    });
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
            isLoading={emailsQuery.isLoading || mailboxesQuery.isLoading}
            isFetching={emailsQuery.isFetching}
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
            email={detailQuery.data ?? null}
            isLoading={Boolean(selectedEmailId) && detailQuery.isLoading}
            isDeleting={deleteMutation.isPending}
            readOnly={isReadOnly}
            onReply={handleReply}
            onForward={handleForward}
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
          initialSubject={composeDefaults.subject}
          initialBody={composeDefaults.body}
          onClose={() => setComposeOpen(false)}
          onSent={invalidateMail}
        />
      ) : null}
    </div>
  );
}
