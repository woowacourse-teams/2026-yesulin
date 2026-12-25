package art.yesulin.event.application;

import art.yesulin.event.application.registration.EventRegistrationService;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class EventRegistrationCounts {

    private final EventRegistrationService registrations;
    private final ProfileReviewRegistrationRepository reviews;

    public long forEvent(Event event) {
        long count = registrations.count(event.getId());
        if (includesReviews(event)) {
            return count + reviews.countByEventId(event.getId());
        }
        return count;
    }

    Map<Long, Long> forEvents(List<Event> events) {
        Map<Long, Long> counts = new HashMap<>(registrations.counts(events.stream().map(Event::getId).toList()));
        List<Long> reviewIds = events.stream().filter(this::includesReviews).map(Event::getId).toList();
        if (!reviewIds.isEmpty()) {
            reviews.counts(reviewIds).forEach(row -> counts.merge(row.getEventId(), row.getTotal(), Long::sum));
        }
        return counts;
    }

    private boolean includesReviews(Event event) {
        return event.getRegistrationType() == EventRegistrationType.PROFILE_REVIEW;
    }
}
