ALTER TABLE pdf_extraction_jobs ADD COLUMN next_copy_cleanup_at TIMESTAMP(6) NULL;
ALTER TABLE pdf_extraction_jobs ADD COLUMN copy_cleanup_recheck BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_pdf_extraction_copy_due ON pdf_extraction_jobs (copy_cleanup_pending, next_copy_cleanup_at, id);
