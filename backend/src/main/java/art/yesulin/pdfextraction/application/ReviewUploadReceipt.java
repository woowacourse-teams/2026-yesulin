package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.PDF_EXTRACTION_NOT_FOUND;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import art.yesulin.pdfextraction.domain.PdfExtractionOwnerType;
import art.yesulin.pdfextraction.domain.PdfExtractionPurpose;
import java.time.Clock;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class ReviewUploadReceipt {

    private final PdfExtractionJobRepository jobs;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    @Transactional
    public PdfExtractionJob confirmVerified(PdfExtractionJob verified) {
        PdfExtractionJob job = jobs.findOwnedForUpdate(verified.getId(), verified.getOwnerId(),
                        PdfExtractionPurpose.PDF_REVIEW)
                .filter(current -> sameOriginal(current, verified)).orElseThrow(() ->
                        new BusinessException(PDF_EXTRACTION_NOT_FOUND, "접수할 지원서를 찾을 수 없습니다."));
        if (job.getUploadedAt() == null) {
            job.confirmUpload(clock.instant());
            events.publishEvent(new PdfExtractionUploadedEvent(job.getId()));
        }
        return job;
    }

    private boolean sameFingerprint(PdfExtractionJob current, PdfExtractionJob verified) {
        if (verified.getSourceSha256() == null && current.getUploadedAt() != null) {
            return true;
        }
        return Objects.equals(current.getSourceSha256(), verified.getSourceSha256());
    }

    private boolean sameOriginal(PdfExtractionJob current, PdfExtractionJob verified) {
        return !current.isDeleted() && current.getOwnerType() == PdfExtractionOwnerType.PRODUCER
                && Objects.equals(current.getReviewId(), verified.getReviewId())
                && Objects.equals(current.getFileKey(), verified.getFileKey())
                && sameFingerprint(current, verified)
                && current.getSize() == verified.getSize()
                && current.getFileMetadata().getType() == verified.getFileMetadata().getType();
    }
}
