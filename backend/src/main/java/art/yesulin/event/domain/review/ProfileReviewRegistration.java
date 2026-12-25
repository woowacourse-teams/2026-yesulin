package art.yesulin.event.domain.review;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Getter
@Table(name = "profile_review_registrations",
        uniqueConstraints = @UniqueConstraint(columnNames = {"event_id", "member_id"}))
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class ProfileReviewRegistration {

    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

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

    @Column(length = ProfileReviewForm.MAX_TRANSFER_DETAIL)
    private String transferCountries;

    @Column(length = ProfileReviewForm.MAX_TRANSFER_DETAIL)
    private String transferRetention;

    private Instant privacyAgreedAt;
    private Instant aiReviewAgreedAt;
    private Instant overseasTransferAgreedAt;
    private Instant improvementAgreedAt;
    private Instant retentionExpiresAt;
    private Instant improvementExpiresAt;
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
        this.createdAt = now;
        recordAgreements(form.consent(), form.improvementAgreed(), now);
    }

    private void recordAgreements(ProfileReviewForm.Consent consent, boolean improvement, Instant now) {
        this.noticeVersion = consent.noticeVersion();
        this.transferCountries = consent.transferCountries();
        this.transferRetention = consent.transferRetention();
        this.privacyAgreedAt = now;
        this.aiReviewAgreedAt = now;
        this.overseasTransferAgreedAt = now;
        this.retentionExpiresAt = midnightAfter(consent.noticeEndsOn().plusDays(30));
        if (improvement) {
            this.improvementAgreedAt = now;
            this.improvementExpiresAt = midnightAfter(consent.noticeEndsOn().plusYears(1));
        }
    }

    private Instant midnightAfter(LocalDate lastDay) {
        return lastDay.plusDays(1).atStartOfDay(KOREA).toInstant();
    }

    public boolean availableAt(Instant now) {
        return retentionExpiresAt == null || now.isBefore(retentionExpiresAt);
    }
}
