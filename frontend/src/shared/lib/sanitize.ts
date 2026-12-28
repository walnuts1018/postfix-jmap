import DOMPurify from "dompurify";

import { DEFAULT_LOCALE, type LocaleCode } from "../i18n/config.ts";
import { resolveLocale } from "../i18n/cookie.ts";

export interface SanitizeEmailOptions {
  allowExternalImages: boolean;
  cidMap?: Record<string, string>;
}

export interface SanitizedEmailResult {
  html: string;
  hasBlockedImages: boolean;
}

const EMAIL_ALLOWED_TAGS = [
  "a",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "li",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
  "#text",
];

const EMAIL_ALLOWED_ATTR = ["alt", "colspan", "height", "href", "rowspan", "src", "title", "width"];

/**
 * Sanitizes untrusted HTML email content, resolves cid: inline images to safe JMAP download URLs,
 * and blocks remote tracking images unless explicitly enabled.
 */
export function sanitizeEmailHtml(
  rawHtml: string,
  options: SanitizeEmailOptions,
): SanitizedEmailResult {
  let hasBlockedImages = false;

  const clean = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: EMAIL_ALLOWED_TAGS,
    ALLOWED_ATTR: EMAIL_ALLOWED_ATTR,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form"],
  });

  if (typeof DOMParser === "undefined") {
    return { html: clean, hasBlockedImages };
  }

  const doc = new DOMParser().parseFromString(clean, "text/html");

  for (const anchor of doc.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    if (!/^(https?:|mailto:)/i.test(href.trim())) {
      anchor.removeAttribute("href");
      continue;
    }
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer nofollow");
  }

  for (const img of doc.querySelectorAll("img")) {
    const src = (img.getAttribute("src") ?? "").trim();
    if (src.toLowerCase().startsWith("cid:")) {
      const cid = src.slice(4).trim();
      const mapped = options.cidMap?.[cid];
      if (mapped && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(mapped)) {
        img.setAttribute("src", mapped);
      } else {
        img.removeAttribute("src");
      }
      continue;
    }
    if (
      !/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(src) &&
      !(options.allowExternalImages && /^(https?:)?\/\//i.test(src))
    ) {
      hasBlockedImages = true;
      img.removeAttribute("src");
      img.setAttribute("alt", img.getAttribute("alt") || "Blocked image");
    }
  }

  return {
    html: doc.body.innerHTML,
    hasBlockedImages,
  };
}

export function buildSandboxedSrcDoc(
  sanitizedBodyHtml: string,
  allowExternalImages = false,
  locale: string = DEFAULT_LOCALE,
): string {
  const documentLocale: LocaleCode = resolveLocale(locale) ?? DEFAULT_LOCALE;
  return `<!doctype html>
<html lang="${documentLocale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; img-src data:${allowExternalImages ? " https: http:" : ""}; object-src 'none'; script-src 'none'; style-src 'unsafe-inline';" />
<style>
  html, body {
    margin: 0;
    padding: 20px 24px 32px;
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif;
    font-size: 14px;
    line-height: 1.65;
    color: #111827;
    background: #ffffff;
    overflow-wrap: break-word;
    -webkit-font-smoothing: antialiased;
  }
  img { max-width: 100%; height: auto; }
  pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
  pre { overflow-x: auto; padding: 12px 14px; background: #f3f5f8; border: 1px solid #e2e8f0; border-radius: 6px; }
  blockquote { margin: 10px 0; padding-left: 12px; border-left: 2px solid #cbd5e1; color: #475569; }
  table { border-collapse: collapse; max-width: 100%; }
  a { color: #2563eb; text-underline-offset: 2px; }
  hr { border: 0; border-top: 1px solid #e2e8f0; margin: 16px 0; }
</style>
</head>
<body>${sanitizedBodyHtml}</body>
</html>`;
}
