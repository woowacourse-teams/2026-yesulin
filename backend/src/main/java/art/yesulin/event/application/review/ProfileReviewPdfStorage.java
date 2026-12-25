package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.review.ProfileReviewUpload.PDF;

import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.StorageReadException;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.exception.BusinessException;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
class ProfileReviewPdfStorage {

    private static final Duration READ_TIMEOUT = Duration.ofSeconds(5);
    private static final int VERIFY_SECONDS = 8;
    private final ObjectStorage storage;
    private final ThreadPoolExecutor checks = new ThreadPoolExecutor(
            2, 2, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(8),
            Thread.ofPlatform().daemon().name("profile-pdf-", 0).factory());

    @PreDestroy
    void stop() {
        checks.shutdownNow();
    }

    PresignedUpload prepare(ProfileReviewUpload upload) {
        return storage.createUploadIfAbsent(upload.objectKey(), PDF, upload.getSizeBytes());
    }

    void verify(ProfileReviewUpload upload) {
        if (!await(submit(upload))) {
            throw ProfileReviewUpload.unavailable();
        }
    }

    private Future<Boolean> submit(ProfileReviewUpload upload) {
        try {
            return checks.submit(() -> readable(upload));
        } catch (RejectedExecutionException exception) {
            throw unavailable("queue", exception);
        }
    }

    private boolean readable(ProfileReviewUpload upload) {
        StoredObjectMetadata expected = new StoredObjectMetadata(PDF, upload.getSizeBytes());
        return storage.readExact(upload.objectKey(), expected, READ_TIMEOUT)
                .filter(bytes -> bytes.length == expected.size())
                .filter(ProfileReviewPdf::readable)
                .isPresent();
    }

    private boolean await(Future<Boolean> check) {
        try {
            return check.get(VERIFY_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw unavailable("verify", exception);
        } catch (TimeoutException exception) {
            throw unavailable("verify", exception);
        } catch (ExecutionException exception) {
            throw failure(exception.getCause());
        } finally {
            check.cancel(true);
        }
    }

    private RuntimeException failure(Throwable cause) {
        if (cause instanceof TemporaryStorageException || cause instanceof StoragePoolTimeoutException
                || cause instanceof StorageReadException) {
            return unavailable("read", cause);
        }
        if (cause instanceof RuntimeException failure) {
            return failure;
        }
        if (cause instanceof Error error) {
            throw error;
        }
        return new IllegalStateException(cause);
    }

    private BusinessException unavailable(String stage, Throwable cause) {
        String category = cause.getClass().getSimpleName();
        if (cause instanceof StorageReadException failure) {
            category += "-" + failure.status();
        }
        log.warn("점검 PDF 확인 실패 stage={} category={}", stage, category);
        BusinessException error = new BusinessException(PDF_UNAVAILABLE, "PDF를 확인할 수 없습니다. 잠시 후 다시 신청해 주세요.");
        error.initCause(cause);
        return error;
    }
}
