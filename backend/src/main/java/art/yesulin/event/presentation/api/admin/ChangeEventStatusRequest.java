package art.yesulin.event.presentation.api.admin;

import art.yesulin.event.domain.EventStatus;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;

public record ChangeEventStatusRequest(@NotNull EventStatus status, Instant expectedUpdatedAt) {
}
