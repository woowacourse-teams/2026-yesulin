package art.yesulin.event.application.registration;

import art.yesulin.event.domain.registration.EventRegistration;
import art.yesulin.event.domain.registration.EventRegistrationPhotoDeletion;
import art.yesulin.event.domain.registration.EventRegistrationPhotoDeletionRepository;
import art.yesulin.event.domain.registration.EventRegistrationPhotoUpload;
import art.yesulin.event.domain.registration.EventRegistrationPhotoUploadRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

@Slf4j
@Component
public class EventRegistrationPhotoCleanup {

    private static final Duration UNCLAIMED_RETENTION = Duration.ofDays(1);
    private static final int BATCH_SIZE = 200;

    private final EventRegistrationPhotoDeletionRepository deletions;
    private final EventRegistrationPhotoUploadRepository uploads;
    private final EventRegistrationPhotoStorage storage;
    private final TaskExecutor executor;
    private final TransactionTemplate transaction;
    private final Clock clock;

    public EventRegistrationPhotoCleanup(
            EventRegistrationPhotoDeletionRepository deletions,
            EventRegistrationPhotoUploadRepository uploads,
            EventRegistrationPhotoStorage storage,
            @Qualifier("applicationTaskExecutor") TaskExecutor executor,
            PlatformTransactionManager transactionManager,
            Clock clock
    ) {
        this.deletions = deletions;
        this.uploads = uploads;
        this.storage = storage;
        this.executor = executor;
        this.transaction = new TransactionTemplate(transactionManager);
        this.transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        this.clock = clock;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void schedule(List<EventRegistration> registrations) {
        Instant now = clock.instant();
        List<EventRegistrationPhotoDeletion> pending = registrations.stream()
                .map(EventRegistration::getPhotoKey)
                .filter(Objects::nonNull)
                .map(key -> new EventRegistrationPhotoDeletion(key, now))
                .toList();
        if (!pending.isEmpty()) {
            submitAfterCommit(deletions.saveAll(pending));
        }
    }

    private void submitAfterCommit(List<EventRegistrationPhotoDeletion> pending) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                submit(pending);
            }
        });
    }

    private void submit(List<EventRegistrationPhotoDeletion> pending) {
        try {
            executor.execute(() -> pending.forEach(this::deletePhoto));
        } catch (TaskRejectedException exception) {
            log.warn("참가 신청 사진 삭제 실행 거절, 다음 정리로 이월: {}건", pending.size());
        }
    }

    @Transactional(propagation = Propagation.NEVER)
    public int sweep() {
        PageRequest limit = PageRequest.of(0, BATCH_SIZE);
        List<EventRegistrationPhotoDeletion> pending = deletions.findAllByOrderByQueuedAtAscIdAsc(limit);
        List<EventRegistrationPhotoUpload> expired = uploads.findAllByCreatedAtBeforeOrderByIdAsc(
                clock.instant().minus(UNCLAIMED_RETENTION), limit);
        int reservedForExpired = Math.min(expired.size(), BATCH_SIZE / 2);
        int retries = Math.min(pending.size(), BATCH_SIZE - reservedForExpired);
        int removed = pending.stream().limit(retries).mapToInt(this::deletePhoto).sum();
        return removed + expired.stream().limit(BATCH_SIZE - retries).mapToInt(this::deleteExpired).sum();
    }

    private int deleteExpired(EventRegistrationPhotoUpload candidate) {
        Optional<EventRegistrationPhotoDeletion> pending = transaction.execute(status ->
                uploads.findForUpdate(candidate.getId()).map(this::queueExpired));
        return pending.map(this::deletePhoto).orElse(0);
    }

    private EventRegistrationPhotoDeletion queueExpired(EventRegistrationPhotoUpload upload) {
        uploads.delete(upload);
        return deletions.save(new EventRegistrationPhotoDeletion(upload.getObjectKey(), clock.instant()));
    }

    private int deletePhoto(EventRegistrationPhotoDeletion pending) {
        boolean deleted = storage.tryDelete(pending.getObjectKey());
        try {
            return transaction.execute(status -> recordResult(pending.getId(), deleted));
        } catch (RuntimeException exception) {
            log.warn("참가 신청 사진 삭제 결과 기록 실패: {}", exception.getClass().getSimpleName());
            return 0;
        }
    }

    private int recordResult(long id, boolean deleted) {
        if (deleted) {
            return deletions.finish(id);
        }
        deletions.moveToBack(id, clock.instant());
        return 0;
    }
}
