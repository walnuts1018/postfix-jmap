import en from "./locales/en.json";
import ja from "./locales/ja.json";

export interface LocaleDefinition {
  readonly code: string;
  readonly label: string;
}

/**
 * Single registry for supported UI languages.
 * To add a new language:
 * 1. Add `locales/<code>.json` matching the shape of `locales/en.json`.
 * 2. Register `{ code, label }` in `SUPPORTED_LOCALES` and its JSON import in `TRANSLATION_RESOURCES`.
 */
export const SUPPORTED_LOCALES = [
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
] as const satisfies readonly LocaleDefinition[];

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]["code"];

export const DEFAULT_LOCALE: LocaleCode = "en";

export type TranslationSchema = typeof en;

export const TRANSLATION_RESOURCES: Record<LocaleCode, { translation: TranslationSchema }> = {
  en: { translation: en },
  ja: { translation: ja satisfies TranslationSchema },
};
