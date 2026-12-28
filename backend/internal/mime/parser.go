package mime

import (
	"bytes"
	"fmt"
	"io"
	"mime"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/emersion/go-message"
	"github.com/emersion/go-message/charset"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

// Attachment holds a parsed attachment extracted from a MIME message.
type Attachment struct {
	PartID      string
	Filename    string
	ContentType string
	CID         string
	Disposition string
	Data        []byte
}

// ParsedMessage contains normalized headers, body text, structure, and attachments.
type ParsedMessage struct {
	MessageID     *string
	InReplyTo     *string
	References    []string
	From          []domain.EmailAddress
	Sender        []domain.EmailAddress
	ReplyTo       []domain.EmailAddress
	To            []domain.EmailAddress
	Cc            []domain.EmailAddress
	Bcc           []domain.EmailAddress
	Subject       string
	SentAt        *time.Time
	TextBody      string
	HTMLBody      string
	Preview       string
	IsSpam        bool
	HasAttachment bool
	BodyStructure domain.BodyPart
	Attachments   []Attachment
	PartContents  map[string]string
}

// Parse parses a raw RFC 5322 message including Japanese charsets (ISO-2022-JP, Shift_JIS, EUC-JP).
func Parse(raw []byte) (ParsedMessage, error) {
	entity, err := message.Read(bytes.NewReader(raw))
	if err != nil && !message.IsUnknownCharset(err) {
		return ParsedMessage{}, fmt.Errorf("parse mime entity: %w", err)
	}

	h := entity.Header
	msg := ParsedMessage{
		From:         parseAddressList(h.Get("From")),
		Sender:       parseAddressList(h.Get("Sender")),
		ReplyTo:      parseAddressList(h.Get("Reply-To")),
		To:           parseAddressList(h.Get("To")),
		Cc:           parseAddressList(h.Get("Cc")),
		Bcc:          parseAddressList(h.Get("Bcc")),
		Subject:      decodeHeader(h.Get("Subject")),
		References:   parseMessageIDs(h.Get("References")),
		PartContents: make(map[string]string),
	}

	if mid := normalizeMsgID(h.Get("Message-ID")); mid != "" {
		msg.MessageID = &mid
	}
	if irt := normalizeMsgID(h.Get("In-Reply-To")); irt != "" {
		msg.InReplyTo = &irt
	}
	if dateStr := h.Get("Date"); dateStr != "" {
		if t, err := mail.ParseDate(dateStr); err == nil {
			utc := t.UTC()
			msg.SentAt = &utc
		}
	}

	if strings.EqualFold(strings.TrimSpace(h.Get("X-Spam-Flag")), "YES") {
		msg.IsSpam = true
	}

	partSeq := 0
	nextPartID := func() string {
		partSeq++
		return fmt.Sprintf("%d", partSeq)
	}

	msg.BodyStructure = walkEntity(entity, &msg, nextPartID)

	previewSrc := msg.TextBody
	if strings.TrimSpace(previewSrc) == "" {
		previewSrc = stripHTMLTags(msg.HTMLBody)
	}
	msg.Preview = makePreview(previewSrc, 256)
	msg.HasAttachment = len(msg.Attachments) > 0

	return msg, nil
}

func walkEntity(e *message.Entity, out *ParsedMessage, nextPartID func() string) domain.BodyPart {
	mediaType, params, err := e.Header.ContentType()
	if err != nil || mediaType == "" {
		mediaType = "text/plain"
		params = map[string]string{}
	}
	mediaType = strings.ToLower(mediaType)

	part := domain.BodyPart{
		PartID: nextPartID(),
		Type:   mediaType,
	}
	if cs := params["charset"]; cs != "" {
		part.Charset = &cs
	}
	if cid := strings.Trim(e.Header.Get("Content-ID"), "<> "); cid != "" {
		part.CID = &cid
		part.ContentID = cid
	}

	disp, dispParams, _ := e.Header.ContentDisposition()
	if disp != "" {
		d := strings.ToLower(disp)
		part.Disposition = &d
	}
	filename := dispParams["filename"]
	if filename == "" {
		filename = params["name"]
	}
	if filename != "" {
		decoded := decodeHeader(filename)
		part.Name = &decoded
	}

	if mr := e.MultipartReader(); mr != nil {
		var children []domain.BodyPart
		for {
			p, err := mr.NextPart()
			if err != nil {
				break
			}
			children = append(children, walkEntity(p, out, nextPartID))
		}
		part.SubParts = children
		return part
	}

	data, _ := io.ReadAll(e.Body)
	part.Size = int64(len(data))

	isAttachment := part.Disposition != nil && *part.Disposition == "attachment"
	if !isAttachment && mediaType == "text/plain" && part.Name == nil {
		s := string(data)
		out.PartContents[part.PartID] = s
		if out.TextBody == "" {
			out.TextBody = s
		} else {
			out.TextBody += "\n" + s
		}
		return part
	}
	if !isAttachment && mediaType == "text/html" && part.Name == nil {
		s := string(data)
		out.PartContents[part.PartID] = s
		if out.HTMLBody == "" {
			out.HTMLBody = s
		}
		return part
	}

	// Attachment or inline binary part.
	name := ""
	if part.Name != nil {
		name = *part.Name
	}
	disposition := "attachment"
	if part.Disposition != nil {
		disposition = *part.Disposition
	}
	out.Attachments = append(out.Attachments, Attachment{
		PartID:      part.PartID,
		Filename:    name,
		ContentType: mediaType,
		CID:         part.ContentID,
		Disposition: disposition,
		Data:        data,
	})
	return part
}

func decodeHeader(val string) string {
	if val == "" {
		return ""
	}
	dec := &mime.WordDecoder{CharsetReader: charset.Reader}
	decoded, err := dec.DecodeHeader(val)
	if err != nil {
		return val
	}
	return decoded
}

func parseAddressList(val string) []domain.EmailAddress {
	if strings.TrimSpace(val) == "" {
		return []domain.EmailAddress{}
	}
	dec := new(mail.AddressParser)
	dec.WordDecoder = &mime.WordDecoder{CharsetReader: charset.Reader}
	addrs, err := dec.ParseList(val)
	if err != nil {
		return []domain.EmailAddress{}
	}
	out := make([]domain.EmailAddress, 0, len(addrs))
	for _, a := range addrs {
		ea := domain.EmailAddress{
			Email: strings.ToLower(strings.TrimSpace(a.Address)),
		}
		if name := strings.TrimSpace(a.Name); name != "" {
			ea.Name = &name
		}
		out = append(out, ea)
	}
	return out
}

func parseMessageIDs(val string) []string {
	if strings.TrimSpace(val) == "" {
		return []string{}
	}
	fields := strings.Fields(val)
	out := make([]string, 0, len(fields))
	for _, f := range fields {
		if id := normalizeMsgID(f); id != "" {
			out = append(out, id)
		}
	}
	return out
}

func normalizeMsgID(val string) string {
	v := strings.TrimSpace(val)
	v = strings.TrimPrefix(v, "<")
	v = strings.TrimSuffix(v, ">")
	return strings.TrimSpace(v)
}

func makePreview(s string, maxRunes int) string {
	collapsed := strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(collapsed) <= maxRunes {
		return collapsed
	}
	runes := []rune(collapsed)
	return string(runes[:maxRunes])
}

func stripHTMLTags(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	inTag := false
	for _, r := range s {
		switch r {
		case '<':
			inTag = true
			b.WriteByte(' ')
		case '>':
			inTag = false
		default:
			if !inTag {
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}
