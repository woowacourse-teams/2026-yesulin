ALTER TABLE event_registrations ADD COLUMN idempotency_key VARCHAR(36) NULL;
ALTER TABLE event_registrations
    ADD CONSTRAINT uk_event_registrations_idempotency UNIQUE (event_id, idempotency_key);
