package art.yesulin.event.domain.registration;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EventRegistrationPhotoUploadRepository extends JpaRepository<EventRegistrationPhotoUpload, Long> {

    Optional<EventRegistrationPhotoUpload> findByObjectKey(String objectKey);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from EventRegistrationPhotoUpload u where u.id = :id")
    Optional<EventRegistrationPhotoUpload> findForUpdate(@Param("id") long id);

    List<EventRegistrationPhotoUpload> findAllByCreatedAtBeforeOrderByIdAsc(Instant createdAt, Pageable pageable);
}
