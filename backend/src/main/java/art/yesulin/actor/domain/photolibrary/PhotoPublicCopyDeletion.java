package art.yesulin.actor.domain.photolibrary;

import static art.yesulin.global.validation.DomainValidator.requireNonNull;
import static art.yesulin.global.validation.DomainValidator.requireText;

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
@Table(name = "photo_public_copy_deletions")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PhotoPublicCopyDeletion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "object_key", nullable = false, updatable = false, length = 500)
    private String objectKey;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    public PhotoPublicCopyDeletion(String objectKey, Instant createdAt) {
        this.objectKey = requireText(objectKey, "지울 공개 사본 키는 필수입니다.");
        this.createdAt = requireNonNull(createdAt, "공개 사본 삭제 예약 시각은 필수입니다.");
    }
}
