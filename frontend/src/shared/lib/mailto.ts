export interface ParsedMailto {
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replaceAll("+", " "));
  } catch {
    return value;
  }
}

function normalizeRecipientList(raw: string): string {
  return raw
    .split(",")
    .map((entry) => safeDecode(entry).trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * Parses an RFC 6068 mailto: URI into composer initial fields.
 * Returns null for non-mailto schemes or empty strings.
 */
export function parseMailtoUri(raw: string): ParsedMailto | null {
  const trimmed = raw.trim();
  if (!/^mailto:/i.test(trimmed)) return null;

  const withoutScheme = trimmed.slice("mailto:".length);
  const queryIndex = withoutScheme.indexOf("?");
  const pathPart = queryIndex === -1 ? withoutScheme : withoutScheme.slice(0, queryIndex);
  const queryPart = queryIndex === -1 ? "" : withoutScheme.slice(queryIndex + 1);

  const toParts: string[] = [];
  const ccParts: string[] = [];
  const bccParts: string[] = [];
  let subject = "";
  let body = "";

  const normalizedPathTo = normalizeRecipientList(pathPart);
  if (normalizedPathTo) toParts.push(normalizedPathTo);

  if (queryPart) {
    for (const pair of queryPart.split("&")) {
      if (!pair) continue;
      const eqIndex = pair.indexOf("=");
      const rawKey = eqIndex === -1 ? pair : pair.slice(0, eqIndex);
      const rawVal = eqIndex === -1 ? "" : pair.slice(eqIndex + 1);
      const key = safeDecode(rawKey).trim().toLowerCase();
      if (!key) continue;

      if (key === "to") {
        const list = normalizeRecipientList(rawVal);
        if (list) toParts.push(list);
      } else if (key === "cc") {
        const list = normalizeRecipientList(rawVal);
        if (list) ccParts.push(list);
      } else if (key === "bcc") {
        const list = normalizeRecipientList(rawVal);
        if (list) bccParts.push(list);
      } else if (key === "subject" && !subject) {
        subject = safeDecode(rawVal);
      } else if (key === "body" && !body) {
        body = safeDecode(rawVal);
      }
    }
  }

  const result: ParsedMailto = {};
  if (toParts.length > 0) result.to = toParts.join(", ");
  if (ccParts.length > 0) result.cc = ccParts.join(", ");
  if (bccParts.length > 0) result.bcc = bccParts.join(", ");
  if (subject) result.subject = subject;
  if (body) result.body = body;
  return result;
}
