ALTER TABLE pdf_extraction_jobs ADD COLUMN conversion_generation INT NOT NULL DEFAULT 0;
ALTER TABLE pdf_extraction_jobs ADD COLUMN conversion_started_at TIMESTAMP(6) NULL;
ALTER TABLE pdf_extraction_jobs ADD COLUMN conversion_attention BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pdf_extraction_jobs ADD COLUMN next_conversion_check_at TIMESTAMP(6) NULL;
ALTER TABLE pdf_extraction_jobs ADD COLUMN input_recovery_requested BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_pdf_conversion_check ON pdf_extraction_jobs (next_conversion_check_at, id);

UPDATE pdf_extraction_jobs
SET next_conversion_check_at = TIMESTAMPADD(MINUTE, 15, CURRENT_TIMESTAMP(6))
WHERE file_type <> 'PDF' AND status = 'QUEUED' AND uploaded_at IS NOT NULL
  AND deleted_at IS NULL AND review_id IS NOT NULL AND purpose = 'PDF_REVIEW' AND owner_type = 'PRODUCER';
