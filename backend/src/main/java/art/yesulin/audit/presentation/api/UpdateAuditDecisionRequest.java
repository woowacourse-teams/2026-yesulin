package art.yesulin.audit.presentation.api;

import art.yesulin.audit.domain.AuditDecision;
import jakarta.validation.constraints.NotNull;

public record UpdateAuditDecisionRequest(@NotNull AuditDecision decision) {
}
