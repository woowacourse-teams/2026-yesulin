package art.yesulin.event.application.registration;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;

import art.yesulin.event.domain.registration.EventParticipantType;
import art.yesulin.event.domain.registration.EventRegistrationForm;
import art.yesulin.global.exception.BusinessException;
import java.util.UUID;

record RegistrationAttempt(
        long eventId, EventRegistrationForm form, String photoKey, boolean privacyAgreed, UUID requestId
) {

    RegistrationAttempt {
        if (requestId != null && (requestId.version() != 4 || requestId.variant() != 2)) {
            throw new BusinessException(INVALID_INPUT, "신청 요청 번호 형식이 올바르지 않습니다.");
        }
    }

    boolean requestsCard() {
        return form != null && form.participantType() == EventParticipantType.ACTOR && form.businessCardRequested();
    }

    boolean hasPhoto() {
        return requestsCard() && photoKey != null && !photoKey.isBlank();
    }

    void requireConsent() {
        if (!privacyAgreed) {
            throw new BusinessException(INVALID_INPUT, "개인정보 수집·이용에 동의해 주세요.");
        }
    }
}
