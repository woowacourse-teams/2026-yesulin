package art.yesulin.actor.application.profileimport;

import art.yesulin.pdfextraction.application.PdfExtractionStorage;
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
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(propagation = Propagation.NEVER)
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class ProfileCopyCleanup {

    private static final int BATCH_SIZE = 100;
    private static final Duration RETRY_DELAY = Duration.ofMinutes(30);
    private static final Duration WORKER_GRACE = Duration.ofHours(2);

    private final PdfExtractionJobRepository jobs;
    private final PdfExtractionStorage storage;
    private final Clock clock;

    public void cleanCancelledCopy(String jobId) {
        jobs.findById(jobId).filter(PdfExtractionJob::isCopyCleanupPending)
                .filter(PdfExtractionJob::isDeleted).filter(PdfExtractionJob::isActorProfile)
                .filter(job -> !job.isCopyCleanupRecheck()).ifPresent(this::clean);
    }

    public void retryDueCopies() {
        jobs.findPendingCopyCleanups(clock.instant(), PageRequest.of(0, BATCH_SIZE)).forEach(this::clean);
    }

    private void clean(PdfExtractionJob job) {
        try {
            boolean empty = storage.deleteAll(job) == 0;
            afterDeletion(job, empty);
        } catch (RuntimeException failure) {
            log.warn("점검 PDF 사본 정리 재시도 예정 jobId={} ({})", job.getId(), failure.getClass().getSimpleName());
            update(job, clock.instant().plus(RETRY_DELAY), false);
        }
    }

    private void afterDeletion(PdfExtractionJob job, boolean empty) {
        if (job.isCopyCleanupRecheck() && empty) {
            update(job, null, false);
            return;
        }
        update(job, clock.instant().plus(WORKER_GRACE), true);
    }

    private void update(PdfExtractionJob job, Instant next, boolean recheck) {
        try {
            jobs.updateCopyCleanup(job.getId(), job.getNextCopyCleanupAt(), next, recheck, next != null);
        } catch (RuntimeException failure) {
            log.error("점검 PDF 사본 정리 상태 갱신 실패 jobId={} ({})", job.getId(), failure.getClass().getSimpleName());
        }
    }
}
