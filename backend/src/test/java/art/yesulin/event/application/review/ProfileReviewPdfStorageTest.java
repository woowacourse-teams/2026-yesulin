package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.StorageReadException;
import art.yesulin.global.exception.BusinessException;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.io.IOException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

class ProfileReviewPdfStorageTest {

    private final ObjectStorage storage = mock(ObjectStorage.class);
    private final ProfileReviewPdfStorage verifier = new ProfileReviewPdfStorage(storage);
    private final ProfileReviewUpload upload = new ProfileReviewUpload(1, 2, "profile.pdf", "application/pdf", 128);

    @AfterEach
    void stop() {
        verifier.stop();
    }

    @Test
    void logsOnlyStageAndCategoryForStorageErrors() {
        Logger logger = (Logger) LoggerFactory.getLogger(ProfileReviewPdfStorage.class);
        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        logger.addAppender(logs);
        try {
            checkStorageFailure(logs);
        } finally {
            logger.detachAppender(logs);
            logs.stop();
        }
    }

    private void checkStorageFailure(ListAppender<ILoggingEvent> logs) {
        String sensitive = upload.objectKey() + "?X-Amz-Signature=test-only";
        StorageReadException denied = new StorageReadException(403, new IOException(sensitive));
        assertUnavailable(denied);
        assertUnavailable(new StoragePoolTimeoutException(new IOException(sensitive)));
        assertEquals(2, logs.list.size());
        assertSafeLog(logs.list.getFirst(), "StorageReadException-403");
        assertSafeLog(logs.list.getLast(), "StoragePoolTimeoutException");
    }

    private void assertSafeLog(ILoggingEvent log, String category) {
        String message = log.getFormattedMessage();
        assertTrue(message.contains("stage=read category=" + category));
        assertFalse(message.contains(upload.getUploadKey()));
        assertFalse(message.contains("X-Amz-Signature"));
        assertNull(log.getThrowableProxy());
    }

    private void assertUnavailable(RuntimeException failure) {
        doThrow(failure).when(storage).readExact(any(), any(), any());
        BusinessException result = assertThrows(BusinessException.class, () -> verifier.verify(upload));
        assertEquals(PDF_UNAVAILABLE, result.getErrorCode());
        assertSame(failure, result.getCause());
        assertFalse(result.getMessage().contains(upload.getUploadKey()));
    }

    @Test
    void programmingFailureIsNotReportedAsStorageOutage() {
        IllegalStateException bug = new IllegalStateException("internal");
        when(storage.readExact(any(), any(), any())).thenThrow(bug);
        assertSame(bug, assertThrows(IllegalStateException.class, () -> verifier.verify(upload)));
    }
}
