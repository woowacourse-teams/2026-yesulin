package art.yesulin.auditionpost.application;

import static art.yesulin.auditionpost.domain.AuditionPostStatus.PUBLISHED;

import art.yesulin.auditionpost.domain.AuditionPostRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class PendingPostCounts {

    private static final Counts EMPTY = new Counts(0, 0);
    private static final Counts VIEW = new Counts(1, 0);
    private static final Counts CHAT_VIEW = new Counts(1, 1);
    private static final Counts CHAT_VISIT = new Counts(0, 1);

    private final AuditionPostRepository repository;
    private final PendingCounts<Long, Counts> pending = new PendingCounts<>("audition post counts", Counts::plus);

    public void addView(long postId, boolean fromOpenChat) {
        if (fromOpenChat) {
            pending.increase(postId, CHAT_VIEW);
            return;
        }
        pending.increase(postId, VIEW);
    }

    public void addChatVisit(long postId) {
        pending.increase(postId, CHAT_VISIT);
    }

    public long pendingViews(long postId) {
        return pending.getOrDefault(postId, EMPTY).views();
    }

    public int flush() {
        return pending.flush((id, counts) -> repository.addCounts(id, counts.views(), counts.chatVisits(), PUBLISHED));
    }

    private record Counts(long views, long chatVisits) {

        Counts plus(Counts other) {
            return new Counts(views + other.views, chatVisits + other.chatVisits);
        }
    }
}
