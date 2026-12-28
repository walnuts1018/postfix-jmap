import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";

import { QueryProvider } from "#/app/QueryProvider.tsx";

import "#/app/styles/global.css";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: "light" },
      { name: "theme-color", content: "#f7f9fc" },
      { title: "walnuts-mail" },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryProvider>
          <Outlet />
        </QueryProvider>
        <Scripts />
      </body>
    </html>
  );
}
