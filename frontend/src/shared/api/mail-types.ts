export interface MailAccount {
  id: string;
  address: string;
  displayName: string;
  stateSeq: number;
  quotaBytes: number;
  usedBytes: number;
  role: "owner" | "delegate" | "read_only" | "sender_only";
  createdAt: string;
}

export interface AccountGrant {
  accountId: string;
  zitadelSub: string;
  role: "owner" | "delegate" | "read_only" | "sender_only";
  createdAt: string;
}

export interface JMAPMailbox {
  id: string;
  name: string;
  parentId: string | null;
  role: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  totalThreads: number;
  unreadThreads: number;
}

export interface JMAPAddress {
  name?: string;
  email: string;
}

export interface JMAPBodyPart {
  partId?: string;
  blobId?: string;
  size: number;
  name?: string;
  type: string;
  cid?: string;
  disposition?: string;
}

export interface JMAPEmail {
  id: string;
  blobId: string;
  threadId: string;
  mailboxIds: Record<string, boolean>;
  keywords: Record<string, boolean>;
  size: number;
  receivedAt: string;
  sentAt: string | null;
  from: JMAPAddress[];
  to: JMAPAddress[];
  cc: JMAPAddress[];
  bcc?: JMAPAddress[];
  subject: string;
  preview: string;
  hasAttachment: boolean;
  textBody: JMAPBodyPart[];
  htmlBody: JMAPBodyPart[];
  attachments: JMAPBodyPart[];
  bodyValues: Record<string, { value: string; isEncodingProblem: boolean; isTruncated: boolean }>;
}

export interface JMAPSession {
  accounts: Record<
    string,
    {
      name: string;
      isPersonal: boolean;
      isReadOnly: boolean;
    }
  >;
  primaryAccounts: Record<string, string>;
  username: string;
  apiUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  eventSourceUrl: string;
  state: string;
}
