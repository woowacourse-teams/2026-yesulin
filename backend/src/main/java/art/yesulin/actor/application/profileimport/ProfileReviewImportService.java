package art.yesulin.actor.application.profileimport;

import static art.yesulin.actor.domain.profileimport.ProfileImportErrorCode.PROFILE_IMPORT_COPY_FAILED;

import art.yesulin.event.application.review.ProfileReviewService;
import art.yesulin.event.application.review.ProfileReviewService.SubmittedPdf;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.application.PdfExtractionStorage;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Slf4j
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class ProfileReviewImportService {

    private final ProfileReviewService reviews;
    private final ProfileImportService imports;
    private final PdfExtractionStorage storage;

    @Transactional(propagation = Propagation.NEVER)
    public ProfileImportResult start(long ownerId, long eventId) {
        SubmittedPdf pdf = reviews.submittedPdf(eventId, ownerId);
        PdfExtractionJob job = imports.reserveFromReview(ownerId, pdf.size());
        try {
            storage.copyActorProfile(job, pdf.objectKey());
            return imports.complete(ownerId, job.getId());
        } catch (RuntimeException error) {
            cancelReservation(ownerId, job.getId(), error);
            throw new BusinessException(PROFILE_IMPORT_COPY_FAILED, "점검 PDF를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
    }

    private void cancelReservation(long ownerId, String jobId, RuntimeException error) {
        log.warn("점검 PDF 가져오기 실패 ({})", error.getClass().getSimpleName());
        try {
            imports.cancelUnconfirmedCopy(ownerId, jobId);
        } catch (RuntimeException failure) {
            log.warn("점검 PDF 사본 정리 재시도 예정 ({})", failure.getClass().getSimpleName());
        }
    }
}
