package art.yesulin.event.presentation.api.registration;

import static art.yesulin.auth.domain.member.MemberStatus.ACTIVE;
import static art.yesulin.auth.domain.member.MemberType.APPLICANT;
import static art.yesulin.auth.domain.member.MemberType.PRODUCER;

import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.application.annotation.LoginMember;
import art.yesulin.auth.application.annotation.LoginRequired;
import art.yesulin.event.application.review.ProfileReviewService;
import art.yesulin.event.application.review.ProfileReviewService.Receipt;
import art.yesulin.event.application.review.ProfileReviewService.UploadTarget;
import art.yesulin.event.domain.review.ProfileReviewForm;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@LoginRequired
@RequiredArgsConstructor
@RequestMapping("/api/v1/events/{eventId}/profile-review-registrations")
public class ProfileReviewController {

    private final ProfileReviewService service;

    @PostMapping("/pdf-uploads")
    @ResponseStatus(HttpStatus.CREATED)
    public UploadTarget prepare(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @PathVariable long eventId,
            @Valid @RequestBody PrepareRequest request
    ) {
        return service.prepare(eventId, member.memberId(), request.originalFilename(), request.contentType(),
                request.size());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Receipt register(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @PathVariable long eventId,
            @Valid @RequestBody RegisterRequest request
    ) {
        return service.register(eventId, member.memberId(), request.form());
    }

    @GetMapping("/me")
    public Receipt mine(
            @LoginMember(roles = {APPLICANT, PRODUCER}, statuses = ACTIVE) MemberPrincipal member,
            @PathVariable long eventId
    ) {
        return service.mine(eventId, member.memberId());
    }

    public record PrepareRequest(@NotBlank String originalFilename, @NotBlank String contentType, @Positive long size) {
    }

    public record RegisterRequest(
            @NotBlank String uploadKey, @NotBlank String name, @NotBlank String phone, @NotBlank String email,
            @NotBlank String noticeVersion, boolean privacyAgreed, boolean aiReviewAgreed
    ) {

        ProfileReviewForm form() {
            return new ProfileReviewForm(uploadKey, name, phone, email, noticeVersion, privacyAgreed, aiReviewAgreed);
        }
    }
}
