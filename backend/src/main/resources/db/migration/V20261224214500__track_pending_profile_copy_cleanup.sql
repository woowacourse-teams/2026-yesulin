ALTER TABLE pdf_extraction_jobs ADD COLUMN copy_cleanup_pending BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX idx_pdf_extraction_copy_cleanup ON pdf_extraction_jobs (copy_cleanup_pending, deleted_at, id);
