package art.yesulin.pdfextraction.presentation.event;

import art.yesulin.pdfextraction.application.PdfExtractionUploadedEvent;
import art.yesulin.pdfextraction.domain.DocumentConversionOutbox;
import java.time.Clock;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class DocumentConversionRequestedListener {

    private final DocumentConversionOutbox outbox;
    private final Clock clock;
    private final ApplicationEventPublisher events;

    @EventListener
    @Transactional(propagation = Propagation.MANDATORY)
    public void uploaded(PdfExtractionUploadedEvent event) {
        if (outbox.enqueue(event.jobId(), clock.instant()) > 0) {
            events.publishEvent(OutboxReady.INSTANCE);
        }
    }

    public enum OutboxReady {
        INSTANCE
    }
}
