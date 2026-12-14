ALTER TABLE members ADD COLUMN verification_resend_token VARCHAR(64) NULL;
ALTER TABLE members ADD COLUMN verification_resend_requested_at DATETIME(6) NULL;
