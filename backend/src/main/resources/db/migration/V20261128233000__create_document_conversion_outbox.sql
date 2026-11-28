CREATE TABLE document_conversion_outbox (
    job_id VARCHAR(36) NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    next_attempt_at TIMESTAMP(6) NULL,
    claim_token VARCHAR(36) NULL,
    sent_at TIMESTAMP(6) NULL,
    CONSTRAINT fk_document_conversion_job FOREIGN KEY (job_id) REFERENCES pdf_extraction_jobs (id) ON DELETE CASCADE
);

CREATE INDEX idx_document_conversion_due ON document_conversion_outbox (next_attempt_at, job_id);
CREATE INDEX idx_document_conversion_unsent ON document_conversion_outbox (sent_at, created_at);
CREATE INDEX idx_pdf_conversion_backfill
    ON pdf_extraction_jobs (file_type, status, purpose, owner_type, deleted_at, id);
