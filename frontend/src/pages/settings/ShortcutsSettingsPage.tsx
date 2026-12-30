import { Card, Switch } from "@kyralabs/m3exp-web/react";
import { useTranslation } from "react-i18next";

import { useAppearancePrefs } from "#/features/theme-switch";

import styles from "./SettingsPages.module.css";

export function ShortcutsSettingsPage() {
  const { t } = useTranslation();
  const { shortcutsEnabled, setShortcutsEnabled } = useAppearancePrefs();

  const items: Array<{ key: string; label: string }> = [
    { key: "j / k", label: t("mail.shortcuts.navigate") },
    { key: "Enter / o", label: t("mail.shortcuts.openThread") },
    { key: "Esc / u", label: t("mail.shortcuts.back") },
    { key: "x", label: t("mail.shortcuts.select") },
    { key: "c", label: t("mail.shortcuts.compose") },
    { key: "r", label: t("mail.shortcuts.reply") },
    { key: "a", label: t("mail.shortcuts.replyAll") },
    { key: "f", label: t("mail.shortcuts.forward") },
    { key: "e", label: t("mail.shortcuts.archive") },
    { key: "#", label: t("mail.shortcuts.trash") },
    { key: "s", label: t("mail.shortcuts.star") },
    { key: "Shift + I", label: t("mail.shortcuts.markRead") },
    { key: "Shift + U", label: t("mail.shortcuts.markUnread") },
    { key: "/", label: t("mail.shortcuts.search") },
    { key: "?", label: t("mail.shortcuts.help") },
  ];

  return (
    <>
      <Card variant="outlined" className={styles.card}>
        <div className={styles.rowBetween}>
          <div>
            <h3 className={styles.sectionTitle}>{t("mail.shortcuts.enableLabel")}</h3>
            <p className={styles.sectionDesc}>{t("mail.shortcuts.enableDescription")}</p>
          </div>
          <Switch
            isSelected={shortcutsEnabled}
            onChange={setShortcutsEnabled}
            checkedIcon="check"
            aria-label={t("mail.shortcuts.enableLabel")}
          />
        </div>
      </Card>

      <Card variant="outlined" className={styles.card}>
        <h3 className={styles.sectionTitle}>{t("mail.shortcuts.title")}</h3>
        <div>
          {items.map((item) => (
            <div key={item.key} className={styles.shortcutRow}>
              <span>{item.label}</span>
              <kbd className={styles.kbd}>{item.key}</kbd>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
