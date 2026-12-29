import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";

import { QueryProvider } from "#/app/QueryProvider.tsx";
import { I18nProvider } from "#/shared/i18n";
import { getInitialLocale } from "#/shared/i18n/server.ts";

import "#/app/styles/global.css";

export const Route = createRootRoute({
  beforeLoad: async () => {
    const initialLocale = await getInitialLocale();
    return { initialLocale };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: "light" },
      { name: "theme-color", content: "#f7f9fc" },
      { title: "walnuts-mail" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  const { initialLocale } = Route.useRouteContext();

  return (
    <html lang={initialLocale}>
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nProvider initialLocale={initialLocale}>
          <QueryProvider>
            <Outlet />
          </QueryProvider>
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}
