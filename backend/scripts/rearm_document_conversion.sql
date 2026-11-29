UPDATE document_conversion_outbox o
JOIN pdf_extraction_jobs j ON j.id = o.job_id
SET o.sent_at = NULL, o.next_attempt_at = CURRENT_TIMESTAMP(6), o.claim_token = NULL
WHERE o.job_id = @verified_job_id AND o.sent_at = @observed_sent_at
  AND j.deleted_at IS NULL AND j.uploaded_at IS NOT NULL AND j.status = 'QUEUED'
  AND j.purpose = 'PDF_REVIEW' AND j.owner_type = 'PRODUCER' AND j.review_id IS NOT NULL
  AND j.file_type IN ('HWP', 'HWPX', 'DOCX', 'PPTX')
  AND j.preview_sha256 <=> @observed_preview_sha256
  AND (@observed_preview_sha256 IS NULL OR @verified_input_missing = 1);
