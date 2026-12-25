ALTER TABLE profile_review_registrations
    ADD COLUMN overseas_transfer_agreed_at TIMESTAMP(6) NULL;
ALTER TABLE profile_review_registrations
    ADD COLUMN improvement_agreed_at TIMESTAMP(6) NULL;
ALTER TABLE profile_review_registrations
    ADD COLUMN retention_expires_at DATETIME(6) NULL;
ALTER TABLE profile_review_registrations
    ADD COLUMN improvement_expires_at DATETIME(6) NULL;

ALTER TABLE profile_review_registrations ADD COLUMN transfer_countries VARCHAR(512) NULL;
ALTER TABLE profile_review_registrations ADD COLUMN transfer_retention VARCHAR(512) NULL;

CREATE INDEX idx_profile_review_retention ON profile_review_registrations (retention_expires_at, id);

ALTER TABLE profile_review_uploads MODIFY COLUMN member_id BIGINT NULL;
ALTER TABLE profile_review_uploads MODIFY COLUMN cleanup_at DATETIME(6) NULL;
ALTER TABLE profile_review_uploads ADD COLUMN improvement_registration_id BIGINT NULL;
ALTER TABLE profile_review_uploads ADD COLUMN improvement_notice_version VARCHAR(32) NULL;
ALTER TABLE profile_review_uploads ADD COLUMN improvement_agreed_at TIMESTAMP(6) NULL;

CREATE UNIQUE INDEX uk_profile_review_improvement_registration ON profile_review_uploads (improvement_registration_id);
