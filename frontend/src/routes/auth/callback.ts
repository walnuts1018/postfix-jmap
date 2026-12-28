import { createFileRoute } from "@tanstack/react-router";

import { clearOidcFlowCookie, handleOidcCallback } from "#/shared/auth";

export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { sessionCookie, clearFlowCookie } = await handleOidcCallback(request);
          const headers = new Headers({ Location: "/" });
          headers.append("Set-Cookie", sessionCookie);
          headers.append("Set-Cookie", clearFlowCookie);
          return new Response(null, { status: 302, headers });
        } catch {
          return new Response("Sign-in failed. Please try again at /auth/login.", {
            status: 400,
            headers: {
              "Set-Cookie": clearOidcFlowCookie(),
              "Content-Type": "text/plain; charset=utf-8",
            },
          });
        }
      },
    },
  },
});
