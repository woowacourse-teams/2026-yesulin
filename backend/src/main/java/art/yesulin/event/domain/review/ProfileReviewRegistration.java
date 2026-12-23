package art.yesulin.event.domain.review;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Getter
@Table(name = "profile_review_registrations",
        uniqueConstraints = @UniqueConstraint(columnNames = {"event_id", "member_id"}))
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class ProfileReviewRegistration {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "event_id")
    private long eventId;

    @Column(name = "member_id")
    private long memberId;

    @Column(length = 36, unique = true)
    private String uploadKey;

    @Column(length = 50)
    private String name;

    @Column(length = 20)
    private String phone;

    @Column(length = 254)
    private String email;

    @Column(length = 32)
    private String noticeVersion;

    private Instant privacyAgreedAt;
    private Instant aiReviewAgreedAt;
    private Instant createdAt;

    public ProfileReviewRegistration(ProfileReviewUpload upload, ProfileReviewForm form, Instant now) {
        if (!upload.getUploadKey().equals(form.uploadKey())) {
            throw ProfileReviewUpload.unavailable();
        }
        upload.claim(now);
        this.eventId = upload.getEventId();
        this.memberId = upload.getMemberId();
        this.uploadKey = upload.getUploadKey();
        this.name = form.name();
        this.phone = form.phone();
        this.email = form.email();
        this.noticeVersion = form.noticeVersion();
        this.privacyAgreedAt = now;
        this.aiReviewAgreedAt = now;
        this.createdAt = now;
    }
}
