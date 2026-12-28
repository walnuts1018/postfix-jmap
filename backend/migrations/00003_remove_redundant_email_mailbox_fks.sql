-- +goose Up
ALTER TABLE email_mailboxes DROP CONSTRAINT email_mailboxes_email_id_fkey;
ALTER TABLE email_mailboxes DROP CONSTRAINT email_mailboxes_mailbox_id_fkey;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION email_mailboxes_set_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT account_id INTO NEW.account_id FROM emails WHERE id = NEW.email_id;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
DROP TRIGGER IF EXISTS email_mailboxes_set_account ON email_mailboxes;
CREATE TRIGGER email_mailboxes_set_account BEFORE INSERT OR UPDATE OF email_id ON email_mailboxes FOR EACH ROW EXECUTE FUNCTION email_mailboxes_set_account();

-- +goose Down
ALTER TABLE email_mailboxes ADD CONSTRAINT email_mailboxes_email_id_fkey FOREIGN KEY (email_id) REFERENCES emails(id) ON DELETE CASCADE;
ALTER TABLE email_mailboxes ADD CONSTRAINT email_mailboxes_mailbox_id_fkey FOREIGN KEY (mailbox_id) REFERENCES mailboxes(id) ON DELETE CASCADE;
