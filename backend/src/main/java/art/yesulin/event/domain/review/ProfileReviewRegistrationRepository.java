package art.yesulin.event.domain.review;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface ProfileReviewRegistrationRepository extends JpaRepository<ProfileReviewRegistration, Long> {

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
            order by r.id
            """)
    List<AdminEntry> adminEntries(long eventId, Long registrationId);

    interface AdminEntry {
        ProfileReviewRegistration getRegistration();

        ProfileReviewUpload getUpload();
    }

    @Modifying
    @Query("delete from ProfileReviewRegistration r where r.eventId = :eventId")
    void deleteForEvent(long eventId);

    interface Count {
        long getEventId();

        long getTotal();
    }
}
