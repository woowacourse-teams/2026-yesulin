package art.yesulin.event.domain.registration;

import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EventRegistrationPhotoDeletionRepository extends JpaRepository<EventRegistrationPhotoDeletion, Long> {

    List<EventRegistrationPhotoDeletion> findAllByOrderByQueuedAtAscIdAsc(Pageable pageable);

    @Modifying
    @Query("update EventRegistrationPhotoDeletion d set d.queuedAt = :now where d.id = :id")
    void moveToBack(@Param("id") long id, @Param("now") Instant now);

    @Modifying
    @Query("delete from EventRegistrationPhotoDeletion d where d.id = :id")
    int finish(@Param("id") long id);
}
