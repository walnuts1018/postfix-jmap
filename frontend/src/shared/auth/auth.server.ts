import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import * as client from "openid-client";

const SESSION_COOKIE = "wm_session";
const OIDC_FLOW_COOKIE = "wm_oidc_flow";

export interface SessionData {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  sub: string;
}

interface OidcFlowData {
  state: string;
  codeVerifier: string;
  nonce: string;
}

function getEnv(key: string, fallback = ""): string {
  return process.env[key]?.trim() || fallback;
}

function deriveKey(): Buffer {
  const secret = getEnv("SESSION_SECRET");
  if (!secret && getEnv("NODE_ENV") === "production") {
    throw new Error("SESSION_SECRET is required in production");
  }
  if (secret.length < 32 && getEnv("NODE_ENV") === "production") {
    throw new Error("SESSION_SECRET must contain at least 32 characters in production");
  }
  const sessionSecret = secret || "dev-insecure-session-secret-change-me";
  return createHash("sha256").update(sessionSecret).digest();
}

function encrypt(payload: object): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

function decrypt(raw: string): Record<string, unknown> | null {
  try {
    const buf = Buffer.from(raw, "base64url");
    if (buf.length < 28) {
      return null;
    }
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    const parsed: unknown = JSON.parse(out);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return Object.fromEntries(Object.entries(parsed));
  } catch {
    return null;
  }
}

function asSessionData(obj: Record<string, unknown> | null): SessionData | null {
  if (!obj || typeof obj["accessToken"] !== "string" || typeof obj["expiresAt"] !== "number") {
    return null;
  }
  return {
    accessToken: obj["accessToken"],
    refreshToken: typeof obj["refreshToken"] === "string" ? obj["refreshToken"] : undefined,
    expiresAt: obj["expiresAt"],
    sub: typeof obj["sub"] === "string" ? obj["sub"] : "",
  };
}

function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) {
      continue;
    }
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return part.slice(eqIdx + 1).trim();
    }
  }
  return null;
}

function serializeCookie(name: string, value: string, maxAgeSec: number): string {
  const secure = getEnv("NODE_ENV") === "production" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export function getApiBaseUrl(): string {
  return getEnv(
    "MAIL_API_INTERNAL_URL",
    "http://walnuts-mail-api.mail.svc.cluster.local:8080",
  ).replace(/\/+$/, "");
}

let cachedConfig: client.Configuration | null = null;

export async function getOidcConfig(): Promise<client.Configuration> {
  if (cachedConfig) {
    return cachedConfig;
  }
  const issuer = new URL(getEnv("OIDC_ISSUER", "https://auth.walnuts.dev"));
  const clientId = getEnv("OIDC_CLIENT_ID");
  const clientSecret = getEnv("OIDC_CLIENT_SECRET") || undefined;
  cachedConfig = await client.discovery(issuer, clientId, clientSecret);
  return cachedConfig;
}

export async function buildLoginRedirect(): Promise<{ url: string; cookie: string }> {
  const config = await getOidcConfig();
  const redirectUri = getEnv("OIDC_REDIRECT_URI", "https://mail.walnuts.dev/auth/callback");
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();
  const nonce = randomBytes(32).toString("base64url");

  const authUrl = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: `openid profile offline_access urn:zitadel:iam:org:projects:roles urn:zitadel:iam:org:project:id:${getEnv("ZITADEL_PROJECT_ID")}:aud`,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    nonce,
  });

  const cookie = serializeCookie(
    OIDC_FLOW_COOKIE,
    encrypt({ state, codeVerifier, nonce } satisfies OidcFlowData),
    600,
  );
  return { url: authUrl.toString(), cookie };
}

function serializeSessionCookie(session: SessionData): string {
  const cookie = serializeCookie(SESSION_COOKIE, encrypt(session), 60 * 60 * 24 * 7);
  if (Buffer.byteLength(cookie) > 4096) {
    throw new Error("Session cookie exceeds browser limit");
  }
  return cookie;
}

export async function handleOidcCallback(
  request: Request,
): Promise<{ sessionCookie: string; clearFlowCookie: string }> {
  const rawFlow = parseCookie(request.headers.get("cookie"), OIDC_FLOW_COOKIE);
  if (!rawFlow) {
    throw new Error("Missing OIDC flow cookie");
  }
  const rawObj = decrypt(rawFlow);
  if (
    !rawObj ||
    typeof rawObj["state"] !== "string" ||
    typeof rawObj["codeVerifier"] !== "string" ||
    typeof rawObj["nonce"] !== "string"
  ) {
    throw new Error("Invalid OIDC flow cookie");
  }
  const flow: OidcFlowData = {
    state: rawObj["state"],
    codeVerifier: rawObj["codeVerifier"],
    nonce: rawObj["nonce"],
  };

  const config = await getOidcConfig();
  const callbackUrl = new URL(
    getEnv("OIDC_REDIRECT_URI", "https://mail.walnuts.dev/auth/callback"),
  );
  callbackUrl.search = new URL(request.url).search;
  const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: flow.codeVerifier,
    expectedState: flow.state,
    expectedNonce: flow.nonce,
  });

  const claims = tokens.claims();
  const expiresIn = tokens.expiresIn() ?? 3600;
  const session: SessionData = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + expiresIn * 1000,
    sub: claims?.sub ?? "",
  };

  const sessionCookie = serializeSessionCookie(session);
  return {
    sessionCookie,
    clearFlowCookie: serializeCookie(OIDC_FLOW_COOKIE, "", 0),
  };
}

export async function getValidSession(
  request: Request,
): Promise<{ session: SessionData; refreshedCookie?: string } | null> {
  const raw = parseCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!raw) {
    return null;
  }
  const session = asSessionData(decrypt(raw));
  if (!session || !session.accessToken) {
    return null;
  }

  // Refresh proactively when within 60 seconds of expiry.
  if (session.expiresAt - Date.now() > 60_000) {
    return { session };
  }
  if (!session.refreshToken) {
    return null;
  }
  try {
    const config = await getOidcConfig();
    const tokens = await client.refreshTokenGrant(config, session.refreshToken);
    const updated: SessionData = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? session.refreshToken,
      expiresAt: Date.now() + (tokens.expiresIn() ?? 3600) * 1000,
      sub: session.sub,
    };
    return {
      session: updated,
      refreshedCookie: serializeSessionCookie(updated),
    };
  } catch {
    return null;
  }
}

export function clearSessionCookie(): string {
  return serializeCookie(SESSION_COOKIE, "", 0);
}

export function clearOidcFlowCookie(): string {
  return serializeCookie(OIDC_FLOW_COOKIE, "", 0);
}
