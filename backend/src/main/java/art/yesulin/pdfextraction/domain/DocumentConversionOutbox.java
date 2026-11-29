package art.yesulin.pdfextraction.domain;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.Transactional;

public interface DocumentConversionOutbox extends Repository<DocumentConversionDispatch, String> {

    @Modifying(flushAutomatically = true)
    @Transactional
    @Query(nativeQuery = true, value = """
            INSERT INTO document_conversion_outbox (job_id, created_at, next_attempt_at)
            SELECT j.id, :now, :now FROM pdf_extraction_jobs j
            WHERE j.id = :jobId AND j.uploaded_at IS NOT NULL AND j.deleted_at IS NULL
              AND j.review_id IS NOT NULL AND j.purpose = 'PDF_REVIEW' AND j.owner_type = 'PRODUCER'
              AND j.file_type <> 'PDF' AND j.status = 'QUEUED'
            ON DUPLICATE KEY UPDATE job_id = :jobId
            """)
    int enqueue(String jobId, Instant now);

    @Query(nativeQuery = true, value = """
            SELECT job_id FROM document_conversion_outbox WHERE next_attempt_at <= :now
            ORDER BY next_attempt_at, job_id LIMIT 32
            """)
    List<String> due(Instant now);

    @Modifying
    @Transactional
    @Query(nativeQuery = true, value = """
            UPDATE document_conversion_outbox SET claim_token = :token, next_attempt_at = :until
            WHERE job_id = :jobId AND next_attempt_at <= :now
            """)
    int claim(String jobId, String token, Instant now, Instant until);

    @Modifying
    @Transactional
    @Query(nativeQuery = true, value = """
            UPDATE document_conversion_outbox SET sent_at = :now, next_attempt_at = NULL, claim_token = NULL
            WHERE job_id = :jobId AND claim_token = :token
            """)
    int acknowledge(String jobId, String token, Instant now);

    @Query(nativeQuery = true, value = """
            SELECT j.conversion_generation FROM document_conversion_outbox o
            JOIN pdf_extraction_jobs j ON j.id = o.job_id
            WHERE o.job_id = :jobId AND o.claim_token = :token
            """)
    Optional<Integer> claimedGeneration(String jobId, String token);

    @Modifying(flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            UPDATE document_conversion_outbox SET claim_token = NULL, sent_at = NULL, next_attempt_at = :now
            WHERE job_id = :jobId
            """)
    int rearm(String jobId, Instant now);

    interface BackfillCandidate {

        String getJobId();

        String getExistingId();
    }

    @Query(nativeQuery = true, value = """
            SELECT j.id AS jobId, o.job_id AS existingId
            FROM pdf_extraction_jobs j LEFT JOIN document_conversion_outbox o ON j.id = o.job_id
            WHERE j.file_type = :type AND j.status = 'QUEUED' AND j.purpose = 'PDF_REVIEW'
              AND j.owner_type = 'PRODUCER' AND j.deleted_at IS NULL AND j.id > :afterId
              AND j.uploaded_at IS NOT NULL AND j.review_id IS NOT NULL
            ORDER BY j.id LIMIT 32
            """)
    List<BackfillCandidate> backfillPage(String type, String afterId);
}
