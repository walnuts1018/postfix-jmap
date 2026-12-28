import { useTranslation } from "react-i18next";

import { Dialog } from "#/shared/ui";

export interface KeyboardShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsDialog({ open, onClose }: KeyboardShortcutsDialogProps) {
  const { t } = useTranslation();

  const shortcuts: Array<{ keys: string[]; label: string }> = [
    { keys: ["J", "K"], label: t("mail.shortcuts.navigate") },
    { keys: ["C"], label: t("mail.shortcuts.compose") },
    { keys: ["R"], label: t("mail.shortcuts.reply") },
    { keys: ["F"], label: t("mail.shortcuts.forward") },
    { keys: ["S"], label: t("mail.shortcuts.star") },
    { keys: ["#"], label: t("mail.shortcuts.trash") },
    { keys: ["Esc"], label: t("mail.shortcuts.back") },
    { keys: ["Ctrl/⌘", "Enter"], label: t("mail.shortcuts.send") },
    { keys: ["?"], label: t("mail.shortcuts.open") },
  ];

  return (
    <Dialog open={open} onClose={onClose} title={t("mail.shortcuts.title")} className="max-w-sm">
      <dl className="divide-y divide-border">
        {shortcuts.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <dt className="text-ink-muted">{item.label}</dt>
            <dd className="flex shrink-0 items-center gap-1">
              {item.keys.map((key) => (
                <kbd
                  key={key}
                  className="min-w-6 rounded border border-border-strong bg-surface-muted px-1.5 py-0.5 text-center font-sans text-xs font-medium text-ink"
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
