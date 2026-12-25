package art.yesulin.event.application.review;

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

    private static final int BATCH_SIZE = 200;

    private final ProfileReviewRetention retention;
    private final ProfileReviewUploadRepository uploads;
    private final ObjectStorage storage;
    private final Clock clock;

    @Transactional(propagation = Propagation.NEVER)
    public void sweep() {
        Instant now = clock.instant();
        PageRequest limit = PageRequest.of(0, BATCH_SIZE);
        expireRegistrations(now, limit);
        reportBlockedExpirations(now);
        for (ProfileReviewUpload upload : uploads.expired(now, limit)) {
            delete(upload, now);
        }
    }

    private void expireRegistrations(Instant now, PageRequest limit) {
        try {
            retention.expire(now, limit);
        } catch (RuntimeException exception) {
            log.warn("보관 기간이 끝난 점검 신청 정리 재시도 예정 ({})", exception.getClass().getSimpleName());
        }
    }

    private void reportBlockedExpirations(Instant now) {
        try {
            long blocked = retention.blockedCount(now);
            if (blocked > 0) {
                log.warn("만료된 점검 신청 정리 보류 {}건. PDF 연결 및 보관 기한 확인 필요", blocked);
            }
        } catch (RuntimeException exception) {
            log.warn("점검 신청 정리 보류 건수 조회 실패 ({})", exception.getClass().getSimpleName());
        }
    }

    private void delete(ProfileReviewUpload upload, Instant now) {
        String key = upload.getUploadKey();
        try {
            if (uploads.reserveCleanup(key, now, now.plus(Duration.ofHours(1))) == 0) {
                return;
            }
            storage.delete(upload.objectKey());
            uploads.deleteById(key);
        } catch (RuntimeException exception) {
            log.warn("점검 PDF 삭제 재시도 예정 ({})", exception.getClass().getSimpleName());
        }
    }
}
