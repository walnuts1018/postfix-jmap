import type { EmailQueryFilter } from "#/shared/api";

export interface ParsedSearchQuery {
  raw: string;
  text: string;
  from?: string;
  to?: string;
  unread?: boolean;
  flagged?: boolean;
  hasAttachment?: boolean;
  after?: string;
  before?: string;
}

export function parseSearchQuery(input: string): ParsedSearchQuery {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  const textParts: string[] = [];
  const parsed: ParsedSearchQuery = { raw: input, text: "" };

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower.startsWith("from:")) {
      const val = token.slice(5).trim();
      if (val) parsed.from = val;
    } else if (lower.startsWith("to:")) {
      const val = token.slice(3).trim();
      if (val) parsed.to = val;
    } else if (lower === "is:unread") {
      parsed.unread = true;
    } else if (lower === "is:starred" || lower === "is:flagged") {
      parsed.flagged = true;
    } else if (lower === "has:attachment") {
      parsed.hasAttachment = true;
    } else if (lower.startsWith("after:")) {
      const val = token.slice(6).trim();
      if (val) parsed.after = toIsoStart(val);
    } else if (lower.startsWith("before:")) {
      const val = token.slice(7).trim();
      if (val) parsed.before = toIsoEnd(val);
    } else {
      textParts.push(token);
    }
  }

  parsed.text = textParts.join(" ");
  return parsed;
}

function toIsoStart(dateStr: string): string | undefined {
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function toIsoEnd(dateStr: string): string | undefined {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    d.setUTCHours(23, 59, 59, 999);
  }
  return d.toISOString();
}

export function buildFilterFromSearch(
  params: Partial<ParsedSearchQuery>,
  baseFilter?: EmailQueryFilter,
): EmailQueryFilter {
  const filter: EmailQueryFilter = { ...baseFilter };
  if (params.text) filter.text = params.text;
  if (params.from) filter.from = params.from;
  if (params.to) filter.to = params.to;
  if (params.unread) filter.notKeyword = "$seen";
  if (params.flagged) filter.hasKeyword = "$flagged";
  if (params.hasAttachment) filter.hasAttachment = true;
  if (params.after) filter.after = params.after;
  if (params.before) filter.before = params.before;
  return filter;
}

export function serializeFilterKey(filter: EmailQueryFilter): string {
  return JSON.stringify(
    Object.entries(filter)
      .filter(([, v]) => v !== undefined && v !== "")
      .toSorted(([a], [b]) => a.localeCompare(b)),
  );
}
