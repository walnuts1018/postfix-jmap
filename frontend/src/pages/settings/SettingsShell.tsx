import {
  Icon,
  IconButton,
  Tab,
  Tabs,
  TopAppBar,
  useWindowSizeClass,
} from "@kyralabs/m3exp-web/react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAccountsQuery } from "#/entities/account";
import { useAllMailboxesQuery } from "#/entities/mailbox";
import { LanguageSwitcher } from "#/shared/i18n";
import { MailAppShell } from "#/widgets/app-shell";

import styles from "./SettingsShell.module.css";

export function SettingsShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sizeClass = useWindowSizeClass();
  const isCompact = sizeClass.widthClass === "compact";
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);

  const accountsQuery = useAccountsQuery();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountIds = useMemo(() => accounts.map((a) => a.id), [accounts]);
  const mailboxesQuery = useAllMailboxesQuery(accountIds);
  const mailboxesByAccount = useMemo(() => mailboxesQuery.data ?? {}, [mailboxesQuery.data]);

  const handleSelectNavKey = useCallback(
    (key: string) => {
      if (key === "all-inbox") {
        void navigate({ to: "/mail/all/inbox" });
      } else if (key === "search") {
        void navigate({ to: "/mail/all/search", search: { q: "" } });
      } else if (key === "settings") {
        void navigate({ to: "/settings/accounts" });
      } else if (key.startsWith("mb:")) {
        const [, accId, mbId] = key.split(":");
        if (accId && mbId) {
          void navigate({
            to: "/mail/$accountId/$mailboxId",
            params: { accountId: accId, mailboxId: mbId },
          });
        }
      }
    },
    [navigate],
  );

  const selectedKey = pathname.includes("/appearance")
    ? "appearance"
    : pathname.includes("/notifications")
      ? "notifications"
      : pathname.includes("/shortcuts")
        ? "shortcuts"
        : "accounts";

  return (
    <MailAppShell
      accounts={accounts}
      mailboxesByAccount={mailboxesByAccount}
      activeAccountId="all"
      selectedNavKey="settings"
      onSelectNavKey={handleSelectNavKey}
      onCompose={() => void navigate({ to: "/mail/all/inbox", search: { compose: "1" } })}
      mobileDrawerOpen={mobileDrawerOpen}
      onMobileDrawerOpenChange={setMobileDrawerOpen}
      accountSheetOpen={accountSheetOpen}
      onAccountSheetOpenChange={setAccountSheetOpen}
    >
      <div className={styles.paneWrap}>
        <div className={styles.pane}>
          <div className={styles.appBarWrap}>
            <TopAppBar
              variant="small"
              title={t("settings.title")}
              navigationIcon={
                isCompact ? (
                  <IconButton
                    aria-label={t("nav.openMenu")}
                    onPress={() => setMobileDrawerOpen(true)}
                  >
                    <Icon name="menu" />
                  </IconButton>
                ) : undefined
              }
              actions={
                <>
                  <LanguageSwitcher />
                  <IconButton
                    aria-label={t("common.signOut")}
                    onPress={() => window.location.assign("/auth/logout")}
                  >
                    <Icon name="logout" />
                  </IconButton>
                </>
              }
            />
          </div>

          <div className={styles.scrollArea}>
            <main className={styles.main}>
              <Tabs
                className={styles.tabs}
                variant="primary"
                scrollable
                iconPosition="leading"
                aria-label={t("settings.title")}
                selectedKey={selectedKey}
                onSelectionChange={(key) => {
                  if (key === "accounts") void navigate({ to: "/settings/accounts" });
                  else if (key === "appearance") void navigate({ to: "/settings/appearance" });
                  else if (key === "notifications")
                    void navigate({ to: "/settings/notifications" });
                  else if (key === "shortcuts") void navigate({ to: "/settings/shortcuts" });
                }}
              >
                <Tab id="accounts" icon="manage_accounts">
                  {t("nav.accounts")}
                </Tab>
                <Tab id="appearance" icon="dark_mode">
                  {t("nav.appearance")}
                </Tab>
                <Tab id="notifications" icon="notifications">
                  {t("nav.notifications")}
                </Tab>
                <Tab id="shortcuts" icon="keyboard">
                  {t("nav.shortcuts")}
                </Tab>
              </Tabs>

              <div className={styles.content}>{children}</div>
            </main>
          </div>
        </div>
      </div>
    </MailAppShell>
  );
}
