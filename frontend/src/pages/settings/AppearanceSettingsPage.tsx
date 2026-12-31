import {
  Button,
  ButtonGroup,
  ButtonGroupItem,
  Card,
  Icon,
  Menu,
  MenuItem,
  MenuTrigger,
} from "@kyralabs/m3exp-web/react";
import { useTranslation } from "react-i18next";

import type { SwipeAction } from "#/shared/api";

import { useUndoSnackbar } from "#/app/providers";
import { useAppearancePrefs, useThemeMode } from "#/features/theme-switch";

import styles from "./SettingsPages.module.css";

function isSwipeAction(value: string): value is SwipeAction {
  return (
    value === "archive" ||
    value === "trash" ||
    value === "toggleRead" ||
    value === "toggleStar" ||
    value === "none"
  );
}

const SWIPE_ACTIONS: SwipeAction[] = ["archive", "trash", "toggleRead", "toggleStar", "none"];

export function AppearanceSettingsPage() {
  const { t } = useTranslation();
  const { showMessage } = useUndoSnackbar();
  const { mode, setMode } = useThemeMode();
  const { density, setDensity, swipeRight, setSwipeRight, swipeLeft, setSwipeLeft } =
    useAppearancePrefs();
  const canRegisterMailto =
    // oxlint-disable-next-line compat/compat
    typeof navigator !== "undefined" && typeof navigator.registerProtocolHandler === "function";

  return (
    <>
      <Card variant="outlined" className={styles.card}>
        <h3 className={styles.sectionTitle}>{t("settings.appearance.themeTitle")}</h3>
        <ButtonGroup
          variant="connected"
          selectionMode="single"
          selectedKeys={[mode]}
          onSelectionChange={(keys) => {
            const first = keys.values().next().value;
            if (first === "system" || first === "light" || first === "dark") {
              setMode(first);
            }
          }}
        >
          <ButtonGroupItem id="system" icon={<Icon name="brightness_auto" />}>
            {t("settings.appearance.system")}
          </ButtonGroupItem>
          <ButtonGroupItem id="light" icon={<Icon name="light_mode" />}>
            {t("settings.appearance.light")}
          </ButtonGroupItem>
          <ButtonGroupItem id="dark" icon={<Icon name="dark_mode" />}>
            {t("settings.appearance.dark")}
          </ButtonGroupItem>
        </ButtonGroup>
      </Card>

      <Card variant="outlined" className={styles.card}>
        <h3 className={styles.sectionTitle}>{t("settings.appearance.densityTitle")}</h3>
        <ButtonGroup
          variant="connected"
          selectionMode="single"
          selectedKeys={[density]}
          onSelectionChange={(keys) => {
            const first = keys.values().next().value;
            if (first === "comfortable" || first === "compact") {
              setDensity(first);
            }
          }}
        >
          <ButtonGroupItem id="comfortable">{t("settings.appearance.comfortable")}</ButtonGroupItem>
          <ButtonGroupItem id="compact">{t("settings.appearance.compact")}</ButtonGroupItem>
        </ButtonGroup>
      </Card>

      <Card variant="outlined" className={styles.card}>
        <h3 className={styles.sectionTitle}>{t("settings.appearance.swipeTitle")}</h3>
        <div className={styles.rowBetween}>
          <span>{t("settings.appearance.swipeRight")}</span>
          <MenuTrigger>
            <Button variant="outlined" trailingIcon={<Icon name="expand_more" />}>
              {t(`settings.appearance.actions.${swipeRight}`)}
            </Button>
            <Menu
              aria-label={t("settings.appearance.swipeRight")}
              selectionMode="single"
              selectedKeys={[swipeRight]}
              onAction={(key) => {
                const next = String(key);
                if (isSwipeAction(next)) setSwipeRight(next);
              }}
            >
              {SWIPE_ACTIONS.map((action) => (
                <MenuItem key={action} id={action}>
                  {t(`settings.appearance.actions.${action}`)}
                </MenuItem>
              ))}
            </Menu>
          </MenuTrigger>
        </div>
        <div className={styles.rowBetween}>
          <span>{t("settings.appearance.swipeLeft")}</span>
          <MenuTrigger>
            <Button variant="outlined" trailingIcon={<Icon name="expand_more" />}>
              {t(`settings.appearance.actions.${swipeLeft}`)}
            </Button>
            <Menu
              aria-label={t("settings.appearance.swipeLeft")}
              selectionMode="single"
              selectedKeys={[swipeLeft]}
              onAction={(key) => {
                const next = String(key);
                if (isSwipeAction(next)) setSwipeLeft(next);
              }}
            >
              {SWIPE_ACTIONS.map((action) => (
                <MenuItem key={action} id={action}>
                  {t(`settings.appearance.actions.${action}`)}
                </MenuItem>
              ))}
            </Menu>
          </MenuTrigger>
        </div>
      </Card>

      {canRegisterMailto ? (
        <Card variant="outlined" className={styles.card}>
          <div className={styles.rowBetween}>
            <h3 className={styles.sectionTitle}>{t("settings.appearance.mailtoTitle")}</h3>
            <Button
              variant="tonal"
              icon={<Icon name="mail" />}
              onPress={() => {
                try {
                  // oxlint-disable-next-line compat/compat
                  navigator.registerProtocolHandler(
                    "mailto",
                    `${window.location.origin}/mail/all/inbox?mailto=%s`,
                  );
                  showMessage(t("settings.appearance.mailtoRegistered"));
                } catch {
                  showMessage(t("settings.appearance.mailtoRegisterFailed"));
                }
              }}
            >
              {t("settings.appearance.registerMailto")}
            </Button>
          </div>
        </Card>
      ) : null}
    </>
  );
}
