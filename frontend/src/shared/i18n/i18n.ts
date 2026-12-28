import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import {
  DEFAULT_LOCALE,
  type LocaleCode,
  SUPPORTED_LOCALES,
  TRANSLATION_RESOURCES,
} from "./config.ts";
import { readLocaleCookie, resolveLocale, writeLocaleCookie } from "./cookie.ts";

export function createI18nInstance(locale: LocaleCode) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: TRANSLATION_RESOURCES,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: SUPPORTED_LOCALES.map((item) => item.code),
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });
  return instance;
}

export function detectPreferredLocale(): LocaleCode {
  if (typeof window === "undefined") {
    return DEFAULT_LOCALE;
  }
  const stored = readLocaleCookie(document.cookie);
  if (stored) {
    return stored;
  }
  for (const tag of navigator.languages) {
    const matched = resolveLocale(tag);
    if (matched) {
      return matched;
    }
  }
  return resolveLocale(navigator.language) ?? DEFAULT_LOCALE;
}

export function changeLocale(
  instance: ReturnType<typeof createI18nInstance>,
  locale: LocaleCode,
): Promise<unknown> {
  if (typeof window !== "undefined") {
    document.documentElement.lang = locale;
    writeLocaleCookie(locale);
  }
  return instance.changeLanguage(locale);
}
