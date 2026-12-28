import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { DEFAULT_LOCALE } from "./config.ts";
import { readLocaleCookie, resolveAcceptLanguage } from "./cookie.ts";

/**
 * Resolves the initial locale during SSR from cookie first, then Accept-Language, then default.
 * Called in `__root.tsx` `beforeLoad` so server HTML and initial client render match.
 */
export const getInitialLocale = createServerFn({ method: "GET" }).handler(() => {
  const request = getRequest();
  const cookieHeader = request.headers.get("cookie") ?? "";
  const stored = readLocaleCookie(cookieHeader);
  if (stored) {
    return stored;
  }

  const acceptLanguage = request.headers.get("accept-language") ?? "";
  return resolveAcceptLanguage(acceptLanguage) ?? DEFAULT_LOCALE;
});
