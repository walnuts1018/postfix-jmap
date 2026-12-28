import { type LocaleCode, SUPPORTED_LOCALES } from "./config.ts";

export const LOCALE_COOKIE_KEY = "walnuts_mail_locale";

const SUPPORTED_CODE_SET = new Set<string>(SUPPORTED_LOCALES.map((item) => item.code));

export function isSupportedLocale(value: string | null | undefined): value is LocaleCode {
  return typeof value === "string" && SUPPORTED_CODE_SET.has(value);
}

/**
 * Matches a BCP-47 language tag (e.g. "ja-JP", "en-US") to a supported locale code.
 */
export function resolveLocale(tag: string | null | undefined): LocaleCode | null {
  if (!tag) {
    return null;
  }
  const normalized = tag.trim().toLowerCase();
  if (isSupportedLocale(normalized)) {
    return normalized;
  }
  const base = normalized.split("-")[0];
  if (isSupportedLocale(base)) {
    return base;
  }
  return null;
}

/**
 * Parses an HTTP Accept-Language header in quality-value order and returns the first supported locale.
 */
export function resolveAcceptLanguage(header: string): LocaleCode | null {
  let bestLocale: LocaleCode | null = null;
  let bestQuality = 0;

  for (const part of header.split(",")) {
    const [rawTag = "", ...params] = part.trim().split(";");
    const matched = resolveLocale(rawTag);
    if (!matched) {
      continue;
    }
    const qParam = params.find((param) => param.trim().toLowerCase().startsWith("q="));
    const parsedQ = qParam ? Number.parseFloat(qParam.split("=")[1] ?? "") : 1;
    const quality = Number.isFinite(parsedQ) ? parsedQ : 0;
    if (quality > bestQuality) {
      bestQuality = quality;
      bestLocale = matched;
    }
  }

  return bestLocale;
}

export function readLocaleCookie(cookieHeader: string): LocaleCode | null {
  for (const pair of cookieHeader.split(";")) {
    const eqIndex = pair.indexOf("=");
    if (eqIndex < 0) {
      continue;
    }
    const name = pair.slice(0, eqIndex).trim();
    if (name !== LOCALE_COOKIE_KEY) {
      continue;
    }
    const rawValue = pair.slice(eqIndex + 1).trim();
    return resolveLocale(rawValue);
  }
  return null;
}

export function writeLocaleCookie(locale: LocaleCode): void {
  if (typeof document === "undefined") {
    return;
  }
  // Persist the selected locale in a cookie so SSR and client hydration render the same language.
  document.cookie = `${LOCALE_COOKIE_KEY}=${locale}; path=/; max-age=31536000; samesite=lax`;
}
