package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;

import art.yesulin.event.application.review.AdminProfileReviewService.Document;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.StorageReadException;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.exception.BusinessException;
import java.io.IOException;
import java.io.OutputStream;
import java.time.Duration;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;

@Component
@RequiredArgsConstructor
public class ProfileReviewDownloads {

    private static final Duration READ_TIMEOUT = Duration.ofSeconds(15);
    private final ObjectStorage storage;

    public byte[] read(Document document) {
        ProfileReviewUpload upload = document.upload();
        StoredObjectMetadata metadata = new StoredObjectMetadata(ProfileReviewUpload.PDF, upload.getSizeBytes());
        try {
            return storage.downloadExact(upload.objectKey(), metadata, READ_TIMEOUT)
                    .filter(bytes -> bytes.length == metadata.size())
                    .orElseThrow(this::unavailable);
        } catch (StorageReadException | TemporaryStorageException | StoragePoolTimeoutException exception) {
            throw unavailable();
        }
    }

    private BusinessException unavailable() {
        return new BusinessException(PDF_UNAVAILABLE, "신청한 PDF를 내려받을 수 없습니다. 잠시 후 다시 시도해 주세요.");
    }

    public void writeArchive(List<Document> documents, OutputStream output) throws IOException {
        try (Archive archive = new Archive(output)) {
            for (Document document : documents) {
                archive.add(document.filename(), read(document));
            }
            archive.complete();
        }
    }

    private static final class Archive extends ZipOutputStream {

        private boolean complete;

        private Archive(OutputStream output) {
            super(StreamUtils.nonClosing(output));
        }

        private void add(String filename, byte[] bytes) throws IOException {
            ZipEntry entry = new ZipEntry(filename);
            CRC32 checksum = new CRC32();
            checksum.update(bytes);
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(bytes.length);
            entry.setCrc(checksum.getValue());
            putNextEntry(entry);
            write(bytes);
            closeEntry();
        }

        private void complete() {
            complete = true;
        }

        @Override
        public void finish() throws IOException {
            if (complete) {
                super.finish();
            }
        }
    }
}
