import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MailPlus, Menu, PenSquare } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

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
import { Button } from "#/shared/ui";

import { AccountSwitcher } from "./AccountSwitcher.tsx";
import { Composer } from "./Composer.tsx";
import { CreateAccountDialog } from "./CreateAccountDialog.tsx";
import { FolderTree } from "./FolderTree.tsx";
import { MessageView } from "./MessageView.tsx";
import { type ListFilterMode, ThreadList } from "./ThreadList.tsx";

export function MailPage() {
  const queryClient = useQueryClient();
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [selectedMailboxId, setSelectedMailboxId] = useState<string | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<ListFilterMode>("all");
  const [mobilePanel, setMobilePanel] = useState<"folders" | "messages" | "detail">("messages");
  const [createOpen, setCreateOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeDefaults, setComposeDefaults] = useState({ to: "", subject: "", body: "" });

  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: listAccounts,
  });

  const accounts = accountsQuery.data ?? [];
  const activeAccountId =
    selectedAccountId && selectedAccountId !== "all" ? selectedAccountId : (accounts[0]?.id ?? "");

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

  // Keyboard shortcuts: j/k navigate, c compose, # delete.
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
      if (createOpen || composeOpen || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (e.key === "c") {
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
      } else if (e.key === "#" && detailQuery.data) {
        deleteMutation.mutate(detailQuery.data);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [emails, selectedEmailId, detailQuery.data, deleteMutation, createOpen, composeOpen]);

  async function handleSelectEmail(email: JMAPEmail) {
    setSelectedEmailId(email.id);
    setMobilePanel("detail");
    if (!email.keywords["$seen"]) {
      await updateEmailKeywords(activeAccountId, email.id, { $seen: true });
      invalidateMail();
    }
  }

  function handleReply(email: JMAPEmail) {
    setComposeDefaults({
      to: email.from[0]?.email ?? "",
      subject: email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
      body: "",
    });
    setComposeOpen(true);
  }

  function handleForward(email: JMAPEmail) {
    setComposeDefaults({
      to: "",
      subject: email.subject.startsWith("Fwd:") ? email.subject : `Fwd: ${email.subject}`,
      body: `\n\n${email.preview}`,
    });
    setComposeOpen(true);
  }

  if (accountsQuery.isPending || accountsQuery.isError) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6 text-center">
        {accountsQuery.isError ? (
          <>
            <p role="alert" className="text-sm text-ink">
              Could not load accounts.
            </p>
            <Button onClick={() => void accountsQuery.refetch()}>Try again</Button>
          </>
        ) : (
          <p className="text-sm text-ink-muted">Loading accounts…</p>
        )}
      </main>
    );
  }

  if (accounts.length === 0) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6">
        <h1 className="text-xl font-semibold text-balance text-ink">walnuts-mail</h1>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <MailPlus className="size-4" aria-hidden="true" />
          Issue address
        </Button>
        <CreateAccountDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(acct) => setSelectedAccountId(acct.id)}
        />
      </main>
    );
  }

  return (
    <div className="grid h-dvh min-h-0 grid-cols-1 bg-canvas md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[240px_360px_minmax(0,1fr)]">
      <aside
        className={`${mobilePanel === "folders" ? "flex" : "hidden"} min-h-0 flex-col border-r border-border bg-surface md:flex`}
      >
        <button
          type="button"
          className="min-h-11 px-4 text-left text-sm md:hidden"
          onClick={() => setMobilePanel("messages")}
        >
          ← Messages
        </button>
        <div className="p-3 pb-0">
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              setComposeDefaults({ to: "", subject: "", body: "" });
              setComposeOpen(true);
            }}
          >
            <PenSquare className="size-4" aria-hidden="true" />
            Compose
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
          <div role="alert" className="space-y-2 p-4 text-sm text-ink-muted">
            <p>Could not load folders.</p>
            <Button size="sm" onClick={() => void mailboxesQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}
        <FolderTree
          mailboxes={mailboxes}
          selectedMailboxId={effectiveMailboxId}
          onSelect={(id) => {
            setSelectedMailboxId(id);
            setSelectedEmailId(null);
            setMobilePanel("messages");
          }}
        />
      </aside>

      <div
        className={`${mobilePanel === "messages" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col ${mobilePanel === "detail" ? "md:hidden lg:flex" : "md:flex"}`}
      >
        <button
          type="button"
          className="flex min-h-11 items-center gap-2 border-b border-border px-4 text-sm md:hidden"
          onClick={() => setMobilePanel("folders")}
        >
          <Menu className="size-4" aria-hidden="true" /> Folders
        </button>
        {emailsQuery.isError ? (
          <div role="alert" className="space-y-2 p-4 text-sm text-ink-muted">
            <p>Could not load messages.</p>
            <Button size="sm" onClick={() => void emailsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}
        {!emailsQuery.isError && !mailboxesQuery.isError ? (
          <ThreadList
            emails={emails}
            isLoading={emailsQuery.isLoading}
            selectedEmailId={selectedEmailId}
            searchQuery={searchQuery}
            filterMode={filterMode}
            onSearchChange={setSearchQuery}
            onFilterModeChange={setFilterMode}
            onSelect={(email) => void handleSelectEmail(email)}
          />
        ) : null}
      </div>
      <main
        className={`${mobilePanel === "detail" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col lg:flex`}
      >
        <button
          type="button"
          className="flex min-h-11 items-center gap-2 border-b border-border px-4 text-sm lg:hidden"
          onClick={() => setMobilePanel("messages")}
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> Messages
        </button>
        {detailQuery.isError ? (
          <div role="alert" className="space-y-2 p-4 text-sm text-ink-muted">
            <p>Could not load message.</p>
            <Button size="sm" onClick={() => void detailQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}
        {!detailQuery.isError ? (
          <MessageView
            accountId={activeAccountId}
            email={detailQuery.data ?? null}
            onReply={handleReply}
            onForward={handleForward}
            onToggleFlag={(email) => flagMutation.mutate(email)}
            onDelete={(email) => deleteMutation.mutate(email)}
          />
        ) : null}
      </main>
      <CreateAccountDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(acct) => setSelectedAccountId(acct.id)}
      />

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
