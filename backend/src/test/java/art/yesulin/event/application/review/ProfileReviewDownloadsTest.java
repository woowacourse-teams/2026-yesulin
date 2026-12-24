package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.review.ProfileReviewUpload.PDF;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import art.yesulin.event.application.review.AdminProfileReviewService.Document;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.StorageReadException;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.global.exception.BusinessException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ProfileReviewDownloadsTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(15);
    private static final StoredObjectMetadata EXPECTED = new StoredObjectMetadata(PDF, 3);

    private final ObjectStorage storage = mock(ObjectStorage.class);
    private final ProfileReviewDownloads downloads = new ProfileReviewDownloads(storage);
    private final ProfileReviewUpload upload = new ProfileReviewUpload(1, 2, "actor.pdf", PDF, EXPECTED.size());
    private final Document document = new Document(7, upload);

    @Test
    void singleAndArchiveOnlyUseDownloadReads() throws IOException {
        byte[] content = {1, 2, 3};
        when(storage.downloadExact(upload.objectKey(), EXPECTED, TIMEOUT)).thenReturn(Optional.of(content));

        assertArrayEquals(content, downloads.read(document));
        downloads.writeArchive(List.of(document), new ByteArrayOutputStream());

        verify(storage, times(2)).downloadExact(upload.objectKey(), EXPECTED, TIMEOUT);
        verifyNoMoreInteractions(storage);
    }

    @Test
    void storageFailureNeverFallsBackToVerification() {
        when(storage.downloadExact(upload.objectKey(), EXPECTED, TIMEOUT))
                .thenThrow(new StorageReadException(503, new IOException()));

        BusinessException error = assertThrows(BusinessException.class, () -> downloads.read(document));

        assertEquals(PDF_UNAVAILABLE, error.getErrorCode());
        verify(storage).downloadExact(upload.objectKey(), EXPECTED, TIMEOUT);
        verifyNoMoreInteractions(storage);
    }
}
