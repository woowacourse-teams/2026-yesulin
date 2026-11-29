package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.application.PdfExtractionFixtures.NOW;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import art.yesulin.pdfextraction.domain.DocumentConversionOutbox;
import art.yesulin.pdfextraction.domain.DocumentPreviewStatus;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class DocumentConversionRecoveryTest {

    private final PdfExtractionJobRepository jobs = mock(PdfExtractionJobRepository.class);
    private final DocumentConversionOutbox outbox = mock(DocumentConversionOutbox.class);
    private final DocumentPreviewTransfers transfers = mock(DocumentPreviewTransfers.class);
    private final DocumentConversionRecovery recovery = new DocumentConversionRecovery(jobs, outbox, transfers,
            Clock.fixed(NOW.plusSeconds(211), ZoneOffset.UTC));
    private final PdfExtractionJob document = new PdfExtractionJob(7L, "오디션.hwp", 120, NOW,
            NOW.plusSeconds(600), UUID.randomUUID().toString());

    DocumentConversionRecoveryTest() {
        when(jobs.findForUpdate(document.getId())).thenReturn(Optional.of(document));
        document.confirmUpload(NOW);
        document.startConversion(NOW);
    }

    @Test
    void noCallbackAfterPreviewPutRepairsReadyAndReissuesExtractionInput() {
        String digest = "a".repeat(64);
        when(transfers.stagedDigest(document)).thenReturn(Optional.of(digest));
        recovery.check(document.getId(), NOW.plusSeconds(210));
        assertThat(document.getPreviewSha256()).isEqualTo(digest);
        assertThat(document.previewStatus()).isEqualTo(DocumentPreviewStatus.READY);
        verify(outbox).rearm(document.getId(), NOW.plusSeconds(211));
        document.finishConversionChecks();
        assertThat(document.getNextConversionCheckAt()).isNull();
    }

    @Test
    void inputRepairIsBoundedAndAnExistingInputDoesNotRepublish() {
        document.acceptPreview("a".repeat(64), NOW);
        var firstCheck = document.getNextConversionCheckAt();
        when(transfers.inputPublished(document)).thenReturn(false);
        recovery.check(document.getId(), firstCheck);
        recovery.check(document.getId(), document.getNextConversionCheckAt());
        assertThat(document.getNextConversionCheckAt()).isNull();
        verify(outbox).rearm(document.getId(), NOW.plusSeconds(211));
    }

    @Test
    void alreadyPublishedInputNeedsNoQueueWork() {
        document.acceptPreview("a".repeat(64), NOW);
        when(transfers.inputPublished(document)).thenReturn(true);
        recovery.check(document.getId(), document.getNextConversionCheckAt());
        assertThat(document.getNextConversionCheckAt()).isNull();
        verifyNoInteractions(outbox);
    }

    @Test
    void distinguishesConfirmedAbsenceFromUnavailableStorageAndIgnoresOldChecks() {
        when(transfers.stagedDigest(document)).thenThrow(new IllegalStateException("S3 unavailable"))
                .thenReturn(Optional.empty());
        assertThatThrownBy(() -> recovery.check(document.getId(), NOW.plusSeconds(210)))
                .isInstanceOf(IllegalStateException.class);
        assertThat(document.previewStatus()).isEqualTo(DocumentPreviewStatus.RUNNING);
        recovery.check(document.getId(), NOW.plusSeconds(210));
        assertThat(document.previewStatus()).isEqualTo(DocumentPreviewStatus.RETRYABLE);
        document.retryConversion(0, NOW.plusSeconds(212));
        recovery.check(document.getId(), NOW.plusSeconds(210));
        assertThat(document.previewStatus()).isEqualTo(DocumentPreviewStatus.PENDING);
        verifyNoInteractions(outbox);
    }
}
