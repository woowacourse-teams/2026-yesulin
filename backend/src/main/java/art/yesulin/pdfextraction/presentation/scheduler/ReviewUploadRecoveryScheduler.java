package art.yesulin.pdfextraction.presentation.scheduler;

import art.yesulin.pdfextraction.application.ReviewUploadRecovery;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.core.LockConfiguration;
import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.core.SimpleLock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("!test")
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
@RequiredArgsConstructor
@Slf4j
public class ReviewUploadRecoveryScheduler {

    private final ReviewUploadRecovery recovery;
    private final LockProvider lockProvider;
    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("review-original-recovery").factory()
    );

    @PostConstruct
    void start() {
        executor.scheduleWithFixedDelay(this::run, 15, 15, TimeUnit.SECONDS);
    }

    @PreDestroy
    void stop() {
        executor.shutdownNow();
    }

    private void run() {
        try {
            LockConfiguration configuration = new LockConfiguration(
                    Instant.now(), "reviewOriginalRecovery", Duration.ofMinutes(5), Duration.ZERO
            );
            lockProvider.lock(configuration).ifPresent(this::processLocked);
        } catch (RuntimeException exception) {
            log.warn("지원서 원본 접수 점검 중단 reason={}", exception.getClass().getSimpleName());
        }
    }

    private void processLocked(SimpleLock lock) {
        try {
            recovery.recoverDue();
        } finally {
            lock.unlock();
        }
    }
}
