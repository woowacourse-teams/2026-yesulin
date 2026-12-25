package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.CHANGED;
import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_DUPLICATE;

import art.yesulin.event.application.EventRegistrationCounts;
import art.yesulin.event.application.EventRegistrationPolicy;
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
    private final EventRegistrationPolicy policy;
    private final Clock clock;

    Event published(long eventId) {
        Event event = events.findById(eventId).orElseThrow(this::notFound);
        requirePublished(event);
        return event;
    }

    void check(long eventId, long memberId, LocalDate noticeEndsOn) {
        requireOpen(published(eventId), memberId, noticeEndsOn);
    }

    Event lockForRegistration(long eventId, long memberId, LocalDate noticeEndsOn) {
        Event event = events.findByIdForUpdate(eventId).orElseThrow(this::notFound);
        requirePublished(event);
        requireOpen(event, memberId, noticeEndsOn);
        return event;
    }

    private void requirePublished(Event event) {
        if (event.getRegistrationType() != EventRegistrationType.PROFILE_REVIEW || !event.isPublished()) {
            throw notFound();
        }
    }

    private void requireOpen(Event event, long memberId, LocalDate noticeEndsOn) {
        if (registrations.existsByEventIdAndMemberId(event.getId(), memberId)) {
            throw new BusinessException(REGISTRATION_DUPLICATE, "이미 신청한 이벤트입니다.");
        }
        LocalDate today = LocalDate.now(clock.withZone(KOREA));
        if (policy.statusOn(event, today, occupiedSeats(event)) != EventRegistrationStatus.OPEN) {
            throw new BusinessException(REGISTRATION_CLOSED, "모집이 마감되었습니다.");
        }
        if (!noticeEndsOn.equals(event.getEndsOn())) {
            throw new BusinessException(CHANGED, "행사 종료일이 변경됐어요. 신청서를 새로 열고 보관 기간을 확인해 주세요.");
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
