import type { ReactNode } from "react";

import { Icon, IconButton, Tab, Tabs, TopAppBar } from "@kyralabs/m3exp-web/react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { LanguageSwitcher } from "#/shared/i18n";

import styles from "./SettingsShell.module.css";

export function SettingsShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const selectedKey = pathname.includes("/appearance")
    ? "appearance"
    : pathname.includes("/notifications")
      ? "notifications"
      : pathname.includes("/shortcuts")
        ? "shortcuts"
        : "accounts";

  return (
    <div className={styles.shell}>
      <TopAppBar
        variant="small"
        title={t("settings.title")}
        navigationIcon={
          <IconButton
            aria-label={t("settings.backToMail")}
            onPress={() => void navigate({ to: "/mail/all/inbox" })}
          >
            <Icon name="arrow_back" />
          </IconButton>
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
            else if (key === "notifications") void navigate({ to: "/settings/notifications" });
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
  );
}
