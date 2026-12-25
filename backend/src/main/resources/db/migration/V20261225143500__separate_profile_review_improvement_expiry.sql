ALTER TABLE profile_review_uploads ADD COLUMN improvement_expires_at DATETIME(6) NULL;
ALTER TABLE profile_review_uploads ADD COLUMN improvement_use_stopped BOOLEAN NOT NULL DEFAULT TRUE;
