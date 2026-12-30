import { AlertDialog, Button } from "@kyralabs/m3exp-web/react";
import { useTranslation } from "react-i18next";

import styles from "./KeyboardShortcutsDialog.module.css";

interface KeyboardShortcutsDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export function KeyboardShortcutsDialog({ isOpen, onOpenChange }: KeyboardShortcutsDialogProps) {
  const { t } = useTranslation();

  const shortcuts: Array<{ key: string; label: string }> = [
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
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon="keyboard"
      headline={t("mail.shortcuts.title")}
      confirmButton={
        <Button variant="text" onPress={() => onOpenChange(false)}>
          {t("common.close")}
        </Button>
      }
    >
      <div className={styles.list}>
        {shortcuts.map((s) => (
          <div key={s.key} className={styles.row}>
            <span className={styles.desc}>{s.label}</span>
            <kbd className={styles.kbd}>{s.key}</kbd>
          </div>
        ))}
      </div>
    </AlertDialog>
  );
}
