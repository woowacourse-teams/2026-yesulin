package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class ReviewUploadRecovery {

    private final PdfExtractionJobRepository jobs;
    private final PdfExtractionService uploads;
    private final Clock clock;

    public void recoverDue() {
        Instant started = clock.instant();
        Instant deadline = started.plus(Duration.ofMinutes(2));
        for (PdfExtractionJob job : jobs.findDueReviewOriginals(started, PageRequest.of(0, 32))) {
            if (!clock.instant().isBefore(deadline) || Thread.currentThread().isInterrupted()) {
                return;
            }
            recover(job);
        }
    }

    private void recover(PdfExtractionJob candidate) {
        try {
            uploads.complete(candidate.getOwnerId(), candidate.getId());
        } catch (ReviewOriginalMismatch mismatch) {
            jobs.deferOriginalCheck(candidate.getId(), candidate.getNextOriginalCheckAt(), null);
            log.warn("지원서 원본 불일치로 자동 접수 중지 jobId={}", candidate.getId());
        } catch (RuntimeException failure) {
            retryLater(candidate, failure);
        }
    }

    private void retryLater(PdfExtractionJob job, RuntimeException failure) {
        Instant now = clock.instant();
        jobs.deferOriginalCheck(job.getId(), job.getNextOriginalCheckAt(), now.plus(delay(job, now)));
        if (!(failure instanceof BusinessException expected && expected.getErrorCode() == PDF_UPLOAD_NOT_READY)) {
            log.warn("지원서 원본 접수 재확인 예정 jobId={} reason={}", job.getId(), failure.getClass().getSimpleName());
        }
    }

    private Duration delay(PdfExtractionJob job, Instant now) {
        Duration expired = Duration.between(job.getUploadExpiresAt(), now);
        if (expired.compareTo(Duration.ofDays(1)) > 0) {
            return Duration.ofDays(1);
        }
        if (expired.compareTo(Duration.ofHours(1)) > 0) {
            return Duration.ofHours(1);
        }
        if (expired.isPositive()) {
            return Duration.ofMinutes(5);
        }
        return Duration.ofMinutes(1);
    }
}
