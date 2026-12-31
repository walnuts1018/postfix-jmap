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
 * Sanitizes outgoing HTML produced by the Tiptap rich text composer.
 */
export function sanitizeComposerHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [
      "a",
      "b",
      "blockquote",
      "br",
      "code",
      "del",
      "div",
      "em",
      "h1",
      "h2",
      "h3",
      "hr",
      "i",
      "li",
      "ol",
      "p",
      "pre",
      "s",
      "strong",
      "u",
      "ul",
    ],
    ALLOWED_ATTR: ["href", "target", "rel"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "base"],
  });
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Converts plain text to safe HTML paragraphs and line breaks for the Tiptap rich text composer.
 */
export function plainTextToHtml(text: string): string {
  const normalized = text.replaceAll("\r\n", "\n");
  if (normalized.trim() === "") return "";
  return normalized
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll("\n", "<br>")}</p>`)
    .join("");
}

/**
 * Extracts readable plain text from sanitized HTML for multipart/alternative fallback.
 */
export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === "undefined") {
    return html
      .replaceAll(/<[^>]+>/g, " ")
      .replaceAll(/\s+/g, " ")
      .trim();
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const br of doc.querySelectorAll("br")) {
    br.replaceWith("\n");
  }
  for (const block of doc.querySelectorAll("p, div, li, blockquote, pre, h1, h2, h3, hr")) {
    block.append("\n");
  }
  return (doc.body.textContent ?? "").replaceAll(/\n{3,}/g, "\n\n").trim();
}

/**
 * Sanitizes untrusted HTML email content, resolves cid: inline images to safe data URLs,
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
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "base"],
  });

  if (typeof DOMParser === "undefined") {
    return { html: clean, hasBlockedImages };
  }

  const doc = new DOMParser().parseFromString(clean, "text/html");

  for (const anchor of doc.querySelectorAll("a[href]")) {
    const href = (anchor.getAttribute("href") ?? "").trim();
    if (/^mailto:/i.test(href)) {
      anchor.removeAttribute("target");
      anchor.removeAttribute("rel");
      continue;
    }
    if (!/^https?:/i.test(href)) {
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

export interface BuildSrcDocOptions {
  allowExternalImages?: boolean;
  locale?: string;
  darkMode?: boolean;
}

export interface EmailFramePalette {
  textColor: string;
  bgColor: string;
  mutedColor: string;
  borderColor: string;
  codeBg: string;
  linkColor: string;
}

export function buildSandboxedSrcDoc(
  sanitizedBodyHtml: string,
  allowExternalImages = false,
  locale: string = DEFAULT_LOCALE,
  darkMode = false,
  palette?: EmailFramePalette,
): string {
  const documentLocale: LocaleCode = resolveLocale(locale) ?? DEFAULT_LOCALE;
  const textColor = palette?.textColor ?? (darkMode ? "#dce5ff" : "#1a1c1e");
  const bgColor = palette?.bgColor ?? (darkMode ? "#10192c" : "#ffffff");
  const mutedColor = palette?.mutedColor ?? (darkMode ? "#9eabcb" : "#44474e");
  const borderColor = palette?.borderColor ?? (darkMode ? "#3b4863" : "#e0e2ec");
  const codeBg = palette?.codeBg ?? (darkMode ? "#18263f" : "#f2f4f8");
  const linkColor = palette?.linkColor ?? (darkMode ? "#b1c9ff" : "#0b57d0");

  return `<!doctype html>
<html lang="${documentLocale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Message</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; img-src data:${allowExternalImages ? " https: http:" : ""}; object-src 'none'; script-src 'none'; style-src 'unsafe-inline';" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    font-family: "Google Sans Flex", "Noto Sans JP", ui-sans-serif, system-ui, -apple-system, sans-serif;
    font-size: 14px;
    line-height: 1.65;
    color: ${textColor};
    background: ${bgColor};
    overflow-wrap: break-word;
    -webkit-font-smoothing: antialiased;
  }
  #mail-root { padding: 4px 0 8px; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  pre, code { font-family: "Google Sans Code", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
  pre { overflow-x: auto; padding: 12px 14px; background: ${codeBg}; border: 1px solid ${borderColor}; border-radius: 10px; }
  blockquote { margin: 10px 0; padding-left: 14px; border-left: 3px solid ${borderColor}; color: ${mutedColor}; }
  table { border-collapse: collapse; max-width: 100%; }
  a { color: ${linkColor}; text-underline-offset: 2px; }
  hr { border: 0; border-top: 1px solid ${borderColor}; margin: 16px 0; }
</style>
</head>
<body><div id="mail-root">${sanitizedBodyHtml}</div></body>
</html>`;
}
