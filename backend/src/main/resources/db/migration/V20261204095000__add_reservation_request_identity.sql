ALTER TABLE reservations ADD COLUMN request_key VARCHAR(36) NULL;
ALTER TABLE reservations ADD COLUMN requested_ticket_count INT NULL;
ALTER TABLE reservations ADD CONSTRAINT uk_reservations_session_request UNIQUE (session_id, request_key);
