package art.yesulin.event.domain.registration;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_REQUEST_MISMATCH;
import static art.yesulin.global.validation.DomainValidator.requirePositive;

import art.yesulin.global.exception.BusinessException;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.BatchSize;

/**
 * 로그인 없이 받은 이벤트 참가 신청 한 건. 같은 이벤트에는 휴대폰 번호 하나로 한 번만 신청한다. 모두 이름과 휴대폰을 적고,
 * 공연사 관계자는 소속과 지금 하는 일을 따로 더 적는다. 배우는 프로필 명함 제작을 희망할 때만 명함에 들어갈 이메일·SNS·생년월일·
 * 프로필 사진·활동 분야와 경력(신입이면 경력 없음)을 적는다. 휴대폰 번호는 명함에 넣지 않는다.
 */
@Getter
@Entity
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Table(name = "event_registrations", uniqueConstraints = @UniqueConstraint(
        name = "uk_event_registrations_idempotency", columnNames = {"event_id", "idempotency_key"}))
public class EventRegistration {

    public static final int MAX_NAME_LENGTH = 50;
    public static final int MAX_EMAIL_LENGTH = 254;
    public static final int MAX_SNS_HANDLE_LENGTH = 20;
    private static final Pattern SNS_LINK = Pattern.compile(
            "https?://|www\\.|[/\\\\]|youtu\\.be", Pattern.CASE_INSENSITIVE
    );
    public static final int MAX_INTRO_LENGTH = 40;
    public static final int MAX_AFFILIATION_LENGTH = 100;
    public static final int MAX_CURRENT_WORK_LENGTH = 500;
    public static final int MAX_OTHER_ACTIVITY_LENGTH = 50;
    public static final int MAX_CAREERS = 10;
    private static final Pattern PHONE = Pattern.compile("01[016789]-\\d{3,4}-\\d{4}");
    /** 도메인은 점을 뺀 조각끼리 점으로 잇게 맞춰, 긴 입력에서도 되돌아가며 다시 맞추는 일이 생기지 않게 한다. */
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@.]+(?:\\.[^\\s@.]+)+");
    private static final LocalDate EARLIEST_BIRTH_DATE = LocalDate.of(1900, 1, 1);

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "event_id", nullable = false, updatable = false)
    private long eventId;

    @Getter(AccessLevel.NONE)
    @Column(name = "idempotency_key", updatable = false, length = 36)
    private String idempotencyKey;

    @Enumerated(EnumType.STRING)
    @Column(name = "participant_type", nullable = false, updatable = false, length = 20)
    private EventParticipantType participantType;

    @Column(nullable = false, updatable = false, length = MAX_NAME_LENGTH)
    private String name;

    @Column(nullable = false, updatable = false, length = 20)
    private String phone;

    @Column(updatable = false, length = MAX_EMAIL_LENGTH)
    private String email;

    @Column(name = "business_card_requested", nullable = false, updatable = false)
    private boolean businessCardRequested;

    @Enumerated(EnumType.STRING)
    @Column(name = "payment_status", nullable = false, length = 20)
    private EventPaymentStatus paymentStatus = EventPaymentStatus.PENDING;

    @Column(name = "payment_confirmed_at")
    private Instant paymentConfirmedAt;

    @Column(name = "business_card_key", length = 36, unique = true)
    private String businessCardKey;

    @Column(name = "business_card_profile_url", length = 2000)
    private String businessCardProfileUrl;

    @Column(name = "business_card_member_id")
    private Long businessCardMemberId;

    // 기존 신청의 긴 SNS 값을 보존하고 새 신청에만 20자 제한을 적용한다.
    @Column(name = "sns_handle", updatable = false, length = 100)
    private String snsHandle;

    @Column(updatable = false, length = MAX_INTRO_LENGTH)
    private String intro;
    @Enumerated(EnumType.STRING)
    @Column(name = "sns_platform", updatable = false, length = 20)
    private EventSnsPlatform snsPlatform;

    @Column(name = "birth_date", updatable = false)
    private LocalDate birthDate;

    @Column(name = "photo_key", updatable = false, length = 500)
    private String photoKey;

    // 소속과 하는 일을 한 칸에 받던 기존 신청의 값을 보존하고 새 신청에만 소속 100자 제한을 적용한다.
    @Column(updatable = false, length = 500)
    private String affiliation;

    @Column(name = "current_work", updatable = false, length = MAX_CURRENT_WORK_LENGTH)
    private String currentWork;

    @Enumerated(EnumType.STRING)
    @BatchSize(size = 100)
    @ElementCollection
    @CollectionTable(name = "event_registration_activity_fields", joinColumns = @JoinColumn(name = "registration_id"))
    @Column(name = "activity_field", nullable = false, length = 20)
    private Set<EventActivityField> activityFields = new LinkedHashSet<>();

    @Column(name = "other_activity", updatable = false, length = MAX_OTHER_ACTIVITY_LENGTH)
    private String otherActivity;

    @Column(name = "no_career", nullable = false, updatable = false)
    private boolean noCareer;

    @BatchSize(size = 100)
    @ElementCollection
    @CollectionTable(name = "event_registration_careers", joinColumns = @JoinColumn(name = "registration_id"))
    @OrderColumn(name = "career_order")
    private List<EventRegistrationCareer> careers = new ArrayList<>();

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /**
     * 신청서를 확인해 참가 신청을 만든다. 구분에 맞지 않는 칸은 버린다.
     *
     * @param photoKey 확정한 비공개 사진 저장소 키. 명함 제작을 희망한 배우만 받는다.
     * @param today 생년월일이 미래인지 볼 한국 날짜
     */
    public EventRegistration(
            long eventId, EventRegistrationForm form, String photoKey, LocalDate today, Instant createdAt
    ) {
        this(eventId, form, photoKey, today, createdAt, null);
    }

    public EventRegistration(
            long eventId, EventRegistrationForm form, String photoKey, LocalDate today,
            Instant createdAt, UUID requestId
    ) {
        this.eventId = requirePositive(eventId, "이벤트 ID는 1 이상이어야 합니다.");
        if (requestId != null) {
            this.idempotencyKey = requestId.toString();
        }
        writeForm(normalize(form, photoKey, today), photoKey);
        this.createdAt = Objects.requireNonNull(createdAt);
    }

    public long replayId(EventRegistrationForm form, String photoKey, LocalDate today) {
        EventRegistrationForm submitted = normalize(form, photoKey, today);
        if (!storedForm().equals(submitted) || (businessCardRequested && !Objects.equals(this.photoKey, photoKey))) {
            throw new BusinessException(REGISTRATION_REQUEST_MISMATCH, "처음 제출한 신청 내용과 다릅니다.");
        }
        return id;
    }

    private EventRegistrationForm storedForm() {
        if (!businessCardRequested) {
            return EventRegistrationForm.withoutBusinessCard(participantType, name, phone, affiliation, currentWork);
        }
        return new EventRegistrationForm(participantType, name, phone, true, email, snsHandle, birthDate,
                null, activityFields, otherActivity, noCareer, careers, intro, snsPlatform);
    }

    private static EventRegistrationForm normalize(EventRegistrationForm form, String photoKey, LocalDate today) {
        if (form == null || form.participantType() == null) {
            throw invalid("참가 구분을 선택해 주세요.");
        }
        String name = required(form.name(), MAX_NAME_LENGTH, "이름");
        String phone = phone(form.phone());
        if (form.participantType() == EventParticipantType.PRODUCER) {
            return EventRegistrationForm.withoutBusinessCard(form.participantType(), name, phone,
                    required(form.affiliation(), MAX_AFFILIATION_LENGTH, "소속"),
                    required(form.currentWork(), MAX_CURRENT_WORK_LENGTH, "지금 하고 계신 일"));
        }
        if (!form.businessCardRequested()) {
            return EventRegistrationForm.withoutBusinessCard(form.participantType(), name, phone, null);
        }
        return normalizeCard(form, name, phone, photoKey, today);
    }

    private static EventRegistrationForm normalizeCard(
            EventRegistrationForm form, String name, String phone, String photoKey, LocalDate today
    ) {
        String email = email(form.email());
        String handle = snsHandle(form.snsPlatform(), form.snsHandle());
        String intro = optional(form.intro(), MAX_INTRO_LENGTH, "한 줄 소개");
        LocalDate birthDate = birthDate(form.birthDate(), today);
        if (photoKey == null || photoKey.isBlank()) {
            throw invalid("프로필 사진을 올려 주세요.");
        }
        Set<EventActivityField> fields = activityFields(form.activityFields());
        return new EventRegistrationForm(form.participantType(), name, phone, true, email, handle, birthDate, null,
                fields, otherActivity(fields, form.otherActivity()), form.noCareer(),
                careers(form.noCareer(), form.careers()), intro, form.snsPlatform());
    }

    private static String otherActivity(Set<EventActivityField> fields, String value) {
        if (fields.contains(EventActivityField.OTHER)) {
            return required(value, MAX_OTHER_ACTIVITY_LENGTH, "기타 분야");
        }
        return null;
    }

    private void writeForm(EventRegistrationForm form, String photoKey) {
        this.participantType = form.participantType();
        this.name = form.name();
        this.phone = form.phone();
        this.affiliation = form.affiliation();
        this.currentWork = form.currentWork();
        if (form.businessCardRequested()) {
            writeBusinessCard(form, photoKey);
        }
    }

    /**
     * 명함 제작을 희망한 배우가 적은 명함 정보. 이메일·생년월일·사진·분야와 경력(또는 경력 없음)이 필요하고, SNS와 뒷면
     * 한 줄 소개는 선택이다.
     */
    private void writeBusinessCard(EventRegistrationForm form, String photoKey) {
        this.businessCardRequested = true;
        this.businessCardKey = UUID.randomUUID().toString();
        this.email = form.email();
        this.snsPlatform = form.snsPlatform();
        this.snsHandle = form.snsHandle();
        this.intro = form.intro();
        this.birthDate = form.birthDate();
        this.photoKey = photoKey;
        this.activityFields = form.activityFields();
        this.otherActivity = form.otherActivity();
        this.noCareer = form.noCareer();
        this.careers = form.careers();
    }

    /** 같은 상태를 다시 저장하면 기존 확인 시각을 유지한다. 확인 시각은 DB와 같은 마이크로초 단위로 보관한다. */
    public boolean changePaymentStatus(EventPaymentStatus status, Instant now) {
        if (status == null) {
            throw invalid("입금 상태를 선택해 주세요.");
        }
        if (this.paymentStatus == status) {
            return false;
        }
        this.paymentStatus = status;
        this.paymentConfirmedAt = status == EventPaymentStatus.CONFIRMED
                ? Objects.requireNonNull(now).truncatedTo(ChronoUnit.MICROS) : null;
        return true;
    }

    public boolean needsBusinessCardKey() {
        return businessCardRequested && businessCardKey == null;
    }

    /** 구버전 서버가 배포 중 접수한 명함의 누락 키만 보완한다. 호출자는 이벤트 행을 먼저 잠근다. */
    public void ensureBusinessCardKey() {
        if (needsBusinessCardKey()) {
            businessCardKey = UUID.randomUUID().toString();
        }
    }

    /** 인쇄한 주소는 유지하고 목적지와 회원 연결만 교체한다. 공개 QR은 회원 연결 권한이 아니다. */
    public void connectBusinessCard(String profileUrl, Long memberId) {
        if (!businessCardRequested || businessCardKey == null) {
            throw invalid("명함을 신청한 참가자만 연결할 수 있습니다.");
        }
        this.businessCardProfileUrl = BusinessCardProfileUrl.normalize(profileUrl);
        if (memberId != null) {
            requirePositive(memberId, "회원 ID는 1 이상이어야 합니다.");
        }
        this.businessCardMemberId = memberId;
    }

    private static String snsHandle(EventSnsPlatform platform, String handle) {
        String normalized = optional(handle, MAX_SNS_HANDLE_LENGTH, "SNS 계정명");
        if (platform == null && normalized == null) {
            return null;
        }
        if (platform == null || normalized == null) {
            throw invalid("SNS 유형과 계정명을 함께 입력하거나 모두 비워 주세요.");
        }
        if (SNS_LINK.matcher(normalized).find()) {
            throw invalid("SNS 링크 대신 계정명이나 채널명을 입력해 주세요.");
        }
        return normalized;
    }

    /** 신청 화면과 같은 형식으로 휴대폰 번호를 정리한다. 숫자만 적어도 받는다. */
    public static String normalizePhone(String value) {
        if (value == null) {
            return null;
        }
        String digits = value.replaceAll("[^0-9]", "");
        if (digits.length() == 11) {
            return "%s-%s-%s".formatted(digits.substring(0, 3), digits.substring(3, 7), digits.substring(7));
        }
        if (digits.length() == 10) {
            return "%s-%s-%s".formatted(digits.substring(0, 3), digits.substring(3, 6), digits.substring(6));
        }
        return value.strip();
    }

    /** 정해진 순서(연극·뮤지컬·매체·유튜브·기타)로 정리한다. */
    private static Set<EventActivityField> activityFields(Set<EventActivityField> value) {
        if (value == null || value.isEmpty() || value.stream().anyMatch(Objects::isNull)) {
            throw invalid("활동 분야를 하나 이상 골라 주세요.");
        }
        return new LinkedHashSet<>(EnumSet.copyOf(value));
    }

    /** 신입이면 경력을 받지 않고, 아니면 한 줄 이상 {@value #MAX_CAREERS}줄까지 받는다. */
    private static List<EventRegistrationCareer> careers(boolean noCareer, List<EventRegistrationCareer> value) {
        List<EventRegistrationCareer> careers = value == null ? List.of() : value;
        if (careers.stream().anyMatch(Objects::isNull)) {
            throw invalid("경력을 확인해 주세요.");
        }
        if (noCareer) {
            if (!careers.isEmpty()) {
                throw invalid("경력 없음을 고르면 경력을 적지 않아요.");
            }
            return new ArrayList<>();
        }
        if (careers.isEmpty()) {
            throw invalid("경력을 한 줄 이상 적거나 경력 없음을 골라 주세요.");
        }
        if (careers.size() > MAX_CAREERS) {
            throw new BusinessException(INVALID_INPUT, "경력은 %d줄까지 적을 수 있습니다.", MAX_CAREERS);
        }
        return new ArrayList<>(careers);
    }

    private static String phone(String value) {
        String normalized = normalizePhone(value);
        if (normalized == null || !PHONE.matcher(normalized).matches()) {
            throw invalid("휴대폰 번호는 010-1234-5678 형식으로 입력해 주세요.");
        }
        return normalized;
    }

    private static String email(String value) {
        String normalized = required(value, MAX_EMAIL_LENGTH, "이메일");
        if (!EMAIL.matcher(normalized).matches()) {
            throw invalid("이메일 주소를 확인해 주세요.");
        }
        return normalized;
    }

    private static LocalDate birthDate(LocalDate value, LocalDate today) {
        if (value == null) {
            throw invalid("생년월일을 입력해 주세요.");
        }
        if (value.isBefore(EARLIEST_BIRTH_DATE) || (today != null && value.isAfter(today))) {
            throw invalid("생년월일을 확인해 주세요.");
        }
        return value;
    }

    private static String required(String value, int maxLength, String label) {
        String normalized = optional(value, maxLength, label);
        if (normalized == null) {
            throw new BusinessException(INVALID_INPUT, "%s을(를) 입력해 주세요.", label);
        }
        return normalized;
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

    private static BusinessException invalid(String message) {
        return new BusinessException(INVALID_INPUT, message);
    }
}
