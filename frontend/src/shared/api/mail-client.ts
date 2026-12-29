import type {
  AccountGrant,
  JMAPEmail,
  JMAPMailbox,
  JMAPSession,
  MailAccount,
} from "./mail-types.ts";

const JMAP_USING = [
  "urn:ietf:params:jmap:core",
  "urn:ietf:params:jmap:mail",
  "urn:ietf:params:jmap:submission",
];

type JMAPInvocation = [string, Record<string, unknown>, string];

interface JMAPResponse {
  methodResponses: JMAPInvocation[];
  createdIds?: Record<string, string>;
  sessionState: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`Invalid ${label} response`);
  }
  return value;
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid ${label} response`);
  }
  return value;
}

function expectNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid ${label} response`);
  }
  return value;
}

function parseJmapResponse(value: unknown): JMAPResponse {
  const response = expectRecord(value, "JMAP");
  if (!Array.isArray(response.methodResponses)) {
    throw new Error("Invalid JMAP response");
  }
  const methodResponses = response.methodResponses.map((invocation): JMAPInvocation => {
    if (!Array.isArray(invocation) || invocation.length !== 3 || !isRecord(invocation[1])) {
      throw new Error("Invalid JMAP method response");
    }
    return [
      expectString(invocation[0], "JMAP method"),
      invocation[1],
      expectString(invocation[2], "JMAP call id"),
    ];
  });
  const createdIds = response.createdIds;
  if (createdIds !== undefined && !isRecord(createdIds)) {
    throw new Error("Invalid JMAP created IDs");
  }
  return {
    methodResponses,
    ...(isRecord(createdIds)
      ? {
          createdIds: Object.fromEntries(
            Object.entries(createdIds).map(([key, id]) => [
              key,
              expectString(id, "JMAP created ID"),
            ]),
          ),
        }
      : {}),
    sessionState: expectString(response.sessionState, "JMAP session state"),
  };
}

function isJmapEmail(value: unknown): value is JMAPEmail {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.blobId === "string" &&
    typeof value.threadId === "string" &&
    isRecord(value.mailboxIds) &&
    isRecord(value.keywords) &&
    typeof value.size === "number" &&
    typeof value.receivedAt === "string" &&
    (typeof value.sentAt === "string" || value.sentAt === null) &&
    Array.isArray(value.from) &&
    Array.isArray(value.to) &&
    Array.isArray(value.cc) &&
    typeof value.subject === "string" &&
    typeof value.preview === "string" &&
    typeof value.hasAttachment === "boolean"
  );
}

function parseMailbox(value: unknown): JMAPMailbox {
  const mailbox = expectRecord(value, "mailbox");
  return {
    id: expectString(mailbox.id, "mailbox id"),
    name: expectString(mailbox.name, "mailbox name"),
    parentId: mailbox.parentId === null ? null : expectString(mailbox.parentId, "mailbox parent"),
    role: mailbox.role === null ? null : expectString(mailbox.role, "mailbox role"),
    sortOrder: expectNumber(mailbox.sortOrder, "mailbox sort order"),
    totalEmails: expectNumber(mailbox.totalEmails, "mailbox total count"),
    unreadEmails: expectNumber(mailbox.unreadEmails, "mailbox unread count"),
    totalThreads: expectNumber(mailbox.totalThreads, "mailbox thread count"),
    unreadThreads: expectNumber(mailbox.unreadThreads, "mailbox unread thread count"),
  };
}

function parseMailAccount(value: unknown): MailAccount {
  const account = expectRecord(value, "account");
  const role = account.role;
  if (role !== "owner" && role !== "delegate" && role !== "read_only" && role !== "sender_only") {
    throw new Error("Invalid account role response");
  }
  return {
    id: expectString(account.id, "account id"),
    address: expectString(account.address, "account address"),
    displayName: expectString(account.displayName, "account display name"),
    stateSeq: expectNumber(account.stateSeq, "account state sequence"),
    quotaBytes: expectNumber(account.quotaBytes, "account quota"),
    usedBytes: expectNumber(account.usedBytes, "account usage"),
    role,
    createdAt: expectString(account.createdAt, "account creation date"),
  };
}

function parseJmapAccounts(value: Record<string, unknown>): JMAPSession["accounts"] {
  return Object.fromEntries(
    Object.entries(value).map(([id, account]) => {
      const parsed = expectRecord(account, "JMAP account");
      if (typeof parsed.isPersonal !== "boolean" || typeof parsed.isReadOnly !== "boolean") {
        throw new Error("Invalid JMAP account response");
      }
      return [
        id,
        {
          name: expectString(parsed.name, "JMAP account name"),
          isPersonal: parsed.isPersonal,
          isReadOnly: parsed.isReadOnly,
        },
      ];
    }),
  );
}

async function fetchJson(input: string, init?: RequestInit): Promise<unknown> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(input, {
    credentials: "same-origin",
    ...init,
    headers,
  });
  if (res.status === 401) {
    // Redirect automatically only once per session to avoid looping when the API
    // rejects a freshly issued token.
    const retryKey = "wm_auth_redirected";
    if (!window.sessionStorage.getItem(retryKey)) {
      window.sessionStorage.setItem(retryKey, "1");
      window.location.assign("/auth/login");
      throw new Error("Authentication required");
    }
    throw new Error("Authentication rejected by the mail API (401 unauthorized).");
  }
  if (res.ok) {
    window.sessionStorage.removeItem("wm_auth_redirected");
  }
  if (!res.ok) {
    const raw: unknown = await res.json().catch(() => null);
    const errMsg =
      typeof raw === "object" && raw !== null && "error" in raw && typeof raw.error === "string"
        ? raw.error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  if (res.status === 204) {
    return null;
  }
  return res.json();
}

export async function getSession(): Promise<JMAPSession> {
  const session = expectRecord(await fetchJson("/proxy/jmap/session"), "JMAP session");
  if (!isRecord(session.accounts) || !isRecord(session.primaryAccounts)) {
    throw new Error("Invalid JMAP session response");
  }
  return {
    accounts: parseJmapAccounts(session.accounts),
    primaryAccounts: Object.fromEntries(
      Object.entries(session.primaryAccounts).map(([key, id]) => [
        key,
        expectString(id, "primary account id"),
      ]),
    ),
    username: expectString(session.username, "JMAP username"),
    apiUrl: expectString(session.apiUrl, "JMAP API URL"),
    downloadUrl: expectString(session.downloadUrl, "JMAP download URL"),
    uploadUrl: expectString(session.uploadUrl, "JMAP upload URL"),
    eventSourceUrl: expectString(session.eventSourceUrl, "JMAP event source URL"),
    state: expectString(session.state, "JMAP state"),
  };
}

export async function callJmap(methodCalls: JMAPInvocation[]): Promise<JMAPResponse> {
  return parseJmapResponse(
    await fetchJson("/proxy/jmap/api", {
      method: "POST",
      body: JSON.stringify({ using: JMAP_USING, methodCalls }),
    }),
  );
}

export async function listMailboxes(accountId: string): Promise<JMAPMailbox[]> {
  const res = await callJmap([["Mailbox/get", { accountId, ids: null }, "m0"]]);
  const list = res.methodResponses[0]?.[1]?.["list"];
  return Array.isArray(list) ? list.map(parseMailbox) : [];
}

export interface EmailQueryFilter {
  inMailbox?: string;
  text?: string;
  hasKeyword?: string;
  notKeyword?: string;
  hasAttachment?: boolean;
}

export async function queryEmails(
  accountId: string,
  filter: EmailQueryFilter,
  limit = 50,
  position = 0,
): Promise<JMAPEmail[]> {
  const res = await callJmap([
    [
      "Email/query",
      {
        accountId,
        filter,
        sort: [{ property: "receivedAt", isAscending: false }],
        collapseThreads: true,
        position,
        limit,
      },
      "q0",
    ],
    [
      "Email/get",
      {
        accountId,
        "#ids": { resultOf: "q0", name: "Email/query", path: "/ids" },
        properties: [
          "id",
          "blobId",
          "threadId",
          "mailboxIds",
          "keywords",
          "size",
          "receivedAt",
          "sentAt",
          "from",
          "to",
          "cc",
          "subject",
          "preview",
          "hasAttachment",
        ],
      },
      "g0",
    ],
  ]);
  const getResp = res.methodResponses.find(
    ([name, , callId]) => name === "Email/get" && callId === "g0",
  );
  const list = getResp?.[1]?.["list"];
  return Array.isArray(list) ? list.filter(isJmapEmail) : [];
}

export async function getEmailDetail(
  accountId: string,
  emailId: string,
): Promise<JMAPEmail | null> {
  const res = await callJmap([
    [
      "Email/get",
      {
        accountId,
        ids: [emailId],
        fetchTextBodyValues: true,
        fetchHTMLBodyValues: true,
      },
      "e0",
    ],
  ]);
  const list = res.methodResponses[0]?.[1]?.["list"];
  if (!Array.isArray(list) || list.length === 0) {
    return null;
  }
  return isJmapEmail(list[0]) ? list[0] : null;
}

export async function getThreadMessages(accountId: string, threadId: string): Promise<JMAPEmail[]> {
  const threadResponse = await callJmap([["Thread/get", { accountId, ids: [threadId] }, "t0"]]);
  const threads = threadResponse.methodResponses.find(
    ([name, , callId]) => name === "Thread/get" && callId === "t0",
  )?.[1]["list"];
  const thread = Array.isArray(threads) ? threads[0] : undefined;
  const allIds =
    isRecord(thread) && Array.isArray(thread.emailIds)
      ? thread.emailIds.filter((id): id is string => typeof id === "string")
      : [];
  const ids = allIds.slice(-50);
  if (ids.length === 0) return [];

  const response = await callJmap([
    [
      "Email/get",
      {
        accountId,
        ids,
        properties: [
          "id",
          "blobId",
          "threadId",
          "mailboxIds",
          "keywords",
          "size",
          "receivedAt",
          "sentAt",
          "from",
          "to",
          "cc",
          "subject",
          "preview",
          "hasAttachment",
        ],
      },
      "e0",
    ],
  ]);
  const messages = response.methodResponses.find(
    ([name, , callId]) => name === "Email/get" && callId === "e0",
  )?.[1]["list"];
  return Array.isArray(messages) ? messages.filter(isJmapEmail) : [];
}

export async function updateEmailKeywords(
  accountId: string,
  emailId: string,
  keywordsPatch: Record<string, boolean>,
): Promise<void> {
  const patch: Record<string, boolean> = {};
  for (const [kw, enabled] of Object.entries(keywordsPatch)) {
    patch[`keywords/${kw}`] = enabled;
  }
  await callJmap([["Email/set", { accountId, update: { [emailId]: patch } }, "u0"]]);
}

export async function moveEmailToMailbox(
  accountId: string,
  emailId: string,
  mailboxId: string,
): Promise<void> {
  await callJmap([
    [
      "Email/set",
      { accountId, update: { [emailId]: { mailboxIds: { [mailboxId]: true } } } },
      "mv0",
    ],
  ]);
}

export async function destroyEmail(accountId: string, emailId: string): Promise<void> {
  await callJmap([["Email/set", { accountId, destroy: [emailId] }, "d0"]]);
}

export async function updateEmailsKeywords(
  accountId: string,
  emailIds: string[],
  keywordsPatch: Record<string, boolean>,
): Promise<void> {
  const patch: Record<string, boolean> = {};
  for (const [keyword, enabled] of Object.entries(keywordsPatch)) {
    patch[`keywords/${keyword}`] = enabled;
  }
  const update = Object.fromEntries(emailIds.map((id) => [id, patch]));
  await callJmap([["Email/set", { accountId, update }, "u-bulk"]]);
}

export async function moveEmailsToMailbox(
  accountId: string,
  emailIds: string[],
  mailboxId: string,
): Promise<void> {
  const mailboxIds = { [mailboxId]: true };
  const update = Object.fromEntries(emailIds.map((id) => [id, { mailboxIds }]));
  await callJmap([["Email/set", { accountId, update }, "m-bulk"]]);
}

export async function destroyEmails(accountId: string, emailIds: string[]): Promise<void> {
  await callJmap([["Email/set", { accountId, destroy: emailIds }, "d-bulk"]]);
}

export async function uploadBlob(
  accountId: string,
  file: File,
): Promise<{ blobId: string; type: string; size: number }> {
  const res = await fetch(`/proxy/jmap/upload/${encodeURIComponent(accountId)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!res.ok) {
    throw new Error(`Upload failed (${res.status})`);
  }
  const result = expectRecord(await res.json(), "upload");
  return {
    blobId: expectString(result.blobId, "upload blob ID"),
    type: expectString(result.type, "upload content type"),
    size: expectNumber(result.size, "upload size"),
  };
}

export async function sendEmail(params: {
  accountId: string;
  fromAddress: string;
  fromName: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  draftMailboxId: string;
  sentMailboxId: string;
  attachments?: Array<{ blobId: string; name: string; type: string; size: number }>;
}): Promise<void> {
  const result = await callJmap([
    [
      "Email/set",
      {
        accountId: params.accountId,
        create: {
          draft1: {
            mailboxIds: { [params.draftMailboxId]: true },
            keywords: { $draft: true, $seen: true },
            from: [{ name: params.fromName || undefined, email: params.fromAddress }],
            to: params.to.map((email) => ({ email })),
            cc: (params.cc ?? []).map((email) => ({ email })),
            bcc: (params.bcc ?? []).map((email) => ({ email })),
            subject: params.subject,
            textBody: [{ partId: "body", type: "text/plain" }],
            bodyValues: { body: { value: params.textBody } },
            attachments: params.attachments ?? [],
          },
        },
      },
      "c0",
    ],
    [
      "EmailSubmission/set",
      {
        accountId: params.accountId,
        create: {
          sub1: {
            identityId: params.accountId,
            emailId: "#draft1",
          },
        },
        onSuccessUpdateEmail: {
          "#sub1": {
            [`mailboxIds/${params.draftMailboxId}`]: false,
            [`mailboxIds/${params.sentMailboxId}`]: true,
            "keywords/$draft": false,
          },
        },
      },
      "s0",
    ],
  ]);
  const submission = result.methodResponses.find((item) => item[2] === "s0");
  if (
    submission?.[0] !== "EmailSubmission/set" ||
    !submission[1]["created"] ||
    Object.keys(expectRecord(submission[1]["created"], "submission created")).length === 0
  ) {
    const emailResp = result.methodResponses.find((item) => item[2] === "c0");
    const emailErr = formatSetError(emailResp?.[1]?.["notCreated"]);
    const subErr = formatSetError(submission?.[1]?.["notCreated"]);
    const detail = subErr || emailErr;
    throw new Error(detail ? `Could not send message: ${detail}` : "Could not send message");
  }
}

function formatSetError(raw: unknown): string {
  if (typeof raw !== "object" || raw === null) {
    return "";
  }
  const first = Object.values(raw)[0];
  if (typeof first !== "object" || first === null) {
    return "";
  }
  const rec = Object.fromEntries(Object.entries(first));
  const type = typeof rec["type"] === "string" ? rec["type"] : "";
  const description = typeof rec["description"] === "string" ? rec["description"] : "";
  if (type && description) {
    return `${type}: ${description}`;
  }
  return description || type;
}

export async function saveDraft(params: {
  accountId: string;
  fromAddress: string;
  fromName: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  textBody: string;
  draftMailboxId: string;
  previousDraftId?: string;
  attachments?: Array<{ blobId: string; name: string; type: string; size: number }>;
}): Promise<string | null> {
  const res = await callJmap([
    [
      "Email/set",
      {
        accountId: params.accountId,
        create: {
          d1: {
            mailboxIds: { [params.draftMailboxId]: true },
            keywords: { $draft: true, $seen: true },
            from: [{ name: params.fromName || undefined, email: params.fromAddress }],
            to: params.to.map((email) => ({ email })),
            cc: (params.cc ?? []).map((email) => ({ email })),
            bcc: (params.bcc ?? []).map((email) => ({ email })),
            subject: params.subject,
            textBody: [{ partId: "body", type: "text/plain" }],
            bodyValues: { body: { value: params.textBody } },
            attachments: params.attachments ?? [],
          },
        },
      },
      "d0",
    ],
  ]);
  const response = res.methodResponses[0];
  if (response?.[0] !== "Email/set" || !res.createdIds?.["d1"]) {
    throw new Error("Could not save draft");
  }
  if (params.previousDraftId) {
    await callJmap([
      ["Email/set", { accountId: params.accountId, destroy: [params.previousDraftId] }, "discard"],
    ]);
  }
  return res.createdIds["d1"];
}

export function downloadBlobUrl(
  accountId: string,
  blobId: string,
  name: string,
  type = "application/octet-stream",
): string {
  const encodedName = encodeURIComponent(name || "attachment");
  const encodedType = encodeURIComponent(type);
  return `/proxy/jmap/download/${encodeURIComponent(accountId)}/${encodeURIComponent(blobId)}/${encodedName}?type=${encodedType}`;
}

export async function listAccounts(): Promise<MailAccount[]> {
  const res = expectRecord(await fetchJson("/proxy/api/v1/accounts"), "accounts");
  if (!Array.isArray(res.accounts)) throw new Error("Invalid accounts response");
  return res.accounts.map(parseMailAccount);
}

export async function createAccount(localPart: string, displayName: string): Promise<MailAccount> {
  return parseMailAccount(
    await fetchJson("/proxy/api/v1/accounts", {
      method: "POST",
      body: JSON.stringify({ localPart, displayName }),
    }),
  );
}

export async function updateAccount(accountId: string, displayName: string): Promise<MailAccount> {
  return parseMailAccount(
    await fetchJson(`/proxy/api/v1/accounts/${encodeURIComponent(accountId)}`, {
      method: "PATCH",
      body: JSON.stringify({ displayName }),
    }),
  );
}

export async function deleteAccount(accountId: string): Promise<void> {
  await fetchJson(`/proxy/api/v1/accounts/${encodeURIComponent(accountId)}`, {
    method: "DELETE",
  });
}

export async function listAccountGrants(accountId: string): Promise<AccountGrant[]> {
  const res = expectRecord(
    await fetchJson(`/proxy/api/v1/accounts/${encodeURIComponent(accountId)}/grants`),
    "account grants",
  );
  if (!Array.isArray(res.grants)) throw new Error("Invalid grants response");
  return res.grants.map((value) => {
    const grant = expectRecord(value, "account grant");
    const role = grant.role;
    if (role !== "owner" && role !== "delegate" && role !== "read_only" && role !== "sender_only") {
      throw new Error("Invalid account grant role response");
    }
    return {
      accountId: expectString(grant.accountId, "grant account ID"),
      zitadelSub: expectString(grant.zitadelSub, "grant subject"),
      role,
      createdAt: expectString(grant.createdAt, "grant creation date"),
    } satisfies AccountGrant;
  });
}

export async function upsertAccountGrant(
  accountId: string,
  zitadelSub: string,
  role: "delegate" | "read_only",
): Promise<void> {
  await fetchJson(
    `/proxy/api/v1/accounts/${encodeURIComponent(accountId)}/grants/${encodeURIComponent(zitadelSub)}`,
    {
      method: "PUT",
      body: JSON.stringify({ role }),
    },
  );
}

export async function deleteAccountGrant(accountId: string, zitadelSub: string): Promise<void> {
  await fetchJson(
    `/proxy/api/v1/accounts/${encodeURIComponent(accountId)}/grants/${encodeURIComponent(zitadelSub)}`,
    {
      method: "DELETE",
    },
  );
}

export interface VapidPublicKeyResponse {
  enabled: boolean;
  publicKey: string;
}

export async function getVapidPublicKey(): Promise<VapidPublicKeyResponse> {
  const res = expectRecord(await fetchJson("/proxy/api/v1/push/vapid-public-key"), "VAPID key");
  if (typeof res.enabled !== "boolean" || typeof res.publicKey !== "string") {
    throw new Error("Invalid VAPID key response");
  }
  return {
    enabled: res.enabled,
    publicKey: res.publicKey,
  };
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export async function registerPushSubscription(sub: PushSubscriptionPayload): Promise<void> {
  await fetchJson("/proxy/api/v1/push/subscriptions", {
    method: "POST",
    body: JSON.stringify(sub),
  });
}

export async function unregisterPushSubscription(endpoint: string): Promise<void> {
  await fetchJson("/proxy/api/v1/push/subscriptions", {
    method: "DELETE",
    body: JSON.stringify({ endpoint }),
  });
}
