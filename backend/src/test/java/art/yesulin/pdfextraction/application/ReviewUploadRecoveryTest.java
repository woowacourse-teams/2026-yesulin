package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.application.PdfExtractionFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfExtractionErrorCode;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;

class ReviewUploadRecoveryTest {

    private final PdfExtractionService uploads = mock(PdfExtractionService.class);
    private final PdfExtractionJobRepository jobs = mock(PdfExtractionJobRepository.class);
    private final PdfExtractionJob first = job();
    private final PdfExtractionJob second = job();

    @Test
    void storageFailureDefersOnlyTheObservedReservationAndDoesNotBlockTheNextFile() {
        Instant now = NOW.plusSeconds(40);
        when(jobs.findDueReviewOriginals(now, PageRequest.of(0, 32))).thenReturn(List.of(first, second));
        when(uploads.complete(1L, first.getId())).thenThrow(new IllegalStateException("S3 timed out"));
        recoveryAt(now).recoverDue();
        verify(jobs).deferOriginalCheck(first.getId(), first.getNextOriginalCheckAt(), now.plusSeconds(60));
        verify(uploads).complete(1L, second.getId());
    }

    @Test
    void anExpiredMissingOriginalRemainsEligibleForLateUploadAndIsCheckedLessFrequently() {
        Instant now = NOW.plusSeconds(3 * 86400);
        when(jobs.findDueReviewOriginals(now, PageRequest.of(0, 32))).thenReturn(List.of(first));
        when(uploads.complete(1L, first.getId())).thenThrow(
                new BusinessException(PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY, "원본 없음"));
        recoveryAt(now).recoverDue();
        verify(jobs).deferOriginalCheck(first.getId(), first.getNextOriginalCheckAt(), now.plusSeconds(86400));
    }

    @Test
    void deferredLogIdentifiesOnlyTheReservationActuallyRescheduled() {
        Instant now = NOW.plusSeconds(40);
        Instant next = now.plusSeconds(60);
        when(jobs.findDueReviewOriginals(now, PageRequest.of(0, 32))).thenReturn(List.of(first, second));
        when(uploads.complete(anyLong(), anyString())).thenThrow(
                new BusinessException(PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY, "private error message"));
        when(jobs.deferOriginalCheck(second.getId(), second.getNextOriginalCheckAt(), next)).thenReturn(1);

        Logger logger = (Logger) LoggerFactory.getLogger(ReviewUploadRecovery.class);
        Level original = logger.getLevel();
        ListAppender<ILoggingEvent> captured = new ListAppender<>();
        captured.start();
        logger.addAppender(captured);
        try {
            logger.setLevel(Level.DEBUG);
            recoveryAt(now).recoverDue();
            assertThat(captured.list).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                    "PDF_FLOW stage=UPLOAD_RECOVERY_DEFERRED jobId=" + second.getId() + " nextCheckAt=" + next);
        } finally {
            logger.detachAppender(captured);
            logger.setLevel(original);
            captured.stop();
        }
    }

    @Test
    void successfulReceiptNeedsNoFurtherSchedule() {
        Instant now = NOW.plusSeconds(40);
        when(jobs.findDueReviewOriginals(now, PageRequest.of(0, 32))).thenReturn(List.of(first));
        recoveryAt(now).recoverDue();
        verify(uploads).complete(1L, first.getId());
        verify(jobs, never()).deferOriginalCheck(anyString(), any(), any());
    }

    @Test
    void immutableMismatchStopsAutomaticPollingWithoutChangingTheOriginalHttpError() {
        Instant now = NOW.plusSeconds(40);
        when(jobs.findDueReviewOriginals(now, PageRequest.of(0, 32))).thenReturn(List.of(first));
        when(uploads.complete(1L, first.getId())).thenThrow(
                new ReviewOriginalMismatch(PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY, "원본 불일치"));
        recoveryAt(now).recoverDue();
        verify(jobs).deferOriginalCheck(first.getId(), first.getNextOriginalCheckAt(), null);
    }

    @Test
    void slowStorageLeavesTheRestOfTheBatchForAnotherRun() {
        Clock clock = mock(Clock.class);
        when(clock.instant()).thenReturn(NOW, NOW, NOW.plusSeconds(120));
        when(jobs.findDueReviewOriginals(NOW, PageRequest.of(0, 32))).thenReturn(List.of(first, second));
        new ReviewUploadRecovery(jobs, uploads, clock).recoverDue();
        verify(uploads).complete(1L, first.getId());
        verify(uploads, never()).complete(1L, second.getId());
    }

    private PdfExtractionJob job() {
        return new PdfExtractionJob(1L, "a.pdf", 100, NOW, NOW.plusSeconds(600), UUID.randomUUID().toString());
    }

    private ReviewUploadRecovery recoveryAt(Instant now) {
        return new ReviewUploadRecovery(jobs, uploads, Clock.fixed(now, ZoneOffset.UTC));
    }
}
