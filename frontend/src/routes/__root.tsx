import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";

import { QueryProvider, UndoSnackbarProvider } from "#/app/providers";
import { I18nProvider } from "#/shared/i18n";
import { getInitialLocale } from "#/shared/i18n/server.ts";

import "#/app/styles/index.css";

const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('walnuts-mail-theme');if(m==='light'||m==='dark'){document.documentElement.dataset.theme=m;}var isDark=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.style.colorScheme=isDark?'dark':'light';var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute('content',isDark?'#070e1b':'#e9edff');}}catch(e){}})();`;

export const Route = createRootRoute({
  beforeLoad: async () => {
    const initialLocale = await getInitialLocale();
    return { initialLocale };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: "light dark" },
      { name: "theme-color", content: "#e9edff" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { title: "walnuts-mail" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Google+Sans+Code:wght@400..700&family=Google+Sans+Flex:wght@400..700&family=Noto+Sans+JP:wght@400..700&display=swap",
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
    ],
    scripts: [
      {
        children: THEME_INIT_SCRIPT,
      },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  const { initialLocale } = Route.useRouteContext();

  return (
    <html lang={initialLocale} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nProvider initialLocale={initialLocale}>
          <QueryProvider>
            <UndoSnackbarProvider>
              <Outlet />
            </UndoSnackbarProvider>
          </QueryProvider>
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}
