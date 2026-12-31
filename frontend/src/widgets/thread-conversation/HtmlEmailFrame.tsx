import { Button, Icon } from "@kyralabs/m3exp-web/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { buildSandboxedSrcDoc, sanitizeEmailHtml } from "#/shared/lib";

import styles from "./HtmlEmailFrame.module.css";

interface HtmlEmailFrameProps {
  rawHtml: string;
  isDarkTheme: boolean;
  forceLightBg: boolean;
  cidMap?: Record<string, string>;
}

const MIN_FRAME_HEIGHT = 48;

function readThemePalette(useDark: boolean) {
  if (!useDark || typeof document === "undefined") {
    return {
      textColor: "#1a1c1e",
      bgColor: "#ffffff",
      mutedColor: "#44474e",
      borderColor: "#d9dde6",
      codeBg: "#f1f3ff",
      linkColor: "#0b57d0",
    };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    textColor: read("--m3e-sys-color-on-surface", "#dce5ff"),
    bgColor: read("--m3e-sys-color-surface-container", "#10192c"),
    mutedColor: read("--m3e-sys-color-on-surface-variant", "#9eabcb"),
    borderColor: read("--m3e-sys-color-outline-variant", "#3b4863"),
    codeBg: read("--m3e-sys-color-surface-container-highest", "#18263f"),
    linkColor: read("--m3e-sys-color-primary", "#b1c9ff"),
  };
}

export function HtmlEmailFrame({
  rawHtml,
  isDarkTheme,
  forceLightBg,
  cidMap,
}: HtmlEmailFrameProps) {
  const { i18n, t } = useTranslation();
  const [allowImages, setAllowImages] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const sanitized = useMemo(
    () => sanitizeEmailHtml(rawHtml, { allowExternalImages: allowImages, cidMap }),
    [allowImages, cidMap, rawHtml],
  );

  const useDark = isDarkTheme && !forceLightBg;
  const srcDoc = useMemo(
    () =>
      buildSandboxedSrcDoc(
        sanitized.html,
        allowImages,
        i18n.language,
        useDark,
        readThemePalette(useDark),
      ),
    [allowImages, i18n.language, sanitized.html, useDark],
  );

  const measureHeight = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const root = doc.getElementById("mail-root");
    const rawHeight = root
      ? root.getBoundingClientRect().height
      : doc.body.getBoundingClientRect().height;
    const nextHeight = Math.max(MIN_FRAME_HEIGHT, Math.ceil(rawHeight) + 8);
    setFrameHeight(nextHeight);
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

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === "undefined") return;
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measureHeight);
    });
    observer.observe(wrap);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [measureHeight]);

  return (
    <div ref={wrapRef} className={styles.wrap}>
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
        className={[styles.frame, forceLightBg && isDarkTheme ? styles.frameForcedLight : ""]
          .filter(Boolean)
          .join(" ")}
        style={frameHeight !== null ? { height: `${frameHeight}px` } : undefined}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        onLoad={handleLoad}
      />
    </div>
  );
}
