package art.yesulin.event.domain.review;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface ProfileReviewRegistrationRepository extends JpaRepository<ProfileReviewRegistration, Long> {

    String RETENTION_MATCH = "u.uploadKey = r.uploadKey and u.memberId = r.memberId and u.eventId = r.eventId "
            + "and u.cleanupAt is null and (r.improvementAgreedAt is null or r.improvementExpiresAt is not null)";

    Optional<ProfileReviewRegistration> findByEventIdAndMemberId(long eventId, long memberId);

    boolean existsByEventIdAndMemberId(long eventId, long memberId);

    long countByEventId(long eventId);

    @Query("select r.eventId as eventId, count(r) as total from ProfileReviewRegistration r "
            + "where r.eventId in :eventIds group by r.eventId")
    List<Count> counts(List<Long> eventIds);

    @Query("""
            select r as registration, u as upload from ProfileReviewRegistration r
            join ProfileReviewUpload u on u.uploadKey = r.uploadKey
            where r.eventId = :eventId and (:registrationId is null or r.id = :registrationId)
            and (r.retentionExpiresAt is null or r.retentionExpiresAt > :now)
            order by r.id
            """)
    List<Entry> adminEntries(long eventId, Long registrationId, Instant now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r as registration, u as upload from ProfileReviewRegistration r "
            + "join ProfileReviewUpload u on " + RETENTION_MATCH
            + " where r.retentionExpiresAt <= :now order by r.retentionExpiresAt, r.id")
    List<Entry> expiredEntries(Instant now, Pageable limit);

    @Query("select count(r) from ProfileReviewRegistration r where r.retentionExpiresAt <= :now "
            + "and not exists (select 1 from ProfileReviewUpload u where " + RETENTION_MATCH + ")")
    long countBlockedExpirations(Instant now);

    interface Entry {
        ProfileReviewRegistration getRegistration();

        ProfileReviewUpload getUpload();
    }

    interface Count {
        long getEventId();

        long getTotal();
    }
}
