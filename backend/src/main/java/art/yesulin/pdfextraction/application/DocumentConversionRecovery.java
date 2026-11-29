package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.PDF_EXTRACTION_NOT_FOUND;
import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.DocumentConversionOutbox;
import art.yesulin.pdfextraction.domain.DocumentPreviewStatus;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import art.yesulin.pdfextraction.domain.PdfExtractionOwnerType;
import art.yesulin.pdfextraction.domain.PdfExtractionPurpose;
import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionRecovery {

    private final PdfExtractionJobRepository jobs;
    private final DocumentConversionOutbox outbox;
    private final DocumentPreviewTransfers transfers;
    private final Clock clock;

    public record Receipt(int generation, DocumentPreviewStatus previewStatus) {
    }

    @Transactional
    public Receipt retry(long ownerId, String id, int expected) {
        PdfExtractionJob job = jobs.findOwnedForUpdate(id, ownerId, PdfExtractionPurpose.PDF_REVIEW)
                .filter(item -> !item.isDeleted() && item.getOwnerType() == PdfExtractionOwnerType.PRODUCER
                        && item.getReviewId() != null && item.requiresConversion())
                .orElseThrow(() -> new BusinessException(PDF_EXTRACTION_NOT_FOUND, "지원서를 찾을 수 없습니다."));
        Instant now = clock.instant();
        if (job.retryConversion(expected, now)) {
            republish(job, now);
            log.debug("PDF_FLOW stage=CONVERSION_RETRY jobId={} generation={}", id, job.getConversionGeneration());
            return new Receipt(job.getConversionGeneration(), job.previewStatus());
        }
        if (expected >= job.getConversionGeneration()) {
            throw new BusinessException(PDF_UPLOAD_NOT_READY, "지금은 변환을 다시 요청할 수 없습니다.");
        }
        return new Receipt(job.getConversionGeneration(), job.previewStatus());
    }

    @Transactional
    public void check(String id, Instant observed) {
        Optional<PdfExtractionJob> current = jobs.findForUpdate(id);
        if (current.isEmpty() || !Objects.equals(observed, current.get().getNextConversionCheckAt())) {
            return;
        }
        PdfExtractionJob job = current.get();
        Instant now = clock.instant();
        if (job.getPreviewSha256() != null && transfers.inputPublished(job)) {
            job.finishConversionChecks();
            return;
        }
        if (job.getPreviewSha256() == null) {
            Optional<String> digest = transfers.stagedDigest(job);
            if (digest.isEmpty()) {
                job.markConversionUnresolved();
                log.debug("PDF_FLOW stage=CONVERSION_NEEDS_ATTENTION jobId={} status={}", id, job.previewStatus());
                return;
            }
            job.acceptPreview(digest.get(), now);
        }
        if (job.isInputRecoveryRequested()) {
            job.finishConversionChecks();
            log.warn("PDF_FLOW stage=CONVERSION_INPUT_UNCONFIRMED jobId={} generation={}", id,
                    job.getConversionGeneration());
            return;
        }
        republish(job, now);
        job.markInputRecoveryRequested(now);
        log.debug("PDF_FLOW stage=CONVERSION_INPUT_RECOVERY jobId={} generation={}", id, job.getConversionGeneration());
    }

    private void republish(PdfExtractionJob job, Instant now) {
        outbox.enqueue(job.getId(), now);
        outbox.rearm(job.getId(), now);
    }
}
