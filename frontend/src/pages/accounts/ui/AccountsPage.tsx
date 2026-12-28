import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Eye, LogOut, MailPlus, Trash2, UserPlus, Users } from "lucide-react";
import { type SyntheticEvent, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  createAccount,
  deleteAccount,
  deleteAccountGrant,
  listAccountGrants,
  listAccounts,
  type MailAccount,
  updateAccount,
  upsertAccountGrant,
} from "#/shared/api";
import { LanguageSwitcher } from "#/shared/i18n";
import { cn, formatBytes } from "#/shared/lib";
import { AlertDialog, Badge, Button, Input } from "#/shared/ui";

function quotaPercent(used: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((used / total) * 100));
}

export function AccountsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MailAccount | null>(null);
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [shareSub, setShareSub] = useState("");
  const [shareRole, setShareRole] = useState<"delegate" | "read_only">("delegate");

  const [createError, setCreateError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameSavedFor, setRenameSavedFor] = useState<string | null>(null);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const localId = useId();
  const nameId = useId();
  const subId = useId();
  const roleId = useId();
  const issueHeadingId = useId();
  const shareHeadingId = useId();

  useEffect(() => {
    document.title = t("accounts.pageTitle");
  }, [t]);

  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: listAccounts });
  const accounts = accountsQuery.data ?? [];
  const selected = accounts.find((a) => a.id === selectedId) ?? accounts[0] ?? null;

  const grantsQuery = useQuery({
    queryKey: ["grants", selected?.id],
    queryFn: () => (selected ? listAccountGrants(selected.id) : Promise.resolve([])),
    enabled: Boolean(selected && selected.role === "owner"),
  });

  const createMutation = useMutation({
    mutationFn: () => createAccount(localPart.trim(), displayName.trim()),
    onSuccess: async (acct) => {
      setLocalPart("");
      setDisplayName("");
      setCreateError(null);
      setSelectedId(acct.id);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err: Error) => setCreateError(err.message),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => updateAccount(id, name),
    onSuccess: async (_acct, vars) => {
      setRenameError(null);
      setRenameSavedFor(vars.id);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err: Error) => {
      setRenameSavedFor(null);
      setRenameError(err.message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAccount(id),
    onSuccess: async () => {
      setDeleteError(null);
      setDeleteTarget(null);
      setSelectedId(null);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err: Error) => setDeleteError(err.message),
  });

  const grantMutation = useMutation({
    mutationFn: () => {
      if (!selected) {
        return Promise.resolve();
      }
      return upsertAccountGrant(selected.id, shareSub.trim(), shareRole);
    },
    onSuccess: async () => {
      setShareSub("");
      setGrantError(null);
      await queryClient.invalidateQueries({ queryKey: ["grants", selected?.id] });
    },
    onError: (err: Error) => setGrantError(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: ({ accountId, sub }: { accountId: string; sub: string }) =>
      deleteAccountGrant(accountId, sub),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["grants", selected?.id] }),
    onError: (err: Error) => setGrantError(err.message),
  });

  function handleCreate(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!localPart.trim()) {
      return;
    }
    setCreateError(null);
    createMutation.mutate();
  }

  function handleGrant(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!shareSub.trim()) {
      return;
    }
    setGrantError(null);
    grantMutation.mutate();
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Link
              to="/"
              className="inline-flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={t("accounts.backToMail")}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
            <h1 className="text-lg font-semibold text-balance text-ink">{t("accounts.heading")}</h1>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <form method="post" action="/auth/logout">
              <Button type="submit" variant="secondary" size="sm">
                <LogOut className="size-3.5" aria-hidden="true" />
                {t("common.signOut")}
              </Button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 md:grid-cols-[1fr_1.3fr]">
        <section className="space-y-5">
          {accountsQuery.isError ? (
            <div
              role="alert"
              className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm text-ink-muted"
            >
              <p>{t("accounts.couldNotLoadAccounts")}</p>
              <Button size="sm" onClick={() => void accountsQuery.refetch()}>
                {t("common.tryAgain")}
              </Button>
            </div>
          ) : accountsQuery.isPending ? (
            <div className="space-y-2 rounded-xl border border-border bg-surface p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2 py-1.5">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-surface-muted" />
                  <div className="h-2 w-full animate-pulse rounded bg-surface-muted" />
                </div>
              ))}
            </div>
          ) : accounts.length > 0 ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {accounts.map((acct) => {
                const active = selected?.id === acct.id;
                const percent = quotaPercent(acct.usedBytes, acct.quotaBytes);
                return (
                  <li key={acct.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(acct.id);
                        setRenameError(null);
                        setGrantError(null);
                        setRenameSavedFor(null);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
                        active ? "bg-accent-soft" : "hover:bg-surface-hover",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span
                          translate="no"
                          className={cn(
                            "truncate text-sm font-medium",
                            active ? "text-accent-ink" : "text-ink",
                          )}
                        >
                          {acct.address}
                        </span>
                        <Badge variant={active ? "accent" : "neutral"}>
                          {t(`roles.${acct.role}`)}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3">
                        <progress
                          value={percent}
                          max={100}
                          aria-label={t("accounts.storageUsed", { address: acct.address })}
                          className="h-1.5 flex-1"
                        />
                        <span className="shrink-0 text-xs text-ink-subtle tabular-nums">
                          {formatBytes(acct.usedBytes)} / {formatBytes(acct.quotaBytes)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <form
            onSubmit={handleCreate}
            aria-labelledby={issueHeadingId}
            className="space-y-3 rounded-xl border border-border bg-surface p-4"
          >
            <h2 id={issueHeadingId} className="text-sm font-semibold text-ink">
              {t("accounts.issueAddress")}
            </h2>
            <div className="space-y-1.5">
              <label htmlFor={localId} className="block text-xs font-medium text-ink-muted">
                {t("accounts.address")}
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id={localId}
                  value={localPart}
                  onChange={(e) => {
                    setLocalPart(e.target.value);
                    if (createError) setCreateError(null);
                  }}
                  placeholder={t("accounts.localPartPlaceholder")}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
                <span translate="no" className="shrink-0 text-sm text-ink-muted">
                  @walnuts.dev
                </span>
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={nameId} className="block text-xs font-medium text-ink-muted">
                {t("accounts.displayName")}
              </label>
              <Input
                id={nameId}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t("accounts.displayNamePlaceholder")}
                autoComplete="name"
              />
            </div>
            {createError ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {createError}
              </p>
            ) : null}
            <Button type="submit" variant="primary" size="sm" disabled={createMutation.isPending}>
              <MailPlus className="size-4" aria-hidden="true" />
              {createMutation.isPending ? t("accounts.issuing") : t("accounts.issueAddress")}
            </Button>
          </form>
        </section>

        {selected ? (
          <section className="space-y-5">
            <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 translate="no" className="truncate text-base font-semibold text-ink">
                    {selected.address}
                  </h2>
                  <div className="flex items-center gap-2 text-xs text-ink-subtle tabular-nums">
                    <Badge variant="accent">{t(`roles.${selected.role}`)}</Badge>
                    <span>
                      {formatBytes(selected.usedBytes)} / {formatBytes(selected.quotaBytes)}
                    </span>
                  </div>
                </div>
                {selected.role === "owner" ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("accounts.deleteAddress")}
                    className="hover:bg-danger-soft hover:text-danger"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(selected);
                    }}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>

              {selected.role === "owner" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const rawName = fd.get("displayName");
                    const nextName = typeof rawName === "string" ? rawName.trim() : "";
                    renameMutation.mutate({ id: selected.id, name: nextName });
                  }}
                  className="space-y-2 border-t border-border pt-4"
                >
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <label
                        htmlFor={`rename-${selected.id}`}
                        className="block text-xs font-medium text-ink-muted"
                      >
                        {t("accounts.displayName")}
                      </label>
                      <Input
                        key={selected.id}
                        id={`rename-${selected.id}`}
                        name="displayName"
                        defaultValue={selected.displayName}
                        onChange={() => {
                          if (renameSavedFor) setRenameSavedFor(null);
                        }}
                      />
                    </div>
                    <Button type="submit" variant="secondary" disabled={renameMutation.isPending}>
                      {renameMutation.isPending ? t("common.saving") : t("common.save")}
                    </Button>
                  </div>
                  {renameError ? (
                    <p role="alert" className="text-xs font-medium text-danger">
                      {renameError}
                    </p>
                  ) : null}
                  {renameSavedFor === selected.id ? (
                    <p aria-live="polite" className="text-xs text-ink-subtle">
                      {t("common.saved")}
                    </p>
                  ) : null}
                </form>
              ) : (
                <p className="flex items-center gap-2 border-t border-border pt-4 text-xs text-ink-muted">
                  <Eye className="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                  {selected.role === "read_only"
                    ? t("accounts.readOnlyNotice")
                    : t("accounts.delegateNotice")}
                </p>
              )}
            </div>

            {selected.role === "owner" ? (
              <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
                <h2 id={shareHeadingId} className="text-sm font-semibold text-ink">
                  {t("accounts.sharing")}
                </h2>
                <form
                  onSubmit={handleGrant}
                  aria-labelledby={shareHeadingId}
                  className="flex flex-wrap items-end gap-2"
                >
                  <div className="min-w-44 flex-1 space-y-1.5">
                    <label htmlFor={subId} className="block text-xs font-medium text-ink-muted">
                      {t("accounts.zitadelSub")}
                    </label>
                    <Input
                      id={subId}
                      value={shareSub}
                      onChange={(e) => {
                        setShareSub(e.target.value);
                        if (grantError) setGrantError(null);
                      }}
                      placeholder="123456789012345678"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={roleId} className="block text-xs font-medium text-ink-muted">
                      {t("accounts.role")}
                    </label>
                    <select
                      id={roleId}
                      value={shareRole}
                      onChange={(e) =>
                        setShareRole(e.target.value === "read_only" ? "read_only" : "delegate")
                      }
                      className="h-9 rounded-md border border-border-strong bg-surface px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
                    >
                      <option value="delegate">{t("roles.delegate")}</option>
                      <option value="read_only">{t("roles.read_only")}</option>
                    </select>
                  </div>
                  <Button type="submit" variant="secondary" disabled={grantMutation.isPending}>
                    <UserPlus className="size-4" aria-hidden="true" />
                    {t("accounts.share")}
                  </Button>
                </form>

                {grantError ? (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {grantError}
                  </p>
                ) : null}

                {grantsQuery.isError ? (
                  <div role="alert" className="space-y-2 text-sm text-ink-muted">
                    <p>{t("accounts.couldNotLoadGrants")}</p>
                    <Button size="sm" onClick={() => void grantsQuery.refetch()}>
                      {t("common.tryAgain")}
                    </Button>
                  </div>
                ) : grantsQuery.isPending ? (
                  <div className="space-y-2 rounded-lg border border-border p-3">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-surface-muted" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-surface-muted" />
                  </div>
                ) : grantsQuery.data.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg bg-surface-muted px-3 py-2.5 text-xs text-ink-muted">
                    <Users className="size-3.5 text-ink-subtle" aria-hidden="true" />
                    {t("accounts.onlyYouAccess")}
                  </div>
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                    {grantsQuery.data.map((g) => (
                      <li
                        key={g.zitadelSub}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm"
                      >
                        <span translate="no" className="truncate font-mono text-xs text-ink">
                          {g.zitadelSub}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge>{t(`roles.${g.role}`)}</Badge>
                          {g.role !== "owner" ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t("accounts.revoke", { sub: g.zitadelSub })}
                              className="size-7 hover:bg-danger-soft hover:text-danger"
                              onClick={() =>
                                revokeMutation.mutate({ accountId: selected.id, sub: g.zitadelSub })
                              }
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </section>
        ) : null}
      </main>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={t("accounts.deleteAddress")}
        description={t("accounts.deleteConfirmDescription", {
          address: deleteTarget?.address ?? "",
        })}
      >
        {deleteError ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {deleteError}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={deleteMutation.isPending}
            onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
          >
            {deleteMutation.isPending ? t("common.deleting") : t("accounts.deleteAddress")}
          </Button>
        </div>
      </AlertDialog>
    </div>
  );
}
