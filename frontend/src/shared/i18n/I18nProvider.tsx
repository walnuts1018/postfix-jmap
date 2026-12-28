import { type ReactNode, useEffect, useState } from "react";
import { I18nextProvider } from "react-i18next";

import { type LocaleCode } from "./config.ts";
import { writeLocaleCookie } from "./cookie.ts";
import { createI18nInstance, detectPreferredLocale } from "./i18n.ts";

export interface I18nProviderProps {
  children: ReactNode;
  initialLocale?: LocaleCode;
}

export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const targetLocale = initialLocale ?? detectPreferredLocale();
  const [instance] = useState(() => createI18nInstance(targetLocale));

  useEffect(() => {
    document.documentElement.lang = targetLocale;
    writeLocaleCookie(targetLocale);
  }, [targetLocale]);

  return <I18nextProvider i18n={instance}>{children}</I18nextProvider>;
}
