import { Globe } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "#/shared/lib";

import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./config.ts";
import { resolveLocale } from "./cookie.ts";
import { changeLocale } from "./i18n.ts";

export interface LanguageSwitcherProps {
  className?: string;
}

export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const selectId = useId();
  const activeLocale = resolveLocale(i18n.resolvedLanguage ?? i18n.language) ?? DEFAULT_LOCALE;

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <label htmlFor={selectId} className="sr-only">
        {t("common.language")}
      </label>
      <Globe className="size-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
      <select
        id={selectId}
        name="language"
        value={activeLocale}
        onChange={(e) => {
          const next = resolveLocale(e.target.value);
          if (next) {
            void changeLocale(i18n, next);
          }
        }}
        className="h-7 cursor-pointer rounded-md border border-border-strong bg-surface px-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-surface-muted focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
      >
        {SUPPORTED_LOCALES.map((locale) => (
          <option key={locale.code} value={locale.code} lang={locale.code}>
            {locale.label}
          </option>
        ))}
      </select>
    </div>
  );
}
