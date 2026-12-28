import { createFileRoute } from "@tanstack/react-router";

import { handleOidcCallback } from "#/shared/auth";

export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { sessionCookie, clearFlowCookie } = await handleOidcCallback(request);
        const headers = new Headers({ Location: "/" });
        headers.append("Set-Cookie", sessionCookie);
        headers.append("Set-Cookie", clearFlowCookie);
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
