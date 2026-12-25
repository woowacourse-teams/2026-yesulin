package art.yesulin.pdfextraction.domain;

import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.INVALID_PDF;

import art.yesulin.global.exception.BusinessException;
import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "pdf_extraction_jobs")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PdfExtractionJob {

    public static final long MAX_FILE_BYTES = PdfFileMetadata.MAX_BYTES;

    @Id
    @Column(length = 36)
    private String id;

    @Column(nullable = false, updatable = false)
    private long ownerId;

    @Embedded
    private PdfFileMetadata fileMetadata;

    @Column(length = 1024, updatable = false)
    private String fileKey;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant uploadExpiresAt;

    @Column(length = 64)
    private String sourceSha256;

    @Column(length = 64)
    private String previewSha256;

    private Instant uploadedAt;

    private Instant nextOriginalCheckAt;
    private int conversionGeneration;
    private Instant conversionStartedAt;
    private boolean conversionAttention;
    private boolean inputRecoveryRequested;
    private Instant nextConversionCheckAt;

    @Column(length = 36, updatable = false)
    private String reviewId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PdfExtractionStatus status;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false, length = 20)
    private PdfExtractionPurpose purpose;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false, length = 20)
    private PdfExtractionOwnerType ownerType;

    /** 처음 결과를 받은 시각. 배우 가져오기는 이 시각부터 24시간 뒤 지운다. */
    private Instant finishedAt;

    /** 배우 가져오기의 하루 1회에 센 작업인지. 실패하거나 제안할 값이 없으면 세지 않는다. */
    @Column(nullable = false)
    private boolean dailyQuotaUsed;

    private Instant deletedAt;

    @Column(nullable = false)
    private boolean copyCleanupPending;

    private Instant nextCopyCleanupAt;

    @Column(nullable = false)
    private boolean copyCleanupRecheck;

    public PdfExtractionJob(long ownerId, String filename, long size, Instant now, Instant expiresAt) {
        this(ownerId, filename, size, now, expiresAt, null);
    }

    public PdfExtractionJob(long ownerId, String filename, long size, Instant now, Instant expiresAt, String reviewId) {
        if (ownerId < 1) {
            throw new BusinessException(INVALID_PDF, "PDF 파일을 올릴 수 없습니다.");
        }
        this.id = UUID.randomUUID().toString();
        this.ownerId = ownerId;
        this.fileMetadata = new PdfFileMetadata(filename, size);
        if (reviewId == null && requiresConversion()) {
            throw new BusinessException(INVALID_PDF, "이 업로드는 PDF 파일만 지원합니다.");
        }
        this.createdAt = Objects.requireNonNull(now);
        this.uploadExpiresAt = Objects.requireNonNull(expiresAt);
        this.reviewId = reviewId == null ? null : UUID.fromString(reviewId).toString();
        scheduleOriginalCheck(now);
        this.status = PdfExtractionStatus.UPLOADING;
        this.purpose = PdfExtractionPurpose.PDF_REVIEW;
        this.ownerType = PdfExtractionOwnerType.PRODUCER;
    }

    /** 배우가 자기 PDF 프로필로 편집 화면을 채우는 작업. 공연사 심사와 섞이지 않도록 심사에 묶지 않는다. */
    public static PdfExtractionJob forActorProfile(
            long ownerId, String filename, long size, Instant now, Instant expiresAt
    ) {
        PdfExtractionJob job = new PdfExtractionJob(ownerId, filename, size, now, expiresAt, null);
        job.purpose = PdfExtractionPurpose.ACTOR_PROFILE;
        job.ownerType = PdfExtractionOwnerType.APPLICANT;
        return job;
    }

    public boolean requiresConversion() {
        return fileMetadata.getType() != PdfSourceFileType.PDF;
    }

    public DocumentPreviewStatus previewStatus() {
        if (previewSha256 != null || (!requiresConversion() && uploadedAt != null)) {
            return DocumentPreviewStatus.READY;
        }
        if (requiresConversion() && status == PdfExtractionStatus.FAILED) {
            return DocumentPreviewStatus.FAILED;
        }
        if (conversionAttention && conversionStartedAt == null) {
            return DocumentPreviewStatus.DELAYED;
        }
        if (conversionAttention) {
            return DocumentPreviewStatus.RETRYABLE;
        }
        if (conversionStartedAt != null) {
            return DocumentPreviewStatus.RUNNING;
        }
        return DocumentPreviewStatus.PENDING;
    }

    public void startConversion(Instant now) {
        if (previewSha256 == null && (conversionStartedAt == null || conversionAttention)) {
            conversionStartedAt = now;
            conversionAttention = false;
            nextConversionCheckAt = now.plusSeconds(210);
        }
    }

    public void conversionInterrupted(Instant now) {
        if (conversionStartedAt != null && previewSha256 == null && !isFinished()) {
            nextConversionCheckAt = now;
        }
    }

    public void markConversionUnresolved() {
        conversionAttention = true;
        nextConversionCheckAt = null;
    }

    public boolean retryConversion(int expected, Instant now) {
        if (expected != conversionGeneration || !conversionAttention || isFinished() || previewSha256 != null) {
            return false;
        }
        conversionGeneration++;
        conversionStartedAt = null;
        conversionAttention = false;
        nextConversionCheckAt = now.plusSeconds(900);
        return true;
    }

    public void scheduleInputPublicationCheck(Instant now) {
        nextConversionCheckAt = now.plusSeconds(300);
    }

    public void markInputRecoveryRequested(Instant now) {
        inputRecoveryRequested = true;
        nextConversionCheckAt = now.plusSeconds(900);
    }

    public void finishConversionChecks() {
        nextConversionCheckAt = null;
    }

    public void acceptPreview(String digest, Instant now) {
        if (isFinished() || previewSha256 != null || !requiresConversion()
                || digest == null || !digest.matches("[0-9a-f]{64}")) {
            throw new BusinessException(INVALID_PDF, "변환 PDF의 체크섬 또는 작업 상태가 올바르지 않습니다.");
        }
        confirmUpload(now);
        previewSha256 = digest;
        conversionAttention = false;
        scheduleInputPublicationCheck(now);
    }

    public String extractionInputSha256() {
        if (requiresConversion()) {
            return previewSha256;
        }
        return sourceSha256;
    }

    public String getOriginalFilename() {
        return fileMetadata.getOriginalFilename();
    }

    public long getSize() {
        return fileMetadata.getSize();
    }

    public void identifySource(String key) {
        if (key == null || key.isBlank() || key.length() > 1024 || (fileKey != null && !fileKey.equals(key))) {
            throw new IllegalArgumentException("PDF source file key cannot change");
        }
        fileKey = key;
    }

    public void identifySourceSha256(String sha256) {
        if (sha256 == null || !sha256.matches("[0-9a-f]{64}")
                || (sourceSha256 != null && !sourceSha256.equals(sha256))) {
            throw new BusinessException(INVALID_PDF, "PDF 파일의 체크섬이 올바르지 않습니다.");
        }
        sourceSha256 = sha256;
    }

    public void renewUploadWindow(Instant now, Instant expiresAt) {
        if (uploadedAt != null || isFinished() || isDeleted()) {
            throw new IllegalStateException("Only an unconfirmed upload can renew its upload window");
        }
        uploadExpiresAt = Objects.requireNonNull(expiresAt);
        scheduleOriginalCheck(now);
    }

    private void scheduleOriginalCheck(Instant now) {
        if (reviewId != null) {
            nextOriginalCheckAt = now.plusSeconds(30);
        }
    }

    public void confirmUpload(Instant now) {
        if (uploadedAt != null) {
            return;
        }
        nextOriginalCheckAt = null;
        uploadedAt = now;
        if (requiresConversion()) {
            nextConversionCheckAt = now.plusSeconds(900);
        }
        status = PdfExtractionStatus.QUEUED;
    }

    public void receiveResult(String resultStatus, Instant now) {
        PdfExtractionStatus next = PdfExtractionStatus.valueOf(resultStatus);
        if (!next.isFinal()) {
            throw new IllegalArgumentException("완료된 추출 결과만 반영할 수 있습니다.");
        }
        if (uploadedAt == null) {
            uploadedAt = Objects.requireNonNull(now);
        }
        nextOriginalCheckAt = null;
        nextConversionCheckAt = null;
        if (finishedAt == null) {
            finishedAt = now;
        }
        status = next;
    }

    /** 배우 가져오기는 제안할 값이 하나라도 나온 작업만 하루 1회에 센다. 일부만 나와도 센다. */
    public void recordDailyQuotaUse(boolean hasProposal) {
        if (purpose == PdfExtractionPurpose.ACTOR_PROFILE && hasProposal) {
            dailyQuotaUsed = true;
        }
    }

    /** 업로드 주소가 아직 유효하거나 결과를 기다리는 중이다. 업로드 만료는 60초 유예 뒤로 본다. */
    public boolean isInProgress(Instant now) {
        if (status == PdfExtractionStatus.QUEUED) {
            return true;
        }
        return status == PdfExtractionStatus.UPLOADING && !now.isAfter(uploadExpiresAt.plusSeconds(60));
    }

    public Instant retentionStart() {
        return Objects.requireNonNullElse(finishedAt, createdAt);
    }

    public void cancelUnconfirmedImport(Instant now) {
        if (!isActorProfile() || uploadedAt != null || isDeleted()) {
            throw new IllegalStateException("확정 전 배우 가져오기만 취소할 수 있습니다.");
        }
        markDeleted(now);
        copyCleanupPending = true;
        nextCopyCleanupAt = now;
    }

    public void markDeleted(Instant now) {
        if (deletedAt == null) {
            deletedAt = Objects.requireNonNull(now);
            nextConversionCheckAt = null;
            nextOriginalCheckAt = null;
        }
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public boolean isActorProfile() {
        return purpose == PdfExtractionPurpose.ACTOR_PROFILE;
    }

    public boolean isFinished() {
        return status.isFinal();
    }
}
