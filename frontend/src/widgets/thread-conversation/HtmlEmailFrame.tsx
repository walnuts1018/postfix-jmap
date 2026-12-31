import { Button, Icon } from "@kyralabs/m3exp-web/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { buildSandboxedSrcDoc, sanitizeEmailHtml } from "#/shared/lib";

import styles from "./HtmlEmailFrame.module.css";

interface HtmlEmailFrameProps {
  rawHtml: string;
  isDarkTheme: boolean;
  forceLightBg: boolean;
  cidMap?: Record<string, string>;
}

const MIN_FRAME_HEIGHT = 120;

export function HtmlEmailFrame({
  rawHtml,
  isDarkTheme,
  forceLightBg,
  cidMap,
}: HtmlEmailFrameProps) {
  const { i18n, t } = useTranslation();
  const [allowImages, setAllowImages] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const sanitized = useMemo(
    () => sanitizeEmailHtml(rawHtml, { allowExternalImages: allowImages, cidMap }),
    [allowImages, cidMap, rawHtml],
  );

  const useDark = isDarkTheme && !forceLightBg;
  const srcDoc = useMemo(
    () => buildSandboxedSrcDoc(sanitized.html, allowImages, i18n.language, useDark),
    [allowImages, i18n.language, sanitized.html, useDark],
  );

  const measureHeight = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const height = Math.max(
      MIN_FRAME_HEIGHT,
      doc.documentElement.scrollHeight,
      doc.body.scrollHeight,
    );
    setFrameHeight(height);
  }, []);

  const handleLoad = useCallback(() => {
    measureHeight();
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    for (const img of doc.querySelectorAll("img")) {
      if (!img.complete) {
        img.addEventListener("load", measureHeight, { once: true });
        img.addEventListener("error", measureHeight, { once: true });
      }
    }
  }, [measureHeight]);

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

      {/* allow-scripts is intentionally omitted; CSP also enforces script-src 'none'. */}
      <iframe
        ref={iframeRef}
        title={t("mail.messageContent")}
        className={[styles.frame, useDark ? styles.frameDark : ""].filter(Boolean).join(" ")}
        style={frameHeight !== null ? { height: `${frameHeight}px` } : undefined}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        onLoad={handleLoad}
      />
    </div>
  );
}
