package art.yesulin.pdfextraction.presentation.api;

import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.application.annotation.LoginMember;
import art.yesulin.auth.application.annotation.LoginRequired;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.pdfextraction.application.DocumentConversionRecovery;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@LoginRequired
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionRetryController {

    private final DocumentConversionRecovery recovery;

    public record RetryRequest(@NotNull @PositiveOrZero Integer generation) {
    }

    @PostMapping("/api/v1/pdf-extractions/{jobId}/conversion-retry")
    public ResponseEntity<DocumentConversionRecovery.Receipt> retry(
            @LoginMember(roles = MemberType.PRODUCER, statuses = MemberStatus.ACTIVE) MemberPrincipal principal,
            @PathVariable UUID jobId, @Valid @RequestBody RetryRequest request) {
        return ResponseEntity.accepted().cacheControl(CacheControl.noStore())
                .body(recovery.retry(principal.memberId(), jobId.toString(), request.generation()));
    }
}
