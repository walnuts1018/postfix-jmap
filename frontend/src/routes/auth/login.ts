import { createFileRoute } from "@tanstack/react-router";

import { buildLoginRedirect } from "#/shared/auth";

export const Route = createFileRoute("/auth/login")({
  server: {
    handlers: {
      GET: async () => {
        const { url, cookie } = await buildLoginRedirect();
        return new Response(null, {
          status: 302,
          headers: {
            Location: url,
            "Set-Cookie": cookie,
          },
        });
      },
    },
  },
});
