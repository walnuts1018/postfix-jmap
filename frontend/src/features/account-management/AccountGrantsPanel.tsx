import {
  Button,
  Icon,
  IconButton,
  Menu,
  MenuItem,
  MenuTrigger,
  TextField,
} from "@kyralabs/m3exp-web/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useUndoSnackbar } from "#/app/providers";
import { deleteAccountGrant, listAccountGrants, upsertAccountGrant } from "#/shared/api";

import styles from "./AccountGrantsPanel.module.css";

interface AccountGrantsPanelProps {
  accountId: string;
}

export function AccountGrantsPanel({ accountId }: AccountGrantsPanelProps) {
  const { t } = useTranslation();
  const { showMessage } = useUndoSnackbar();
  const queryClient = useQueryClient();
  const [sub, setSub] = useState("");
  const [role, setRole] = useState<"delegate" | "read_only">("delegate");

  const grantsQueryKey = ["account-grants", accountId] as const;
  const { data: grants, isError } = useQuery({
    queryKey: grantsQueryKey,
    queryFn: () => listAccountGrants(accountId),
  });

  const addMutation = useMutation({
    mutationFn: () => upsertAccountGrant(accountId, sub.trim(), role),
    onSuccess: () => {
      setSub("");
      void queryClient.invalidateQueries({ queryKey: grantsQueryKey });
    },
    onError: (err: unknown) => {
      showMessage(err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (zitadelSub: string) => deleteAccountGrant(accountId, zitadelSub),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: grantsQueryKey });
    },
    onError: (err: unknown) => {
      showMessage(err instanceof Error ? err.message : t("common.tryAgain"));
    },
  });

  return (
    <div className={styles.section}>
      <h4 className={styles.heading}>{t("accounts.sharing")}</h4>
      <div className={styles.formRow}>
        <TextField
          className={styles.subField}
          variant="outlined"
          label={t("accounts.zitadelSub")}
          value={sub}
          onChange={setSub}
        />
        <MenuTrigger>
          <Button variant="outlined" size="m" trailingIcon={<Icon name="expand_more" />}>
            {role === "delegate" ? t("roles.delegate") : t("roles.read_only")}
          </Button>
          <Menu
            aria-label={t("accounts.role")}
            selectionMode="single"
            selectedKeys={[role]}
            onAction={(key) => {
              const next = String(key);
              if (next === "delegate" || next === "read_only") setRole(next);
            }}
          >
            <MenuItem id="delegate">{t("roles.delegate")}</MenuItem>
            <MenuItem id="read_only">{t("roles.read_only")}</MenuItem>
          </Menu>
        </MenuTrigger>
        <Button
          variant="tonal"
          size="m"
          isDisabled={!sub.trim() || addMutation.isPending}
          onPress={() => addMutation.mutate()}
        >
          {t("accounts.share")}
        </Button>
      </div>

      {isError ? (
        <p className={styles.empty}>{t("accounts.couldNotLoadGrants")}</p>
      ) : !grants || grants.length === 0 ? (
        <p className={styles.empty}>{t("accounts.onlyYouAccess")}</p>
      ) : (
        <div className={styles.grantList}>
          {grants.map((grant) => (
            <div key={grant.zitadelSub} className={styles.grantItem}>
              <div className={styles.grantMeta}>
                <span className={styles.grantSub}>{grant.zitadelSub}</span>
                <span className={styles.grantRole}>{t(`roles.${grant.role}`)}</span>
              </div>
              {grant.role !== "owner" ? (
                <IconButton
                  variant="standard"
                  size="s"
                  aria-label={t("accounts.revoke", { sub: grant.zitadelSub })}
                  onPress={() => deleteMutation.mutate(grant.zitadelSub)}
                >
                  <Icon name="close" />
                </IconButton>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
