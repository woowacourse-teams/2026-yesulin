package art.yesulin.event.application.registration;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import art.yesulin.file.application.storage.ObjectUpload;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.support.FakeObjectStorage;
import java.io.ByteArrayInputStream;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class EventRegistrationPhotoStorageTest {

    private static final String KEY = "registration/photo";
    private static final String JPEG = "image/jpeg";
    private static final String WEBP = "image/webp";

    private final FakeObjectStorage storage = spy(new FakeObjectStorage());
    private final EventRegistrationPhotoStorage photos = new EventRegistrationPhotoStorage(storage, Clock.systemUTC());

    @Test
    @DisplayName("명함 검증은 앞 12바이트만 요청하고 내려받기는 원본을 보존한다")
    void checksPrefixAndDownloadsOriginal() {
        byte[] original = upload(WEBP, "524946460000000057454250112233445566");

        assertTrue(photos.confirm(KEY, WEBP, original.length));
        verify(storage).readPrefix(KEY, new StoredObjectMetadata(WEBP, original.length), 12, Duration.ofSeconds(2));
        verify(storage, never()).read(KEY);
        assertArrayEquals(original, photos.read(KEY).orElseThrow().bytes());
    }

    @Test
    @DisplayName("12바이트보다 짧은 JPEG와 PNG도 기존 서명 규칙을 따른다")
    void acceptsShortSignatures() {
        upload(JPEG, "ffd8ff");
        assertTrue(photos.confirm(KEY, JPEG, 3));
        upload("image/png", "89504e470d0a1a0a");
        assertTrue(photos.confirm(KEY, "image/png", 8));
    }

    @Test
    @DisplayName("잘린 WebP와 확장자만 바꾼 사진을 거절한다")
    void rejectsInvalidSignatures() {
        upload(WEBP, "5249464600000000574542");
        assertFalse(photos.confirm(KEY, WEBP, 11));
        upload(JPEG, "89504e470d0a1a0a");
        assertFalse(photos.confirm(KEY, JPEG, 8));
    }

    @Test
    @DisplayName("업로드가 없으면 파일 내용을 요청하지 않는다")
    void skipsMissingPhoto() {
        assertFalse(photos.confirm(KEY, JPEG, 30));
        verify(storage).inspectOnce(KEY, Duration.ofSeconds(2));
        verifyNoMoreInteractions(storage);
    }

    @Test
    @DisplayName("크기나 형식이 다르면 파일 내용을 요청하지 않는다")
    void rejectsMismatchedMetadataBeforeRead() {
        upload(JPEG, "ffd8ff");
        clearInvocations(storage);
        assertFalse(photos.confirm(KEY, JPEG, 4));
        assertFalse(photos.confirm(KEY, WEBP, 3));
        verify(storage, times(2)).inspectOnce(KEY, Duration.ofSeconds(2));
        verifyNoMoreInteractions(storage);
    }

    private byte[] upload(String type, String hex) {
        byte[] bytes = HexFormat.of().parseHex(hex);
        storage.put(KEY, new ObjectUpload(type, null, bytes.length, new ByteArrayInputStream(bytes)));
        return bytes;
    }
}
