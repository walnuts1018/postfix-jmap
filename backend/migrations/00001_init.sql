-- +goose Up
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. 独立メールボックス（JMAP Account = 1つの @walnuts.dev アドレス）
CREATE TABLE accounts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    address      CITEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    state_seq    BIGINT NOT NULL DEFAULT 1,
    quota_bytes  BIGINT NOT NULL DEFAULT 1073741824,
    used_bytes   BIGINT NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at   TIMESTAMPTZ
);
CREATE INDEX idx_accounts_active_address ON accounts (address) WHERE deleted_at IS NULL;

-- 2. Principal (ZITADEL sub) <-> Account 多対多権限（RFC 9670 準拠）
CREATE TABLE account_grants (
    account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    zitadel_sub TEXT NOT NULL,
    role        TEXT NOT NULL CHECK (role IN ('owner', 'delegate', 'read_only', 'sender_only')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, zitadel_sub)
);
CREATE INDEX idx_account_grants_sub ON account_grants (zitadel_sub);

-- 3. Content-Addressable Blob メタデータ（実体は SeaweedFS: blobs/<xx>/<hex_sha256>）
CREATE TABLE blobs (
    sha256       TEXT PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    content_type TEXT NOT NULL,
    size_bytes   BIGINT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. アカウント単位の Blob 参照（ダウンロード認可 + 孤立 Blob GC 用）
CREATE TABLE account_blobs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_account_blobs_account ON account_blobs (account_id);
CREATE INDEX idx_account_blobs_sha256  ON account_blobs (blob_sha256);

-- 5. フォルダ（JMAP Mailbox）
CREATE TABLE mailboxes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    parent_id      UUID REFERENCES mailboxes(id),
    name           TEXT NOT NULL,
    role           TEXT CHECK (role IN ('inbox', 'drafts', 'sent', 'junk', 'trash', 'archive')),
    sort_order     INT NOT NULL DEFAULT 0,
    created_modseq BIGINT NOT NULL,
    updated_modseq BIGINT NOT NULL,
    deleted_modseq BIGINT
);
CREATE UNIQUE INDEX idx_mailboxes_unique_role
    ON mailboxes (account_id, role) WHERE role IS NOT NULL AND deleted_modseq IS NULL;
CREATE INDEX idx_mailboxes_account_modseq ON mailboxes (account_id, updated_modseq);

-- 6. スレッド（JMAP Thread）
CREATE TABLE threads (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_modseq BIGINT NOT NULL,
    updated_modseq BIGINT NOT NULL,
    deleted_modseq BIGINT
);
CREATE INDEX idx_threads_account_modseq ON threads (account_id, updated_modseq);

-- 7. メールメタデータ（JMAP Email）
CREATE TABLE emails (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    thread_id       UUID NOT NULL REFERENCES threads(id),
    raw_blob_id     UUID NOT NULL REFERENCES account_blobs(id),
    message_id      TEXT,
    in_reply_to     TEXT,
    references_ids  TEXT[] NOT NULL DEFAULT '{}',
    from_addr       JSONB NOT NULL DEFAULT '[]',
    sender_addr     JSONB NOT NULL DEFAULT '[]',
    reply_to_addr   JSONB NOT NULL DEFAULT '[]',
    to_addr         JSONB NOT NULL DEFAULT '[]',
    cc_addr         JSONB NOT NULL DEFAULT '[]',
    bcc_addr        JSONB NOT NULL DEFAULT '[]',
    subject         TEXT NOT NULL DEFAULT '',
    preview         TEXT NOT NULL DEFAULT '',
    text_body       TEXT NOT NULL DEFAULT '',
    body_structure  JSONB NOT NULL,
    keywords        TEXT[] NOT NULL DEFAULT '{}',
    has_attachment  BOOLEAN NOT NULL DEFAULT FALSE,
    size_bytes      BIGINT NOT NULL,
    sent_at         TIMESTAMPTZ,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_modseq  BIGINT NOT NULL,
    updated_modseq  BIGINT NOT NULL,
    deleted_modseq  BIGINT
);
CREATE INDEX idx_emails_account_received ON emails (account_id, received_at DESC) WHERE deleted_modseq IS NULL;
CREATE INDEX idx_emails_account_modseq   ON emails (account_id, updated_modseq);
CREATE INDEX idx_emails_thread           ON emails (thread_id) WHERE deleted_modseq IS NULL;
CREATE INDEX idx_emails_message_id       ON emails (account_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX idx_emails_search_trgm      ON emails USING GIN ((subject || ' ' || text_body) gin_trgm_ops);

-- 8. Email <-> Mailbox 多対多
CREATE TABLE email_mailboxes (
    email_id   UUID NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
    mailbox_id UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
    PRIMARY KEY (email_id, mailbox_id)
);
CREATE INDEX idx_email_mailboxes_mailbox ON email_mailboxes (mailbox_id);

-- 9. 送信ジョブ（JMAP EmailSubmission + システム送信共通）
CREATE TABLE email_submissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id      UUID REFERENCES accounts(id) ON DELETE SET NULL,
    email_id        UUID REFERENCES emails(id) ON DELETE SET NULL,
    raw_blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256),
    submitted_by    TEXT NOT NULL,
    envelope_from   TEXT NOT NULL,
    envelope_to     TEXT[] NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
    attempt_count   INT NOT NULL DEFAULT 0,
    last_error      TEXT,
    created_modseq  BIGINT,
    updated_modseq  BIGINT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_submissions_account_modseq ON email_submissions (account_id, updated_modseq) WHERE account_id IS NOT NULL;

-- 10. Transactional Outbox（RabbitMQ への確実なイベント発行）
CREATE TABLE outbox_events (
    id           BIGSERIAL PRIMARY KEY,
    topic        TEXT NOT NULL,
    payload      JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ
);
CREATE INDEX idx_outbox_unpublished ON outbox_events (id) WHERE published_at IS NULL;

-- +goose Down
DROP TABLE IF EXISTS outbox_events;
DROP TABLE IF EXISTS email_submissions;
DROP TABLE IF EXISTS email_mailboxes;
DROP TABLE IF EXISTS emails;
DROP TABLE IF EXISTS threads;
DROP TABLE IF EXISTS mailboxes;
DROP TABLE IF EXISTS account_blobs;
DROP TABLE IF EXISTS blobs;
DROP TABLE IF EXISTS account_grants;
DROP TABLE IF EXISTS accounts;
