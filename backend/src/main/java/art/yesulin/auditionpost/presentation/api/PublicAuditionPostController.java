package art.yesulin.auditionpost.presentation.api;

import art.yesulin.auditionpost.application.AuditionPostRecommendationService;
import art.yesulin.auditionpost.application.AuditionPostService;
import art.yesulin.auditionpost.application.AuditionPostViewCountService;
import art.yesulin.auditionpost.application.PublicAuditionPostPageResult;
import art.yesulin.auditionpost.application.PublicAuditionPostRecommendations;
import art.yesulin.auditionpost.application.PublicAuditionPostResult;
import art.yesulin.auditionpost.application.PublicAuditionPostView;
import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.domain.member.MemberType;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

/** 로그인 없이 보는 공고 목록과 상세. 메인 페이지가 목록을 사용한다. */
@RestController
@RequestMapping("/api/v1/public/audition-posts")
@RequiredArgsConstructor
public class PublicAuditionPostController {

    private final AuditionPostService auditionPostService;
    private final AuditionPostViewCountService viewCountService;
    private final AuditionPostRecommendationService recommendations;

    @GetMapping
    public ResponseEntity<PublicAuditionPostPageResult> findAll(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "12") int size,
            @RequestParam(defaultValue = "false") boolean includeClosed,
            @RequestParam(required = false) String category,
            @RequestParam(defaultValue = "latest") String sort
    ) {
        return ResponseEntity.ok(auditionPostService.findPublishedPage(page, size, includeClosed, category, sort));
    }

    @GetMapping("/{postId}/recommendations")
    public ResponseEntity<PublicAuditionPostRecommendations> findRecommendations(@PathVariable long postId) {
        return ResponseEntity.ok(recommendations.find(postId));
    }

    /** 상세 화면이 열릴 때 브라우저가 한 번 보낸다. 서버 렌더링과 메타데이터 조회는 세지 않는다. */
    @PostMapping("/{postId}/views")
    public ResponseEntity<Void> view(
            @PathVariable long postId,
            @RequestParam(required = false) String src,
            @SessionAttribute(name = MemberPrincipal.SESSION_ATTRIBUTE, required = false) MemberPrincipal principal
    ) {
        boolean admin = principal != null && principal.role() == MemberType.ADMIN;
        boolean kakao = "kakao".equals(src);
        viewCountService.record(postId, kakao && !admin);
        if (kakao) {
            return ResponseEntity.noContent().header("X-Audition-View-Source", "kakao").build();
        }
        return ResponseEntity.noContent().build();
    }

    /** 숨긴 공고를 원문으로 보내기 직전에 프론트 서버가 보낸다. 상세 조회(GET)는 세지 않는다. */
    @PostMapping("/{postId}/redirects")
    public ResponseEntity<Void> redirect(@PathVariable long postId) {
        auditionPostService.increaseRedirectCount(postId);
        return ResponseEntity.noContent().build();
    }

    /** 숨긴 공고는 원문 공고로 302 이동한다. 프론트 서버 렌더링이 이동을 따라가지 않고 주소만 읽어 브라우저를 보낸다. */
    @GetMapping("/{postId}")
    public ResponseEntity<PublicAuditionPostResult> find(@PathVariable long postId) {
        return switch (auditionPostService.findPublicPost(postId)) {
            case PublicAuditionPostView.Published published -> ResponseEntity.ok(published.post());
            case PublicAuditionPostView.Hidden hidden -> ResponseEntity.status(HttpStatus.FOUND)
                    .location(hidden.originalUrl())
                    .cacheControl(CacheControl.noStore())
                    .header("Referrer-Policy", "no-referrer")
                    .build();
        };
    }
}
