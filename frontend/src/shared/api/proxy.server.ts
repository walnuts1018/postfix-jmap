import { getApiBaseUrl, getValidSession } from "#/shared/auth";

const hopByHopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

function removeHopByHopHeaders(headers: Headers): void {
  const connectionTokens = headers.get("connection")?.split(",") ?? [];
  for (const name of hopByHopHeaders) headers.delete(name);
  for (const name of connectionTokens) {
    headers.delete(name.trim());
  }
  headers.delete("connection");
}

export async function proxyApiRequest(
  request: Request,
  namespace: "api" | "jmap",
  splat: string,
): Promise<Response> {
  const valid = await getValidSession(request);
  if (!valid) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const base = new URL(getApiBaseUrl());
  const incoming = new URL(request.url);
  const target = new URL(`${namespace}/${splat}`, base);
  if (target.origin !== base.origin || !target.pathname.startsWith(`/${namespace}/`)) {
    return new Response("Invalid path", { status: 400 });
  }
  target.search = incoming.search;

  const headers = new Headers(request.headers);
  removeHopByHopHeaders(headers);
  headers.set("Authorization", `Bearer ${valid.session.accessToken}`);
  headers.delete("host");
  headers.delete("cookie");

  const init: RequestInit = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    Object.assign(init, { duplex: "half" });
  }

  const upstream = await fetch(target, init);
  const responseHeaders = new Headers(upstream.headers);
  removeHopByHopHeaders(responseHeaders);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  if (valid.refreshedCookie) {
    responseHeaders.append("Set-Cookie", valid.refreshedCookie);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
