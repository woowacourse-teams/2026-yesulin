package art.yesulin.event.application.review;

import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.file.application.storage.ObjectStorage;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Slf4j
@RequiredArgsConstructor
public class ProfileReviewCleanup {

    private final ProfileReviewRegistrationRepository registrations;
    private final ProfileReviewUploadRepository uploads;
    private final ObjectStorage storage;
    private final Clock clock;

    @Transactional(propagation = Propagation.MANDATORY)
    public void deleteForEvent(long eventId) {
        registrations.deleteForEvent(eventId);
        uploads.releaseForEvent(eventId, clock.instant().plus(Duration.ofHours(1)));
    }

    @Transactional(propagation = Propagation.NEVER)
    public void sweep() {
        Instant now = clock.instant();
        for (ProfileReviewUpload upload : uploads.expired(now, PageRequest.of(0, 200))) {
            delete(upload, now);
        }
    }

    private void delete(ProfileReviewUpload upload, Instant now) {
        String key = upload.getUploadKey();
        if (uploads.reserveCleanup(key, now, now.plus(Duration.ofHours(1))) == 0) {
            return;
        }
        try {
            storage.delete(upload.objectKey());
            uploads.deleteById(key);
        } catch (RuntimeException exception) {
            log.warn("점검 PDF 삭제 재시도 예정 ({})", exception.getClass().getSimpleName());
        }
    }
}
