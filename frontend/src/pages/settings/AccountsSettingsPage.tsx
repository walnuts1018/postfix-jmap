import {
  AlertDialog,
  Button,
  Card,
  Icon,
  LinearProgress,
  LoadingIndicator,
  TextField,
} from "@kyralabs/m3exp-web/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useUndoSnackbar } from "#/app/providers";
import { ACCOUNTS_QUERY_KEY, useAccountsQuery } from "#/entities/account";
import { AccountGrantsPanel, CreateAccountDialog } from "#/features/account-management";
import { deleteAccount, type MailAccount, updateAccount } from "#/shared/api";
import { formatBytes } from "#/shared/lib";
import { EmptyState } from "#/shared/ui";

import styles from "./SettingsPages.module.css";

function AccountCard({ account }: { account: MailAccount }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showMessage } = useUndoSnackbar();
  const [displayName, setDisplayName] = useState(account.displayName);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () => updateAccount(account.id, displayName.trim()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
      showMessage(t("common.saved"));
    },
    onError: (err: unknown) => {
      showMessage(err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteAccount(account.id),
    onSuccess: () => {
      setConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: ACCOUNTS_QUERY_KEY });
    },
    onError: (err: unknown) => {
      showMessage(err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  const quotaPct = account.quotaBytes > 0 ? Math.min(1, account.usedBytes / account.quotaBytes) : 0;
  const isOwner = account.role === "owner";

  return (
    <Card variant="outlined" className={styles.card}>
      <div className={styles.accountHeader}>
        <div className={styles.accountMeta}>
          <span className={styles.accountAddress}>{account.address}</span>
          <span className={styles.accountRole}>{t(`roles.${account.role}`)}</span>
        </div>
        {isOwner ? (
          <Button
            variant="text"
            size="s"
            icon={<Icon name="delete" />}
            onPress={() => setConfirmOpen(true)}
          >
            {t("common.delete")}
          </Button>
        ) : null}
      </div>

      <div>
        <LinearProgress
          value={quotaPct}
          aria-label={t("accounts.storageUsed", { address: account.address })}
        />
        <span className={styles.quotaText}>
          {`${formatBytes(account.usedBytes)} / ${formatBytes(account.quotaBytes)}`}
        </span>
      </div>

      {isOwner ? (
        <>
          <div className={styles.editRow}>
            <TextField
              className={styles.nameField}
              variant="outlined"
              label={t("accounts.displayName")}
              value={displayName}
              onChange={setDisplayName}
            />
            <Button
              variant="tonal"
              size="m"
              isDisabled={saveMutation.isPending}
              onPress={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? t("common.saving") : t("common.save")}
            </Button>
          </div>
          <AccountGrantsPanel accountId={account.id} />
        </>
      ) : (
        <p className={styles.sectionDesc}>
          {(() => {
            switch (account.role) {
              case "owner":
                return null;
              case "read_only":
                return t("accounts.readOnlyNotice");
              case "sender_only":
                return t("accounts.senderOnlyNotice");
              case "delegate":
                return t("accounts.delegateNotice");
            }
          })()}
        </p>
      )}

      <AlertDialog
        isOpen={confirmOpen}
        onOpenChange={setConfirmOpen}
        icon="delete_forever"
        headline={t("accounts.deleteAddress")}
        dismissButton={
          <Button variant="text" onPress={() => setConfirmOpen(false)}>
            {t("common.cancel")}
          </Button>
        }
        confirmButton={
          <Button
            variant="filled"
            isDisabled={deleteMutation.isPending}
            onPress={() => deleteMutation.mutate()}
          >
            {deleteMutation.isPending ? t("common.deleting") : t("common.delete")}
          </Button>
        }
      >
        {t("accounts.deleteConfirmDescription", { address: account.address })}
      </AlertDialog>
    </Card>
  );
}

export function AccountsSettingsPage() {
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const { data: accounts, isLoading, isError } = useAccountsQuery();

  return (
    <>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>{t("accounts.heading")}</h2>
        <Button variant="filled" icon={<Icon name="add" />} onPress={() => setCreateOpen(true)}>
          {t("accounts.issueAddress")}
        </Button>
      </div>

      {isLoading ? (
        <LoadingIndicator aria-label={t("mail.loadingMessage")} />
      ) : isError || !accounts ? (
        <EmptyState icon="error" title={t("accounts.couldNotLoadAccounts")} />
      ) : (
        accounts.map((acc) => <AccountCard key={acc.id} account={acc} />)
      )}

      <CreateAccountDialog isOpen={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
