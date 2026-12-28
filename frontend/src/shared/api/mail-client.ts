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
    window.location.assign("/auth/login");
    throw new Error("Authentication required");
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
  return (await fetchJson("/proxy/jmap/session")) as JMAPSession;
}

export async function callJmap(methodCalls: JMAPInvocation[]): Promise<JMAPResponse> {
  return (await fetchJson("/proxy/jmap/api", {
    method: "POST",
    body: JSON.stringify({ using: JMAP_USING, methodCalls }),
  })) as JMAPResponse;
}

export async function listMailboxes(accountId: string): Promise<JMAPMailbox[]> {
  const res = await callJmap([["Mailbox/get", { accountId, ids: null }, "m0"]]);
  const list = res.methodResponses[0]?.[1]?.["list"];
  return Array.isArray(list) ? (list as JMAPMailbox[]) : [];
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
  return Array.isArray(list) ? (list as JMAPEmail[]) : [];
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
  return list[0] as JMAPEmail;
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
  return (await res.json()) as { blobId: string; type: string; size: number };
}

export async function sendEmail(params: {
  accountId: string;
  fromAddress: string;
  fromName: string;
  to: string[];
  cc?: string[];
  subject: string;
  textBody: string;
  draftMailboxId: string;
  sentMailboxId: string;
  attachments?: Array<{ blobId: string; name: string; type: string; size: number }>;
}): Promise<void> {
  await callJmap([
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
}

export async function saveDraft(params: {
  accountId: string;
  fromAddress: string;
  fromName: string;
  to: string[];
  subject: string;
  textBody: string;
  draftMailboxId: string;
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
            subject: params.subject,
            textBody: [{ partId: "body", type: "text/plain" }],
            bodyValues: { body: { value: params.textBody } },
          },
        },
      },
      "d0",
    ],
  ]);
  return res.createdIds?.["d1"] ?? null;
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
  const res = (await fetchJson("/proxy/api/v1/accounts")) as { accounts: MailAccount[] };
  return res.accounts;
}

export async function createAccount(localPart: string, displayName: string): Promise<MailAccount> {
  return (await fetchJson("/proxy/api/v1/accounts", {
    method: "POST",
    body: JSON.stringify({ localPart, displayName }),
  })) as MailAccount;
}

export async function updateAccount(accountId: string, displayName: string): Promise<MailAccount> {
  return (await fetchJson(`/proxy/api/v1/accounts/${encodeURIComponent(accountId)}`, {
    method: "PATCH",
    body: JSON.stringify({ displayName }),
  })) as MailAccount;
}

export async function deleteAccount(accountId: string): Promise<void> {
  await fetchJson(`/proxy/api/v1/accounts/${encodeURIComponent(accountId)}`, {
    method: "DELETE",
  });
}

export async function listAccountGrants(accountId: string): Promise<AccountGrant[]> {
  const res = (await fetchJson(
    `/proxy/api/v1/accounts/${encodeURIComponent(accountId)}/grants`,
  )) as { grants: AccountGrant[] };
  return res.grants;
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
