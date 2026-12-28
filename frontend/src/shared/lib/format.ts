const timeFormatters = new Map<string, Intl.DateTimeFormat>();
const monthDayFormatters = new Map<string, Intl.DateTimeFormat>();
const fullDateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = locale ?? "default";
  const existing = cache.get(key);
  if (existing) {
    return existing;
  }
  const formatter = new Intl.DateTimeFormat(locale, options);
  cache.set(key, formatter);
  return formatter;
}

export function formatRelativeDate(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return getFormatter(timeFormatters, locale, { hour: "2-digit", minute: "2-digit" }).format(
      date,
    );
  }
  if (date.getFullYear() === now.getFullYear()) {
    return getFormatter(monthDayFormatters, locale, { month: "short", day: "numeric" }).format(
      date,
    );
  }
  return getFormatter(fullDateFormatters, locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatFullDateTime(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return getFormatter(dateTimeFormatters, locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes}\u00A0B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)}\u00A0KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)}\u00A0MB`;
}
