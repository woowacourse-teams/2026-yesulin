package art.yesulin.event.presentation.api.admin;

import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.application.annotation.LoginMember;
import art.yesulin.auth.application.annotation.LoginRequired;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.event.application.AdminEventResult;
import art.yesulin.event.application.EventService;
import art.yesulin.event.application.registration.EventBusinessCardService;
import art.yesulin.event.application.registration.EventBusinessCardVisitStats;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 운영자가 이벤트 글을 쓰고 고친 뒤 공개한다. 공개해야 이벤트 화면과 메인 배너에 보인다. 필요 없는 글은 지운다. */
@RestController
@RequestMapping("/api/v1/admin/events")
@RequiredArgsConstructor
@LoginRequired
public class AdminEventController {

    private final EventService eventService;
    private final EventBusinessCardService businessCardService;

    @GetMapping("/{eventId}/business-card/visits")
    public ResponseEntity<EventBusinessCardVisitStats> visitStats(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @RequestParam(defaultValue = "14") int days
    ) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(businessCardService.visitStats(eventId, days));
    }

    @GetMapping
    public ResponseEntity<AdminEventsResponse> findAll(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal
    ) {
        return ResponseEntity.ok(new AdminEventsResponse(eventService.findAllForAdmin()));
    }

    @PostMapping
    public ResponseEntity<AdminEventResult> create(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @Valid @RequestBody WriteEventRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(eventService.create(
                principal.memberId(), request.toStandardContent(), request.toBannerSetting(), request.toImageUrls()
        ));
    }

    @PostMapping("/profile-review")
    public ResponseEntity<AdminEventResult> createProfileReview(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @Valid @RequestBody WriteEventRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(eventService.create(
                principal.memberId(), request.toProfileReviewContent(), request.toBannerSetting(), request.toImageUrls()
        ));
    }

    @GetMapping("/{eventId}")
    public ResponseEntity<AdminEventResult> find(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId
    ) {
        return ResponseEntity.ok(eventService.findForAdmin(eventId));
    }

    @PutMapping("/{eventId}")
    public ResponseEntity<AdminEventResult> update(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @Valid @RequestBody WriteEventRequest request
    ) {
        return ResponseEntity.ok(eventService.update(
                principal.memberId(), eventId, request.toStandardContent(),
                request.toBannerSetting(), request.toImageUrls()
        ));
    }

    @PutMapping("/{eventId}/profile-review")
    public ResponseEntity<AdminEventResult> updateProfileReview(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @Valid @RequestBody WriteEventRequest request
    ) {
        return ResponseEntity.ok(eventService.update(
                principal.memberId(), eventId, request.toProfileReviewContent(),
                request.toBannerSetting(), request.toImageUrls()
        ));
    }

    @PatchMapping("/{eventId}/status")
    public ResponseEntity<AdminEventResult> changeStatus(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @Valid @RequestBody ChangeEventStatusRequest request
    ) {
        return ResponseEntity.ok(eventService.changeStatus(
                principal.memberId(), eventId, request.status(), request.expectedUpdatedAt()));
    }

    @PatchMapping("/{eventId}/registration-status")
    public ResponseEntity<AdminEventResult> changeRegistrationClosed(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @Valid @RequestBody RegistrationStatusRequest request
    ) {
        return ResponseEntity.ok(eventService.changeRegistrationClosed(
                principal.memberId(), eventId, request.closed()));
    }

    public record RegistrationStatusRequest(@NotNull Boolean closed) {
    }

    @DeleteMapping("/{eventId}")
    public ResponseEntity<Void> delete(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal principal,
            @PathVariable long eventId,
            @RequestParam(required = false) Instant expectedUpdatedAt
    ) {
        eventService.delete(principal.memberId(), eventId, expectedUpdatedAt);
        return ResponseEntity.noContent().build();
    }
}
