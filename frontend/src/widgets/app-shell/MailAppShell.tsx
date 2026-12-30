import {
  Button,
  ExtendedFab,
  Fab,
  Icon,
  ModalBottomSheet,
  NavigationDrawer,
  NavigationSuiteScaffold,
  useWindowSizeClass,
} from "@kyralabs/m3exp-web/react";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { JMAPMailbox, MailAccount } from "#/shared/api";

import { getAccountBadgeTone, getAccountShortLabel } from "#/entities/account";
import { getMailboxIcon, sortMailboxes } from "#/entities/mailbox";

import styles from "./MailAppShell.module.css";

interface MailAppShellProps {
  accounts: MailAccount[];
  mailboxesByAccount: Record<string, JMAPMailbox[]>;
  activeAccountId: string;
  selectedNavKey: string;
  onSelectNavKey: (key: string) => void;
  onCompose: () => void;
  mobileDrawerOpen: boolean;
  onMobileDrawerOpenChange: (open: boolean) => void;
  accountSheetOpen: boolean;
  onAccountSheetOpenChange: (open: boolean) => void;
  children: ReactNode;
}

export function MailAppShell({
  accounts,
  mailboxesByAccount,
  activeAccountId,
  selectedNavKey,
  onSelectNavKey,
  onCompose,
  mobileDrawerOpen,
  onMobileDrawerOpenChange,
  accountSheetOpen,
  onAccountSheetOpenChange,
  children,
}: MailAppShellProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sizeClass = useWindowSizeClass();
  const isCompact = sizeClass.widthClass === "compact";
  const isLarge = sizeClass.widthClass === "large" || sizeClass.widthClass === "extra-large";

  const totalUnread = useMemo(() => {
    let sum = 0;
    for (const mbs of Object.values(mailboxesByAccount)) {
      const inbox = mbs.find((mb) => mb.role === "inbox");
      if (inbox) sum += inbox.unreadEmails;
    }
    return sum;
  }, [mailboxesByAccount]);

  const activeAccount =
    activeAccountId === "all"
      ? accounts[0]
      : (accounts.find((a) => a.id === activeAccountId) ?? accounts[0]);

  const suiteItems = useMemo(() => {
    if (isCompact) {
      return [
        {
          key: "all-inbox",
          icon: "all_inbox",
          label: t("nav.inbox"),
          badge: totalUnread > 0 ? totalUnread : false,
        },
        {
          key: "search",
          icon: "search",
          label: t("nav.search"),
        },
        {
          key: "settings",
          icon: "settings",
          label: t("nav.settings"),
        },
      ];
    }

    const base: Array<{
      key: string;
      icon: string;
      label: string;
      badge?: number | false;
    }> = [
      {
        key: "all-inbox",
        icon: "all_inbox",
        label: t("nav.allInboxes"),
        badge: totalUnread > 0 ? totalUnread : false,
      },
    ];

    if (activeAccount) {
      const mbs = sortMailboxes(mailboxesByAccount[activeAccount.id] ?? []);
      for (const mb of mbs.slice(0, 6)) {
        base.push({
          key: `mb:${activeAccount.id}:${mb.id}`,
          icon: getMailboxIcon(mb.role),
          label: mb.role ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name }) : mb.name,
          badge: mb.role === "inbox" && mb.unreadEmails > 0 ? mb.unreadEmails : false,
        });
      }
    }

    base.push(
      { key: "search", icon: "search", label: t("nav.search") },
      { key: "settings", icon: "settings", label: t("nav.settings") },
    );
    return base;
  }, [activeAccount, isCompact, mailboxesByAccount, t, totalUnread]);

  const drawerItems = useMemo(() => {
    const entries: Array<
      | { key: string; label: string; icon?: string; badge?: string }
      | { key: string; type: "headline"; label: string }
      | { key: string; type: "divider" }
    > = [
      {
        key: "all-inbox",
        label: t("nav.allInboxes"),
        icon: "all_inbox",
        badge: totalUnread > 0 ? String(totalUnread) : undefined,
      },
      { key: "search", label: t("nav.search"), icon: "search" },
      { key: "div-1", type: "divider" },
    ];

    for (const acc of accounts) {
      entries.push({
        key: `hdr-${acc.id}`,
        type: "headline",
        label: acc.displayName || getAccountShortLabel(acc.address),
      });
      const mbs = sortMailboxes(mailboxesByAccount[acc.id] ?? []);
      for (const mb of mbs) {
        entries.push({
          key: `mb:${acc.id}:${mb.id}`,
          label: mb.role ? t(`mail.folderRoles.${mb.role}`, { defaultValue: mb.name }) : mb.name,
          icon: getMailboxIcon(mb.role),
          badge: mb.unreadEmails > 0 ? String(mb.unreadEmails) : undefined,
        });
      }
    }

    entries.push(
      { key: "div-2", type: "divider" },
      { key: "settings", label: t("nav.settings"), icon: "settings" },
    );
    return entries;
  }, [accounts, mailboxesByAccount, t, totalUnread]);

  const primaryAction = isLarge ? (
    <ExtendedFab
      icon={<Icon name="edit" />}
      label={t("mail.compose")}
      color="primary"
      onPress={onCompose}
    />
  ) : (
    <Fab
      icon={<Icon name="edit" />}
      aria-label={t("mail.compose")}
      color="primary"
      onPress={onCompose}
    />
  );

  return (
    <div className={styles.shell}>
      <NavigationSuiteScaffold
        aria-label={t("common.appName")}
        items={suiteItems}
        selectedKey={selectedNavKey}
        onSelectionChange={(key) => onSelectNavKey(key)}
        expandedFrom="large"
        expandedType="navigation-drawer"
        primaryAction={primaryAction}
        primaryActionAlignment={isLarge ? "start" : "end"}
      >
        <div className={styles.content}>{children}</div>
      </NavigationSuiteScaffold>

      <NavigationDrawer
        variant="modal"
        aria-label={t("nav.folders")}
        isOpen={mobileDrawerOpen}
        onOpenChange={onMobileDrawerOpenChange}
        items={drawerItems}
        selectedKey={selectedNavKey}
        onSelectionChange={(key) => {
          onMobileDrawerOpenChange(false);
          onSelectNavKey(key);
        }}
        header={
          <div className={styles.drawerHeader}>
            <div className={styles.brandRow}>
              <span className={styles.brandTitle}>
                <Icon name="mail" fill />
                {t("common.appName")}
              </span>
            </div>
            <Button
              variant="tonal"
              size="s"
              icon={<Icon name="group" />}
              onPress={() => {
                onMobileDrawerOpenChange(false);
                onAccountSheetOpenChange(true);
              }}
            >
              {t("nav.switchAccount")}
            </Button>
          </div>
        }
      />

      <ModalBottomSheet
        isOpen={accountSheetOpen}
        onOpenChange={onAccountSheetOpenChange}
        aria-label={t("nav.switchAccount")}
      >
        <div className={styles.sheetBody}>
          {accounts.map((acc) => {
            const tone = getAccountBadgeTone(acc.id, accounts);
            const active = activeAccountId === acc.id;
            const mbs = mailboxesByAccount[acc.id] ?? [];
            const inbox = mbs.find((mb) => mb.role === "inbox");
            return (
              <button
                key={acc.id}
                type="button"
                className={[styles.accountRow, active ? styles.accountRowActive : ""]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => {
                  onAccountSheetOpenChange(false);
                  if (inbox) {
                    void navigate({
                      to: "/mail/$accountId/$mailboxId",
                      params: { accountId: acc.id, mailboxId: inbox.id },
                    });
                  }
                }}
              >
                <span
                  className={styles.accountAvatar}
                  style={{ backgroundColor: tone.bg, color: tone.fg }}
                >
                  {(acc.displayName || acc.address).charAt(0).toUpperCase()}
                </span>
                <span className={styles.accountInfo}>
                  <span className={styles.accountName}>{acc.displayName || acc.address}</span>
                  <span className={styles.accountEmail}>{acc.address}</span>
                </span>
              </button>
            );
          })}
          <Button
            variant="outlined"
            icon={<Icon name="manage_accounts" />}
            onPress={() => {
              onAccountSheetOpenChange(false);
              void navigate({ to: "/settings/accounts" });
            }}
          >
            {t("nav.manageAccounts")}
          </Button>
        </div>
      </ModalBottomSheet>
    </div>
  );
}
