import { type ReactNode, useEffect } from "react";
import { I18nextProvider } from "react-i18next";

import { type LocaleCode } from "./config.ts";
import { writeLocaleCookie } from "./cookie.ts";
import { detectPreferredLocale, i18n } from "./i18n.ts";

export interface I18nProviderProps {
  children: ReactNode;
  initialLocale?: LocaleCode;
}

export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const targetLocale = initialLocale ?? detectPreferredLocale();

  // Keep i18next synchronized synchronously during render on SSR and initial client hydration.
  if (i18n.language !== targetLocale) {
    void i18n.changeLanguage(targetLocale);
  }

  useEffect(() => {
    document.documentElement.lang = targetLocale;
    writeLocaleCookie(targetLocale);
  }, [targetLocale]);

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
