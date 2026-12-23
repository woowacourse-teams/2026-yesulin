package art.yesulin.event.application.review;

import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.file.application.storage.PresignedUpload;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
@RequiredArgsConstructor
public class ProfileReviewService {

    private final ProfileReviewAdmission admission;
    private final ProfileReviewUploadRepository uploads;
    private final ProfileReviewRegistrationRepository registrations;
    private final ProfileReviewPdfStorage storage;
    private final PlatformTransactionManager transactions;
    private final Clock clock;

    @Transactional
    public UploadTarget prepare(long eventId, long memberId, String filename, String contentType, long size) {
        admission.check(eventId, memberId);
        ProfileReviewUpload upload = new ProfileReviewUpload(eventId, memberId, filename, contentType, size);
        PresignedUpload target = storage.prepare(upload);
        upload.issuedUntil(target.expiresAt());
        uploads.save(upload);
        return new UploadTarget(upload.getUploadKey(), target.url(), target.method(), target.headers(),
                target.expiresAt(), ProfileReviewForm.NOTICE_VERSION);
    }

    @Transactional(propagation = Propagation.NEVER)
    public Receipt register(long eventId, long memberId, ProfileReviewForm form) {
        admission.check(eventId, memberId);
        ProfileReviewUpload upload = uploads.findByUploadKeyAndEventIdAndMemberId(form.uploadKey(), eventId, memberId)
                .orElseThrow(ProfileReviewUpload::unavailable);
        upload.requireAvailable(clock.instant());
        storage.verify(upload);
        TransactionTemplate transaction = new TransactionTemplate(transactions);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        return transaction.execute(status -> accept(eventId, memberId, form));
    }

    private Receipt accept(long eventId, long memberId, ProfileReviewForm form) {
        admission.checkForUpdate(eventId, memberId);
        ProfileReviewUpload upload = uploads.lockOwned(form.uploadKey(), eventId, memberId)
                .orElseThrow(ProfileReviewUpload::unavailable);
        ProfileReviewRegistration registration = new ProfileReviewRegistration(upload, form, clock.instant());
        return Receipt.from(registrations.save(registration));
    }

    @Transactional(readOnly = true)
    public Receipt mine(long eventId, long memberId) {
        return registrations.findByEventIdAndMemberId(eventId, memberId).map(Receipt::from).orElseGet(() -> {
            admission.published(eventId);
            return new Receipt(null, null);
        });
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
