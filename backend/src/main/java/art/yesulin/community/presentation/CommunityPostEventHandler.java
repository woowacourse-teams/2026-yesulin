package art.yesulin.community.presentation;

import art.yesulin.community.application.CommunityPostNotifier;
import art.yesulin.community.application.CommunityPostPublishedEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
@RequiredArgsConstructor
public class CommunityPostEventHandler {

    private final CommunityPostNotifier notifier;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void handle(CommunityPostPublishedEvent event) {
        notifier.notifyPublished(event);
    }
}
