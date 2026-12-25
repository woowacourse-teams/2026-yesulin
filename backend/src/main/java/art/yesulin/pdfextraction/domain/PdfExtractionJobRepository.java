package art.yesulin.pdfextraction.domain;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

public interface PdfExtractionJobRepository extends JpaRepository<PdfExtractionJob, String> {

    @Query("""
            select job from PdfExtractionJob job
            where job.purpose = art.yesulin.pdfextraction.domain.PdfExtractionPurpose.PDF_REVIEW
              and job.status = art.yesulin.pdfextraction.domain.PdfExtractionStatus.UPLOADING
              and job.ownerType = art.yesulin.pdfextraction.domain.PdfExtractionOwnerType.PRODUCER
              and job.uploadedAt is null and job.deletedAt is null and job.reviewId is not null
              and job.nextOriginalCheckAt <= :now
            order by job.nextOriginalCheckAt, job.id
            """)
    List<PdfExtractionJob> findDueReviewOriginals(Instant now, Pageable pageable);

    @Transactional
    @Modifying
    @Query("""
            update PdfExtractionJob job set job.nextOriginalCheckAt = :next
            where job.id = :id and job.nextOriginalCheckAt = :observed
              and job.uploadedAt is null and job.deletedAt is null
            """)
    int deferOriginalCheck(String id, Instant observed, Instant next);

    interface ConversionCheck {
        String getId();
        Instant getDueAt();
    }

    @Query("""
            select j.id as id, j.nextConversionCheckAt as dueAt from PdfExtractionJob j
            where j.nextConversionCheckAt <= :now order by j.nextConversionCheckAt, j.id limit 32
            """)
    List<ConversionCheck> dueConversions(Instant now);

    @Modifying
    @Transactional
    @Query("""
            update PdfExtractionJob j set j.nextConversionCheckAt = :next
            where j.id = :id and j.nextConversionCheckAt = :observed
            """)
    int deferConversion(String id, Instant observed, Instant next);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<PdfExtractionJob> findByReviewIdAndSourceSha256(String reviewId, String sourceSha256);

    List<PdfExtractionJob> findByOwnerIdAndReviewIdAndIdIn(long ownerId, String reviewId, List<String> jobIds);

    boolean existsByReviewIdAndSourceSha256(String reviewId, String sourceSha256);

    Optional<PdfExtractionJob> findByIdAndOwnerIdAndPurpose(String id, long ownerId, PdfExtractionPurpose purpose);

    List<PdfExtractionJob> findTop800ByOwnerIdAndPurposeOrderByCreatedAtDesc(
            long ownerId, PdfExtractionPurpose purpose
    );

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select job from PdfExtractionJob job
            where job.id = :id and job.ownerId = :ownerId and job.purpose = :purpose
            """)
    Optional<PdfExtractionJob> findOwnedForUpdate(String id, long ownerId, PdfExtractionPurpose purpose);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select job from PdfExtractionJob job
            where job.ownerId = :ownerId
              and job.purpose = art.yesulin.pdfextraction.domain.PdfExtractionPurpose.ACTOR_PROFILE
              and job.status = art.yesulin.pdfextraction.domain.PdfExtractionStatus.UPLOADING
              and job.uploadedAt is null and job.deletedAt is null
            """)
    List<PdfExtractionJob> findUnconfirmedActorImportsForUpdate(long ownerId);

    /** 배우 가져오기의 진행 중 작업과 하루 1회 집계에 쓴다. 지운 작업도 하루 1회에는 그대로 센다. */
    @Query("""
            select job from PdfExtractionJob job
            where job.ownerId = :ownerId and job.purpose = :purpose
              and coalesce(job.finishedAt, job.createdAt) >= :fromTime
            """)
    List<PdfExtractionJob> findWithinRetention(long ownerId, PdfExtractionPurpose purpose, Instant fromTime);

    @Query("""
            select job from PdfExtractionJob job
            where job.copyCleanupPending = true and job.deletedAt is not null
              and job.purpose = art.yesulin.pdfextraction.domain.PdfExtractionPurpose.ACTOR_PROFILE
              and (job.nextCopyCleanupAt is null or job.nextCopyCleanupAt <= :now)
            order by job.nextCopyCleanupAt, job.id
            """)
    List<PdfExtractionJob> findPendingCopyCleanups(Instant now, Pageable pageable);

    @Transactional
    @Modifying
    @Query("""
            update PdfExtractionJob job
            set job.nextCopyCleanupAt = :next, job.copyCleanupRecheck = :recheck, job.copyCleanupPending = :pending
            where job.id = :jobId and job.copyCleanupPending = true and job.deletedAt is not null
              and job.purpose = art.yesulin.pdfextraction.domain.PdfExtractionPurpose.ACTOR_PROFILE
              and (job.nextCopyCleanupAt = :observed or (job.nextCopyCleanupAt is null and :observed is null))
            """)
    void updateCopyCleanup(String jobId, Instant observed, Instant next, boolean recheck, boolean pending);

    /** 정리 후보는 ID만 읽어 AI → 원본 행 순서로 잠그기 전의 오래된 엔티티를 보관하지 않는다. */
    @Query("""
            select job.id from PdfExtractionJob job
            where job.purpose = :purpose and job.deletedAt is null
              and coalesce(job.finishedAt, job.createdAt) < :before
            order by job.createdAt
            """)
    List<String> findExpiredIds(PdfExtractionPurpose purpose, Instant before, Pageable pageable);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select job from PdfExtractionJob job where job.id = :id")
    Optional<PdfExtractionJob> findForUpdate(String id);
}
