package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UPLOAD_LIMIT;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_NOT_FOUND;

import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewForm.Consent;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.global.exception.BusinessException;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
@RequiredArgsConstructor
public class ProfileReviewService {

    private static final int MAX_PENDING_UPLOADS = 5;

    private final ProfileReviewAdmission admission;
    private final MemberRepository members;
    private final ProfileReviewUploadRepository uploads;
    private final ProfileReviewRegistrationRepository registrations;
    private final ProfileReviewPdfStorage storage;
    private final PlatformTransactionManager transactions;
    private final Clock clock;

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public UploadTarget prepare(
            long eventId, long memberId, String filename, String contentType, long size, Consent consent
    ) {
        admission.check(eventId, memberId, consent.noticeEndsOn());
        ProfileReviewUpload upload = new ProfileReviewUpload(eventId, memberId, filename, contentType, size);
        requireUploadCapacity(memberId);
        PresignedUpload target = storage.prepare(upload);
        upload.issuedUntil(target.expiresAt());
        uploads.save(upload);
        return new UploadTarget(upload.getUploadKey(), target.url(), target.method(), target.headers(),
                target.expiresAt(), ProfileReviewForm.NOTICE_VERSION);
    }

    private void requireUploadCapacity(long memberId) {
        members.findForUpdate(memberId).orElseThrow(ProfileReviewApplicant::changed);
        if (uploads.countByMemberIdAndCleanupAtIsNotNull(memberId) >= MAX_PENDING_UPLOADS) {
            throw new BusinessException(PDF_UPLOAD_LIMIT,
                    "임시 PDF 업로드 한도(%d개)에 도달했어요. 임시 파일이 정리된 뒤 다시 시도해 주세요.", MAX_PENDING_UPLOADS);
        }
    }

    @Transactional(propagation = Propagation.NEVER)
    public Receipt register(long eventId, long memberId, ProfileReviewForm form) {
        admission.check(eventId, memberId, form.consent().noticeEndsOn());
        ProfileReviewUpload upload = uploads.findByUploadKeyAndEventIdAndMemberId(form.uploadKey(), eventId, memberId)
                .orElseThrow(ProfileReviewUpload::unavailable);
        upload.requireAvailable(clock.instant());
        storage.verify(upload);
        TransactionTemplate transaction = new TransactionTemplate(transactions);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        return transaction.execute(status -> accept(eventId, memberId, form));
    }

    private Receipt accept(long eventId, long memberId, ProfileReviewForm form) {
        Event event = admission.lockForRegistration(eventId, memberId, form.consent().noticeEndsOn());
        ProfileReviewUpload upload = uploads.lockOwned(form.uploadKey(), eventId, memberId)
                .orElseThrow(ProfileReviewUpload::unavailable);
        ProfileReviewRegistration registration = new ProfileReviewRegistration(upload, form, clock.instant());
        event.limitProfileReviewEndTo(form.consent().lastRetentionDay());
        return Receipt.from(registrations.save(registration));
    }

    @Transactional(readOnly = true)
    public Receipt mine(long eventId, long memberId) {
        return current(eventId, memberId).map(Receipt::from).orElseGet(() -> {
            admission.published(eventId);
            return new Receipt(null, null);
        });
    }

    @Transactional(readOnly = true)
    public SubmittedPdf submittedPdf(long eventId, long memberId) {
        return current(eventId, memberId)
                .flatMap(row -> uploads.findByUploadKeyAndEventIdAndMemberId(row.getUploadKey(), eventId, memberId))
                .filter(upload -> upload.getCleanupAt() == null)
                .map(upload -> new SubmittedPdf(upload.objectKey(), upload.getSizeBytes()))
                .orElseThrow(() -> new BusinessException(REGISTRATION_NOT_FOUND, "본인이 제출한 점검 PDF를 찾을 수 없습니다."));
    }

    private Optional<ProfileReviewRegistration> current(long eventId, long memberId) {
        return registrations.findByEventIdAndMemberId(eventId, memberId)
                .filter(registration -> registration.availableAt(clock.instant()));
    }

    public record SubmittedPdf(String objectKey, long size) {
    }

    public record UploadTarget(
            String uploadKey, String url, String method, Map<String, String> headers, Instant expiresAt,
            String noticeVersion
    ) {
    }

    public record Receipt(Long id, Instant createdAt) {

        static Receipt from(ProfileReviewRegistration registration) {
            return new Receipt(registration.getId(), registration.getCreatedAt());
        }
    }
}
