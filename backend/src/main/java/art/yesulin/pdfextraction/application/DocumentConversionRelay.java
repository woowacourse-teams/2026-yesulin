package art.yesulin.pdfextraction.application;

import art.yesulin.pdfextraction.domain.DocumentConversionOutbox;
import art.yesulin.pdfextraction.domain.DocumentConversionOutbox.BackfillCandidate;
import art.yesulin.pdfextraction.domain.PdfSourceFileType;
import java.time.Clock;
import java.time.Instant;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionRelay {

    private final DocumentConversionOutbox outbox;
    private final DocumentConversionQueue queue;
    private final Clock clock;
    private final Map<PdfSourceFileType, String> cursors = new EnumMap<>(PdfSourceFileType.class);

    public void publishDue() {
        for (String jobId : outbox.due(clock.instant())) {
            if (!publish(jobId)) {
                return;
            }
        }
    }

    private boolean publish(String jobId) {
        Instant now = clock.instant();
        String token = UUID.randomUUID().toString();
        if (outbox.claim(jobId, token, now, now.plusSeconds(30)) == 0) {
            return true;
        }
        try {
            outbox.claimedGeneration(jobId, token).ifPresent(generation -> queue.send(jobId, generation));
        } catch (RuntimeException failure) {
            log.warn("PDF_FLOW stage=CONVERSION_SEND_UNCONFIRMED jobId={} cause={}",
                    jobId, failure.getClass().getSimpleName());
            return false;
        }
        log.debug("PDF_FLOW stage=CONVERSION_QUEUE_ACCEPTED jobId={}", jobId);
        outbox.acknowledge(jobId, token, clock.instant());
        return true;
    }

    public void backfill() {
        for (PdfSourceFileType type : PdfSourceFileType.values()) {
            if (type != PdfSourceFileType.PDF) {
                backfillPage(type);
            }
        }
    }

    private void backfillPage(PdfSourceFileType type) {
        List<BackfillCandidate> page = outbox.backfillPage(type.name(), cursors.getOrDefault(type, ""));
        if (page.isEmpty()) {
            cursors.remove(type);
            return;
        }
        page.stream().filter(row -> row.getExistingId() == null)
                .forEach(row -> outbox.enqueue(row.getJobId(), clock.instant()));
        cursors.put(type, page.getLast().getJobId());
    }
}
