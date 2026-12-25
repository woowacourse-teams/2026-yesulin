package art.yesulin.event.presentation.api.registration;

import static art.yesulin.auth.domain.member.MemberStatus.ACTIVE;
import static art.yesulin.auth.domain.member.MemberType.APPLICANT;
import static art.yesulin.auth.domain.member.MemberType.PRODUCER;

import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.application.annotation.LoginMember;
import art.yesulin.auth.application.annotation.LoginRequired;
import art.yesulin.event.application.EventRegistrationPolicy;
import art.yesulin.event.application.EventRegistrationPolicy.Transfer;
import art.yesulin.event.application.review.ProfileReviewApplicant;
import art.yesulin.event.application.review.ProfileReviewService;
import art.yesulin.event.application.review.ProfileReviewService.Receipt;
import art.yesulin.event.application.review.ProfileReviewService.UploadTarget;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewForm.Consent;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@LoginRequired
@RequiredArgsConstructor
@RequestMapping("/api/v1/events/{eventId}/profile-review-registrations")
public class ProfileReviewController {

    private static final String EXPECTED_MEMBER_ID = "X-Expected-Member-Id";

    private final ProfileReviewService service;
    private final EventRegistrationPolicy policy;

    @PostMapping("/pdf-uploads")
    @ResponseStatus(HttpStatus.CREATED)
    public UploadTarget prepare(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @RequestHeader(EXPECTED_MEMBER_ID) String expectedMemberId,
            @PathVariable long eventId,
            @Valid @RequestBody PrepareRequest request
    ) {
        long memberId = ProfileReviewApplicant.verifiedId(member.memberId(), expectedMemberId);
        return service.prepare(eventId, memberId, request.originalFilename(), request.contentType(), request.size(),
                request.consent(policy));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Receipt register(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @RequestHeader(EXPECTED_MEMBER_ID) String expectedMemberId,
            @PathVariable long eventId,
            @Valid @RequestBody RegisterRequest request
    ) {
        long memberId = ProfileReviewApplicant.verifiedId(member.memberId(), expectedMemberId);
        return service.register(eventId, memberId, request.form(policy));
    }

    @GetMapping("/me")
    public Receipt mine(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @RequestHeader(EXPECTED_MEMBER_ID) String expectedMemberId,
            @PathVariable long eventId
    ) {
        long memberId = ProfileReviewApplicant.verifiedId(member.memberId(), expectedMemberId);
        return service.mine(eventId, memberId);
    }

    public record PrepareRequest(
            @NotBlank String originalFilename, @NotBlank String contentType, @Positive long size,
            @NotBlank String noticeVersion, @NotNull LocalDate noticeEndsOn, @NotNull @Valid Transfer noticeTransfer,
            JsonNode privacyAgreed, JsonNode aiReviewAgreed, JsonNode overseasTransferAgreed
    ) implements ConsentRequest {
    }

    public record RegisterRequest(
            @NotBlank String uploadKey, @NotBlank String name, @NotBlank String phone, @NotBlank String email,
            @NotBlank String noticeVersion, @NotNull LocalDate noticeEndsOn, @NotNull @Valid Transfer noticeTransfer,
            JsonNode privacyAgreed, JsonNode aiReviewAgreed, JsonNode overseasTransferAgreed, JsonNode improvementAgreed
    ) implements ConsentRequest {

        ProfileReviewForm form(EventRegistrationPolicy policy) {
            return new ProfileReviewForm(uploadKey, name, phone, email, consent(policy), agreed(improvementAgreed));
        }
    }

    private interface ConsentRequest {

        String noticeVersion();

        LocalDate noticeEndsOn();

        Transfer noticeTransfer();

        JsonNode privacyAgreed();

        JsonNode aiReviewAgreed();

        JsonNode overseasTransferAgreed();

        default Consent consent(EventRegistrationPolicy policy) {
            Transfer transfer = noticeTransfer();
            policy.requireCurrent(transfer);
            return new Consent(noticeVersion(), noticeEndsOn(), agreed(privacyAgreed()), agreed(aiReviewAgreed()),
                    agreed(overseasTransferAgreed()), transfer.countries(), transfer.retentionPeriod());
        }
    }

    private static boolean agreed(JsonNode value) {
        return value != null && value.isBoolean() && value.booleanValue();
    }
}
