package domain

import (
	"slices"
	"strings"
	"time"
)

// PrincipalKind distinguishes human users from system machine users.
type PrincipalKind string

const (
	PrincipalHuman  PrincipalKind = "human"
	PrincipalSystem PrincipalKind = "system"
)

const (
	RoleMailUser         = "mail_user"
	RoleMailSystemSender = "mail_system_sender"
	RoleMailAdmin        = "mail_admin"
)

// Principal is the unified identity normalized from any ZITADEL credential.
type Principal struct {
	Sub         string
	Kind        PrincipalKind
	Roles       map[string]struct{}
	AllowedFrom map[string]struct{}
}

// HasRole reports whether the principal has the given ZITADEL project role.
func (p Principal) HasRole(role string) bool {
	_, ok := p.Roles[role]
	return ok
}

// CanSendFrom reports whether a system principal is explicitly allowed to send from addr.
func (p Principal) CanSendFrom(addr string) bool {
	_, ok := p.AllowedFrom[strings.ToLower(strings.TrimSpace(addr))]
	return ok
}

// GrantRole defines the per-account authorization level in account_grants.
type GrantRole string

const (
	GrantOwner      GrantRole = "owner"
	GrantDelegate   GrantRole = "delegate"
	GrantReadOnly   GrantRole = "read_only"
	GrantSenderOnly GrantRole = "sender_only"
)

// CanRead reports whether the grant permits reading mailboxes, emails, and blobs.
func (g GrantRole) CanRead() bool {
	switch g {
	case GrantOwner, GrantDelegate, GrantReadOnly:
		return true
	case GrantSenderOnly:
		return false
	default:
		return false
	}
}

// CanWrite reports whether the grant permits modifying mailboxes, emails, and sending mail.
func (g GrantRole) CanWrite() bool {
	switch g {
	case GrantOwner, GrantDelegate:
		return true
	case GrantReadOnly, GrantSenderOnly:
		return false
	default:
		return false
	}
}

// CanManage reports whether the grant permits managing account settings and sharing grants.
func (g GrantRole) CanManage() bool {
	return g == GrantOwner
}

// Account represents an independent @walnuts.dev mailbox (one JMAP account).
type Account struct {
	ID          string     `json:"id"`
	Address     string     `json:"address"`
	DisplayName string     `json:"displayName"`
	StateSeq    int64      `json:"stateSeq"`
	QuotaBytes  int64      `json:"quotaBytes"`
	UsedBytes   int64      `json:"usedBytes"`
	Role        GrantRole  `json:"role"`
	CreatedAt   time.Time  `json:"createdAt"`
	DeletedAt   *time.Time `json:"deletedAt,omitempty"`
}

// AccountGrant maps a ZITADEL sub to an account with a specific role.
type AccountGrant struct {
	AccountID  string    `json:"accountId"`
	ZitadelSub string    `json:"zitadelSub"`
	Role       GrantRole `json:"role"`
	CreatedAt  time.Time `json:"createdAt"`
}

// Mailbox represents a JMAP Mailbox folder.
type Mailbox struct {
	ID            string  `json:"id"`
	AccountID     string  `json:"-"`
	ParentID      *string `json:"parentId"`
	Name          string  `json:"name"`
	Role          *string `json:"role"`
	SortOrder     int     `json:"sortOrder"`
	TotalEmails   int     `json:"totalEmails"`
	UnreadEmails  int     `json:"unreadEmails"`
	TotalThreads  int     `json:"totalThreads"`
	UnreadThreads int     `json:"unreadThreads"`
	CreatedModseq int64   `json:"-"`
	UpdatedModseq int64   `json:"-"`
	DeletedModseq *int64  `json:"-"`
}

// Thread represents a JMAP Thread.
type Thread struct {
	ID            string   `json:"id"`
	AccountID     string   `json:"-"`
	EmailIDs      []string `json:"emailIds"`
	CreatedModseq int64    `json:"-"`
	UpdatedModseq int64    `json:"-"`
	DeletedModseq *int64   `json:"-"`
}

// EmailAddress represents a JMAP EmailAddress object.
type EmailAddress struct {
	Name  *string `json:"name,omitempty"`
	Email string  `json:"email"`
}

// BodyPart represents a JMAP EmailBodyPart stored in emails.body_structure.
type BodyPart struct {
	PartID      string     `json:"partId,omitempty"`
	BlobID      string     `json:"blobId,omitempty"`
	Size        int64      `json:"size"`
	Name        *string    `json:"name,omitempty"`
	Type        string     `json:"type"`
	Charset     *string    `json:"charset,omitempty"`
	Disposition *string    `json:"disposition,omitempty"`
	CID         *string    `json:"cid,omitempty"`
	SubParts    []BodyPart `json:"subParts,omitempty"`
	// Internal metadata for extracting decoded body content from raw MIME or blob storage.
	ContentID string `json:"-"`
}

// Email represents a JMAP Email row.
type Email struct {
	ID            string         `json:"id"`
	AccountID     string         `json:"-"`
	ThreadID      string         `json:"threadId"`
	RawBlobID     string         `json:"blobId"`
	MailboxIDs    []string       `json:"-"`
	Keywords      []string       `json:"-"`
	MessageID     *string        `json:"-"`
	InReplyTo     *string        `json:"-"`
	ReferencesIDs []string       `json:"-"`
	From          []EmailAddress `json:"from"`
	Sender        []EmailAddress `json:"sender"`
	ReplyTo       []EmailAddress `json:"replyTo"`
	To            []EmailAddress `json:"to"`
	Cc            []EmailAddress `json:"cc"`
	Bcc           []EmailAddress `json:"bcc"`
	Subject       string         `json:"subject"`
	Preview       string         `json:"preview"`
	TextBody      string         `json:"-"`
	BodyStructure BodyPart       `json:"bodyStructure"`
	HasAttachment bool           `json:"hasAttachment"`
	Size          int64          `json:"size"`
	SentAt        *time.Time     `json:"sentAt"`
	ReceivedAt    time.Time      `json:"receivedAt"`
	CreatedModseq int64          `json:"-"`
	UpdatedModseq int64          `json:"-"`
	DeletedModseq *int64         `json:"-"`
}

// KeywordsMap returns JMAP's map[string]bool representation for keywords.
func (e Email) KeywordsMap() map[string]bool {
	out := make(map[string]bool, len(e.Keywords))
	for _, kw := range e.Keywords {
		out[kw] = true
	}
	return out
}

// MailboxIDsMap returns JMAP's map[string]bool representation for mailboxIds.
func (e Email) MailboxIDsMap() map[string]bool {
	out := make(map[string]bool, len(e.MailboxIDs))
	for _, id := range e.MailboxIDs {
		out[id] = true
	}
	return out
}

// HasKeyword reports whether the email has the specified keyword.
func (e Email) HasKeyword(kw string) bool {
	return slices.Contains(e.Keywords, kw)
}

// SubmissionStatus defines the lifecycle of an outbound email submission.
type SubmissionStatus string

const (
	SubmissionPending  SubmissionStatus = "pending"
	SubmissionSending  SubmissionStatus = "sending"
	SubmissionSent     SubmissionStatus = "sent"
	SubmissionFailed   SubmissionStatus = "failed"
	SubmissionLeaseTTL                  = 5 * time.Minute
)

// EmailSubmission represents an outbound email delivery job.
type EmailSubmission struct {
	ID            string           `json:"id"`
	AccountID     *string          `json:"-"`
	EmailID       *string          `json:"emailId,omitempty"`
	RawBlobSHA256 string           `json:"-"`
	SubmittedBy   string           `json:"-"`
	EnvelopeFrom  string           `json:"-"`
	EnvelopeTo    []string         `json:"-"`
	Status        SubmissionStatus `json:"undoStatus"`
	AttemptCount  int              `json:"-"`
	LastError     *string          `json:"-"`
	CreatedModseq *int64           `json:"-"`
	UpdatedModseq *int64           `json:"-"`
	CreatedAt     time.Time        `json:"sendAt"`
	UpdatedAt     time.Time        `json:"-"`
}

// OutboxTopic constants for RabbitMQ routing.
const (
	TopicOutboundDelivery = "outbound.delivery"
	TopicStateChange      = "events.state_change"
	TopicPushNotify       = "mail.push"
)

// PushSubscription represents a Web Push subscription stored per user device.
type PushSubscription struct {
	ID         string    `json:"id"`
	ZitadelSub string    `json:"zitadelSub"`
	Endpoint   string    `json:"endpoint"`
	P256DH     string    `json:"p256dh"`
	Auth       string    `json:"auth"`
	UserAgent  string    `json:"userAgent"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// PushNotifyEvent is queued in RabbitMQ mail.push when an email arrives in Inbox.
type PushNotifyEvent struct {
	AccountID string `json:"accountId"`
	MailboxID string `json:"mailboxId"`
	EmailID   string `json:"emailId"`
	Sender    string `json:"sender"`
	Subject   string `json:"subject"`
}

// StateChangeEvent is fanned out to all API pods via RabbitMQ mail.events.
type StateChangeEvent struct {
	AccountID string   `json:"accountId"`
	State     string   `json:"state"`
	Types     []string `json:"types"`
}

// OutboundDeliveryEvent is queued in RabbitMQ mail.outbound.delivery.
type OutboundDeliveryEvent struct {
	SubmissionID string `json:"submissionId"`
}

// StandardMailboxSpec defines the default 5 folders created for each new account.
type StandardMailboxSpec struct {
	Name      string
	Role      string
	SortOrder int
}

// StandardMailboxes lists the 5 default mailboxes provisioned on account creation.
var StandardMailboxes = []StandardMailboxSpec{
	{Name: "Inbox", Role: "inbox", SortOrder: 10},
	{Name: "Drafts", Role: "drafts", SortOrder: 20},
	{Name: "Sent", Role: "sent", SortOrder: 30},
	{Name: "Junk", Role: "junk", SortOrder: 40},
	{Name: "Trash", Role: "trash", SortOrder: 50},
}
