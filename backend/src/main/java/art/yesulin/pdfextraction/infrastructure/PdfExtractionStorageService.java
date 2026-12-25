package art.yesulin.pdfextraction.infrastructure;

import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.INVALID_PDF;
import static art.yesulin.pdfextraction.domain.PdfExtractionErrorCode.PDF_UPLOAD_NOT_READY;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.infrastructure.storage.S3PrivateObjects;
import art.yesulin.pdfextraction.application.DocumentPreviewTransferStorage;
import art.yesulin.pdfextraction.application.PdfExtractionResultParser;
import art.yesulin.pdfextraction.application.PdfExtractionStorage;
import art.yesulin.pdfextraction.application.ReviewOriginalMismatch;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ContentDisposition;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.s3.model.S3Exception;

/** PDF application 전용 저장소 어댑터. 공통 객체 접근 컴포넌트를 PDF 경로 계약에 맞춰 조합한다. */
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class PdfExtractionStorageService implements PdfExtractionStorage, DocumentPreviewTransferStorage {

    private static final String ROOT = "private/pdf-extractions/";

    private static final Duration WORKER_TRANSFER_TTL = Duration.ofMinutes(5);

    private final S3PrivateObjects objects;

    @Override
    public String canonicalOriginalKey(PdfExtractionJob job) {
        return objects.physicalKey(originalKey(job));
    }

    @Override
    public boolean containsPreview(PdfExtractionJob job) {
        return objects.containsExactKey(previewKey(job));
    }

    @Override
    public Optional<ObjectInfo> inspect(PdfExtractionJob job, File file) {
        return objects.inspectWithChecksum(transferKey(job, file)).map(meta -> new ObjectInfo(meta.contentType(),
                meta.size(), meta.base64Sha256() == null ? null
                        : HexFormat.of().formatHex(Base64.getDecoder().decode(meta.base64Sha256())), meta.etag()));
    }

    @Override
    public Optional<ObjectInfo> inspectInputForRecovery(PdfExtractionJob job) {
        try {
            return inspect(job, File.INPUT);
        } catch (S3Exception failure) {
            if (failure.statusCode() == 403) {
                // A missing input can give 403 without ListBucket. Conditional publication cannot overwrite it.
                return Optional.empty();
            }
            throw failure;
        }
    }

    @Override
    public Transfer read(PdfExtractionJob job, File file, ObjectInfo info) {
        String url = objects.downloadUrlIfMatch(transferKey(job, file), info.etag(), WORKER_TRANSFER_TTL);
        return new Transfer(url, "GET", Map.of("If-Match", info.etag()), info.size(), info.sha256());
    }

    @Override
    public Transfer writePdfOnce(PdfExtractionJob job, File file, long size, String sha256) {
        if (file == File.ORIGINAL) {
            throw new IllegalArgumentException("변환 작업은 원본에 쓸 수 없습니다.");
        }
        S3PrivateObjects.Upload upload = objects.createOnce(transferKey(job, file), "application/pdf", size,
                sha256, WORKER_TRANSFER_TTL);
        Map<String, String> headers = new HashMap<>(upload.headers());
        headers.put("Content-Length", Long.toString(size));
        return new Transfer(upload.url(), upload.method(), Map.copyOf(headers), size, sha256);
    }

    private String transferKey(PdfExtractionJob job, File file) {
        return switch (file) {
            case ORIGINAL -> originalKey(job);
            case PREVIEW -> previewKey(job);
            case INPUT -> sourceKey(job);
        };
    }

    @Override
    public UploadTarget prepare(PdfExtractionJob job) {
        S3PrivateObjects.Upload upload = objects.createOnce(originalKey(job), job.getFileMetadata().getContentType(),
                job.getSize(), job.getSourceSha256());
        return new UploadTarget(upload.url(), upload.method(), upload.expiresAt(), upload.headers());
    }

    @Override
    public void copyActorProfile(PdfExtractionJob job, String source) {
        if (!job.isActorProfile()) {
            throw new IllegalArgumentException("배우 프로필 작업만 PDF를 복사할 수 있습니다.");
        }
        String etag = objects.inspect(source)
                .filter(meta -> meta.size() == job.getSize() && "application/pdf".equals(meta.contentType()))
                .map(S3PrivateObjects.VerifiedMetadata::etag).filter(value -> !value.isBlank())
                .orElseThrow(() -> new BusinessException(INVALID_PDF, "점검 PDF를 확인할 수 없습니다."));
        objects.copyOnce(source, sourceKey(job), etag);
    }

    @Override
    public void verifySource(PdfExtractionJob job) {
        String key = originalKey(job);
        if (job.getFileKey() != null && !canonicalOriginalKey(job).equals(job.getFileKey())) {
            throw new ReviewOriginalMismatch(INVALID_PDF, "제출한 원본의 저장 경로가 일치하지 않습니다.");
        }
        S3PrivateObjects.VerifiedMetadata metadata = originalMetadata(job, key).orElseThrow(() ->
                new BusinessException(PDF_UPLOAD_NOT_READY, "PDF 업로드를 아직 확인하지 못했습니다."));
        if (metadata.size() != job.getSize() || !job.getFileMetadata().getContentType().equals(metadata.contentType())
                || !expectedChecksum(job, metadata)) {
            throw new ReviewOriginalMismatch(PDF_UPLOAD_NOT_READY, "PDF 업로드 정보가 일치하지 않습니다.");
        }
        verifyHeader(job, objects.readPrefix(key, 1024, metadata.etag()));
    }

    private Optional<S3PrivateObjects.VerifiedMetadata> originalMetadata(PdfExtractionJob job, String key) {
        if (job.getSourceSha256() == null) {
            return objects.inspect(key);
        }
        return objects.inspectWithChecksum(key);
    }

    private boolean expectedChecksum(PdfExtractionJob job, S3PrivateObjects.VerifiedMetadata metadata) {
        if (job.getSourceSha256() == null) {
            return true;
        }
        String checksum = Base64.getEncoder().encodeToString(HexFormat.of().parseHex(job.getSourceSha256()));
        return checksum.equals(metadata.base64Sha256());
    }

    private void verifyHeader(PdfExtractionJob job, byte[] header) {
        boolean recognized = switch (job.getFileMetadata().getType()) {
            case PDF -> new String(header, StandardCharsets.ISO_8859_1).contains("%PDF-");
            case HWP -> startsWith(header, HexFormat.of().parseHex("d0cf11e0a1b11ae1"));
            case DOCX, PPTX, HWPX -> startsWith(header, new byte[] {'P', 'K', 3, 4});
        };
        if (!recognized) {
            throw new ReviewOriginalMismatch(INVALID_PDF, "파일 내용이 제출 형식과 일치하지 않습니다.");
        }
    }

    private boolean startsWith(byte[] content, byte[] prefix) {
        return content.length >= prefix.length && Arrays.equals(content, 0, prefix.length, prefix, 0, prefix.length);
    }

    @Override
    public String extractionInputFileKey(PdfExtractionJob job) {
        if (job.requiresConversion()) {
            return objects.physicalKey(sourceKey(job));
        }
        return sourceFileKey(job);
    }

    @Override
    public void verifyPreview(PdfExtractionJob job, String digest) {
        String checksum = Base64.getEncoder().encodeToString(HexFormat.of().parseHex(digest));
        S3PrivateObjects.VerifiedMetadata file = objects.inspectWithChecksum(previewKey(job)).orElseThrow(() ->
                new BusinessException(PDF_UPLOAD_NOT_READY, "변환 PDF를 확인하지 못했습니다."));
        if (file.size() <= 0 || file.size() > PdfExtractionJob.MAX_FILE_BYTES
                || !"application/pdf".equals(file.contentType()) || !checksum.equals(file.base64Sha256())) {
            throw new BusinessException(INVALID_PDF, "변환 PDF 메타데이터가 일치하지 않습니다.");
        }
    }

    @Override
    public String originalDownloadUrl(PdfExtractionJob job) {
        String filename = job.getOriginalFilename().replace('/', '_').replace((char) 92, '_');
        String disposition = ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8)
                .build().toString();
        return objects.attachmentUrl(originalKey(job), disposition);
    }

    @Override
    public String sourceFileKey(PdfExtractionJob job) {
        return job.getFileKey() == null ? objects.physicalKey(originalKey(job)) : job.getFileKey();
    }

    @Override
    public String resultFileKey(PdfExtractionJob job) {
        return objects.physicalKey(resultRoot(job) + "result.json");
    }

    @Override
    public String imageFileKeyPrefix(PdfExtractionJob job) {
        return objects.physicalKey(imageRoot(job));
    }

    @Override
    public String sourceUrl(PdfExtractionJob job) {
        if (job.requiresConversion()) {
            return objects.downloadUrl(previewKey(job));
        }
        return objects.downloadUrl(sourceKey(job));
    }

    @Override
    public String imageUrl(PdfExtractionJob job, String imageFileKey) {
        String prefix = imageFileKeyPrefix(job);
        if (!imageFileKey.startsWith(prefix)) {
            throw new IllegalArgumentException("PDF 추출 이미지의 저장소 키가 올바르지 않습니다.");
        }
        return objects.downloadUrl(imageRoot(job) + imageFileKey.substring(prefix.length()));
    }

    @Override
    public Optional<byte[]> readImage(PdfExtractionJob job, String imageFileKey, int maxBytes) {
        String prefix = imageFileKeyPrefix(job);
        if (!imageFileKey.startsWith(prefix)) {
            throw new IllegalArgumentException("PDF 추출 이미지의 저장소 키가 올바르지 않습니다.");
        }
        return objects.readIfPresent(imageRoot(job) + imageFileKey.substring(prefix.length()), maxBytes);
    }

    @Override
    public int deleteAll(PdfExtractionJob job) {
        int deleted = 0;
        if (job.requiresConversion()) {
            deleted += objects.deleteAll(ROOT + "originals/" + scope(job) + job.getId() + "/");
            deleted += objects.deleteAll(ROOT + "previews/" + scope(job) + job.getId() + "/");
        }
        deleted += objects.deleteAll(ROOT + "inputs/" + scope(job) + job.getId() + "/");
        return deleted + objects.deleteAll(ROOT + "results/" + scope(job) + job.getId() + "/");
    }

    private String originalKey(PdfExtractionJob job) {
        if (job.requiresConversion()) {
            return ROOT + "originals/" + scope(job) + job.getId() + "/source." + job.getFileMetadata().getExtension();
        }
        return sourceKey(job);
    }

    private String previewKey(PdfExtractionJob job) {
        return ROOT + "previews/" + scope(job) + job.getId() + "/preview.pdf";
    }

    private String sourceKey(PdfExtractionJob job) {
        return ROOT + "inputs/" + scope(job) + job.getId() + "/source.pdf";
    }

    private String resultRoot(PdfExtractionJob job) {
        return ROOT + "results/" + scope(job) + job.getId() + "/" + PdfExtractionResultParser.PIPELINE_VERSION + "/";
    }

    private String scope(PdfExtractionJob job) {
        return job.getReviewId() == null ? "" : job.getReviewId() + "/";
    }

    private String imageRoot(PdfExtractionJob job) {
        return resultRoot(job) + "images/";
    }
}
