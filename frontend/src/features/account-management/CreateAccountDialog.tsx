import { AlertDialog, Button, TextField } from "@kyralabs/m3exp-web/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ACCOUNTS_QUERY_KEY } from "#/entities/account";
import { createAccount, type MailAccount } from "#/shared/api";

import styles from "./CreateAccountDialog.module.css";

interface CreateAccountDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (account: MailAccount) => void;
}

export function CreateAccountDialog({ isOpen, onOpenChange, onCreated }: CreateAccountDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => createAccount(localPart.trim(), displayName.trim()),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
      setLocalPart("");
      setDisplayName("");
      setError(null);
      onOpenChange(false);
      onCreated?.(created);
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : "Failed to create account");
    },
  });

  const handleSubmit = () => {
    if (!localPart.trim()) {
      setError(t("createAccount.localPartRequired"));
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon="add"
      headline={t("createAccount.title")}
      dismissButton={
        <Button variant="text" onPress={() => onOpenChange(false)}>
          {t("common.cancel")}
        </Button>
      }
      confirmButton={
        <Button variant="filled" isDisabled={mutation.isPending} onPress={handleSubmit}>
          {mutation.isPending ? t("createAccount.issuing") : t("createAccount.submit")}
        </Button>
      }
    >
      <div className={styles.form}>
        <TextField
          variant="outlined"
          label={t("createAccount.address")}
          placeholder={t("createAccount.localPartPlaceholder")}
          suffix="@walnuts.dev"
          value={localPart}
          onChange={setLocalPart}
          isRequired
        />
        <TextField
          variant="outlined"
          label={t("createAccount.displayName")}
          placeholder={t("createAccount.displayNamePlaceholder")}
          value={displayName}
          onChange={setDisplayName}
        />
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </AlertDialog>
  );
}
