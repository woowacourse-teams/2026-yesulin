package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_DUPLICATE;

import art.yesulin.event.application.EventRegistrationCounts;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventRegistrationStatus;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.global.exception.BusinessException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
class ProfileReviewAdmission {

    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

    private final EventRepository events;
    private final ProfileReviewRegistrationRepository registrations;
    private final EventRegistrationCounts registrationCounts;
    private final Clock clock;

    Event published(long eventId) {
        Event event = events.findById(eventId).orElseThrow(this::notFound);
        requirePublished(event);
        return event;
    }

    void check(long eventId, long memberId) {
        requireOpen(published(eventId), memberId);
    }

    void checkForUpdate(long eventId, long memberId) {
        Event event = events.findByIdForUpdate(eventId).orElseThrow(this::notFound);
        requirePublished(event);
        requireOpen(event, memberId);
    }

    private void requirePublished(Event event) {
        if (event.getRegistrationType() != EventRegistrationType.PROFILE_REVIEW || !event.isPublished()) {
            throw notFound();
        }
    }

    private void requireOpen(Event event, long memberId) {
        if (registrations.existsByEventIdAndMemberId(event.getId(), memberId)) {
            throw new BusinessException(REGISTRATION_DUPLICATE, "이미 신청한 이벤트입니다.");
        }
        LocalDate today = LocalDate.now(clock.withZone(KOREA));
        if (event.registrationStatusOn(today, occupiedSeats(event)) != EventRegistrationStatus.OPEN) {
            throw new BusinessException(REGISTRATION_CLOSED, "모집이 마감되었습니다.");
        }
    }

    private long occupiedSeats(Event event) {
        if (event.getRegistrationCapacity() == null) {
            return 0;
        }
        return registrationCounts.forEvent(event);
    }

    private BusinessException notFound() {
        return new BusinessException(NOT_FOUND, "이벤트를 찾을 수 없습니다.");
    }
}
