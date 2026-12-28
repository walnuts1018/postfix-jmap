-- +goose Up
ALTER TABLE emails ADD CONSTRAINT emails_id_account_unique UNIQUE (id, account_id);
ALTER TABLE mailboxes ADD CONSTRAINT mailboxes_id_account_unique UNIQUE (id, account_id);
ALTER TABLE email_mailboxes ADD COLUMN account_id UUID;
UPDATE email_mailboxes em SET account_id = e.account_id FROM emails e WHERE e.id = em.email_id;
ALTER TABLE email_mailboxes ALTER COLUMN account_id SET NOT NULL;
ALTER TABLE email_mailboxes ADD CONSTRAINT email_mailboxes_email_account_fk FOREIGN KEY (email_id, account_id) REFERENCES emails(id, account_id) ON DELETE CASCADE;
ALTER TABLE email_mailboxes ADD CONSTRAINT email_mailboxes_mailbox_account_fk FOREIGN KEY (mailbox_id, account_id) REFERENCES mailboxes(id, account_id) ON DELETE CASCADE;

-- +goose StatementBegin
CREATE FUNCTION email_mailboxes_set_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT account_id INTO NEW.account_id FROM emails WHERE id = NEW.email_id;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER email_mailboxes_set_account BEFORE INSERT OR UPDATE OF email_id ON email_mailboxes FOR EACH ROW EXECUTE FUNCTION email_mailboxes_set_account();

-- +goose Down
DROP TRIGGER email_mailboxes_set_account ON email_mailboxes;
DROP FUNCTION email_mailboxes_set_account();
ALTER TABLE email_mailboxes DROP CONSTRAINT email_mailboxes_mailbox_account_fk;
ALTER TABLE email_mailboxes DROP CONSTRAINT email_mailboxes_email_account_fk;
ALTER TABLE email_mailboxes DROP COLUMN account_id;
ALTER TABLE mailboxes DROP CONSTRAINT mailboxes_id_account_unique;
ALTER TABLE emails DROP CONSTRAINT emails_id_account_unique;
