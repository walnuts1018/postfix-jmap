import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, MailPlus, Trash2, UserPlus } from "lucide-react";
import { type SyntheticEvent, useId, useState } from "react";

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
import { formatBytes } from "#/shared/lib";
import { Badge, Button, Dialog, Input } from "#/shared/ui";

export function AccountsPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MailAccount | null>(null);
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [shareSub, setShareSub] = useState("");
  const [shareRole, setShareRole] = useState<"delegate" | "read_only">("delegate");
  const [error, setError] = useState<string | null>(null);

  const localId = useId();
  const nameId = useId();
  const subId = useId();
  const roleId = useId();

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
    onSuccess: async () => {
      setLocalPart("");
      setDisplayName("");
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => updateAccount(id, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["accounts"] }),
    onError: (err: Error) => setError(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAccount(id),
    onSuccess: async () => {
      setDeleteTarget(null);
      setSelectedId(null);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err: Error) => setError(err.message),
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
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["grants", selected?.id] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: ({ accountId, sub }: { accountId: string; sub: string }) =>
      deleteAccountGrant(accountId, sub),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["grants", selected?.id] }),
  });

  function handleCreate(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!localPart.trim()) {
      return;
    }
    createMutation.mutate();
  }

  function handleGrant(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!shareSub.trim()) {
      return;
    }
    grantMutation.mutate();
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="inline-flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label="Back to mail"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
            <h1 className="text-lg font-semibold text-balance text-ink">Accounts</h1>
          </div>
          <form method="post" action="/auth/logout">
            <Button type="submit" variant="secondary" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 p-6 md:grid-cols-[1fr_1.2fr]">
        <section className="space-y-4">
          <form
            onSubmit={handleCreate}
            className="space-y-3 rounded-lg border border-border bg-surface p-4"
          >
            <h2 className="text-sm font-semibold text-ink">Issue address</h2>
            <div className="flex items-center gap-2">
              <label htmlFor={localId} className="sr-only">
                Local part
              </label>
              <Input
                id={localId}
                value={localPart}
                onChange={(e) => setLocalPart(e.target.value)}
                placeholder="name"
                required
              />
              <span className="shrink-0 text-sm text-ink-muted">@walnuts.dev</span>
            </div>
            <div>
              <label htmlFor={nameId} className="sr-only">
                Display name
              </label>
              <Input
                id={nameId}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display name"
              />
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={createMutation.isPending}>
              <MailPlus className="size-4" aria-hidden="true" />
              Issue address
            </Button>
          </form>

          {error ? (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          ) : null}

          {accountsQuery.isError ? (
            <div role="alert" className="space-y-2 text-sm text-ink-muted">
              <p>Could not load accounts.</p>
              <Button size="sm" onClick={() => void accountsQuery.refetch()}>
                Try again
              </Button>
            </div>
          ) : null}
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {accounts.map((acct) => (
              <li key={acct.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(acct.id)}
                  aria-pressed={selected?.id === acct.id}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 ${
                    selected?.id === acct.id ? "bg-surface-muted" : "hover:bg-surface-muted/50"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">{acct.address}</div>
                    <div className="truncate text-xs text-ink-subtle tabular-nums">
                      {formatBytes(acct.usedBytes)} / {formatBytes(acct.quotaBytes)}
                    </div>
                  </div>
                  <Badge>{acct.role}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {selected ? (
          <section className="space-y-4">
            <div className="space-y-3 rounded-lg border border-border bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-ink">{selected.address}</h2>
                </div>
                {selected.role === "owner" ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete address"
                    onClick={() => setDeleteTarget(selected)}
                  >
                    <Trash2 className="size-4 text-danger" aria-hidden="true" />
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
                  className="flex items-end gap-2"
                >
                  <div className="flex-1">
                    <label
                      htmlFor={`rename-${selected.id}`}
                      className="mb-1 block text-xs font-medium text-ink-muted"
                    >
                      Display name
                    </label>
                    <Input
                      key={selected.id}
                      id={`rename-${selected.id}`}
                      name="displayName"
                      defaultValue={selected.displayName}
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={renameMutation.isPending}>
                    Save
                  </Button>
                </form>
              ) : null}
            </div>

            {selected.role === "owner" ? (
              <div className="space-y-4 rounded-lg border border-border bg-surface p-5">
                <h2 className="text-sm font-semibold text-ink">Sharing</h2>
                <form onSubmit={handleGrant} className="flex flex-wrap items-end gap-2">
                  <div className="min-w-48 flex-1">
                    <label
                      htmlFor={subId}
                      className="mb-1 block text-xs font-medium text-ink-muted"
                    >
                      ZITADEL sub
                    </label>
                    <Input
                      id={subId}
                      value={shareSub}
                      onChange={(e) => setShareSub(e.target.value)}
                      placeholder="123456789012345678"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={roleId}
                      className="mb-1 block text-xs font-medium text-ink-muted"
                    >
                      Role
                    </label>
                    <select
                      id={roleId}
                      value={shareRole}
                      onChange={(e) =>
                        setShareRole(e.target.value === "read_only" ? "read_only" : "delegate")
                      }
                      className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-ink"
                    >
                      <option value="delegate">delegate</option>
                      <option value="read_only">read_only</option>
                    </select>
                  </div>
                  <Button type="submit" variant="secondary" disabled={grantMutation.isPending}>
                    <UserPlus className="size-4" aria-hidden="true" />
                    Share
                  </Button>
                </form>

                {grantsQuery.isError ? (
                  <div role="alert" className="space-y-2 text-sm text-ink-muted">
                    <p>Could not load sharing permissions.</p>
                    <Button size="sm" onClick={() => void grantsQuery.refetch()}>
                      Try again
                    </Button>
                  </div>
                ) : null}
                <ul className="divide-y divide-border rounded-md border border-border">
                  {(grantsQuery.data ?? []).map((g) => (
                    <li
                      key={g.zitadelSub}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <span className="truncate font-mono text-xs text-ink">{g.zitadelSub}</span>
                      <div className="flex items-center gap-2">
                        <Badge>{g.role}</Badge>
                        {g.role !== "owner" ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Revoke ${g.zitadelSub}`}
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
              </div>
            ) : null}
          </section>
        ) : null}
      </main>

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete address"
      >
        <div className="space-y-4">
          <p className="text-sm text-pretty text-ink-muted">
            Deleting <strong className="font-medium text-ink">{deleteTarget?.address}</strong>{" "}
            permanently reserves the address and disables access.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Delete address
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
