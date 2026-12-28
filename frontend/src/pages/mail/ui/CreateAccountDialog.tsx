import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SyntheticEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { createAccount, type MailAccount } from "#/shared/api";
import { Button, Dialog, Input } from "#/shared/ui";

export interface CreateAccountDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (account: MailAccount) => void;
}

export function CreateAccountDialog({ open, onClose, onCreated }: CreateAccountDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const localId = useId();
  const nameId = useId();
  const errId = useId();

  const mutation = useMutation({
    mutationFn: () => createAccount(localPart.trim(), displayName.trim()),
    onSuccess: async (acct) => {
      setLocalPart("");
      setDisplayName("");
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      await queryClient.invalidateQueries({ queryKey: ["jmap", "session"] });
      onCreated?.(acct);
      onClose();
    },
    onError: (err: Error) => {
      setError(err.message);
    },
  });

  function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!localPart.trim()) {
      setError(t("createAccount.localPartRequired"));
      return;
    }
    setError(null);
    mutation.mutate();
  }

  return (
    <Dialog open={open} onClose={onClose} title={t("createAccount.title")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={localId} className="mb-1.5 block text-xs font-medium text-ink-muted">
            {t("createAccount.address")}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={localId}
              name="localPart"
              value={localPart}
              onChange={(e) => {
                setLocalPart(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("createAccount.localPartPlaceholder")}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? errId : undefined}
            />
            <span translate="no" className="shrink-0 text-sm text-ink-muted">
              @walnuts.dev
            </span>
          </div>
          {error ? (
            <p id={errId} role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {error}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={nameId} className="mb-1.5 block text-xs font-medium text-ink-muted">
            {t("createAccount.displayName")}
          </label>
          <Input
            id={nameId}
            name="displayName"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t("createAccount.displayNamePlaceholder")}
            autoComplete="name"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={mutation.isPending}>
            {mutation.isPending ? t("createAccount.issuing") : t("createAccount.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
