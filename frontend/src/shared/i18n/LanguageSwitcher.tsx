import type { Key } from "react";

import { Button, Icon, Menu, MenuItem, MenuTrigger } from "@kyralabs/m3exp-web/react";
import { useTranslation } from "react-i18next";

import { SUPPORTED_LOCALES } from "./config.ts";
import { isSupportedLocale, writeLocaleCookie } from "./cookie.ts";

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const current = i18n.language.startsWith("ja") ? "ja" : "en";
  const currentLabel =
    SUPPORTED_LOCALES.find((item) => item.code === current)?.label ?? current.toUpperCase();

  const handleSelect = (key: Key) => {
    const next = String(key);
    if (isSupportedLocale(next)) {
      writeLocaleCookie(next);
      void i18n.changeLanguage(next);
    }
  };

  return (
    <MenuTrigger>
      <Button
        variant="outlined"
        size="s"
        icon={<Icon name="language" />}
        aria-label={t("common.language")}
      >
        {currentLabel}
      </Button>
      <Menu
        aria-label={t("common.language")}
        selectionMode="single"
        selectedKeys={[current]}
        onAction={handleSelect}
      >
        {SUPPORTED_LOCALES.map((locale) => (
          <MenuItem key={locale.code} id={locale.code}>
            {locale.label}
          </MenuItem>
        ))}
      </Menu>
    </MenuTrigger>
  );
}
