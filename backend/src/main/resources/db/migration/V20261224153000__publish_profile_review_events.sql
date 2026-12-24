ALTER TABLE events ADD CONSTRAINT ck_events_profile_review_registration
    CHECK (registration_type IS NULL OR
           (registration_type = 'PROFILE_REVIEW' AND registration_enabled = FALSE));

ALTER TABLE events DROP CONSTRAINT ck_events_profile_review_draft;
