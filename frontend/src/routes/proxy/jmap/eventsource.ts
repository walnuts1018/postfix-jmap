import { createFileRoute } from "@tanstack/react-router";

import { getApiBaseUrl, getValidSession } from "#/shared/auth";

export const Route = createFileRoute("/proxy/jmap/eventsource")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const valid = await getValidSession(request);
        if (!valid) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        const base = new URL(getApiBaseUrl());
        const incoming = new URL(request.url);
        const target = new URL("jmap/eventsource", base);
        target.search = incoming.search;

        const upstream = await fetch(target, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${valid.session.accessToken}`,
            Accept: "text/event-stream",
            "Cache-Control": "no-cache",
          },
          signal: request.signal,
        });

        const headers = new Headers();
        headers.set("Content-Type", "text/event-stream; charset=utf-8");
        headers.set("Cache-Control", "no-cache, no-transform");
        headers.set("Connection", "keep-alive");
        headers.set("X-Accel-Buffering", "no");
        if (valid.refreshedCookie) {
          headers.append("Set-Cookie", valid.refreshedCookie);
        }

        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers,
        });
      },
    },
  },
});
