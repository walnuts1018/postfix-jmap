import { createFileRoute } from "@tanstack/react-router";

import { getApiBaseUrl, getValidSession } from "#/shared/auth";

async function proxyRequest(request: Request, splat: string): Promise<Response> {
  const valid = await getValidSession(request);
  if (!valid) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const incoming = new URL(request.url);
  const target = new URL(`${getApiBaseUrl()}/jmap/${splat}`);
  if (!target.pathname.startsWith("/jmap/")) {
    return new Response("Invalid path", { status: 400 });
  }
  target.search = incoming.search;

  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${valid.session.accessToken}`);
  headers.delete("host");
  headers.delete("cookie");

  const init: RequestInit = {
    method: request.method,
    headers,
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    Object.assign(init, { duplex: "half" });
  }

  const upstream = await fetch(target, init);
  const respHeaders = new Headers(upstream.headers);
  if (valid.refreshedCookie) {
    respHeaders.append("Set-Cookie", valid.refreshedCookie);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders,
  });
}

export const Route = createFileRoute("/proxy/jmap/$")({
  server: {
    handlers: {
      GET: ({ request, params }) => proxyRequest(request, params._splat ?? ""),
      POST: ({ request, params }) => proxyRequest(request, params._splat ?? ""),
      PUT: ({ request, params }) => proxyRequest(request, params._splat ?? ""),
      PATCH: ({ request, params }) => proxyRequest(request, params._splat ?? ""),
      DELETE: ({ request, params }) => proxyRequest(request, params._splat ?? ""),
    },
  },
});
