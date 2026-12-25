package art.yesulin.event.domain;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;
import static art.yesulin.global.validation.DomainValidator.requirePositive;

import art.yesulin.global.exception.BusinessException;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.BatchSize;

/**
 * 운영자가 쓰는 이벤트 글. 공개해야 이벤트 화면에 보이고, 배너 노출을 켜면 노출 종료일까지 메인 상단 배너에도 보인다.
 * 배너를 켠 글은 PC·모바일 배너 이미지와 대체 문구를 늘 함께 가진다.
 */
@Getter
@Entity
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Table(name = "events")
public class Event {

    public static final int MAX_TITLE_LENGTH = 100;
    public static final int MAX_SUMMARY_LENGTH = 200;
    public static final int MAX_BODY_LENGTH = 2000;
    public static final int MAX_URL_LENGTH = 500;
    public static final int MAX_APPLY_LABEL_LENGTH = 30;
    public static final int MAX_BANNER_ALT_LENGTH = 200;
    public static final int MAX_BANNER_ORDER = 99;
    public static final int MAX_REGISTRATION_NOTICE_LENGTH = 2000;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = MAX_TITLE_LENGTH)
    private String title;

    @Column(length = MAX_SUMMARY_LENGTH)
    private String summary;

    @Column(nullable = false, length = MAX_BODY_LENGTH)
    private String body;

    @Column(name = "detail_body", length = MAX_BODY_LENGTH)
    private String detailBody;

    @BatchSize(size = 50)
    @ElementCollection
    @CollectionTable(name = "event_detail_images", joinColumns = @JoinColumn(name = "event_id"))
    @OrderColumn(name = "image_order")
    @Column(name = "object_key", nullable = false, length = 500)
    private List<String> detailImageKeys = new ArrayList<>();

    @Column(name = "starts_on")
    private LocalDate startsOn;

    @Column(name = "ends_on")
    private LocalDate endsOn;

    @Column(name = "profile_review_end_limit")
    private LocalDate profileReviewEndLimit;

    @Column(name = "apply_url", length = MAX_URL_LENGTH)
    private String applyUrl;

    @Column(name = "apply_label", length = MAX_APPLY_LABEL_LENGTH)
    private String applyLabel;

    @Column(name = "registration_enabled", nullable = false)
    private boolean registrationEnabled;

    @Enumerated(EnumType.STRING)
    @Column(name = "registration_type", length = 20)
    private EventRegistrationType registrationType;

    @Column(name = "registration_capacity")
    private Integer registrationCapacity;

    @Column(name = "registration_closed", nullable = false)
    private boolean registrationClosed;

    @Column(name = "registration_notice", length = MAX_REGISTRATION_NOTICE_LENGTH)
    private String registrationNotice;

    @Column(name = "registration_confirmation_enabled", nullable = false)
    private boolean registrationConfirmationEnabled;

    /** events 행이 MySQL 한 행 한도(65,535바이트)에 가까워 VARCHAR 대신 TEXT로 둔다. 길이는 도메인에서 제한한다. */
    @Column(name = "registration_confirmation_message", columnDefinition = "text")
    private String registrationConfirmationMessage;

    @Embedded
    private EventBankAccount registrationBankAccount;

    @Column(name = "business_card_closes_at")
    private Instant businessCardClosesAt;

    @Column(name = "cover_image_key", length = 500)
    private String coverImageKey;

    @Column(name = "banner_enabled", nullable = false)
    private boolean bannerEnabled;

    @Column(name = "banner_desktop_key", length = 500)
    private String bannerDesktopKey;

    @Column(name = "banner_mobile_key", length = 500)
    private String bannerMobileKey;

    @Column(name = "banner_alt", length = MAX_BANNER_ALT_LENGTH)
    private String bannerAlt;

    @Column(name = "banner_ends_on")
    private LocalDate bannerEndsOn;

    @Column(name = "banner_order", nullable = false)
    private int bannerOrder;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EventStatus status;

    @Column(name = "created_by", nullable = false, updatable = false)
    private long createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public Event(EventContent content, EventBannerSetting banner, EventImages images, long createdBy, Instant now) {
        this.createdBy = requirePositive(createdBy, "만든 사람 ID는 1 이상이어야 합니다.");
        this.status = EventStatus.PENDING;
        this.createdAt = now;
        write(content, banner, images, now);
    }

    /** 내용·배너 설정·이미지를 통째로 바꾼다. 비운 항목은 지운다. 규칙에 맞지 않으면 아무것도 바꾸지 않는다. */
    public void write(EventContent content, EventBannerSetting banner, EventImages images, Instant now) {
        EventImages keys = images == null ? EventImages.none() : images;
        EventContent normalized = normalizeContent(content);
        requireEditableType(normalized.registrationType());
        requireReviewEndWithinLimit(normalized);
        final EventBannerSetting setting = normalize(banner == null ? EventBannerSetting.disabled() : banner, keys);
        this.title = normalized.title();
        this.summary = normalized.summary();
        this.body = normalized.body();
        this.detailBody = normalized.detailBody();
        this.detailImageKeys.clear();
        this.detailImageKeys.addAll(keys.detailKeys());
        this.startsOn = normalized.startsOn();
        this.endsOn = normalized.endsOn();
        this.applyUrl = normalized.applyUrl();
        this.applyLabel = normalized.applyLabel();
        this.registrationType = normalized.registrationType().storedType();
        this.registrationEnabled = normalized.registrationType() == EventRegistrationType.GENERAL;
        this.registrationCapacity = normalized.registrationCapacity();
        this.registrationNotice = normalized.registrationNotice();
        this.registrationConfirmationEnabled = normalized.registrationConfirmationEnabled();
        this.registrationConfirmationMessage = normalized.registrationConfirmationMessage();
        this.registrationBankAccount = normalized.registrationBankAccount();
        this.businessCardClosesAt = normalized.businessCardClosesAt();
        this.coverImageKey = blankToNull(keys.coverKey());
        this.bannerDesktopKey = blankToNull(keys.bannerDesktopKey());
        this.bannerMobileKey = blankToNull(keys.bannerMobileKey());
        this.bannerEnabled = setting.enabled();
        this.bannerAlt = setting.alt();
        this.bannerEndsOn = setting.endsOn();
        this.bannerOrder = setting.order();
        markUpdated(now);
    }

    /** 공개하거나 내린다. 공개 여부를 정한 글을 검토 전으로 되돌리지는 않는다. */
    public void changeStatus(EventStatus status, Instant now) {
        if (status == null) {
            throw invalid("공개 상태는 필수입니다.");
        }
        if (status == EventStatus.PENDING && this.status != EventStatus.PENDING) {
            throw invalid("공개 여부를 정한 이벤트는 검토 전으로 돌릴 수 없습니다.");
        }
        if (this.status != status) {
            this.status = status;
            markUpdated(now);
        }
    }

    private void markUpdated(Instant now) {
        Instant timestamp = now.truncatedTo(ChronoUnit.MICROS);
        if (updatedAt != null && !timestamp.isAfter(updatedAt)) {
            timestamp = updatedAt.plus(1, ChronoUnit.MICROS);
        }
        updatedAt = timestamp;
    }

    public void requireCurrent(Instant expectedUpdatedAt) {
        if (expectedUpdatedAt == null && getRegistrationType() != EventRegistrationType.PROFILE_REVIEW) {
            return;
        }
        if (!updatedAt.equals(expectedUpdatedAt)) {
            throw new BusinessException(EventErrorCode.CHANGED, "이벤트가 변경됐어요. 최신 상태를 확인한 뒤 다시 시도해 주세요.");
        }
    }

    public EventRegistrationType getRegistrationType() {
        if (registrationType == EventRegistrationType.PROFILE_REVIEW) {
            return registrationType;
        }
        return EventRegistrationType.fromLegacy(registrationEnabled);
    }

    private void requireEditableType(EventRegistrationType next) {
        if (isPublished() && getRegistrationType().switchesReviewMode(next)) {
            throw invalid("AI 프로필 점검과 다른 신청 방식 사이에서 변경하려면 먼저 이벤트를 숨겨 주세요.");
        }
    }

    public void limitProfileReviewEndTo(LocalDate lastRetentionDay) {
        if (profileReviewEndLimit == null || lastRetentionDay.isBefore(profileReviewEndLimit)) {
            profileReviewEndLimit = lastRetentionDay;
        }
    }

    private void requireReviewEndWithinLimit(EventContent content) {
        if (content.registrationType() == EventRegistrationType.PROFILE_REVIEW && beyondReviewLimit(content.endsOn())) {
            throw invalid("기존 신청의 기본 보관 기한(%s)을 넘겨 모집하려면 새 이벤트를 만들어 주세요."
                    .formatted(profileReviewEndLimit));
        }
    }

    private boolean beyondReviewLimit(LocalDate date) {
        return profileReviewEndLimit != null && date != null && date.isAfter(profileReviewEndLimit);
    }

    public boolean isPublished() {
        return status == EventStatus.PUBLISHED;
    }

    /** 공개한 글이고 배너를 켰으며 노출 종료일이 지나지 않았으면 메인 배너 후보다. 메인에는 후보 중 순서대로 몇 개만 보인다. */
    public boolean isBannerCandidateOn(LocalDate today) {
        return isPublished() && bannerEnabled && (bannerEndsOn == null || !today.isAfter(bannerEndsOn));
    }

    /** 공개한 글이고 참가 신청서를 켰으며 종료일이 지나지 않았으면 참가 신청을 받는다. */
    public boolean isAcceptingRegistrationsOn(LocalDate today) {
        return registrationStatusOn(today, 0) == EventRegistrationStatus.OPEN;
    }

    /** 입금 여부와 무관하게 저장된 신청 수로 총정원의 남은 자리를 판단한다. */
    public EventRegistrationStatus registrationStatusOn(LocalDate today, long registrationCount) {
        if (!isPublished() || !getRegistrationType().usesForm()) {
            return EventRegistrationStatus.DISABLED;
        }
        if (phaseOn(today) == EventPhase.ENDED
                || getRegistrationType() == EventRegistrationType.PROFILE_REVIEW && beyondReviewLimit(today)) {
            return EventRegistrationStatus.ENDED;
        }
        if (registrationClosed) {
            return EventRegistrationStatus.CLOSED;
        }
        if (registrationCapacity != null && registrationCount >= registrationCapacity) {
            return EventRegistrationStatus.FULL;
        }
        return EventRegistrationStatus.OPEN;
    }

    /** 신청과 안내 설정을 그대로 두고 수동 접수 마감 여부만 바꾼다. */
    public void changeRegistrationClosed(boolean closed, Instant now) {
        if (!getRegistrationType().usesForm()) {
            throw invalid("참가 신청서를 사용하는 이벤트만 모집 상태를 바꿀 수 있습니다.");
        }
        this.registrationClosed = closed;
        markUpdated(now);
    }

    /** 참가 신청을 받는 동안 배우의 프로필 명함 제작 희망도 받는지. 마감 시각을 비우면 신청 기간 내내 받는다. */
    public boolean isAcceptingBusinessCardsAt(Instant now) {
        return getRegistrationType() == EventRegistrationType.GENERAL
                && (businessCardClosesAt == null || now.isBefore(businessCardClosesAt));
    }

    public EventPhase phaseOn(LocalDate today) {
        if (startsOn != null && today.isBefore(startsOn)) {
            return EventPhase.UPCOMING;
        }
        if (endsOn != null && today.isAfter(endsOn)) {
            return EventPhase.ENDED;
        }
        return EventPhase.ONGOING;
    }

    public EventImages images() {
        return new EventImages(coverImageKey, bannerDesktopKey, bannerMobileKey, detailImageKeys);
    }

    /**
     * 내용 규칙에 맞는지 확인하고 앞뒤 공백과 빈 칸을 정리한다. 신청 링크와 참가 신청서가 모두 없으면 버튼 문구도 지우고,
     * 참가 신청서를 끄면 안내 문구와 명함 제작 마감 시각도 지운다.
     */
    private EventContent normalizeContent(EventContent content) {
        if (content == null) {
            throw invalid("이벤트 내용은 필수입니다.");
        }
        String title = optional(content.title(), MAX_TITLE_LENGTH, "제목");
        String body = optional(normalizeLines(content.body()), MAX_BODY_LENGTH, "본문");
        if (title == null || body == null) {
            throw invalid("제목과 본문은 필수입니다.");
        }
        if (content.startsOn() != null && content.endsOn() != null && content.endsOn().isBefore(content.startsOn())) {
            throw invalid("종료일은 시작일보다 앞설 수 없습니다.");
        }
        if (content.registrationCapacity() != null && content.registrationCapacity() < 1) {
            throw invalid("모집 정원은 1명 이상이어야 합니다.");
        }
        EventRegistrationType type = resolveType(content);
        String applyUrl = null;
        if (type != EventRegistrationType.PROFILE_REVIEW) {
            applyUrl = webAddress(content.applyUrl(), "신청 링크");
        }
        boolean registration = type.usesForm();
        String notice = registration
                ? optional(normalizeLines(content.registrationNotice()), MAX_REGISTRATION_NOTICE_LENGTH, "신청 안내")
                : null;
        boolean confirmation = type == EventRegistrationType.GENERAL && content.registrationConfirmationEnabled();
        String confirmationMessage = confirmation
                ? optional(normalizeLines(content.registrationConfirmationMessage()),
                        MAX_REGISTRATION_NOTICE_LENGTH, "신청 전 팝업 안내") : null;
        if (confirmation && confirmationMessage == null) {
            throw invalid("신청 전 안내 팝업을 켜려면 안내 내용을 입력해야 합니다.");
        }
        boolean hasButton = applyUrl != null || registration;
        return new EventContent(
                title,
                optional(content.summary(), MAX_SUMMARY_LENGTH, "요약"),
                body,
                content.startsOn(),
                content.endsOn(),
                applyUrl,
                hasButton ? optional(content.applyLabel(), MAX_APPLY_LABEL_LENGTH, "신청 버튼 문구") : null,
                type == EventRegistrationType.GENERAL,
                notice,
                optional(normalizeLines(content.detailBody()), MAX_BODY_LENGTH, "상세 설명"),
                cardDeadline(content, type),
                confirmation,
                confirmationMessage,
                content.registrationCapacity(),
                confirmation ? content.registrationBankAccount() : null,
                type
        );
    }

    private EventRegistrationType resolveType(EventContent content) {
        if (content.registrationType() != null) {
            return content.registrationType();
        }
        if (registrationType == EventRegistrationType.PROFILE_REVIEW) {
            throw invalid("AI 프로필 점검 리포트를 수정하려면 신청 방식을 지정해 주세요.");
        }
        return EventRegistrationType.fromLegacy(content.registrationEnabled());
    }

    private static Instant cardDeadline(EventContent content, EventRegistrationType type) {
        if (type == EventRegistrationType.GENERAL) {
            return content.businessCardClosesAt();
        }
        return null;
    }

    /** 배너를 켜려면 PC·모바일 배너 이미지와 대체 문구가 모두 있어야 한다. */
    private static EventBannerSetting normalize(EventBannerSetting setting, EventImages keys) {
        String alt = optional(setting.alt(), MAX_BANNER_ALT_LENGTH, "배너 대체 문구");
        if (setting.enabled() && (blank(keys.bannerDesktopKey()) || blank(keys.bannerMobileKey()) || alt == null)) {
            throw invalid("배너를 노출하려면 PC·모바일 배너 이미지와 대체 문구가 모두 필요합니다.");
        }
        if (setting.order() < 0 || setting.order() > MAX_BANNER_ORDER) {
            throw invalid("배너 순서는 0부터 %d까지입니다.".formatted(MAX_BANNER_ORDER));
        }
        return new EventBannerSetting(setting.enabled(), alt, setting.endsOn(), setting.order());
    }

    /** 윈도우 줄바꿈을 한 가지로 맞춘다. 본문 안의 줄바꿈과 빈 줄은 그대로 둔다. */
    private static String normalizeLines(String value) {
        return value == null ? null : value.replace("\r\n", "\n").replace('\r', '\n');
    }

    private static String webAddress(String value, String label) {
        String address = optional(value, MAX_URL_LENGTH, label);
        if (address != null && !isWebAddress(address)) {
            throw invalid("%s는 http:// 또는 https://로 시작하는 주소여야 합니다.".formatted(label));
        }
        return address;
    }

    private static boolean isWebAddress(String value) {
        try {
            URI uri = URI.create(value);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            return (scheme.equals("http") || scheme.equals("https")) && uri.getHost() != null;
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }

    private static String optional(String value, int maxLength, String label) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.strip();
        if (normalized.length() > maxLength) {
            throw new BusinessException(INVALID_INPUT, "%s은(는) %d자 이내여야 합니다.", label, maxLength);
        }
        return normalized;
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static String blankToNull(String value) {
        return blank(value) ? null : value;
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(INVALID_INPUT, message);
    }
}
