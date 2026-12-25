package art.yesulin.event.domain.review;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfFileMetadata;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Getter
@Table(name = "profile_review_uploads")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class ProfileReviewUpload {

    public static final String PDF = "application/pdf";
    private static final Duration RETENTION = Duration.ofDays(1);

    @Id
    @Column(length = 36)
    private String uploadKey;

    private long eventId;
    private Long memberId;
    private long sizeBytes;
    private Instant expiresAt;
    private Instant cleanupAt;
    private Long improvementRegistrationId;
    @Column(length = 32)
    private String improvementNoticeVersion;
    private Instant improvementAgreedAt;
    private Instant improvementExpiresAt;
    private boolean improvementUseStopped = true;

    public ProfileReviewUpload(long eventId, long memberId, String filename, String contentType, long size) {
        if (!PDF.equals(contentType) || !pdfName(filename) || size < 1 || size > PdfFileMetadata.MAX_BYTES) {
            throw new BusinessException(INVALID_INPUT, "프로필은 25MB 이하 PDF 한 개만 올릴 수 있습니다.");
        }
        this.uploadKey = UUID.randomUUID().toString();
        this.eventId = eventId;
        this.memberId = memberId;
        this.sizeBytes = size;
    }

    private boolean pdfName(String filename) {
        return filename != null && filename.length() <= PdfFileMetadata.MAX_FILENAME_LENGTH
                && filename.strip().length() > 4 && filename.toLowerCase(Locale.ROOT).endsWith(".pdf")
                && filename.chars().noneMatch(Character::isISOControl);
    }

    public String objectKey() {
        return "private/event-profile-reviews/" + uploadKey + ".pdf";
    }

    public void issuedUntil(Instant expiration) {
        expiresAt = expiration;
        cleanupAt = expiration.plus(RETENTION);
    }

    public void requireAvailable(Instant now) {
        if (memberId == null || cleanupAt == null || !now.isBefore(expiresAt)) {
            throw unavailable();
        }
    }

    void claim(Instant now) {
        requireAvailable(now);
        cleanupAt = null;
    }

    public boolean claimedBy(ProfileReviewRegistration registration) {
        return cleanupAt == null && memberId != null && registration.getMemberId() == memberId
                && registration.getEventId() == eventId && registration.getUploadKey().equals(uploadKey);
    }

    public void detach(ProfileReviewRegistration registration, Instant now) {
        if (!claimedBy(registration) || registration.availableAt(now)) {
            throw unavailable();
        }
        memberId = null;
        cleanupAt = registration.getRetentionExpiresAt();
        if (registration.getImprovementAgreedAt() != null) {
            retainForImprovement(registration);
        }
    }

    private void retainForImprovement(ProfileReviewRegistration registration) {
        improvementRegistrationId = registration.getId();
        improvementNoticeVersion = registration.getNoticeVersion();
        improvementAgreedAt = registration.getImprovementAgreedAt();
        improvementExpiresAt = registration.getImprovementExpiresAt();
        improvementUseStopped = false;
        cleanupAt = improvementExpiresAt;
    }

    public boolean canImproveAt(Instant now) {
        return memberId == null && improvementRegistrationId != null && !improvementUseStopped
                && ProfileReviewForm.NOTICE_VERSION.equals(improvementNoticeVersion)
                && improvementAgreedAt != null && !improvementAgreedAt.isAfter(now)
                && improvementExpiresAt != null && now.isBefore(improvementExpiresAt)
                && improvementExpiresAt.equals(cleanupAt);
    }

    public static BusinessException unavailable() {
        return new BusinessException(INVALID_INPUT, "이 신청에 사용할 수 없는 PDF입니다. 다시 올려 주세요.");
    }
}
