ALTER TABLE pdf_extraction_jobs
    ADD COLUMN next_original_check_at TIMESTAMP(6) NULL DEFAULT CURRENT_TIMESTAMP(6);

CREATE INDEX idx_pdf_review_original_check
    ON pdf_extraction_jobs (purpose, status, uploaded_at, deleted_at, next_original_check_at, id);
