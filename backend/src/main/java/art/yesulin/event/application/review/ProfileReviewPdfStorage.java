package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.review.ProfileReviewUpload.PDF;

import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.global.exception.BusinessException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
class ProfileReviewPdfStorage {

    private static final Duration TIMEOUT = Duration.ofSeconds(3);
    private static final Pattern HEADER = Pattern.compile("%PDF-(?:1\\.[0-7]|2\\.0)[\\r\\n]");
    private static final Pattern TRAILER = Pattern.compile("startxref\\s+(\\d{1,10})\\s+%%EOF\\s*\\z");

    private final ObjectStorage storage;

    PresignedUpload prepare(ProfileReviewUpload upload) {
        return storage.createUploadIfAbsent(upload.objectKey(), PDF, upload.getSizeBytes());
    }

    void verify(ProfileReviewUpload upload) {
        StoredObjectMetadata expected = new StoredObjectMetadata(PDF, upload.getSizeBytes());
        try {
            if (!matches(upload.objectKey(), expected)) {
                throw ProfileReviewUpload.unavailable();
            }
        } catch (BusinessException exception) {
            throw exception;
        } catch (RuntimeException exception) {
            throw new BusinessException(PDF_UNAVAILABLE, "PDF를 확인할 수 없습니다. 잠시 후 다시 신청해 주세요.");
        }
    }

    private boolean matches(String key, StoredObjectMetadata expected) {
        return storage.inspectOnce(key, TIMEOUT).filter(expected::equals).isPresent()
                && storage.readPrefix(key, expected, 16, TIMEOUT).map(this::text)
                .filter(header -> HEADER.matcher(header).lookingAt()).isPresent()
                && storage.readSuffix(key, expected, 1024, TIMEOUT).map(this::text)
                .filter(tail -> hasTrailer(tail, expected.size())).isPresent();
    }

    private boolean hasTrailer(String tail, long size) {
        Matcher trailer = TRAILER.matcher(tail);
        if (!trailer.find()) {
            return false;
        }
        long offset = Long.parseLong(trailer.group(1));
        return offset >= 9 && offset < size - tail.length() + trailer.start();
    }

    private String text(byte[] bytes) {
        return new String(bytes, StandardCharsets.ISO_8859_1);
    }
}
