UPDATE events SET registration_type = NULL WHERE registration_type IN ('GENERAL', 'EXTERNAL');

UPDATE events SET status = 'HIDDEN'
WHERE registration_type = 'PROFILE_REVIEW' AND status = 'PUBLISHED';

UPDATE events SET registration_enabled = FALSE WHERE registration_type = 'PROFILE_REVIEW';

ALTER TABLE events ADD CONSTRAINT ck_events_profile_review_draft
    CHECK (registration_type IS NULL OR
           (registration_type = 'PROFILE_REVIEW' AND registration_enabled = FALSE AND status <> 'PUBLISHED'));
