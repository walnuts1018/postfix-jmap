import { createFileRoute } from "@tanstack/react-router";

import { proxyApiRequest } from "#/shared/api/proxy.server";

export const Route = createFileRoute("/proxy/jmap/$")({
  server: {
    handlers: {
      GET: ({ request, params }) => proxyApiRequest(request, "jmap", params._splat ?? ""),
      POST: ({ request, params }) => proxyApiRequest(request, "jmap", params._splat ?? ""),
      PUT: ({ request, params }) => proxyApiRequest(request, "jmap", params._splat ?? ""),
      PATCH: ({ request, params }) => proxyApiRequest(request, "jmap", params._splat ?? ""),
      DELETE: ({ request, params }) => proxyApiRequest(request, "jmap", params._splat ?? ""),
    },
  },
});
