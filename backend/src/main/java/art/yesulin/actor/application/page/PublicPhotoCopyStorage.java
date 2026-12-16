package art.yesulin.actor.application.page;

import art.yesulin.actor.domain.photolibrary.PhotoPublicCopyDeletion;
import art.yesulin.actor.domain.photolibrary.PhotoPublicCopyDeletionRepository;
import art.yesulin.actor.domain.photolibrary.PhotoPublicCopyRules;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.file.application.storage.PublicObjectCache;
import art.yesulin.file.application.storage.StoredObjectContent;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import java.time.Clock;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 배우 페이지 공개 사진 사본을 저장소에 둔다. 공개 경로({@code public/files/actor-pages/})는 공연 포스터와 같은 {@code files}
 * CDN 동작으로 제공한다. 사본은 비공개 전환·잠금·사진 비공개·삭제로 지워지는 객체라 오래 캐시하지 않고, 지울 때 CDN 캐시
 * 무효화도 요청한다.
 */
@Slf4j
@Component
public class PublicPhotoCopyStorage {

    /** 사본을 지운 뒤 무효화가 없어도 늦어도 10분 안에 CDN에서 사라지게 한다. */
    public static final String CACHE_CONTROL = "public, max-age=600";

    private static final DateTimeFormatter KEY_DATE = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);
    private static final String KEY_FORMAT = "public/files/actor-pages/%s/%s";

    private final ObjectStorage storage;
    private final PublicObjectCache cache;
    private final PhotoPublicCopyDeletionRepository deletions;
    private final TaskExecutor cleanupExecutor;
    private final Clock clock;

    public PublicPhotoCopyStorage(
            ObjectStorage storage,
            PublicObjectCache cache,
            PhotoPublicCopyDeletionRepository deletions,
            @Qualifier("applicationTaskExecutor") TaskExecutor cleanupExecutor,
            Clock clock
    ) {
        this.storage = storage;
        this.cache = cache;
        this.deletions = deletions;
        this.cleanupExecutor = cleanupExecutor;
        this.clock = clock;
    }

    public PreparedCopy prepare(long size) {
        String objectKey = KEY_FORMAT.formatted(KEY_DATE.format(clock.instant()), UUID.randomUUID());
        return new PreparedCopy(objectKey, storage.createUpload(objectKey, PhotoPublicCopyRules.CONTENT_TYPE, size));
    }

    /**
     * 브라우저가 약속한 크기의 JPEG를 올렸는지 확인하고 짧은 캐시 설정을 붙인다.
     *
     * @return 아직 올라오지 않았거나 형식·크기·내용이 다르면 false
     */
    public boolean confirm(String objectKey, long size) {
        Optional<StoredObjectMetadata> stored = storage.inspect(objectKey);
        if (stored.isEmpty() || stored.get().size() != size) {
            return false;
        }
        return applyHeaders(objectKey, stored.get());
    }

    /** 이미 확정한 사본을 같은 주소로 다시 올렸을 때 캐시 설정을 다시 붙인다. */
    public boolean reconfirm(String objectKey) {
        return storage.inspect(objectKey).map(stored -> applyHeaders(objectKey, stored)).orElse(false);
    }

    public String publicUrl(String objectKey) {
        return storage.toPublicUrl(objectKey);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void scheduleDeletion(Collection<String> objectKeys) {
        if (objectKeys.isEmpty()) {
            return;
        }
        List<String> targets = List.copyOf(objectKeys);
        recordDeletions(targets);
        startCleanupAfterCommit(targets);
    }

    private void recordDeletions(List<String> targets) {
        targets.stream().filter(key -> !deletions.existsByObjectKey(key))
                .forEach(key -> deletions.save(new PhotoPublicCopyDeletion(key, clock.instant())));
    }

    private void startCleanupAfterCommit(List<String> targets) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                submitCleanup(targets);
            }
        });
    }

    private void submitCleanup(List<String> targets) {
        try {
            cleanupExecutor.execute(() -> deleteQueuedCopies(targets));
        } catch (TaskRejectedException exception) {
            log.warn("공개 사본 정리 실행 대기: {}개", targets.size());
        }
    }

    public int deleteQueuedCopies(Collection<String> objectKeys) {
        List<String> deleted = objectKeys.stream().filter(this::tryDelete).toList();
        if (deleted.isEmpty()) {
            return 0;
        }
        return completeDeletions(deleted);
    }

    private int completeDeletions(List<String> deleted) {
        try {
            cache.evict(deleted);
            return deletions.removeByObjectKeys(deleted);
        } catch (RuntimeException exception) {
            log.warn("공개 사본 정리 결과 처리 실패: {}개", deleted.size(), exception);
            return 0;
        }
    }

    /** 지우지 못해도 요청을 실패시키지 않는다. 정리 작업이 다시 시도할 수 있게 결과를 알려 준다. */
    public boolean tryDelete(String objectKey) {
        try {
            storage.delete(objectKey);
            return true;
        } catch (RuntimeException exception) {
            log.warn("배우 페이지 사진 사본 삭제 실패: {} {}", objectKey, exception.getClass().getSimpleName());
            return false;
        }
    }

    private boolean applyHeaders(String objectKey, StoredObjectMetadata stored) {
        if (!PhotoPublicCopyRules.isAcceptedType(stored.contentType())) {
            return false;
        }
        Optional<StoredObjectContent> content = storage.read(objectKey);
        if (content.isEmpty() || !PhotoPublicCopyRules.startsLikeJpeg(content.get().bytes())) {
            return false;
        }
        storage.replaceHeaders(objectKey, PhotoPublicCopyRules.CONTENT_TYPE, null, CACHE_CONTROL);
        return true;
    }

    public record PreparedCopy(String objectKey, PresignedUpload upload) {
    }
}
