package art.yesulin.pdfextraction.presentation.scheduler;

import art.yesulin.pdfextraction.application.DocumentConversionRelay;
import art.yesulin.pdfextraction.presentation.event.DocumentConversionRequestedListener.OutboxReady;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
@Profile("!test")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionScheduler {

    private final DocumentConversionRelay relay;
    private final ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();

    private final AtomicBoolean wakeScheduled = new AtomicBoolean();

    @TransactionalEventListener
    public void afterCommit(OutboxReady ignored) {
        if (wakeScheduled.compareAndSet(false, true)) {
            scheduler.execute(this::dispatch);
        }
    }

    private void dispatch() {
        wakeScheduled.set(false);
        relay.publishDue();
    }

    @PostConstruct
    public void start() {
        scheduler.setThreadNamePrefix("document-conversion-relay-");
        scheduler.initialize();
        scheduler.scheduleWithFixedDelay(relay::publishDue, Duration.ofSeconds(1));
        scheduler.scheduleWithFixedDelay(relay::backfill, Duration.ofSeconds(30));
    }

    @PreDestroy
    public void stop() {
        scheduler.shutdown();
    }
}
