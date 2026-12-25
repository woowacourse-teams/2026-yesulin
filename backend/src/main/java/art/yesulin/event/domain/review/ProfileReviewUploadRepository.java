package art.yesulin.event.domain.review;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

public interface ProfileReviewUploadRepository extends JpaRepository<ProfileReviewUpload, String> {

    long countByMemberIdAndCleanupAtIsNotNull(long memberId);

    @Query("select distinct u.eventId from ProfileReviewUpload u "
            + "where u.eventId in :eventIds and u.improvementRegistrationId is not null")
    Set<Long> retainedImprovementEventIds(List<Long> eventIds);

    Optional<ProfileReviewUpload> findByUploadKeyAndEventIdAndMemberId(String uploadKey, long eventId, long memberId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from ProfileReviewUpload u where u.uploadKey = :key "
            + "and u.eventId = :eventId and u.memberId = :memberId")
    Optional<ProfileReviewUpload> lockOwned(String key, long eventId, long memberId);

    @Query("""
            select u from ProfileReviewUpload u
            where u.eventId = :eventId and u.improvementRegistrationId is not null and u.memberId is null
            and not exists (select 1 from ProfileReviewRegistration r where r.uploadKey = u.uploadKey)
            order by u.improvementRegistrationId
            """)
    List<ProfileReviewUpload> retainedImprovements(long eventId);

    @Query("""
            select u from ProfileReviewUpload u
            where u.cleanupAt <= :now and u.expiresAt <= :now
            and not exists (select 1 from ProfileReviewRegistration r where r.uploadKey = u.uploadKey)
            order by u.cleanupAt, u.uploadKey
            """)
    List<ProfileReviewUpload> expired(Instant now, Pageable limit);

    @Transactional
    @Modifying
    @Query("""
            update ProfileReviewUpload u set u.cleanupAt = :retryAt, u.improvementUseStopped = true
            where u.uploadKey = :key and u.cleanupAt <= :now and u.expiresAt <= :now
            and not exists (select 1 from ProfileReviewRegistration r where r.uploadKey = u.uploadKey)
            """)
    int reserveCleanup(String key, Instant now, Instant retryAt);
}
