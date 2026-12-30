import { Button, Card, Icon } from "@kyralabs/m3exp-web/react";
import { useTranslation } from "react-i18next";

import { usePushNotifications } from "#/features/push-notifications";

import styles from "./SettingsPages.module.css";

export function NotificationsSettingsPage() {
  const { t } = useTranslation();
  const push = usePushNotifications();

  const statusText = !push.pushSupported
    ? t("settings.notifications.statusUnsupported")
    : push.permission === "denied"
      ? t("settings.notifications.statusBlocked")
      : push.pushSubscribed
        ? t("settings.notifications.statusOn")
        : t("settings.notifications.statusOff");

  return (
    <Card variant="outlined" className={styles.card}>
      <div className={styles.rowBetween}>
        <div>
          <h3 className={styles.sectionTitle}>{t("settings.notifications.webPushTitle")}</h3>
          <p className={styles.sectionDesc}>{t("settings.notifications.webPushDescription")}</p>
        </div>
        {push.pushSupported && push.permission !== "denied" ? (
          push.pushSubscribed ? (
            <Button
              variant="outlined"
              icon={<Icon name="notifications_off" />}
              isDisabled={push.busy}
              onPress={() => void push.disable()}
            >
              {t("settings.notifications.disable")}
            </Button>
          ) : (
            <Button
              variant="filled"
              icon={<Icon name="notifications" />}
              isDisabled={push.busy}
              onPress={() => void push.enable()}
            >
              {t("settings.notifications.enable")}
            </Button>
          )
        ) : null}
      </div>

      <p className={styles.sectionDesc}>{statusText}</p>
      {push.error ? <p className={styles.errorText}>{push.error}</p> : null}
    </Card>
  );
}
