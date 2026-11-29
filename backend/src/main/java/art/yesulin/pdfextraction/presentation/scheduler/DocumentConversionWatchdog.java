package art.yesulin.pdfextraction.presentation.scheduler;

import art.yesulin.pdfextraction.application.DocumentConversionRecovery;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Profile("!test")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionWatchdog {

    private final PdfExtractionJobRepository jobs;
    private final DocumentConversionRecovery recovery;
    private final Clock clock;

    private final ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();

    @PostConstruct
    public void start() {
        scheduler.setThreadNamePrefix("document-conversion-recovery-");
        scheduler.initialize();
        scheduler.scheduleWithFixedDelay(this::checkDue, Duration.ofSeconds(10));
    }

    @PreDestroy
    public void stop() {
        scheduler.shutdown();
    }

    private void checkDue() {
        for (var item : jobs.dueConversions(clock.instant())) {
            try {
                recovery.check(item.getId(), item.getDueAt());
            } catch (RuntimeException failure) {
                jobs.deferConversion(item.getId(), item.getDueAt(), clock.instant().plusSeconds(30));
                log.warn("PDF_FLOW stage=CONVERSION_CHECK_UNCONFIRMED jobId={} cause={}",
                        item.getId(), failure.getClass().getSimpleName());
            }
        }
    }
}
