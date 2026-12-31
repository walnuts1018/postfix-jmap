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
  messageId?: string[];
  inReplyTo?: string[];
  references?: string[];
  subject: string;
  preview: string;
  hasAttachment: boolean;
  textBody: JMAPBodyPart[];
  htmlBody: JMAPBodyPart[];
  attachments: JMAPBodyPart[];
  bodyValues: Record<string, { value: string; isEncodingProblem: boolean; isTruncated: boolean }>;
}

export interface JMAPThread {
  id: string;
  emailIds: string[];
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

export interface EmailQueryFilter {
  inMailbox?: string;
  inMailboxOtherThan?: string[];
  text?: string;
  subject?: string;
  body?: string;
  from?: string;
  to?: string;
  hasKeyword?: string;
  notKeyword?: string;
  hasAttachment?: boolean;
  after?: string;
  before?: string;
}

export interface ThreadListItemData {
  accountId: string;
  accountAddress: string;
  accountDisplayName: string;
  email: JMAPEmail;
  threadMessageCount: number;
  threadEmailIds: string[];
}

export interface ThreadQueryResult {
  items: ThreadListItemData[];
  total: number | null;
  queryState: string;
  position: number;
}

export interface JMAPChangesResult {
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
}

export type ThemeMode = "system" | "light" | "dark";
export type DensityMode = "comfortable" | "compact";
export type SwipeAction = "archive" | "trash" | "toggleRead" | "toggleStar" | "none";
