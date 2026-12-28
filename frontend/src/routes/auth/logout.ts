import { createFileRoute } from "@tanstack/react-router";

import { clearSessionCookie } from "#/shared/auth";

export const Route = createFileRoute("/auth/logout")({
  server: {
    handlers: {
      POST: async () => {
        return new Response(null, {
          status: 302,
          headers: {
            Location: "/",
            "Set-Cookie": clearSessionCookie(),
          },
        });
      },
    },
  },
});
