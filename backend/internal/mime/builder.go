package mime

import (
	"bytes"
	"fmt"
	"io"
	stdmime "mime"
	"net/mail"
	"strings"
	"time"

	"github.com/emersion/go-message"
	"github.com/google/uuid"

	"github.com/walnuts1018/postfix-jmap/internal/domain"
)

// BuildAttachment defines an attachment to include in a generated RFC 5322 message.
type BuildAttachment struct {
	Filename    string
	ContentType string
	CID         string
	Data        []byte
}

// BuildInput holds fields used to construct an RFC 5322 message from JMAP Email/set.
type BuildInput struct {
	MessageID   string
	InReplyTo   string
	References  []string
	From        []domain.EmailAddress
	To          []domain.EmailAddress
	Cc          []domain.EmailAddress
	Bcc         []domain.EmailAddress
	ReplyTo     []domain.EmailAddress
	Subject     string
	TextBody    string
	HTMLBody    string
	Attachments []BuildAttachment
	Date        time.Time
	Domain      string
}

// Build serializes BuildInput into an RFC 5322 byte slice.
func Build(in BuildInput) ([]byte, string, error) {
	if in.Date.IsZero() {
		in.Date = time.Now().UTC()
	}
	dom := in.Domain
	if dom == "" {
		dom = "walnuts.dev"
	}
	msgID := in.MessageID
	if msgID == "" {
		msgID = fmt.Sprintf("%s@%s", uuid.NewString(), dom)
	}

	var h message.Header
	h.Set("Message-ID", "<"+normalizeMsgID(msgID)+">")
	h.Set("Date", in.Date.Format(time.RFC1123Z))
	if in.Subject != "" {
		h.Set("Subject", stdmime.QEncoding.Encode("utf-8", in.Subject))
	}
	if len(in.From) > 0 {
		h.Set("From", formatAddresses(in.From))
	}
	if len(in.To) > 0 {
		h.Set("To", formatAddresses(in.To))
	}
	if len(in.Cc) > 0 {
		h.Set("Cc", formatAddresses(in.Cc))
	}
	if len(in.ReplyTo) > 0 {
		h.Set("Reply-To", formatAddresses(in.ReplyTo))
	}
	if in.InReplyTo != "" {
		h.Set("In-Reply-To", "<"+normalizeMsgID(in.InReplyTo)+">")
	}
	if len(in.References) > 0 {
		refs := make([]string, 0, len(in.References))
		for _, r := range in.References {
			if n := normalizeMsgID(r); n != "" {
				refs = append(refs, "<"+n+">")
			}
		}
		if len(refs) > 0 {
			h.Set("References", strings.Join(refs, " "))
		}
	}

	var buf bytes.Buffer
	hasText := in.TextBody != ""
	hasHTML := in.HTMLBody != ""
	hasAtt := len(in.Attachments) > 0

	if !hasAtt && !hasHTML {
		h.SetContentType("text/plain", map[string]string{"charset": "utf-8"})
		w, err := message.CreateWriter(&buf, h)
		if err != nil {
			return nil, "", err
		}
		if _, err := io.WriteString(w, in.TextBody); err != nil {
			return nil, "", err
		}
		if err := w.Close(); err != nil {
			return nil, "", err
		}
		return buf.Bytes(), msgID, nil
	}

	if hasAtt {
		h.SetContentType("multipart/mixed", nil)
	} else {
		h.SetContentType("multipart/alternative", nil)
	}

	mw, err := message.CreateWriter(&buf, h)
	if err != nil {
		return nil, "", err
	}

	writeBodyParts := func(target *message.Writer) error {
		if hasText {
			var th message.Header
			th.SetContentType("text/plain", map[string]string{"charset": "utf-8"})
			tw, err := target.CreatePart(th)
			if err != nil {
				return err
			}
			if _, err := io.WriteString(tw, in.TextBody); err != nil {
				return err
			}
			if err := tw.Close(); err != nil {
				return err
			}
		}
		if hasHTML {
			var hh message.Header
			hh.SetContentType("text/html", map[string]string{"charset": "utf-8"})
			hw, err := target.CreatePart(hh)
			if err != nil {
				return err
			}
			if _, err := io.WriteString(hw, in.HTMLBody); err != nil {
				return err
			}
			if err := hw.Close(); err != nil {
				return err
			}
		}
		return nil
	}

	if hasAtt && hasText && hasHTML {
		var altH message.Header
		altH.SetContentType("multipart/alternative", nil)
		altW, err := mw.CreatePart(altH)
		if err != nil {
			return nil, "", err
		}
		if err := writeBodyParts(altW); err != nil {
			return nil, "", err
		}
		if err := altW.Close(); err != nil {
			return nil, "", err
		}
	} else {
		if err := writeBodyParts(mw); err != nil {
			return nil, "", err
		}
	}

	for _, att := range in.Attachments {
		var ah message.Header
		ct := att.ContentType
		if ct == "" {
			ct = "application/octet-stream"
		}
		params := map[string]string{}
		if att.Filename != "" {
			params["name"] = att.Filename
		}
		ah.SetContentType(ct, params)
		if att.CID != "" {
			ah.Set("Content-ID", "<"+normalizeMsgID(att.CID)+">")
			ah.SetContentDisposition("inline", map[string]string{"filename": att.Filename})
		} else {
			ah.SetContentDisposition("attachment", map[string]string{"filename": att.Filename})
		}
		ah.Set("Content-Transfer-Encoding", "base64")
		aw, err := mw.CreatePart(ah)
		if err != nil {
			return nil, "", err
		}
		if _, err := aw.Write(att.Data); err != nil {
			return nil, "", err
		}
		if err := aw.Close(); err != nil {
			return nil, "", err
		}
	}

	if err := mw.Close(); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), msgID, nil
}

func formatAddresses(addrs []domain.EmailAddress) string {
	formatted := make([]string, 0, len(addrs))
	for _, a := range addrs {
		ma := mail.Address{Address: a.Email}
		if a.Name != nil {
			ma.Name = *a.Name
		}
		formatted = append(formatted, ma.String())
	}
	return strings.Join(formatted, ", ")
}
