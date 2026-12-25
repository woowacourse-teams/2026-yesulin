package art.yesulin.event.application;

import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.event.domain.EventRegistrationStatus;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.global.exception.BusinessException;
import jakarta.validation.constraints.NotBlank;
import java.time.LocalDate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class EventRegistrationPolicy {

    private final Transfer transfer;

    public EventRegistrationPolicy(
            @Value("${yesulin.event.profile-review.transfer-countries:}") String countries,
            @Value("${yesulin.event.profile-review.transfer-retention:}") String retentionPeriod
    ) {
        this.transfer = new Transfer(countries.strip(), retentionPeriod.strip());
    }

    public EventRegistrationStatus statusOn(Event event, LocalDate today, long count) {
        EventRegistrationStatus status = event.registrationStatusOn(today, count);
        if (status == EventRegistrationStatus.OPEN
                && event.getRegistrationType() == EventRegistrationType.PROFILE_REVIEW
                && (!ProfileReviewForm.supportsEnd(event.getEndsOn()) || !transfer.complete())) {
            return EventRegistrationStatus.DISABLED;
        }
        return status;
    }

    public void requireCurrent(Transfer notice) {
        if (!matchesCurrent(notice)) {
            throw new BusinessException(EventErrorCode.CHANGED, "국외 이전 안내가 변경됐어요. 신청서를 다시 확인해 주세요.");
        }
    }

    public boolean matchesCurrent(Transfer notice) {
        return transfer.complete() && transfer.equals(notice);
    }

    Transfer transferFor(Event event) {
        if (event.getRegistrationType() == EventRegistrationType.PROFILE_REVIEW && transfer.complete()) {
            return transfer;
        }
        return null;
    }

    public record Transfer(@NotBlank String countries, @NotBlank String retentionPeriod) {

        public boolean complete() {
            return ProfileReviewForm.validTransferText(countries)
                    && ProfileReviewForm.validTransferText(retentionPeriod);
        }
    }
}
