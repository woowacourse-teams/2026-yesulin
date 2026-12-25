CREATE TABLE profile_review_uploads (
    upload_key VARCHAR(36) NOT NULL PRIMARY KEY,
    event_id BIGINT NOT NULL,
    member_id BIGINT NOT NULL,
    size_bytes BIGINT NOT NULL,
    expires_at TIMESTAMP(6) NOT NULL,
    cleanup_at TIMESTAMP(6) NULL,
    CONSTRAINT ck_profile_review_size CHECK (size_bytes BETWEEN 1 AND 26214400)
);

CREATE INDEX idx_profile_review_upload_cleanup ON profile_review_uploads (cleanup_at, upload_key);
CREATE INDEX idx_profile_review_upload_event ON profile_review_uploads (event_id);

CREATE TABLE profile_review_registrations (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id BIGINT NOT NULL,
    member_id BIGINT NOT NULL,
    upload_key VARCHAR(36) NOT NULL,
    name VARCHAR(50) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    email VARCHAR(254) NOT NULL,
    notice_version VARCHAR(32) NOT NULL,
    privacy_agreed_at TIMESTAMP(6) NOT NULL,
    ai_review_agreed_at TIMESTAMP(6) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT uk_profile_review_member UNIQUE (event_id, member_id),
    CONSTRAINT uk_profile_review_upload UNIQUE (upload_key),
    CONSTRAINT fk_profile_review_event FOREIGN KEY (event_id) REFERENCES events (id),
    CONSTRAINT fk_profile_review_upload FOREIGN KEY (upload_key) REFERENCES profile_review_uploads (upload_key)
);
