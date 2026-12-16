package art.yesulin.auditionpost.application;

import static art.yesulin.auditionpost.domain.AuditionPostErrorCode.NOT_FOUND;
import static art.yesulin.auditionpost.domain.AuditionPostStatus.PUBLISHED;

import art.yesulin.auditionpost.domain.AuditionCategory;
import art.yesulin.auditionpost.domain.AuditionPost;
import art.yesulin.auditionpost.domain.AuditionPostCounts;
import art.yesulin.auditionpost.domain.AuditionPostCreation;
import art.yesulin.auditionpost.domain.AuditionPostErrorCode;
import art.yesulin.auditionpost.domain.AuditionPostRepository;
import art.yesulin.auditionpost.domain.AuditionPostStatus;
import art.yesulin.auditionpost.domain.alertchat.AlertChatMembers;
import art.yesulin.company.application.CompanyService;
import art.yesulin.company.domain.CompanyErrorCode;
import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.thumbnail.PosterThumbnails;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import java.net.URI;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 공고의 공개 조회와 운영자 목록·공개 상태 변경. 마감 여부는 한국 날짜로 계산한다. */
@Service
@RequiredArgsConstructor
public class AuditionPostService {

    public static final int MAX_PAGE_SIZE = 48;
    private static final int ADMIN_LIST_LIMIT = 200;
    private static final int COMPANY_POST_LIMIT = 30;
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private static final String TARGET_TYPE = "AUDITION_POST";

    private final AuditionPostRepository repository;
    private final AuditionPostCountQuery countQuery;
    private final AdminAuditLogRepository auditLogRepository;
    private final AuditionPostOwners owners;
    private final ObjectStorage storage;
    private final CompanyService companies;
    private final AlertChatMemberService alertChatMemberService;
    private final Clock clock;
    private final PosterThumbnails thumbnails;
    private final AuditionPostFileStorage fileStorage;

    /** 정렬을 생략한 기존 호출은 원문 작성 최신순을 유지한다. */
    @Transactional(readOnly = true)
    public PublicAuditionPostPageResult findPublishedPage(int page, int size, boolean includeClosed, String category) {
        return findPublishedPage(page, size, includeClosed, category, "latest");
    }

    /** 분야·모집 상태·정렬을 적용한 전체 공고를 페이지로 나눈다. */
    @Transactional(readOnly = true)
    public PublicAuditionPostPageResult findPublishedPage(
            int page, int size, boolean includeClosed, String category, String sort
    ) {
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new IllegalArgumentException("page는 0 이상, size는 1~%d여야 합니다.".formatted(MAX_PAGE_SIZE));
        }
        if (category != null && !AuditionCategory.supports(category)) {
            throw new IllegalArgumentException("지원하지 않는 공고 분류입니다.");
        }
        AuditionPostSort selectedSort = AuditionPostSort.from(sort);
        String selectedCategory = category == null ? null : category.trim();
        LocalDate today = today();
        AuditionPostCounts counts = countQuery.find(today, selectedCategory);
        PageRequest pageable = PageRequest.of(page, size);
        List<AuditionPost> result = switch (selectedSort) {
            case LATEST -> repository.findPublished(PUBLISHED, today, includeClosed, selectedCategory, pageable);
            case POPULAR -> repository.findPublishedByPopularity(
                    PUBLISHED, today, includeClosed, selectedCategory, pageable
            );
            case DEADLINE -> repository.findPublishedByDeadline(
                    PUBLISHED, today, includeClosed, selectedCategory, pageable
            );
        };
        List<PublicAuditionPostSummaryResult> posts = publicSummaries(result, today);
        long totalElements = includeClosed ? counts.allCount() : counts.openCount();
        int totalPages = (int) Math.ceil((double) totalElements / size);
        return new PublicAuditionPostPageResult(
                posts, page, size, totalPages, totalElements, counts.openCount(), counts.allCount()
        );
    }

    /**
     * 공개 중이면 상세를, 검토 전이거나 내렸으면 원문 공고 주소를 돌려준다. 원문 없이 쓴 공고는 보낼 곳이 없어 없는 공고처럼 404다.
     */
    @Transactional(readOnly = true)
    public PublicAuditionPostView findPublicPost(long postId) {
        AuditionPost post = repository.findById(postId).orElseThrow(this::notFound);
        if (!post.isPublished()) {
            if (!post.hasOrigin()) {
                throw notFound();
            }
            return new PublicAuditionPostView.Hidden(URI.create(post.getSourceUrl()));
        }
        return new PublicAuditionPostView.Published(PublicAuditionPostResult.from(
                post, AuditionPostOwners.authorOf(post, owners.nameOf(post)),
                companies.findPublishedSummary(post.getCompanyId()).orElse(null),
                today(), KOREA, alertChatMemberService.members(), storage::toPublicUrl
        ));
    }

    /** 공연사 화면의 공고 목록. 공개한 공연사가 아니면 없는 공연사처럼 404다. */
    @Transactional(readOnly = true)
    public List<PublicAuditionPostSummaryResult> findCompanyPosts(long companyId) {
        if (companies.findPublishedSummary(companyId).isEmpty()) {
            throw new BusinessException(CompanyErrorCode.NOT_FOUND, "공연사를 찾을 수 없습니다.");
        }
        LocalDate today = today();
        List<AuditionPost> result = repository.findByCompany(
                companyId, PUBLISHED, PageRequest.of(0, COMPANY_POST_LIMIT)
        );
        return publicSummaries(result, today);
    }

    private List<PublicAuditionPostSummaryResult> publicSummaries(List<AuditionPost> posts, LocalDate today) {
        Map<Long, String> ownerNames = owners.namesOf(posts);
        AlertChatMembers alertChatMembers = alertChatMemberService.members();
        Function<String, String> urls = thumbnails.publicUrls(posts.stream()
                .flatMap(post -> post.images().stream().limit(1))
                .map(image -> image.getObjectKey())
                .toList());
        return posts.stream()
                .map(post -> PublicAuditionPostSummaryResult.from(
                        post, AuditionPostOwners.authorOf(post, AuditionPostOwners.nameIn(ownerNames, post)),
                        today, KOREA, alertChatMembers, urls
                ))
                .toList();
    }

    /** 공개하지 않은 공고 상세를 원문으로 보내기 직전에 프론트 서버가 한 번 보낸다. 공개 중이거나 없는 공고는 404다. */
    @Transactional
    public void increaseRedirectCount(long postId) {
        if (repository.increaseRedirectCountUnlessPublished(postId, PUBLISHED) == 0) {
            throw notFound();
        }
    }

    /** 공고 알림 링크가 원문 대신 우리 공고로 보낼 수 있는지 확인한다. 숨긴 공고는 없는 것으로 본다. */
    @Transactional(readOnly = true)
    public Optional<Long> findPublishedId(String source, String externalId) {
        return repository.findBySourceAndExternalId(source, externalId)
                .filter(AuditionPost::isPublished)
                .map(AuditionPost::getId);
    }

    @Transactional(readOnly = true)
    public List<AdminAuditionPostResult> findAllForAdmin(Long ownerId) {
        return findAllForAdmin(ownerId, null);
    }

    @Transactional(readOnly = true)
    public List<AdminAuditionPostResult> findAllForAdmin(Long ownerId, AuditionPostCreation createdVia) {
        LocalDate today = today();
        List<AuditionPost> posts = findRecentAdminPosts(ownerId, createdVia);
        Map<Long, String> ownerNames = owners.namesOf(posts);
        return posts.stream()
                .map(post -> AdminAuditionPostResult.from(post, today, AuditionPostOwners.nameIn(ownerNames, post)))
                .toList();
    }

    private List<AuditionPost> findRecentAdminPosts(Long ownerId, AuditionPostCreation createdVia) {
        PageRequest page = PageRequest.of(0, ADMIN_LIST_LIMIT);
        if (createdVia != null) {
            return repository.findRecentByCreation(createdVia, ownerId, page);
        }
        if (ownerId != null) {
            return repository.findAllByOwnerIdOrderByIdDesc(ownerId, page);
        }
        return repository.findAllByOrderByIdDesc(page);
    }

    @Transactional
    public AdminAuditionPostResult changeStatus(long adminId, long postId, AuditionPostStatus status) {
        AuditionPost post = repository.findById(postId).orElseThrow(this::notFound);
        AuditionPostStatus previous = post.getStatus();
        post.changeStatus(status);
        if (previous != status) {
            if (status == PUBLISHED) {
                fileStorage.enqueueCard(post.images());
            }
            countQuery.invalidateAfterCommit();
            auditLogRepository.save(new AdminAuditLog(
                    adminId, AdminAction.AUDITION_POST_STATUS_CHANGED, TARGET_TYPE, post.getId(),
                    "%s → %s".formatted(previous, status)
            ));
        }
        return AdminAuditionPostResult.from(post, today(), owners.nameOf(post));
    }

    /** 운영자가 공고를 공연사에 연결하거나 연결을 끊는다. 공개 전인 공연사도 미리 연결할 수 있다. */
    @Transactional
    public AdminAuditionPostResult changeCompany(long adminId, long postId, Long companyId) {
        AuditionPost post = repository.findById(postId).orElseThrow(this::notFound);
        if (companyId != null && !companies.exists(companyId)) {
            throw new BusinessException(AuditionPostErrorCode.INVALID_INPUT, "공연사를 찾을 수 없습니다.");
        }
        if (!Objects.equals(post.getCompanyId(), companyId)) {
            post.changeCompany(companyId);
            auditLogRepository.save(new AdminAuditLog(
                    adminId, AdminAction.AUDITION_POST_COMPANY_CHANGED, TARGET_TYPE, post.getId(),
                    companyId == null ? "공연사 연결 해제" : "공연사 %d 연결".formatted(companyId)
            ));
        }
        return AdminAuditionPostResult.from(post, today(), owners.nameOf(post));
    }

    private LocalDate today() {
        return LocalDate.now(clock.withZone(KOREA));
    }

    private BusinessException notFound() {
        return new BusinessException(NOT_FOUND, "공고를 찾을 수 없습니다.");
    }
}
