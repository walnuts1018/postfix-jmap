import { Button, Icon } from "@kyralabs/m3exp-web/react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { buildSandboxedSrcDoc, sanitizeEmailHtml } from "#/shared/lib";

import styles from "./HtmlEmailFrame.module.css";

interface HtmlEmailFrameProps {
  rawHtml: string;
  isDarkTheme: boolean;
  forceLightBg: boolean;
}

export function HtmlEmailFrame({ rawHtml, isDarkTheme, forceLightBg }: HtmlEmailFrameProps) {
  const { i18n, t } = useTranslation();
  const [allowImages, setAllowImages] = useState(false);

  const sanitized = useMemo(
    () => sanitizeEmailHtml(rawHtml, { allowExternalImages: allowImages }),
    [allowImages, rawHtml],
  );

  const useDark = isDarkTheme && !forceLightBg;
  const srcDoc = useMemo(
    () => buildSandboxedSrcDoc(sanitized.html, allowImages, i18n.language, useDark),
    [allowImages, i18n.language, sanitized.html, useDark],
  );

  return (
    <div className={styles.wrap}>
      {sanitized.hasBlockedImages && !allowImages ? (
        <div className={styles.banner}>
          <span className={styles.bannerText}>
            <Icon name="image" opticalSize={18} />
            {t("mail.externalImagesBlocked")}
          </span>
          <Button variant="tonal" size="xs" onPress={() => setAllowImages(true)}>
            {t("mail.loadImages")}
          </Button>
        </div>
      ) : null}

      <iframe
        title={t("mail.messageContent")}
        className={[styles.frame, useDark ? styles.frameDark : ""].filter(Boolean).join(" ")}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
      />
    </div>
  );
}
