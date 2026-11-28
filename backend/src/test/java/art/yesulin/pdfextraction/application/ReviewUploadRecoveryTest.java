package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.application.PdfExtractionFixtures.NOW;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfExtractionErrorCode;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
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
