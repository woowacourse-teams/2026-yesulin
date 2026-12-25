package art.yesulin.event.domain.registration;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "event_registration_photo_deletions")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class EventRegistrationPhotoDeletion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "object_key", nullable = false, updatable = false, length = 500)
    private String objectKey;

    @Column(name = "queued_at", nullable = false)
    private Instant queuedAt;

    public EventRegistrationPhotoDeletion(String objectKey, Instant queuedAt) {
        this.objectKey = objectKey;
        this.queuedAt = queuedAt;
    }
}
