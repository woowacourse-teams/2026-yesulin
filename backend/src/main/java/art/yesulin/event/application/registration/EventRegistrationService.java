package art.yesulin.event.application.registration;

import static art.yesulin.event.domain.EventErrorCode.BUSINESS_CARD_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;
import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_DUPLICATE;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_SAVE_FAILED;

import art.yesulin.event.application.registration.EventRegistrationPhotoStorage.PreparedPhoto;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventRegistrationStatus;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.image.EventImageRules;
import art.yesulin.event.domain.registration.EventPaymentStatus;
import art.yesulin.event.domain.registration.EventRegistration;
import art.yesulin.event.domain.registration.EventRegistrationForm;
import art.yesulin.event.domain.registration.EventRegistrationPhotoUpload;
import art.yesulin.event.domain.registration.EventRegistrationPhotoUploadRepository;
import art.yesulin.event.domain.registration.EventRegistrationRepository;
import art.yesulin.event.domain.registration.RegistrationCheck;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.global.logging.JdbcErrorLogFilter;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.hibernate.exception.ConstraintViolationException;
import org.hibernate.exception.ConstraintViolationException.ConstraintKind;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 로그인 없이 받는 이벤트 참가 신청. 공개했고 참가 신청서를 켰으며 종료일이 지나지 않은 이벤트만 받는다.
 * 배우의 프로필 사진은 브라우저가 비공개 경로로 바로 올리고, 신청을 보낼 때 업로드 키로 한 번 확정한다.
 * 운영자는 이벤트별 신청자를 보고 지울 수 있으며, 지운 신청의 사진은 커밋 뒤 저장소에서 지운다.
 */
@Service
@RequiredArgsConstructor
public class EventRegistrationService {

    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private static final String PHONE_CONSTRAINT = "uk_event_registrations_phone";
    private static final String REQUEST_CONSTRAINT = "uk_event_registrations_idempotency";
    private static final String TARGET_TYPE = "EVENT_REGISTRATION";

    private final PlatformTransactionManager transactionManager;
    private final EventRepository eventRepository;
    private final EventRegistrationRepository repository;
    private final EventRegistrationPhotoUploadRepository uploadRepository;
    private final EventRegistrationPhotoCleanup photoCleanup;
    private final EventRegistrationPhotoStorage storage;
    private final AdminAuditLogRepository auditLogRepository;
    private final Clock clock;
    private final EventBusinessCardService businessCardService;
    private final ApplicationEventPublisher eventPublisher;

    /** 신청을 받고 명함 제작 마감 전인 이벤트에서만 명함 사진 올릴 자리를 준다. */
    @Transactional
    public EventRegistrationPhotoUploadResult preparePhotoUpload(long eventId, String reportedType, long size) {
        Event event = publishedEvent(eventId, false);
        requireOpen(event);
        requireBusinessCardOpen(event);
        String contentType = EventImageRules.contentType(reportedType).orElseThrow(() ->
                new BusinessException(INVALID_INPUT, "사진은 JPG·PNG·WebP만 올릴 수 있습니다."));
        if (size <= 0 || size > EventImageRules.MAX_BYTES) {
            throw new BusinessException(
                    INVALID_INPUT, "사진은 %dMB까지 올릴 수 있습니다.", EventImageRules.MAX_BYTES / 1024 / 1024
            );
        }
        PreparedPhoto prepared = storage.prepare(contentType);
        uploadRepository.save(new EventRegistrationPhotoUpload(
                prepared.objectKey(), contentType, size, clock.instant()
        ));
        return EventRegistrationPhotoUploadResult.of(prepared.upload(), prepared.objectKey());
    }

    public long register(long eventId, EventRegistrationForm form, String photoUploadKey, boolean privacyAgreed) {
        return register(new RegistrationAttempt(eventId, form, photoUploadKey, privacyAgreed, null));
    }

    @Transactional(propagation = Propagation.NEVER)
    public long register(
            long eventId, EventRegistrationForm form, String photoUploadKey, boolean privacyAgreed, UUID requestId
    ) {
        return register(new RegistrationAttempt(eventId, form, photoUploadKey, privacyAgreed, requestId));
    }

    private long register(RegistrationAttempt attempt) {
        if (!attempt.hasPhoto()) {
            return registerVerified(attempt, Optional.empty());
        }
        return registerWithPhoto(attempt);
    }

    private long registerWithPhoto(RegistrationAttempt attempt) {
        PhotoCheck check;
        try {
            check = snapshot().execute(status -> checkPhoto(attempt));
        } catch (BusinessException failure) {
            return recoverAdmissionFailure(attempt, failure);
        }
        if (check.existing().isPresent()) {
            return check.existing().get();
        }
        return verifyAndRegister(attempt, check.pending());
    }

    private PhotoCheck checkPhoto(RegistrationAttempt attempt) {
        Event event = publishedEvent(attempt.eventId(), false);
        Optional<Long> existing = replay(event, attempt);
        if (existing.isPresent()) {
            return new PhotoCheck(existing, Optional.empty());
        }
        checkRegistration(event, attempt);
        return new PhotoCheck(Optional.empty(), pendingPhoto(attempt.photoKey()));
    }

    private long verifyAndRegister(RegistrationAttempt attempt, Optional<PendingPhoto> pending) {
        Optional<Long> verified;
        try {
            if (attempt.requestId() != null && pending.isEmpty()) {
                throw photoRejected();
            }
            verified = pending.map(this::verifyContents);
        } catch (BusinessException failure) {
            return recover(attempt, failure);
        }
        return registerVerified(attempt, verified);
    }

    private long recoverAdmissionFailure(RegistrationAttempt attempt, BusinessException failure) {
        var code = failure.getErrorCode();
        if (code == REGISTRATION_CLOSED || code == REGISTRATION_DUPLICATE || code == BUSINESS_CARD_CLOSED) {
            return recover(attempt, failure);
        }
        throw failure;
    }

    private long recover(RegistrationAttempt attempt, BusinessException failure) {
        if (attempt.requestId() == null) {
            throw failure;
        }
        return snapshot().execute(status -> replay(publishedEvent(attempt.eventId(), false), attempt)
                .orElseThrow(() -> failure));
    }

    private long registerVerified(RegistrationAttempt attempt, Optional<Long> verifiedId) {
        try {
            return transaction().execute(status -> {
                Event event = publishedEvent(attempt.eventId(), true);
                return checkAfterLock(event, attempt).orElseGet(() -> admit(event, attempt, verifiedId));
            });
        } catch (DataIntegrityViolationException failure) {
            return recoverConflict(attempt, failure);
        }
    }

    private Optional<Long> checkAfterLock(Event event, RegistrationAttempt attempt) {
        if (attempt.requestId() == null) {
            checkRegistration(event, attempt);
            return Optional.empty();
        }
        return checkKeyedRegistration(event, attempt);
    }

    private Optional<Long> checkKeyedRegistration(Event event, RegistrationAttempt attempt) {
        attempt.requireConsent();
        RegistrationCheck check = repository.checkAdmission(
                event.getId(), attempt.requestId().toString(), normalizedPhone(attempt.form()));
        if (check.sameRequestId() != null) {
            var saved = repository.findById(check.sameRequestId()).orElseThrow();
            return Optional.of(saved.replayId(attempt.form(), attempt.photoKey(), today()));
        }
        requireOpen(event.registrationStatusOn(today(), check.total()));
        checkPhoneAndDeadline(event, attempt, check.samePhoneId() != null);
        return Optional.empty();
    }

    private Optional<Long> replay(Event event, RegistrationAttempt attempt) {
        if (attempt.requestId() == null) {
            return Optional.empty();
        }
        attempt.requireConsent();
        return repository.findByEventIdAndIdempotencyKey(event.getId(), attempt.requestId().toString())
                .map(saved -> saved.replayId(attempt.form(), attempt.photoKey(), today()));
    }

    private long admit(Event event, RegistrationAttempt attempt, Optional<Long> verifiedId) {
        var upload = verifiedId.flatMap(uploadRepository::findForUpdate);
        return saveRegistration(event, attempt, claimPhoto(attempt.hasPhoto(), upload));
    }

    private TransactionTemplate snapshot() {
        TransactionTemplate read = new TransactionTemplate(transactionManager);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        return read;
    }

    private TransactionTemplate transaction() {
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        return transaction;
    }

    private void checkRegistration(Event event, RegistrationAttempt attempt) {
        requireOpen(event);
        attempt.requireConsent();
        String phone = normalizedPhone(attempt.form());
        boolean duplicatePhone = phone != null && repository.existsByEventIdAndPhone(event.getId(), phone);
        checkPhoneAndDeadline(event, attempt, duplicatePhone);
    }

    private void checkPhoneAndDeadline(Event event, RegistrationAttempt attempt, boolean duplicatePhone) {
        if (duplicatePhone) {
            throw duplicate();
        }
        if (attempt.requestsCard()) {
            requireBusinessCardOpen(event);
        }
    }

    private static String normalizedPhone(EventRegistrationForm form) {
        if (form == null) {
            return null;
        }
        return EventRegistration.normalizePhone(form.phone());
    }

    private long saveRegistration(Event event, RegistrationAttempt attempt, String photoKey) {
        EventRegistration registration = new EventRegistration(
                event.getId(), attempt.form(), photoKey, today(), clock.instant(), attempt.requestId()
        );
        JdbcErrorLogFilter.withCodesOnly(() -> repository.saveAndFlush(registration));
        eventPublisher.publishEvent(new EventRegisteredEvent(event.getId(), event.getTitle(), registration.getId(),
                registration.getParticipantType(), registration.isBusinessCardRequested()));
        return registration.getId();
    }

    private long recoverConflict(RegistrationAttempt attempt, DataIntegrityViolationException failure) {
        if (violates(failure, PHONE_CONSTRAINT)) {
            return recover(attempt, duplicate());
        }
        var error = new BusinessException(REGISTRATION_SAVE_FAILED, "신청을 저장하지 못했습니다. 잠시 후 다시 신청해 주세요.");
        if (violates(failure, REQUEST_CONSTRAINT)) {
            return recover(attempt, error);
        }
        throw error;
    }

    private static boolean violates(DataIntegrityViolationException failure, String constraint) {
        for (Throwable cause = failure.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof ConstraintViolationException violation && matchesUnique(violation, constraint)) {
                return true;
            }
        }
        return false;
    }

    private static boolean matchesUnique(ConstraintViolationException violation, String constraint) {
        if (violation.getKind() != ConstraintKind.UNIQUE || violation.getConstraintName() == null) {
            return false;
        }
        String name = violation.getConstraintName().toLowerCase(Locale.ROOT);
        return name.equals(constraint)
                || name.equals("event_registrations." + constraint)
                || name.startsWith("public." + constraint + " index ");
    }

    /** 목록 전체의 접수 수를 한 번에 조회해 이벤트별로 정리한다. */
    public Map<Long, Long> counts(List<Long> eventIds) {
        if (eventIds.isEmpty()) {
            return Map.of();
        }
        return repository.countForEventIds(eventIds).stream().collect(Collectors.toMap(
                EventRegistrationRepository.RegistrationCount::getEventId,
                EventRegistrationRepository.RegistrationCount::getTotal
        ));
    }

    public long count(long eventId) {
        return repository.countByEventId(eventId);
    }

    /** 입금 확인을 저장한다. 접수 순서와 정원 계산은 입금 여부로 달라지지 않는다. */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public AdminEventRegistrationResult changePaymentStatus(
            long adminId, long eventId, long registrationId, EventPaymentStatus status
    ) {
        eventRepository.findByIdForUpdate(eventId).orElseThrow(EventRegistrationService::eventNotFound);
        EventRegistration registration = repository.findById(registrationId)
                .filter(candidate -> candidate.getEventId() == eventId)
                .orElseThrow(() -> new BusinessException(REGISTRATION_NOT_FOUND, "참가 신청을 찾을 수 없습니다."));
        EventPaymentStatus previous = registration.getPaymentStatus();
        if (registration.changePaymentStatus(status, clock.instant())) {
            auditLogRepository.save(new AdminAuditLog(adminId, AdminAction.EVENT_REGISTRATION_PAYMENT_CHANGED,
                    TARGET_TYPE, registration.getId(), "%s → %s".formatted(previous, status)));
        }
        registration.ensureBusinessCardKey();
        return adminResult(registration);
    }

    @Transactional(propagation = Propagation.NEVER)
    public List<AdminEventRegistrationResult> findAllForAdmin(long eventId) {
        var registrations = snapshot().execute(status -> readRegistrations(eventId));
        return registrations.orElseGet(() -> transaction().execute(status -> recoverMissingKeysAndList(eventId)));
    }

    private Optional<List<AdminEventRegistrationResult>> readRegistrations(long eventId) {
        if (!eventRepository.existsById(eventId)) {
            throw eventNotFound();
        }
        List<EventRegistration> registrations = repository.findAllByEventIdOrderByIdAsc(eventId);
        if (registrations.stream().anyMatch(EventRegistration::needsBusinessCardKey)) {
            return Optional.empty();
        }
        return Optional.of(registrations.stream().map(this::adminResult).toList());
    }

    private List<AdminEventRegistrationResult> recoverMissingKeysAndList(long eventId) {
        eventRepository.findByIdForUpdate(eventId).orElseThrow(EventRegistrationService::eventNotFound);
        List<EventRegistration> registrations = repository.findAllByEventIdOrderByIdAsc(eventId);
        registrations.forEach(EventRegistration::ensureBusinessCardKey);
        return registrations.stream().map(this::adminResult).toList();
    }

    private AdminEventRegistrationResult adminResult(EventRegistration registration) {
        return AdminEventRegistrationResult.from(registration,
                registration.getPhotoKey() == null ? null : storage.downloadUrl(registration.getPhotoKey()),
                businessCardService.describe(registration));
    }

    /**
     * 명함 자료 내려받기에 담을 명함 희망 배우를 먼저 온 순서로 준다. 개인정보를 내보내므로 감사 로그를 남긴다(내용은 담지 않는다).
     */
    @Transactional
    public List<BusinessCardEntry> prepareBusinessCardExport(long adminId, long eventId) {
        if (!eventRepository.existsById(eventId)) {
            throw eventNotFound();
        }
        List<BusinessCardEntry> entries = repository.findAllByEventIdOrderByIdAsc(eventId).stream()
                .filter(EventRegistration::isBusinessCardRequested)
                .map(BusinessCardEntry::from)
                .toList();
        auditLogRepository.save(new AdminAuditLog(
                adminId, AdminAction.EVENT_REGISTRATION_EXPORTED, "EVENT", eventId,
                "명함 자료 %d명 내려받기".formatted(entries.size())
        ));
        return entries;
    }

    /** 신청을 지운다. 되돌릴 수 없고, 사진은 커밋 뒤 저장소에서 지운다. 감사 로그에는 신청 내용을 담지 않는다. */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(long adminId, long eventId, long registrationId) {
        eventRepository.findByIdForUpdate(eventId).orElseThrow(EventRegistrationService::eventNotFound);
        EventRegistration registration = repository.findById(registrationId)
                .filter(candidate -> candidate.getEventId() == eventId)
                .orElseThrow(() -> new BusinessException(REGISTRATION_NOT_FOUND, "참가 신청을 찾을 수 없습니다."));
        auditLogRepository.save(new AdminAuditLog(
                adminId, AdminAction.EVENT_REGISTRATION_DELETED, TARGET_TYPE, registration.getId(),
                "이벤트 %d 참가 신청 삭제".formatted(eventId)
        ));
        repository.delete(registration);
        photoCleanup.schedule(List.of(registration));
    }

    /** 이벤트를 지울 때 그 이벤트의 참가 신청과 사진도 함께 지운다. */
    @Transactional
    public void deleteAllOf(long eventId) {
        List<EventRegistration> registrations = repository.findAllByEventIdOrderByIdAsc(eventId);
        repository.deleteAll(registrations);
        photoCleanup.schedule(registrations);
    }

    public int deleteUnclaimedPhotos() {
        return photoCleanup.sweep();
    }

    private String claimPhoto(boolean withPhoto, Optional<EventRegistrationPhotoUpload> locked) {
        if (!withPhoto) {
            return null;
        }
        EventRegistrationPhotoUpload upload = locked.filter(candidate -> !candidate.isCleanupStarted())
                .orElseThrow(EventRegistrationService::photoRejected);
        uploadRepository.delete(upload);
        return upload.getObjectKey();
    }

    private record PhotoCheck(Optional<Long> existing, Optional<PendingPhoto> pending) {
    }

    private record PendingPhoto(long id, String key, String type, long size) {
    }

    private Optional<PendingPhoto> pendingPhoto(String key) {
        if (!storage.isKey(key)) {
            throw photoRejected();
        }
        return uploadRepository.findByObjectKey(key)
                .filter(upload -> !upload.isCleanupStarted())
                .map(upload -> new PendingPhoto(
                        upload.getId(), upload.getObjectKey(), upload.getContentType(), upload.getSize()
                ));
    }

    private long verifyContents(PendingPhoto photo) {
        if (!storage.confirm(photo.key(), photo.type(), photo.size())) {
            throw new BusinessException(INVALID_INPUT, "사진을 다 올리지 못했거나 사진 파일이 아닙니다. 다시 올려 주세요.");
        }
        return photo.id();
    }

    private Event publishedEvent(long eventId, boolean lock) {
        return findEvent(eventId, lock)
                .filter(Event::isPublished)
                .filter(event -> event.getRegistrationType() != EventRegistrationType.PROFILE_REVIEW)
                .orElseThrow(EventRegistrationService::eventNotFound);
    }

    private void requireOpen(Event event) {
        requireOpen(event.registrationStatusOn(today(), repository.countByEventId(event.getId())));
    }

    private void requireOpen(EventRegistrationStatus status) {
        if (status == EventRegistrationStatus.FULL) {
            throw new BusinessException(REGISTRATION_CLOSED, "선착순 모집 정원이 마감되었습니다.");
        }
        if (status != EventRegistrationStatus.OPEN) {
            throw new BusinessException(REGISTRATION_CLOSED, "참가 신청을 받지 않는 이벤트입니다.");
        }
    }

    private Optional<Event> findEvent(long eventId, boolean lock) {
        if (lock) {
            return eventRepository.findByIdForUpdate(eventId);
        }
        return eventRepository.findById(eventId);
    }

    /** 명함 제작 마감 시각이 지나면 명함 희망을 받지 않는다. 참가 신청 자체는 종료일까지 받는다. */
    private void requireBusinessCardOpen(Event event) {
        if (!event.isAcceptingBusinessCardsAt(clock.instant())) {
            throw new BusinessException(
                    BUSINESS_CARD_CLOSED, "프로필 명함 제작 신청 기간이 끝났습니다. 명함 희망을 끄고 신청해 주십시오."
            );
        }
    }

    private LocalDate today() {
        return LocalDate.now(clock.withZone(KOREA));
    }

    private static BusinessException duplicate() {
        return new BusinessException(REGISTRATION_DUPLICATE, "이미 이 휴대폰 번호로 신청했습니다.");
    }

    private static BusinessException eventNotFound() {
        return new BusinessException(NOT_FOUND, "이벤트를 찾을 수 없습니다.");
    }

    /** 이 신청서에서 올린 사진이 아니거나 이미 쓴 사진이다. */
    private static BusinessException photoRejected() {
        return new BusinessException(INVALID_INPUT, "사진을 찾을 수 없습니다. 다시 올려 주세요.");
    }
}
