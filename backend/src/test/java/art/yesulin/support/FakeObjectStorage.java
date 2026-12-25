package art.yesulin.support;

import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.ObjectUpload;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.file.application.storage.StoredObjectContent;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

public class FakeObjectStorage implements ObjectStorage {

    private static final Instant EXPIRES_AT = Instant.parse("2030-01-01T00:00:00Z");

    private final Set<String> createOnlyUrls = ConcurrentHashMap.newKeySet();
    private final Map<String, String> uploadTargets = new ConcurrentHashMap<>();
    private final Map<String, StoredObjectContent> objects = new ConcurrentHashMap<>();
    private final AtomicBoolean failNextDelete = new AtomicBoolean();
    private final Map<String, String> dispositions = new ConcurrentHashMap<>();
    private final Map<String, String> cacheControls = new ConcurrentHashMap<>();

    @Override
    public PresignedUpload createUpload(String objectKey, String contentType, long size) {
        String uploadUrl = "https://storage.test/uploads/" + objectKey;
        uploadTargets.put(uploadUrl, objectKey);
        return new PresignedUpload(uploadUrl, "PUT", EXPIRES_AT, Map.of("Content-Type", contentType));
    }

    @Override
    public PresignedUpload createUploadIfAbsent(String objectKey, String contentType) {
        String url = "https://storage.test/create/" + objectKey;
        uploadTargets.put(url, objectKey);
        createOnlyUrls.add(url);
        return new PresignedUpload(url, "PUT", EXPIRES_AT, Map.of("Content-Type", contentType, "If-None-Match", "*"));
    }

    @Override
    public PresignedUpload createUploadIfAbsent(String objectKey, String contentType, long size) {
        PresignedUpload target = createUploadIfAbsent(objectKey, contentType);
        return new PresignedUpload(target.url(), target.method(), Instant.now().plusSeconds(600), target.headers());
    }

    @Override
    public Optional<byte[]> readExact(String key, StoredObjectMetadata expected, Duration timeout) {
        return copyRange(key, expected, Math.toIntExact(expected.size()));
    }

    @Override
    public Optional<byte[]> downloadExact(String key, StoredObjectMetadata expected, Duration timeout) {
        return copyRange(key, expected, Math.toIntExact(expected.size()));
    }

    @Override
    public void put(String objectKey, ObjectUpload upload) {
        try {
            byte[] bytes = upload.content().readNBytes(Math.toIntExact(upload.size()));
            objects.put(objectKey, new StoredObjectContent(upload.contentType(), bytes));
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    @Override
    public void replaceHeaders(String objectKey, String contentType, String contentDisposition, String cacheControl) {
        StoredObjectContent object = objects.get(objectKey);
        if (object == null) {
            throw new IllegalStateException("없는 객체의 헤더는 바꿀 수 없습니다.");
        }
        objects.put(objectKey, new StoredObjectContent(contentType, object.bytes()));
        if (contentDisposition == null) {
            dispositions.remove(objectKey);
        } else {
            dispositions.put(objectKey, contentDisposition);
        }
        cacheControls.put(objectKey, cacheControl);
    }

    @Override
    public Optional<StoredObjectMetadata> inspect(String objectKey) {
        return metadata(objectKey);
    }

    @Override
    public Optional<StoredObjectMetadata> inspectOnce(String objectKey, Duration timeout) {
        return metadata(objectKey);
    }

    private Optional<StoredObjectMetadata> metadata(String objectKey) {
        return Optional.ofNullable(objects.get(objectKey))
                .map(object -> new StoredObjectMetadata(object.contentType(), object.bytes().length));
    }

    @Override
    public Optional<byte[]> readPrefix(
            String objectKey, StoredObjectMetadata expected, int maxBytes, Duration timeout
    ) {
        return copyRange(objectKey, expected, maxBytes);
    }

    private Optional<byte[]> copyRange(String objectKey, StoredObjectMetadata expected, int maxBytes) {
        return Optional.ofNullable(objects.get(objectKey))
                .filter(object -> maxBytes > 0 && expected.size() > 0 && expected.size() == object.bytes().length)
                .filter(object -> expected.contentType().equalsIgnoreCase(object.contentType()))
                .map(object -> Arrays.copyOf(object.bytes(), Math.min(maxBytes, object.bytes().length)));
    }

    @Override
    public Optional<StoredObjectContent> read(String objectKey) {
        return Optional.ofNullable(objects.get(objectKey));
    }

    @Override
    public void delete(String objectKey) {
        if (failNextDelete.getAndSet(false)) {
            throw new IllegalStateException("테스트 저장소 삭제 실패");
        }
        objects.remove(objectKey);
    }

    @Override
    public String toPublicUrl(String objectKey) {
        return "https://cdn.test/assets/" + objectKey.replaceFirst("^public/", "");
    }

    @Override
    public String createDownloadUrl(String objectKey) {
        return "https://storage.test/downloads/" + objectKey;
    }

    public void upload(String uploadUrl, String contentType, long size) {
        upload(uploadUrl, contentType, new byte[Math.toIntExact(size)]);
    }

    public void upload(String uploadUrl, String contentType, byte[] content) {
        String key = uploadTargets.get(uploadUrl);
        if (key == null) {
            throw new IllegalArgumentException("발급되지 않은 업로드 URL입니다.");
        }
        storeUpload(uploadUrl, key, new StoredObjectContent(contentType, content.clone()));
        cacheControls.remove(key);
    }

    private void storeUpload(String url, String key, StoredObjectContent content) {
        if (!createOnlyUrls.contains(url)) {
            objects.put(key, content);
            return;
        }
        if (objects.putIfAbsent(key, content) != null) {
            throw new IllegalStateException("이미 저장한 파일입니다.");
        }
    }

    public String cacheControl(String objectKey) {
        return cacheControls.get(objectKey);
    }

    public void failNextDelete() {
        failNextDelete.set(true);
    }

    public String contentDisposition(String objectKey) {
        return dispositions.get(objectKey);
    }

    public boolean contains(String objectKey) {
        return objects.containsKey(objectKey);
    }

    public int objectCount() {
        return objects.size();
    }
}
