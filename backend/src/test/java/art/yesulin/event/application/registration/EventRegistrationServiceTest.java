package art.yesulin.event.application.registration;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import art.yesulin.auth.application.AuthErrorCode;
import art.yesulin.auth.application.memberlink.MemberLinkCodeService;
import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.auth.domain.memberlink.MemberLinkCode;
import art.yesulin.auth.domain.memberlink.MemberLinkCodeErrorCode;
import art.yesulin.auth.domain.memberlink.MemberLinkCodeRepository;
import art.yesulin.event.application.AdminEventResult;
import art.yesulin.event.application.EventService;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventContent;
import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.event.domain.EventRegistrationStatus;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.EventStatus;
import art.yesulin.event.domain.image.EventImageRules;
import art.yesulin.event.domain.registration.EventActivityField;
import art.yesulin.event.domain.registration.EventParticipantType;
import art.yesulin.event.domain.registration.EventPaymentStatus;
import art.yesulin.event.domain.registration.EventRegistrationCareer;
import art.yesulin.event.domain.registration.EventRegistrationForm;
import art.yesulin.event.domain.registration.EventRegistrationPhotoDeletionRepository;
import art.yesulin.event.domain.registration.EventRegistrationPhotoUploadRepository;
import art.yesulin.event.domain.registration.EventRegistrationRepository;
import art.yesulin.event.domain.registration.EventSnsPlatform;
import art.yesulin.event.domain.registration.RegistrationCheck;
import art.yesulin.event.domain.registration.visit.EventBusinessCardVisit;
import art.yesulin.event.domain.registration.visit.EventBusinessCardVisitRepository;
import art.yesulin.file.application.storage.ObjectUpload;
import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.global.exception.ErrorCode;
import art.yesulin.support.FakeObjectStorage;
import art.yesulin.support.ObjectStorageTestConfiguration;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.core.task.AsyncTaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:event-registration-service;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate"
})
@Import({ObjectStorageTestConfiguration.class, EventRegistrationServiceTest.PrecisionClockConfiguration.class})
class EventRegistrationServiceTest {

    private static final long ADMIN_ID = 1L;
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 0, 0, 0, 0, 0, 0, 0};
    private static final StoredObjectMetadata JPEG_METADATA = new StoredObjectMetadata("image/jpeg", JPEG.length);
    private static final LocalDate BIRTH_DATE = LocalDate.of(2001, 3, 14);

    @Autowired
    private EventRegistrationService registrationService;

    @MockitoBean
    private EventRegistrationNotifier registrationNotifier;

    @Autowired
    private EventBusinessCardService businessCardService;

    @Autowired
    private EventBusinessCardVisitRepository visitRepository;

    @Autowired
    private MemberRepository memberRepository;

    @Autowired
    private MemberLinkCodeService memberLinkCodeService;

    @Autowired
    private MemberLinkCodeRepository memberLinkCodeRepository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private EventService eventService;

    @MockitoSpyBean
    private EventRepository eventRepository;

    @MockitoSpyBean
    private EventRegistrationRepository registrationRepository;

    @MockitoSpyBean
    private EventRegistrationPhotoUploadRepository uploadRepository;

    @MockitoSpyBean
    private EventRegistrationPhotoDeletionRepository deletionRepository;

    @MockitoBean(name = "applicationTaskExecutor")
    private AsyncTaskExecutor cleanupExecutor;

    @Autowired
    private AdminAuditLogRepository auditLogRepository;

    @MockitoSpyBean
    private FakeObjectStorage storage;

    @Autowired
    private BusinessCardArchive businessCardArchive;

    @BeforeEach
    void setUp() {
        reset(registrationNotifier);
        memberLinkCodeRepository.deleteAll();
        registrationRepository.deleteAll();
        uploadRepository.deleteAll();
        deletionRepository.deleteAll();
        eventRepository.deleteAll();
        auditLogRepository.deleteAll();
    }

    @Test
    void committedPhotoWinsOverConcurrentStorageTimeout() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        long[] winner = new long[1];
        duringRead(photo, () -> {
            winner[0] = submitCard(event, photo, request);
            throw new StoragePoolTimeoutException(new IllegalStateException());
        });
        long recovered = submitCard(event, photo, request);
        assertEquals(winner[0], recovered);
        verify(storage, times(2)).inspectOnce(eq(photo), any(Duration.class));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void photoFailureWithoutCommitPreservesRequestForRetry() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        doThrow(new StoragePoolTimeoutException(new IllegalStateException())).doCallRealMethod()
                .when(storage).inspectOnce(eq(photo), any(Duration.class));
        assertCode(EventErrorCode.PHOTO_UNAVAILABLE, () -> submitCard(event, photo, request));
        verify(registrationRepository, times(2)).findByEventIdAndIdempotencyKey(event, request.toString());
        assertTrue(uploadRepository.findByObjectKey(photo).isPresent());
        verifyNoInteractions(registrationNotifier);
        assertEquals(submitCard(event, photo, request), submitCard(event, photo, request));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void replayPreservesAdminChangesAfterCardDeadlineAndPeriodEnd() {
        long event = openEvent();
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        long id = submitCard(event, photo, request);
        final var card = businessCardService.updateProfile(ADMIN_ID, event, id, "https://example.test/profile");
        final var paid = registrationService.changePaymentStatus(ADMIN_ID, event, id, EventPaymentStatus.CONFIRMED);
        eventService.update(ADMIN_ID, event, cardClosingAt(Instant.now().minusSeconds(60)), null, null);
        assertEquals(id, submitCard(event, photo, request));
        eventService.update(ADMIN_ID, event, content(true, LocalDate.of(2020, 1, 1)), null, null);
        assertEquals(id, submitCard(event, photo, request));
        var row = registrationService.findAllForAdmin(event).getFirst();
        assertEquals(card, row.businessCard());
        assertEquals(paid.paymentConfirmedAt(), row.paymentConfirmedAt());
        verify(storage).inspectOnce(eq(photo), any(Duration.class));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void deletionReleasesRequestButCannotRestoreConsumedPhoto() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        long id = submitCard(event, photo, request);
        registrationService.delete(ADMIN_ID, event, id);
        assertCode(EventErrorCode.INVALID_INPUT, () -> submitCard(event, photo, request));
        assertEquals(0, registrationRepository.countByEventId(event));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void deletionRollbackRetainsRequestButCommittedDeletionAllowsNewRegistration() {
        long event = capacityEvent(1);
        UUID request = UUID.randomUUID();
        long id = submitProducer(event, request);
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            registrationService.delete(ADMIN_ID, event, id);
            status.setRollbackOnly();
        });
        assertEquals(id, submitProducer(event, request));
        registrationService.delete(ADMIN_ID, event, id);
        assertTrue(submitProducer(event, request) > id);
        assertEquals(1, registrationRepository.countByEventId(event));
        verify(registrationNotifier, times(2)).notifyRegistered(any());
        eventService.delete(ADMIN_ID, event);
        assertCode(EventErrorCode.NOT_FOUND, () -> submitProducer(event, request));
    }

    @Test
    void checksNewKeyedRegistrationOnceAfterEventLock() {
        long event = openEvent();
        UUID request = UUID.randomUUID();
        clearInvocations(eventRepository, registrationRepository);
        submitProducer(event, request);
        var order = inOrder(eventRepository, registrationRepository);
        order.verify(eventRepository).findByIdForUpdate(event);
        order.verify(registrationRepository).checkAdmission(event, request.toString(), "010-1234-1000");
        order.verify(registrationRepository).saveAndFlush(any());
        verify(registrationRepository, never()).countByEventId(event);
        verify(registrationRepository, never()).existsByEventIdAndPhone(anyLong(), any());
        verify(registrationRepository, never()).findByEventIdAndIdempotencyKey(anyLong(), any());
    }

    @Test
    void distinguishesKeyAndPhoneMatchesEvenWhenFull() {
        long event = capacityEvent(2);
        UUID request = UUID.randomUUID();
        long saved = submitProducer(event, request);
        assertCode(EventErrorCode.REGISTRATION_DUPLICATE, () -> submitProducer(event, UUID.randomUUID()));
        registerWithoutPhoto(event, "010-1234-2000");
        var other = EventRegistrationForm.withoutBusinessCard(EventParticipantType.ACTOR, "일반 신청", "01012342000", null);
        assertEquals(saved, submitProducer(event, request));
        assertCode(EventErrorCode.REGISTRATION_REQUEST_MISMATCH,
                () -> registrationService.register(event, other, null, true, request));
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> submitProducer(event, UUID.randomUUID()));
        assertEquals(2, registrationRepository.countByEventId(event));
    }

    @Test
    void missingConsentPrecedesLookupAndMissingFieldsStillUseDomainValidation() {
        long event = openEvent();
        UUID request = UUID.randomUUID();
        assertCode(EventErrorCode.INVALID_INPUT, () -> registrationService.register(event, null, null, false, request));
        verify(registrationRepository, never()).checkAdmission(anyLong(), any(), any());
        assertCode(EventErrorCode.INVALID_INPUT, () -> registrationService.register(event, null, null, true, request));
        var missingPhone = EventRegistrationForm.withoutBusinessCard(EventParticipantType.ACTOR, "일반 신청", null, null);
        assertCode(EventErrorCode.INVALID_INPUT,
                () -> registrationService.register(event, missingPhone, null, true, request));
        verify(registrationRepository, never()).saveAndFlush(any());
    }

    @Test
    void differentKeysCompeteForTheLastSeat() throws Exception {
        long event = capacityEvent(1);
        var first = plainApplication(event, "01012341000", UUID.randomUUID());
        var second = plainApplication(event, "01012341001", UUID.randomUUID());
        assertKeyedRace(event, first, second, EventErrorCode.REGISTRATION_CLOSED);
    }

    @Test
    void sameKeyWithDifferentBodiesConflictsEvenWhenTheWinnerFillsTheEvent() throws Exception {
        long event = capacityEvent(1);
        UUID request = UUID.randomUUID();
        var first = plainApplication(event, "01012341000", request);
        var second = plainApplication(event, "01012341001", request);
        assertKeyedRace(event, first, second, EventErrorCode.REGISTRATION_REQUEST_MISMATCH);
    }

    @Test
    void differentKeysCannotRegisterTheSameNormalizedPhoneConcurrently() throws Exception {
        long event = capacityEvent(2);
        var first = plainApplication(event, "01012341000", UUID.randomUUID());
        var second = plainApplication(event, "010-1234-1000", UUID.randomUUID());
        assertKeyedRace(event, first, second, EventErrorCode.REGISTRATION_DUPLICATE);
    }

    private LongSupplier plainApplication(long event, String phone, UUID request) {
        var form = EventRegistrationForm.withoutBusinessCard(EventParticipantType.ACTOR, "일반 신청", phone, null);
        return () -> registrationService.register(event, form, null, true, request);
    }

    private void assertKeyedRace(long event, LongSupplier first, LongSupplier second, EventErrorCode rejected)
            throws Exception {
        try (var pool = Executors.newFixedThreadPool(2)) {
            var attempts = new TransactionTemplate(transactionManager).execute(status -> {
                eventRepository.findByIdForUpdate(event).orElseThrow();
                clearInvocations(eventRepository);
                var a = pool.submit(() -> attemptRegistration(first, rejected));
                var b = pool.submit(() -> attemptRegistration(second, rejected));
                verify(eventRepository, timeout(5000).times(2)).findByIdForUpdate(event);
                return List.of(a, b);
            });
            assertSingleWinner(event, attempts, first, second);
        }
    }

    private OptionalLong attemptRegistration(LongSupplier submit, EventErrorCode rejected) {
        try {
            return OptionalLong.of(submit.getAsLong());
        } catch (BusinessException failure) {
            assertEquals(rejected, failure.getErrorCode());
            return OptionalLong.empty();
        }
    }

    private void assertSingleWinner(
            long event, List<Future<OptionalLong>> attempts, LongSupplier first, LongSupplier second
    ) throws Exception {
        var a = attempts.getFirst().get(10, TimeUnit.SECONDS);
        var b = attempts.getLast().get(10, TimeUnit.SECONDS);
        assertNotEquals(a.isPresent(), b.isPresent());
        a.ifPresent(id -> assertEquals(id, first.getAsLong()));
        b.ifPresent(id -> assertEquals(id, second.getAsLong()));
        assertOnlyRegistration(event, a.orElseGet(b::getAsLong));
    }

    private void assertOnlyRegistration(long event, long saved) {
        var rows = registrationRepository.findAllByEventIdOrderByIdAsc(event);
        assertEquals(1, rows.size());
        assertEquals(saved, rows.getFirst().getId());
        verify(registrationRepository).saveAndFlush(any());
        var notice = ArgumentCaptor.forClass(EventRegisteredEvent.class);
        verify(registrationNotifier).notifyRegistered(notice.capture());
        assertEquals(event, notice.getValue().eventId());
        assertEquals(saved, notice.getValue().registrationId());
    }

    @Test
    void keyedPhotoRechecksLastSeatAfterVerification() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        var competitor = plainApplication(event, "01012341001", UUID.randomUUID());
        duringRead(photo, competitor::getAsLong);
        assertPhotoRejectedAfterCompetition(event, photo, EventErrorCode.REGISTRATION_CLOSED);
    }

    @Test
    void keyedPhotoRechecksNormalizedPhoneAfterVerification() {
        long event = capacityEvent(2);
        String photo = uploadedPhoto(event);
        duringRead(photo, () -> submitProducer(event, UUID.randomUUID()));
        assertPhotoRejectedAfterCompetition(event, photo, EventErrorCode.REGISTRATION_DUPLICATE);
    }

    private void assertPhotoRejectedAfterCompetition(long event, String photo, EventErrorCode expected) {
        assertCode(expected, () -> submitCard(event, photo, UUID.randomUUID()));
        assertTrue(uploadRepository.findByObjectKey(photo).isPresent());
        assertEquals(1, registrationRepository.countByEventId(event));
        verify(registrationRepository).saveAndFlush(any());
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void keyedPhotoCanRetryAfterManualClosureDuringVerification() {
        long event = openEvent();
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        duringRead(photo, () -> eventService.changeRegistrationClosed(ADMIN_ID, event, true));
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> submitCard(event, photo, request));
        assertTrue(uploadRepository.findByObjectKey(photo).isPresent());
        assertEquals(0, registrationRepository.countByEventId(event));
        verify(registrationRepository, never()).saveAndFlush(any());
        verifyNoInteractions(registrationNotifier);
        assertRetryAfterReopening(event, photo, request);
    }

    private void assertRetryAfterReopening(long event, String photo, UUID request) {
        eventService.changeRegistrationClosed(ADMIN_ID, event, false);
        long saved = submitCard(event, photo, request);
        assertEquals(saved, submitCard(event, photo, request));
        assertTrue(uploadRepository.findByObjectKey(photo).isEmpty());
        assertOnlyRegistration(event, saved);
    }

    @Test
    void onlyMatchingCommitRecoversAfterUniqueViolation() {
        long event = openEvent();
        UUID request = UUID.randomUUID();
        long saved = submitProducer(event, request);
        missLockedLookup(event, request, saved);
        var errors = captureJdbcErrors(() -> assertEquals(saved, submitProducer(event, request)));
        assertTrue(errors.stream().anyMatch(log -> log.getFormattedMessage().contains("SQLState: 23505")));
        assertTrue(errors.stream().noneMatch(log -> log.getFormattedMessage().contains(request.toString())));
        verify(registrationRepository, times(2)).saveAndFlush(any());
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void requestConstraintWithChangedPhoneRechecksOriginalAfterRollback() {
        long event = openEvent();
        UUID request = UUID.randomUUID();
        long saved = submitProducer(event, request);
        missLockedLookup(event, request, saved);
        var other = EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.PRODUCER, "관계자", "01012341001", "극장", "연출");
        assertCode(EventErrorCode.REGISTRATION_REQUEST_MISMATCH,
                () -> registrationService.register(event, other, null, true, request));
        verify(registrationRepository, times(2)).saveAndFlush(any());
        verify(registrationNotifier).notifyRegistered(any());
    }

    private void missLockedLookup(long event, UUID request, long saved) {
        missAdmissionCheck(event, request);
        doAnswer(call -> {
            assertTrue(TransactionSynchronizationManager.isCurrentTransactionReadOnly());
            return registrationRepository.findById(saved);
        }).when(registrationRepository).findByEventIdAndIdempotencyKey(event, request.toString());
    }

    private void missAdmissionCheck(long event, UUID request) {
        doReturn(new RegistrationCheck(null, 1, null)).when(registrationRepository)
                .checkAdmission(eq(event), eq(request.toString()), any());
    }

    private void skipInitialLookup(long event, UUID request, long saved) {
        doReturn(Optional.empty()).doAnswer(call -> {
            assertTrue(TransactionSynchronizationManager.isCurrentTransactionReadOnly());
            return registrationRepository.findById(saved);
        }).when(registrationRepository).findByEventIdAndIdempotencyKey(event, request.toString());
    }

    @Test
    void requestConstraintWithoutVisibleMatchDoesNotAssumeSuccess() {
        long event = openEvent();
        UUID request = UUID.randomUUID();
        submitProducer(event, request);
        missAdmissionCheck(event, request);
        doReturn(Optional.empty()).when(registrationRepository)
                .findByEventIdAndIdempotencyKey(event, request.toString());
        var other = EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.PRODUCER, "관계자", "01012341001", "극장", "연출");
        assertCode(EventErrorCode.REGISTRATION_SAVE_FAILED,
                () -> registrationService.register(event, other, null, true, request));
        verify(registrationRepository, times(2)).saveAndFlush(any());
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void failedInsertRollsBackRequestAndPhotoTogether() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        jdbc.execute("alter table event_registrations add constraint reject_key check (idempotency_key is null)");
        try {
            assertCode(EventErrorCode.REGISTRATION_SAVE_FAILED, () -> submitCard(event, photo, request));
        } finally {
            jdbc.execute("alter table event_registrations drop constraint reject_key");
        }
        assertTrue(registrationRepository.findByEventIdAndIdempotencyKey(event, request.toString()).isEmpty());
        assertTrue(uploadRepository.findByObjectKey(photo).isPresent());
        verifyNoInteractions(registrationNotifier);
        assertEquals(submitCard(event, photo, request), submitCard(event, photo, request));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void rechecksSubmittedCardOnPreflightClosureWithoutReadingPhotoAgain() {
        long event = capacityEvent(1);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        long saved = submitCard(event, photo, request);
        skipInitialLookup(event, request, saved);
        assertEquals(saved, submitCard(event, photo, request));
        verify(storage).inspectOnce(eq(photo), any(Duration.class));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void differentSubmissionDuringPhotoVerificationCannotTakeSecondSeat() {
        long event = capacityEvent(2);
        String photo = uploadedPhoto(event);
        UUID request = UUID.randomUUID();
        duringRead(photo, () -> submitProducer(event, request));
        assertCode(EventErrorCode.REGISTRATION_REQUEST_MISMATCH, () -> submitCard(event, photo, request));
        assertEquals(1, registrationRepository.countByEventId(event));
        assertTrue(uploadRepository.findByObjectKey(photo).isPresent());
        verify(registrationNotifier).notifyRegistered(any());
    }

    private long submitCard(long event, String photo, UUID request) {
        return registrationService.register(event, actor("010-1234-1000"), photo, true, request);
    }

    private long submitProducer(long event, UUID request) {
        var form = EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.PRODUCER, "관계자", "01012341000", "극장", "연출");
        return registrationService.register(event, form, null, true, request);
    }

    @Test
    void notifiesOnlyAfterRegistrationCommits() {
        long eventId = openEvent();
        long[] id = new long[1];
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            id[0] = registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                    EventParticipantType.ACTOR, "알림 확인", "010-1234-8001", null), null, true);
            verifyNoInteractions(registrationNotifier);
        });
        verify(registrationNotifier).notifyRegistered(new EventRegisteredEvent(
                eventId, eventRepository.findById(eventId).orElseThrow().getTitle(), id[0],
                EventParticipantType.ACTOR, false
        ));
    }

    @Test
    void doesNotNotifyWhenRegistrationRollsBack() {
        long eventId = openEvent();
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                    EventParticipantType.ACTOR, "롤백 확인", "010-1234-8002", null), null, true);
            status.setRollbackOnly();
        });
        verifyNoInteractions(registrationNotifier);
        assertEquals(0, registrationRepository.countByEventId(eventId));
    }

    @Test
    void actorRegistersWithUploadedPhotoAndAdminSeesIt() {
        long eventId = openEvent();
        String photoKey = uploadedPhoto(eventId);

        registrationService.register(eventId, actor("010-1234-5678"), photoKey, true);

        List<AdminEventRegistrationResult> registrations = registrationService.findAllForAdmin(eventId);
        assertEquals(1, registrations.size());
        AdminEventRegistrationResult registration = registrations.getFirst();
        assertEquals(EventParticipantType.ACTOR, registration.participantType());
        assertEquals(BIRTH_DATE, registration.birthDate());
        assertEquals(EventSnsPlatform.INSTAGRAM, registration.snsPlatform());
        assertEquals("@haneul", registration.snsHandle());
        assertEquals(storage.createDownloadUrl(photoKey), registration.photoUrl());
        assertEquals(List.of(EventActivityField.THEATER, EventActivityField.MUSICAL), registration.activityFields());
        assertEquals(List.of(new AdminEventRegistrationResult.Career("2025-09", "연극 <달빛 정거장>", "민수 역")),
                registration.careers());
        assertTrue(uploadRepository.findByObjectKey(photoKey).isEmpty());
        assertEquals(4, UUID.fromString(registration.businessCard().publicId()).version());
        assertTrue(registration.businessCard().url()
                .endsWith("/events/cards/" + registration.businessCard().publicId()));
        assertNull(businessCardService.destination(registration.businessCard().publicId()));
    }

    @Test
    void listingCurrentCardsAndOrdinaryRegistrationsDoesNotLockEvent() {
        long eventId = openEvent();
        long card = registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        long ordinary = registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "일반", "010-1234-5679", null), null, true);
        clearInvocations(eventRepository);

        List<AdminEventRegistrationResult> rows = registrationService.findAllForAdmin(eventId);

        assertEquals(List.of(card, ordinary), rows.stream().map(AdminEventRegistrationResult::id).toList());
        assertEquals(registrationRepository.findById(card).orElseThrow().getBusinessCardKey(),
                rows.getFirst().businessCard().publicId());
        assertNull(rows.getLast().businessCard());
        verify(eventRepository, times(0)).findByIdForUpdate(eventId);
    }

    @Test
    void listingMissingEventReturnsNotFoundWithoutLock() {
        assertCode(EventErrorCode.NOT_FOUND, () -> registrationService.findAllForAdmin(Long.MAX_VALUE));
        verify(eventRepository, times(0)).findByIdForUpdate(Long.MAX_VALUE);
    }

    @Test
    void onlyFirstReadOfLegacyCardRequiresEventLock() {
        long eventId = openEvent();
        long id = registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        jdbc.update("update event_registrations set business_card_key = null where id = ?", id);
        clearInvocations(eventRepository);

        String key = registrationService.findAllForAdmin(eventId).getFirst().businessCard().publicId();
        assertEquals(key, registrationRepository.findById(id).orElseThrow().getBusinessCardKey());
        assertEquals(key, registrationService.findAllForAdmin(eventId).getFirst().businessCard().publicId());
        verify(eventRepository, times(1)).findByIdForUpdate(eventId);
    }

    @Test
    void concurrentAdminReadsRecoverMissingQrKeyOnlyOnce() throws Exception {
        long eventId = openEvent();
        long id = registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        // 최초 마이그레이션 뒤 구버전 서버가 저장한 신청을 재현한다.
        jdbc.update("update event_registrations set business_card_key = null where id = ?", id);
        try (java.util.concurrent.ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Future<String>> results = java.util.stream.IntStream.range(0, 2)
                    .mapToObj(index -> executor.submit(() ->
                            registrationService.findAllForAdmin(eventId).getFirst()
                                    .businessCard().publicId())).toList();
            String key = results.getFirst().get(10, TimeUnit.SECONDS);
            assertEquals(4, UUID.fromString(key).version());
            assertEquals(key, results.getLast().get(10, TimeUnit.SECONDS));
            assertEquals(key, registrationRepository.findById(id).orElseThrow().getBusinessCardKey());
            assertEquals(key, registrationService.findAllForAdmin(eventId).getFirst()
                    .businessCard().publicId());
        }
    }

    @Test
    void editingLegacyCardRecoversKeyWithoutOpeningAdminListFirst() {
        long eventId = openEvent();
        long id = registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        jdbc.update("update event_registrations set business_card_key = null where id = ?", id);
        EventBusinessCardResult card = businessCardService.updateProfile(
                ADMIN_ID, eventId, id, "https://example.test/actor");
        assertEquals(card.publicId(), registrationRepository.findById(id).orElseThrow().getBusinessCardKey());
        assertEquals("https://example.test/actor", businessCardService.visit(card.publicId()));
        assertEquals(card.publicId(), registrationService.findAllForAdmin(eventId).getFirst()
                .businessCard().publicId());
    }

    @Test
    void aggregatesAllCardsWithinEventWithoutIndividualVisitRecords() {
        long eventId = openEvent();
        long firstId = registrationService.register(
                eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        long secondId = registrationService.register(
                eventId, actor("010-2345-6789"), uploadedPhoto(eventId), true);
        String firstKey = registrationRepository.findById(firstId).orElseThrow().getBusinessCardKey();
        final String secondKey = registrationRepository.findById(secondId).orElseThrow().getBusinessCardKey();
        assertNull(businessCardService.destination(firstKey));
        assertEquals(0, businessCardService.visitStats(eventId, 1).daily().getFirst().visits());

        assertNull(businessCardService.visit(firstKey));
        businessCardService.updateProfile(ADMIN_ID, eventId, secondId, "https://example.test/actor");
        assertEquals("https://example.test/actor", businessCardService.visit(secondKey));
        businessCardService.visit(secondKey);
        businessCardService.destination(firstKey);
        registrationService.findAllForAdmin(eventId);
        assertEquals(3, businessCardService.visitStats(eventId, 1).daily().getFirst().visits());

        long otherEventId = openEvent();
        long otherId = registrationService.register(
                otherEventId, actor("010-3456-7890"), uploadedPhoto(otherEventId), true);
        businessCardService.visit(registrationRepository.findById(otherId).orElseThrow().getBusinessCardKey());
        assertEquals(1, businessCardService.visitStats(otherEventId, 1).daily().getFirst().visits());
        assertEquals(3, businessCardService.visitStats(eventId, 1).daily().getFirst().visits());
        assertCode(EventErrorCode.NOT_FOUND, () -> businessCardService.visitStats(Long.MAX_VALUE, 14));
        assertCode(EventErrorCode.INVALID_INPUT, () -> businessCardService.visitStats(eventId, 91));
        assertCode(EventErrorCode.INVALID_INPUT, () -> businessCardService.visitStats(eventId, 0));
        assertCode(EventErrorCode.REGISTRATION_NOT_FOUND, () -> businessCardService.visit("not-a-key"));

        registrationService.delete(ADMIN_ID, eventId, firstId);
        assertCode(EventErrorCode.REGISTRATION_NOT_FOUND, () -> businessCardService.visit(firstKey));
        assertEquals(3, businessCardService.visitStats(eventId, 1).daily().getFirst().visits());
        eventService.delete(ADMIN_ID, eventId);
        assertEquals(1, visitRepository.count());
        assertEquals(1, businessCardService.visitStats(otherEventId, 1).daily().getFirst().visits());
    }

    @Test
    void dailyStatsUseKoreanMidnightAndFillDatesWithoutVisits() {
        long eventId = openEvent();
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        Instant midnight = today.atStartOfDay(ZoneId.of("Asia/Seoul")).toInstant();
        visitRepository.saveAllAndFlush(List.of(
                new EventBusinessCardVisit(eventId, midnight.minusSeconds(30 * 86_400L)),
                new EventBusinessCardVisit(eventId, midnight.minusSeconds(1)),
                new EventBusinessCardVisit(eventId, midnight),
                new EventBusinessCardVisit(eventId, midnight.plusSeconds(1))
        ));

        EventBusinessCardVisitStats stats = businessCardService.visitStats(eventId, 2);

        assertEquals(2, stats.daily().size());
        assertEquals(today.minusDays(1), stats.fromDate());
        assertEquals(today, stats.toDate());
        assertEquals(1, stats.daily().getFirst().visits());
        assertEquals(2, stats.daily().getLast().visits());
        assertEquals(0, businessCardService.visitStats(eventId, 7).daily().getFirst().visits());
        assertEquals(4, visitRepository.count());
        eventService.delete(ADMIN_ID, eventId);
        assertEquals(0, visitRepository.count());
    }

    @Test
    void concurrentVisitsAreAllRecorded() throws Exception {
        long eventId = openEvent();
        long registrationId = registrationService.register(
                eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        businessCardService.updateProfile(ADMIN_ID, eventId, registrationId, "https://example.test/profile");
        String key = registrationService.findAllForAdmin(eventId).getFirst().businessCard().publicId();
        try (java.util.concurrent.ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Future<String>> visits = java.util.stream.IntStream.range(0, 20)
                    .mapToObj(index -> executor.submit(() -> businessCardService.visit(key))).toList();
            for (Future<String> visit : visits) {
                assertEquals("https://example.test/profile", visit.get(10, TimeUnit.SECONDS));
            }
        }
        assertEquals(20, businessCardService.visitStats(eventId, 1).daily().getFirst().visits());
    }

    @Test
    void codeConnectsMemberWhileProfileEditsAndUnlinkingKeepThePrintedQr() {
        long eventId = openEvent();
        final long registrationId = registrationService.register(
                eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        final EventBusinessCardResult original = registrationService.findAllForAdmin(eventId).getFirst().businessCard();
        Member member = memberRepository.saveAndFlush(Member.ofApplicant());
        var issued = memberLinkCodeService.issue(member.getId());
        assertEquals(600, issued.expiresInSeconds());
        assertEquals(30, issued.reissueAfterSeconds());
        String code = issued.code();
        assertCode(MemberLinkCodeErrorCode.COOLDOWN, () -> memberLinkCodeService.issue(member.getId()));
        assertEquals(MemberLinkCode.hash(code), memberLinkCodeRepository.findById(member.getId()).orElseThrow()
                .getCodeHash());
        businessCardService.updateProfile(ADMIN_ID, eventId, registrationId, "https://example.test/actor/first");

        EventBusinessCardResult connected = businessCardService.connectMember(ADMIN_ID, eventId, registrationId, code);

        assertEquals(original.publicId(), connected.publicId());
        assertEquals(original.url(), connected.url());
        assertEquals(member.getId(), connected.memberId());
        assertEquals("https://example.test/actor/first", connected.profileUrl());
        assertCode(MemberLinkCodeErrorCode.INVALID,
                () -> businessCardService.connectMember(ADMIN_ID, eventId, registrationId, code));
        businessCardService.updateProfile(ADMIN_ID, eventId, registrationId, "https://example.test/actor/new");
        assertEquals(member.getId(), registrationService.findAllForAdmin(eventId).getFirst().businessCard().memberId());
        businessCardService.disconnectMember(ADMIN_ID, eventId, registrationId);
        assertEquals("https://example.test/actor/new", businessCardService.destination(original.publicId()));
        businessCardService.updateProfile(ADMIN_ID, eventId, registrationId, null);
        assertNull(businessCardService.destination(original.publicId()));
        assertEquals(original.url(), registrationService.findAllForAdmin(eventId).getFirst().businessCard().url());
        assertTrue(auditLogRepository.findAll().stream()
                .anyMatch(log -> log.getAction() == AdminAction.EVENT_BUSINESS_CARD_CONNECTED));
        memberRepository.delete(member);
    }

    @Test
    void failedRegistrationLookupDoesNotConsumeCodeAndWrongRolesCannotIssue() {
        long eventId = openEvent();
        final long registrationId = registrationService.register(
                eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        Member producer = memberRepository.saveAndFlush(Member.ofProducer("qr-producer@example.test", "unused"));
        Member member = memberRepository.saveAndFlush(Member.ofApplicant());
        String code = memberLinkCodeService.issue(member.getId()).code();

        assertCode(AuthErrorCode.FORBIDDEN, () -> memberLinkCodeService.issue(producer.getId()));
        assertCode(AuthErrorCode.FORBIDDEN, () -> memberLinkCodeService.issue(Long.MAX_VALUE));
        assertThrows(IllegalStateException.class, () -> new TransactionTemplate(transactionManager).execute(status -> {
            memberLinkCodeService.consume(code);
            throw new IllegalStateException("연결 저장 실패");
        }));
        assertCode(EventErrorCode.REGISTRATION_NOT_FOUND,
                () -> businessCardService.connectMember(ADMIN_ID, eventId + 1, registrationId, code));
        assertNull(memberLinkCodeRepository.findById(member.getId()).orElseThrow().getUsedAt());
        assertEquals(member.getId(), businessCardService.connectMember(
                ADMIN_ID, eventId, registrationId, code).memberId());
        memberRepository.delete(member);
        memberRepository.delete(producer);
    }

    @Test
    void expiredCodeCannotConnectButReissueInvalidatesOldCodeAndWorks() {
        long eventId = openEvent();
        long registrationId = registrationService.register(
                eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        Member member = memberRepository.saveAndFlush(Member.ofApplicant());
        memberLinkCodeRepository.saveAndFlush(new MemberLinkCode(
                member.getId(), MemberLinkCode.hash("ABCDEFGH"), Instant.now().minusSeconds(601)));

        assertCode(MemberLinkCodeErrorCode.INVALID,
                () -> businessCardService.connectMember(ADMIN_ID, eventId, registrationId, "abcd-efgh"));
        String replacement = memberLinkCodeService.issue(member.getId()).code();
        assertCode(MemberLinkCodeErrorCode.INVALID,
                () -> businessCardService.connectMember(ADMIN_ID, eventId, registrationId, "ABCDEFGH"));
        assertNull(registrationService.findAllForAdmin(eventId).getFirst().businessCard().memberId());
        assertEquals(member.getId(), businessCardService.connectMember(
                ADMIN_ID, eventId, registrationId, replacement).memberId());
        memberRepository.delete(member);
    }

    @Test
    void concurrentAdminsCanUseOneCodeForOnlyOneRegistration() throws Exception {
        long eventId = openEvent();
        long first = registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);
        long second = registrationService.register(eventId, actor("010-2345-6789"), uploadedPhoto(eventId), true);
        Member member = memberRepository.saveAndFlush(Member.ofApplicant());
        String code = memberLinkCodeService.issue(member.getId()).code();
        CountDownLatch start = new CountDownLatch(1);
        try (java.util.concurrent.ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            List<Future<Integer>> results = List.of(first, second).stream().map(id -> executor.submit(() -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try {
                    businessCardService.connectMember(ADMIN_ID, eventId, id, code);
                    return 1;
                } catch (BusinessException exception) {
                    assertEquals(MemberLinkCodeErrorCode.INVALID, exception.getErrorCode());
                    return 0;
                }
            })).toList();
            start.countDown();
            assertEquals(1, results.getFirst().get(10, TimeUnit.SECONDS) + results.getLast().get(10, TimeUnit.SECONDS));
        }
        assertEquals(1, registrationService.findAllForAdmin(eventId).stream()
                .filter(item -> member.getId().equals(item.businessCard().memberId())).count());
        memberRepository.delete(member);
    }

    @Test
    void producerRegistersWithoutPhoto() {
        long eventId = openEvent();

        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.PRODUCER, "이도현", "010-2345-6789", "남극장", "캐스팅 담당"
        ), null, true);

        AdminEventRegistrationResult registration = registrationService.findAllForAdmin(eventId).getFirst();
        assertEquals("남극장", registration.affiliation());
        assertEquals("캐스팅 담당", registration.currentWork());
        assertNull(registration.photoUrl());
    }

    @Test
    void actorWithoutBusinessCardRegistersWithoutPhotoAndIgnoresUploadedPhoto() {
        long eventId = openEvent();
        String photoKey = uploadedPhoto(eventId);

        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "박서윤", "010-3456-7890", null
        ), photoKey, true);

        AdminEventRegistrationResult registration = registrationService.findAllForAdmin(eventId).getFirst();
        assertFalse(registration.businessCardRequested());
        assertNull(registration.photoUrl());
        assertNull(registration.email());
        assertTrue(uploadRepository.findByObjectKey(photoKey).isPresent());
    }

    @Test
    void businessCardActorCannotRegisterWithoutPhoto() {
        long eventId = openEvent();

        assertThrows(BusinessException.class, () -> registrationService.register(
                eventId, actor("010-1234-5678"), null, true));
        assertTrue(registrationService.findAllForAdmin(eventId).isEmpty());
    }

    @Test
    void stopsBusinessCardsAfterDeadlineButKeepsTakingRegistrations() {
        long eventId = published(cardClosingAt(Instant.now().minusSeconds(60)));

        assertCode(EventErrorCode.BUSINESS_CARD_CLOSED,
                () -> registrationService.preparePhotoUpload(eventId, "image/jpeg", JPEG.length));
        assertCode(EventErrorCode.BUSINESS_CARD_CLOSED,
                () -> registrationService.register(eventId, actor("010-1234-5678"), null, true));
        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "박서윤", "010-3456-7890", null
        ), null, true);

        assertEquals(1, registrationService.findAllForAdmin(eventId).size());
        assertFalse(eventService.findPublic(eventId).businessCardOpen());
    }

    @Test
    void takesBusinessCardsBeforeDeadline() {
        long eventId = published(cardClosingAt(Instant.now().plusSeconds(3_600)));

        registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);

        assertTrue(registrationService.findAllForAdmin(eventId).getFirst().businessCardRequested());
        assertTrue(eventService.findPublic(eventId).businessCardOpen());
    }

    @Test
    void exportsOnlyBusinessCardActorsWithPhotosAndLeavesAuditLog() throws Exception {
        long eventId = openEvent();
        String photoKey = uploadedPhoto(eventId);
        final long cardId = registrationService.register(eventId, new EventRegistrationForm(
                EventParticipantType.ACTOR, "김하늘", "010-1234-5678", true, "haneul@test.com", "@haneul", BIRTH_DATE,
                null, Set.of(EventActivityField.MUSICAL), null, false,
                List.of(new EventRegistrationCareer("2025-09", "연극 <달빛, 정거장>", "민수 역")),
                " 노래로 이야기를 전하는 배우 ", EventSnsPlatform.INSTAGRAM
        ), photoKey, true);
        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "박서윤", "010-3456-7890", null
        ), null, true);

        List<BusinessCardEntry> entries = registrationService.prepareBusinessCardExport(ADMIN_ID, eventId);
        ByteArrayOutputStream zip = new ByteArrayOutputStream();
        businessCardArchive.write(entries, zip);

        assertEquals(1, entries.size());
        assertEquals("노래로 이야기를 전하는 배우", entries.getFirst().intro());
        assertEquals(EventSnsPlatform.INSTAGRAM, entries.getFirst().snsPlatform());
        Map<String, byte[]> files = unzip(zip.toByteArray());
        assertTrue(files.containsKey("photos/%d.jpg".formatted(cardId)));
        String json = new String(files.get("business-cards.json"), StandardCharsets.UTF_8);
        assertTrue(json.contains("\"name\" : \"김하늘\""));
        assertTrue(json.contains("\"snsPlatform\" : \"INSTAGRAM\""));
        assertTrue(json.contains("\"photoFile\" : \"photos/%d.jpg\"".formatted(cardId)));
        assertFalse(json.contains("010-1234-5678"));
        assertFalse(json.contains("private/"));
        String csv = new String(files.get("business-cards.csv"), StandardCharsets.UTF_8);
        assertTrue(csv.startsWith("﻿신청번호"));
        assertTrue(csv.contains("\"2025-09 연극 <달빛, 정거장> 민수 역\""));
        assertTrue(csv.contains("'@haneul,INSTAGRAM"));
        assertTrue(auditLogRepository.findAll().stream()
                .map(AdminAuditLog::getAction)
                .anyMatch(AdminAction.EVENT_REGISTRATION_EXPORTED::equals));
    }

    @Test
    void rejectsSamePhoneTwiceInOneEvent() {
        long eventId = openEvent();
        registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), true);

        BusinessException exception = assertThrows(BusinessException.class, () ->
                registrationService.register(eventId, actor("01012345678"), uploadedPhoto(eventId), true));
        assertEquals(EventErrorCode.REGISTRATION_DUPLICATE, exception.getErrorCode());
        verify(registrationNotifier, times(1)).notifyRegistered(any(EventRegisteredEvent.class));
    }

    @Test
    void handlesPhoneConstraintWhenDuplicateLookupMisses() {
        long id = openEvent();
        registerWithoutPhoto(id, "010-1234-1000");
        doReturn(false).when(registrationRepository).existsByEventIdAndPhone(id, "010-1234-1000");

        List<ILoggingEvent> errors = captureJdbcErrors(() ->
                assertCode(EventErrorCode.REGISTRATION_DUPLICATE, () -> registerWithoutPhoto(id, "01012341000")));
        assertTrue(errors.stream().anyMatch(log -> log.getFormattedMessage().contains("SQLState: 23505")));
        assertTrue(errors.stream().noneMatch(log -> log.getFormattedMessage().contains("010-1234-1000")));
        assertTrue(errors.stream().noneMatch(log -> log.getThrowableProxy() != null));
        verify(registrationRepository, times(2)).saveAndFlush(any());
        assertEquals(1, registrationRepository.countByEventId(id));
        verify(registrationNotifier).notifyRegistered(any());
    }

    private List<ILoggingEvent> captureJdbcErrors(Runnable operation) {
        Logger logger = (Logger) LoggerFactory.getLogger("org.hibernate.orm.jdbc.error");
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            operation.run();
            return List.copyOf(appender.list);
        } finally {
            logger.detachAppender(appender);
            appender.stop();
        }
    }

    @Test
    void reportsSaveFailureForOtherUniqueConstraint() {
        long id = openEvent();
        registerWithoutPhoto(id, "010-1234-1000");
        jdbc.execute("alter table event_registrations add constraint uk_event_registrations_phone_backup"
                + " unique (event_id, name)");
        try {
            assertCode(EventErrorCode.REGISTRATION_SAVE_FAILED, () -> registerWithoutPhoto(id, "010-1234-1001"));
        } finally {
            jdbc.execute("alter table event_registrations drop constraint uk_event_registrations_phone_backup");
        }
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void unknownIntegrityFailureDoesNotDiscloseTheDatabaseMessage() {
        long id = openEvent();
        doThrow(new DataIntegrityViolationException("uk_event_registrations_phone"))
                .when(registrationRepository).saveAndFlush(any());

        BusinessException failure = assertThrows(BusinessException.class,
                () -> registerWithoutPhoto(id, "01012341000"));
        assertEquals(EventErrorCode.REGISTRATION_SAVE_FAILED, failure.getErrorCode());
        assertEquals("신청을 저장하지 못했습니다. 잠시 후 다시 신청해 주세요.", failure.getMessage());
        verifyNoInteractions(registrationNotifier);
    }

    @Test
    void rejectedSaveKeepsThePhotoAndSeatForManualRetry() {
        long id = capacityEvent(1);
        String key = uploadedPhoto(id);
        jdbc.execute("alter table event_registrations add constraint reject_save check (event_id <> " + id + ")");
        try {
            assertCode(EventErrorCode.REGISTRATION_SAVE_FAILED, () -> registerPhoto(id, key));
            assertEquals(0, registrationRepository.countByEventId(id));
            assertTrue(uploadRepository.findByObjectKey(key).isPresent());
            verifyNoInteractions(registrationNotifier);
        } finally {
            jdbc.execute("alter table event_registrations drop constraint reject_save");
        }
        registerPhoto(id, key);
        assertEquals(1, registrationRepository.countByEventId(id));
        assertTrue(uploadRepository.findByObjectKey(key).isEmpty());
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    void rejectsWithoutPrivacyConsentOrWithPhotoThatWasNotUploaded() {
        long eventId = openEvent();

        assertThrows(BusinessException.class, () ->
                registrationService.register(eventId, actor("010-1234-5678"), uploadedPhoto(eventId), false));
        String notUploaded = registrationService.preparePhotoUpload(eventId, "image/jpeg", JPEG.length).uploadKey();
        assertThrows(BusinessException.class, () ->
                registrationService.register(eventId, actor("010-1234-5678"), notUploaded, true));
        assertThrows(BusinessException.class, () -> registrationService.register(
                eventId, actor("010-1234-5678"), "private/company-photos/20261026/x", true));
        assertTrue(registrationService.findAllForAdmin(eventId).isEmpty());
    }

    @Test
    void acceptsOnlyPublishedEventsWithRegistrationOpen() {
        long pending = eventService.create(ADMIN_ID, content(true, null), null, null).id();
        long withoutForm = published(content(false, null));
        long ended = published(content(true, LocalDate.of(2020, 1, 1)));

        assertCode(EventErrorCode.NOT_FOUND, () -> registrationService.preparePhotoUpload(pending, "image/jpeg", 10));
        assertCode(EventErrorCode.REGISTRATION_CLOSED,
                () -> registrationService.preparePhotoUpload(withoutForm, "image/jpeg", 10));
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> registrationService.register(
                ended, actor("010-1234-5678"), null, true));
    }

    @Test
    void adminDeletesRegistrationWithPhotoAndLeavesAuditLog() {
        long eventId = openEvent();
        String photoKey = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), photoKey, true);

        registrationService.delete(ADMIN_ID, eventId, id);

        assertTrue(registrationService.findAllForAdmin(eventId).isEmpty());
        assertEquals(1, deletionRepository.count());
        runCleanup();
        assertEquals(0, deletionRepository.count());
        assertFalse(storage.contains(photoKey));
        assertTrue(auditLogRepository.findAll().stream()
                .map(AdminAuditLog::getAction)
                .anyMatch(AdminAction.EVENT_REGISTRATION_DELETED::equals));
        assertCode(EventErrorCode.REGISTRATION_NOT_FOUND, () -> registrationService.delete(ADMIN_ID, eventId, id));
    }

    @Test
    void deletingEventDeletesItsRegistrationsAndPhotos() {
        long eventId = openEvent();
        String photoKey = uploadedPhoto(eventId);
        registrationService.register(eventId, actor("010-1234-5678"), photoKey, true);

        eventService.delete(ADMIN_ID, eventId);

        assertEquals(0, registrationRepository.count());
        runCleanup();
        assertEquals(0, deletionRepository.count());
        assertFalse(storage.contains(photoKey));
    }

    @Test
    void rollsBackDeletionWithPhotoAndAudit() {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), key, true);
        final long previousAudits = auditLogRepository.count();

        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            registrationService.delete(ADMIN_ID, eventId, id);
            assertEquals(1, deletionRepository.count());
            assertTrue(storage.contains(key));
            verifyNoInteractions(cleanupExecutor);
            status.setRollbackOnly();
        });

        verifyNoInteractions(cleanupExecutor);
        assertEquals(0, deletionRepository.count());
        assertEquals(previousAudits, auditLogRepository.count());
        assertTrue(registrationRepository.existsById(id));
        assertTrue(storage.contains(key));
    }

    @Test
    void preservesEventAndPhotosIfRecordingDeletionFails() {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        registerPhoto(eventId, key);
        final long previousAudits = auditLogRepository.count();
        doThrow(IllegalStateException.class).when(deletionRepository).saveAll(any());

        assertThrows(IllegalStateException.class, () -> eventService.delete(ADMIN_ID, eventId));

        verifyNoInteractions(cleanupExecutor);
        assertTrue(eventRepository.existsById(eventId));
        assertEquals(1, registrationRepository.countByEventId(eventId));
        assertEquals(previousAudits, auditLogRepository.count());
        assertTrue(storage.contains(key));
    }

    @Test
    void retriesOnlyFailedPhotosWhenDeletingAnEvent() {
        long eventId = openEvent();
        String failed = uploadedPhoto(eventId);
        String removed = uploadedPhoto(eventId);
        registerPhoto(eventId, failed);
        registrationService.register(eventId, actor("010-1234-5678"), removed, true);
        registerWithoutPhoto(eventId, "010-1234-1001");
        doThrow(IllegalStateException.class).doCallRealMethod().when(storage).delete(failed);

        eventService.delete(ADMIN_ID, eventId);
        assertEquals(2, deletionRepository.count());
        runCleanup();

        assertTrue(storage.contains(failed));
        assertFalse(storage.contains(removed));
        assertEquals(failed, deletionRepository.findAll().getFirst().getObjectKey());
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertEquals(0, registrationService.deleteUnclaimedPhotos());
        verify(storage, times(1)).delete(removed);
        assertFalse(storage.contains(failed));
    }

    @Test
    void recoversConfirmedPhotoWhenExecutorRejectsCleanup() {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), key, true);
        doThrow(TaskRejectedException.class).when(cleanupExecutor).execute(any(Runnable.class));

        registrationService.delete(ADMIN_ID, eventId, id);

        assertFalse(registrationRepository.existsById(id));
        assertTrue(storage.contains(key));
        assertEquals(1, deletionRepository.count());
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertFalse(storage.contains(key));
        assertEquals(0, deletionRepository.count());
    }

    @Test
    void retriesAfterLosingTheStorageDeleteResponse() {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), key, true);
        loseDeleteResponse(key);

        registrationService.delete(ADMIN_ID, eventId, id);
        runCleanup();

        assertFalse(storage.contains(key));
        assertEquals(1, deletionRepository.count());
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertEquals(0, deletionRepository.count());
    }

    @Test
    void retriesWhenSavingCompletionFails() {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), key, true);
        doThrow(IllegalStateException.class).when(deletionRepository).finish(anyLong());

        registrationService.delete(ADMIN_ID, eventId, id);
        runCleanup();

        reset(deletionRepository);
        assertFalse(storage.contains(key));
        assertEquals(1, deletionRepository.count());
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertEquals(0, deletionRepository.count());
    }

    @Test
    void cleanupAndImmediateDeletionCanOverlap() throws Exception {
        long eventId = openEvent();
        String key = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), key, true);
        registrationService.delete(ADMIN_ID, eventId, id);
        CyclicBarrier overlap = new CyclicBarrier(2);
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            overlap.await(5, TimeUnit.SECONDS);
            return call.callRealMethod();
        }).when(storage).delete(key);

        try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
            Future<Integer> sweep = pool.submit(registrationService::deleteUnclaimedPhotos);
            runCleanup();
            sweep.get(10, TimeUnit.SECONDS);
        }

        verify(storage, times(2)).delete(key);
        assertFalse(storage.contains(key));
        assertEquals(0, deletionRepository.count());
    }

    @Test
    void repeatedFailuresDoNotStarveExpiredOrLaterPhotos() {
        Instant yesterday = Instant.now().minus(Duration.ofDays(1));
        for (int i = 0; i < 200; i++) {
            jdbc.update("insert into event_registration_photo_deletions (object_key, queued_at) values (?, ?)",
                    "blocked-" + i, yesterday);
        }
        doThrow(IllegalStateException.class).when(storage).delete(startsWith("blocked-"));
        long eventId = openEvent();
        String expired = uploadedPhoto(eventId);
        expireUpload(expired);
        String queued = uploadedPhoto(eventId);
        long id = registrationService.register(eventId, actor("010-1234-5678"), queued, true);
        registrationService.delete(ADMIN_ID, eventId, id);

        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertFalse(storage.contains(expired));
        assertTrue(storage.contains(queued));
        verify(storage, times(199)).delete(startsWith("blocked-"));
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertFalse(storage.contains(queued));
        verify(storage, times(398)).delete(startsWith("blocked-"));
        assertEquals(200, deletionRepository.count());
    }

    private void runCleanup() {
        ArgumentCaptor<Runnable> cleanup = ArgumentCaptor.forClass(Runnable.class);
        verify(cleanupExecutor).execute(cleanup.capture());
        cleanup.getValue().run();
    }

    @Test
    @DisplayName("사진 확인을 마친 뒤 구버전과 같은 순서로 이벤트와 임시 사진을 잠근다")
    void locksEventBeforeClaimingVerifiedPhoto() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        final long uploadId = uploadRepository.findByObjectKey(key).orElseThrow().getId();

        registerPhoto(id, key);

        var order = inOrder(storage, eventRepository, uploadRepository);
        order.verify(storage).readPrefix(eq(key), eq(JPEG_METADATA), eq(EventImageRules.SIGNATURE_LENGTH), any());
        order.verify(eventRepository).findByIdForUpdate(id);
        order.verify(uploadRepository).findForUpdate(uploadId);
    }

    @Test
    @DisplayName("사진 확인 중 일반 신청이 마지막 자리를 채우면 사진 신청을 거절하고 키를 보존한다")
    void rechecksLastSeatAfterPhotoRead() {
        long id = capacityEvent(1);
        String key = uploadedPhoto(id);
        duringRead(key, () -> registerWithoutPhoto(id, "010-1234-1001"));

        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> registerPhoto(id, key));
        assertEquals(1, registrationRepository.countByEventId(id));
        assertTrue(uploadRepository.findByObjectKey(key).isPresent());
        verify(registrationNotifier, times(1)).notifyRegistered(any());
    }

    @Test
    @DisplayName("사진 확인 중 수동 마감하면 신청을 거절하고 다시 열 때 같은 사진으로 재시도한다")
    void rechecksManualCloseAfterPhotoRead() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        duringRead(key, () -> eventService.changeRegistrationClosed(ADMIN_ID, id, true));

        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> registerPhoto(id, key));
        eventService.changeRegistrationClosed(ADMIN_ID, id, false);
        registerPhoto(id, key);
        assertEquals(1, registrationRepository.countByEventId(id));
    }

    @Test
    @DisplayName("사진 확인 중 같은 휴대폰으로 접수하면 중복을 거절하고 사진을 소비하지 않는다")
    void rechecksPhoneAfterPhotoRead() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        duringRead(key, () -> registerWithoutPhoto(id, "01012341000"));

        assertCode(EventErrorCode.REGISTRATION_DUPLICATE, () -> registerPhoto(id, key));
        assertTrue(uploadRepository.findByObjectKey(key).isPresent());
        assertEquals(1, registrationRepository.countByEventId(id));
    }

    @Test
    @DisplayName("사진 정보 조회에서 연결을 얻지 못하면 재시도와 신청 저장 및 알림을 생략한다")
    void stopsOnPhotoMetadataPoolTimeout() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        doThrow(new StoragePoolTimeoutException(new IllegalStateException())).doCallRealMethod()
                .when(storage).inspectOnce(eq(key), any(Duration.class));

        assertCode(EventErrorCode.PHOTO_UNAVAILABLE, () -> registerPhoto(id, key));
        verify(storage).inspectOnce(eq(key), any(Duration.class));
        assertEquals(0, registrationRepository.countByEventId(id));
        assertTrue(uploadRepository.findByObjectKey(key).isPresent());
        verifyNoInteractions(registrationNotifier);
    }

    @Test
    @DisplayName("사진 서명 조회에서 연결을 얻지 못하면 자동 재시도 없이 같은 키로 재신청할 수 있다")
    void reusesPhotoAfterPrefixPoolTimeout() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        doThrow(new StoragePoolTimeoutException(new IllegalStateException())).doCallRealMethod().when(storage)
                .readPrefix(eq(key), eq(JPEG_METADATA), eq(EventImageRules.SIGNATURE_LENGTH), any(Duration.class));

        assertCode(EventErrorCode.PHOTO_UNAVAILABLE, () -> registerPhoto(id, key));
        verify(storage).readPrefix(key, JPEG_METADATA, EventImageRules.SIGNATURE_LENGTH, Duration.ofSeconds(2));
        registerPhoto(id, key);
        assertEquals(1, registrationRepository.countByEventId(id));
        verify(registrationNotifier).notifyRegistered(any());
    }

    @Test
    @DisplayName("일시 오류가 재시도까지 이어져도 같은 사진으로 다시 신청할 수 있다")
    void reusesPhotoAfterTemporaryFailure() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        TemporaryStorageException timeout = new TemporaryStorageException(new IllegalStateException());
        doThrow(timeout, timeout).doCallRealMethod().when(storage)
                .readPrefix(key, JPEG_METADATA, EventImageRules.SIGNATURE_LENGTH, Duration.ofSeconds(2));

        assertCode(EventErrorCode.PHOTO_UNAVAILABLE, () -> registerPhoto(id, key));
        assertEquals(0, registrationRepository.countByEventId(id));
        verifyNoInteractions(registrationNotifier);
        registerPhoto(id, key);
        assertEquals(1, registrationRepository.countByEventId(id));
    }

    @Test
    @DisplayName("저장소 확인 실패 후 같은 키로 재시도할 수 있고 다른 이벤트에서도 한 번만 쓴다")
    void retriesPhotoAfterStorageFailure() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        doThrow(new IllegalStateException("저장소 지연")).doCallRealMethod().when(storage)
                .readPrefix(eq(key), eq(JPEG_METADATA), eq(EventImageRules.SIGNATURE_LENGTH), any(Duration.class));

        assertThrows(IllegalStateException.class, () -> registerPhoto(id, key));
        assertEquals(0, registrationRepository.countByEventId(id));
        verifyNoInteractions(registrationNotifier);
        registerPhoto(id, key);
        long other = openEvent();
        assertCode(EventErrorCode.INVALID_INPUT, () -> registerPhoto(other, key));
    }

    @Test
    @DisplayName("사진을 읽는 동안 미확정 업로드가 정리되면 사라진 사진을 확정하지 않는다")
    void rejectsCleanedPhotoAfterRead() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        expireUpload(key);
        duringRead(key, () -> assertEquals(1, registrationService.deleteUnclaimedPhotos()));

        assertCode(EventErrorCode.INVALID_INPUT, () -> registerPhoto(id, key));
        assertEquals(0, registrationRepository.countByEventId(id));
        assertTrue(storage.read(key).isEmpty());
    }

    @Test
    @DisplayName("서로 다른 이벤트가 같은 사진을 동시에 확인해도 한 신청만 확정한다")
    void claimsSharedPhotoOnce() throws Exception {
        long first = openEvent();
        long second = openEvent();
        raceForPhoto(first, second, EventErrorCode.INVALID_INPUT);
        assertEquals(1, registrationRepository.countByEventId(first) + registrationRepository.countByEventId(second));
    }

    @Test
    @DisplayName("같은 번호와 사진으로 동시에 두 번 신청하면 뒤 요청도 중복으로 안내한다")
    void duplicatePhotoSubmission() throws Exception {
        long id = openEvent();
        raceForPhoto(id, id, EventErrorCode.REGISTRATION_DUPLICATE);
        assertEquals(1, registrationRepository.countByEventId(id));
        verify(registrationNotifier, times(1)).notifyRegistered(any());
    }

    private void raceForPhoto(long first, long second, EventErrorCode expected) throws Exception {
        String key = uploadedPhoto(first);
        CyclicBarrier both = new CyclicBarrier(2);
        doAnswer(call -> {
            both.await(5, TimeUnit.SECONDS);
            return call.callRealMethod();
        }).when(storage)
                .readPrefix(eq(key), eq(JPEG_METADATA), eq(EventImageRules.SIGNATURE_LENGTH), any(Duration.class));
        assertSingleClaim(first, second, key, expected);
    }

    private void assertSingleClaim(long first, long second, String key, EventErrorCode expected) throws Exception {
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<Integer> a = pool.submit(() -> tryClaim(first, key, expected));
            Future<Integer> b = pool.submit(() -> tryClaim(second, key, expected));
            assertEquals(1, a.get(10, TimeUnit.SECONDS) + b.get(10, TimeUnit.SECONDS));
        }
        assertTrue(uploadRepository.findByObjectKey(key).isEmpty());
    }

    private int tryClaim(long eventId, String key, EventErrorCode expected) {
        try {
            registerPhoto(eventId, key);
            return 1;
        } catch (BusinessException rejected) {
            assertEquals(expected, rejected.getErrorCode());
            return 0;
        }
    }

    @Test
    @DisplayName("삭제에 실패해 원본이 남아도 구버전이 보는 업로드 목록에서 빠지고 다음 정리 때 삭제한다")
    void hidesExpiredUploadBeforeDeletingStoredPhoto() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        expireUpload(key);
        failFirstDeletion(key);

        assertEquals(0, registrationService.deleteUnclaimedPhotos());
        assertTrue(storage.contains(key));
        assertCode(EventErrorCode.INVALID_INPUT, () -> registerPhoto(id, key));
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertFalse(storage.contains(key));
        assertEquals(0, deletionRepository.count());
    }

    private void failFirstDeletion(String key) {
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertTrue(uploadRepository.findByObjectKey(key).isEmpty());
            assertEquals(1, deletionRepository.count());
            throw new IllegalStateException("저장소 일시 장애");
        }).doCallRealMethod().when(storage).delete(key);
    }

    private void expireUpload(String key) {
        jdbc.update("update event_registration_photo_uploads set created_at = ? where object_key = ?",
                Instant.now().minus(Duration.ofDays(2)), key);
    }

    @Test
    @DisplayName("사진 삭제 응답이 유실되어도 신청에 쓸 수 없고 다음 정리에서 기록을 지운다")
    void rejectsLostDeleteResponse() {
        long id = openEvent();
        String key = uploadedPhoto(id);
        expireUpload(key);
        loseDeleteResponse(key);
        duringRead(key, () -> assertEquals(0, registrationService.deleteUnclaimedPhotos()));

        assertCode(EventErrorCode.INVALID_INPUT, () -> registerPhoto(id, key));
        assertEquals(0, registrationRepository.countByEventId(id));
        assertFalse(storage.contains(key));
        assertEquals(1, registrationService.deleteUnclaimedPhotos());
        assertTrue(uploadRepository.findByObjectKey(key).isEmpty());
    }

    private void loseDeleteResponse(String key) {
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            call.callRealMethod();
            throw new IllegalStateException("삭제 응답 유실");
        }).doCallRealMethod().when(storage).delete(key);
    }

    @Test
    void keepsVerifiedPhotoDuringRegistrationAndAfterCommit() {
        long id = openEvent();
        var prepared = registrationService.preparePhotoUpload(id, "image/jpeg", JPEG.length);
        assertEquals("*", prepared.headers().get("If-None-Match"));
        storage.upload(prepared.url(), "image/jpeg", JPEG);
        duringRead(prepared.uploadKey(), () -> rejectReplacement(prepared));
        registerPhoto(id, prepared.uploadKey());
        rejectReplacement(prepared);
        assertArrayEquals(JPEG, storage.read(prepared.uploadKey()).orElseThrow().bytes());
    }

    private void rejectReplacement(EventRegistrationPhotoUploadResult prepared) {
        assertThrows(IllegalStateException.class,
                () -> storage.upload(prepared.url(), "image/jpeg", new byte[JPEG.length]));
    }

    @Test
    void replacementGetsItsOwnKey() {
        long id = openEvent();
        var first = registrationService.preparePhotoUpload(id, "image/jpeg", JPEG.length);
        storage.upload(first.url(), "image/jpeg", JPEG);
        var second = registrationService.preparePhotoUpload(id, "image/jpeg", JPEG.length);
        storage.upload(second.url(), "image/jpeg", JPEG);
        registerPhoto(id, second.uploadKey());
        assertFalse(first.uploadKey().equals(second.uploadKey()));
    }

    private void duringRead(String key, Runnable action) {
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            Object photo = call.callRealMethod();
            action.run();
            return photo;
        }).doCallRealMethod().when(storage)
                .readPrefix(eq(key), eq(JPEG_METADATA), eq(EventImageRules.SIGNATURE_LENGTH), any(Duration.class));
    }

    private void registerPhoto(long id, String key) {
        registrationService.register(id, actor("010-1234-1000"), key, true);
    }

    private void registerWithoutPhoto(long id, String phone) {
        registrationService.register(id, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "일반 신청", phone, null), null, true);
    }

    @Test
    void profileReviewRejectsBothPublicWritesEvenIfMarkedPublished() {
        long id = eventService.create(ADMIN_ID, review(), null, null).id();
        Event corrupt = eventRepository.findById(id).orElseThrow();
        ReflectionTestUtils.setField(corrupt, "status", EventStatus.PUBLISHED);
        ReflectionTestUtils.setField(corrupt, "bannerEnabled", true);
        doReturn(Optional.of(corrupt)).when(eventRepository).findById(id);
        doReturn(Optional.of(corrupt)).when(eventRepository).findByIdForUpdate(id);
        doReturn(List.of(corrupt)).when(eventRepository).findAllByStatusAndBannerEnabledTrue(EventStatus.PUBLISHED);
        assertCode(EventErrorCode.NOT_FOUND, () -> eventService.findPublic(id));
        assertTrue(eventService.findBanners().isEmpty());
        assertCode(EventErrorCode.NOT_FOUND, () -> uploadedPhoto(id));
        assertCode(EventErrorCode.NOT_FOUND,
                () -> registrationService.register(id, actor("010-1234-5678"), null, true));
        assertEquals(0, registrationService.count(id));
    }

    @Test
    void legacyExternalSwitchClosesRegistrationAndPhotos() {
        long id = openEvent();
        jdbc.update("update events set registration_enabled = false where id = ?", id);
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> uploadedPhoto(id));
        assertCode(EventErrorCode.REGISTRATION_CLOSED,
                () -> registrationService.register(id, actor("010-1234-5678"), null, true));
        assertEquals(0, registrationService.count(id));
    }

    @Test
    void cannotRepurposeAnEventWithRegistrationsEvenWhenHidden() {
        long id = openEvent();
        registrationService.register(id, actor("010-1234-5678"), uploadedPhoto(id), true);
        eventService.changeStatus(ADMIN_ID, id, EventStatus.HIDDEN);
        assertCode(EventErrorCode.INVALID_INPUT, () -> eventService.update(ADMIN_ID, id, review(), null, null));
        assertEquals(EventRegistrationType.GENERAL, eventService.findForAdmin(id).registrationType());
        assertTrue(registrationService.findAllForAdmin(id).getFirst().businessCardRequested());
    }

    private static EventContent review() {
        return new EventContent("점검", null, "소개", null, null, null, null, true, null,
                null, null, false, null, 5, null, EventRegistrationType.PROFILE_REVIEW);
    }

    private long openEvent() {
        return published(content(true, null));
    }

    private long published(EventContent content) {
        AdminEventResult created = eventService.create(ADMIN_ID, content, null, null);
        eventService.changeStatus(ADMIN_ID, created.id(), EventStatus.PUBLISHED);
        return created.id();
    }

    private String uploadedPhoto(long eventId) {
        String key = registrationService.preparePhotoUpload(eventId, "image/jpeg", JPEG.length).uploadKey();
        storage.put(key, new ObjectUpload("image/jpeg", null, JPEG.length, new ByteArrayInputStream(JPEG)));
        return key;
    }

    private static EventRegistrationForm actor(String phone) {
        return new EventRegistrationForm(
                EventParticipantType.ACTOR, "김하늘", phone, true, "haneul@test.com", "@haneul", BIRTH_DATE, null,
                Set.of(EventActivityField.MUSICAL, EventActivityField.THEATER), null, false,
                List.of(new EventRegistrationCareer("2025-09", "연극 <달빛 정거장>", "민수 역")),
                null, EventSnsPlatform.INSTAGRAM
        );
    }

    private static EventContent cardClosingAt(Instant closesAt) {
        return new EventContent(
                "월요살롱", null, "본문", null, null, null, null, true, "보증금 안내", null, closesAt
        );
    }

    private static EventContent content(boolean registration, LocalDate endsOn) {
        return new EventContent(
                "월요살롱", null, "본문", null, endsOn, null, null, registration, registration ? "보증금 안내" : null
        );
    }

    private static void assertCode(ErrorCode code, Runnable action) {
        BusinessException exception = assertThrows(BusinessException.class, action::run);
        assertEquals(code, exception.getErrorCode());
    }

    private static Map<String, byte[]> unzip(byte[] bytes) throws Exception {
        Map<String, byte[]> files = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes), StandardCharsets.UTF_8)) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                files.put(entry.getName(), zip.readAllBytes());
            }
        }
        return files;
    }
    @Test
    void combinedCapacityCountsAllParticipantTypesAndPreservesApplicants() {
        long eventId = capacityEvent(3);
        List<EventParticipantType> types = List.of(
                EventParticipantType.ACTOR, EventParticipantType.PRODUCER, EventParticipantType.ACTOR);
        for (int index = 0; index < types.size(); index++) {
            registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                    types.get(index), "참가자", "010-0000-%04d".formatted(index), "극단", "관계자"
            ), null, true);
        }
        assertEquals(3, registrationRepository.countByEventId(eventId));
        assertEquals(EventRegistrationStatus.FULL, eventService.findPublic(eventId).registrationStatus());
        assertFalse(eventService.findPublic(eventId).registrationOpen());
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> registrationService.register(eventId,
                EventRegistrationForm.withoutBusinessCard(EventParticipantType.ACTOR, "초과", "010-1234-9000", null),
                null, true));
        assertEquals(3, registrationService.findAllForAdmin(eventId).size());
    }

    @Test
    void manualClosingAndCapacityChangesKeepNoticeAndExistingApplicants() {
        long eventId = capacityEvent(3);
        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "일반 참가자", "010-1234-9001", null), null, true);
        AdminEventResult closed = eventService.changeRegistrationClosed(ADMIN_ID, eventId, true);
        assertEquals(EventRegistrationStatus.CLOSED, closed.registrationStatus());
        assertEquals(1, closed.registrationCount());
        assertEquals("보증금 안내", closed.registrationNotice());
        assertEquals("신청 전 안내", closed.registrationConfirmationMessage());
        assertCode(EventErrorCode.REGISTRATION_CLOSED, () -> registrationService.register(eventId,
                EventRegistrationForm.withoutBusinessCard(EventParticipantType.ACTOR, "추가", "010-1234-9002", null),
                null, true));
        eventService.update(ADMIN_ID, eventId, capacityContent(1), null, null);
        assertEquals(EventRegistrationStatus.CLOSED, eventService.findPublic(eventId).registrationStatus());
        eventService.changeRegistrationClosed(ADMIN_ID, eventId, false);
        assertEquals(EventRegistrationStatus.FULL, eventService.findPublic(eventId).registrationStatus());
        eventService.update(ADMIN_ID, eventId, capacityContent(2), null, null);
        assertTrue(eventService.findPublic(eventId).registrationOpen());
        assertEquals(1, registrationService.findAllForAdmin(eventId).size());
    }

    @Test
    void paymentConfirmationIsIdempotentAuditedAndDoesNotChangeCapacity() {
        long eventId = capacityEvent(1);
        long id = registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "일반 참가자", "010-1234-9003", null), null, true);
        AdminEventRegistrationResult initial = registrationService.findAllForAdmin(eventId).getFirst();
        assertEquals(EventPaymentStatus.PENDING, initial.paymentStatus());
        assertNull(initial.paymentConfirmedAt());
        AdminEventRegistrationResult confirmed = registrationService.changePaymentStatus(
                ADMIN_ID, eventId, id, EventPaymentStatus.CONFIRMED);
        assertTrue(confirmed.paymentConfirmedAt() != null);
        assertEquals(confirmed.paymentConfirmedAt(),
                registrationService.findAllForAdmin(eventId).getFirst().paymentConfirmedAt());
        assertEquals(confirmed.paymentConfirmedAt(), registrationService.changePaymentStatus(
                ADMIN_ID, eventId, id, EventPaymentStatus.CONFIRMED).paymentConfirmedAt());
        assertEquals(1, auditLogRepository.findAll().stream()
                .filter(log -> log.getAction() == AdminAction.EVENT_REGISTRATION_PAYMENT_CHANGED).count());
        assertEquals(EventRegistrationStatus.FULL, eventService.findPublic(eventId).registrationStatus());
        AdminEventRegistrationResult pending = registrationService.changePaymentStatus(
                ADMIN_ID, eventId, id, EventPaymentStatus.PENDING);
        assertNull(pending.paymentConfirmedAt());
        assertEquals(1, registrationRepository.countByEventId(eventId));
        long otherEvent = capacityEvent(1);
        assertCode(EventErrorCode.REGISTRATION_NOT_FOUND, () -> registrationService.changePaymentStatus(
                ADMIN_ID, otherEvent, id, EventPaymentStatus.CONFIRMED));
    }

    @Test
    void concurrentRegistrationsCannotExceedTheCombinedCapacity() throws Exception {
        long eventId = capacityEvent(3);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> results = new ArrayList<>();
        try (var executor = Executors.newFixedThreadPool(12)) {
            for (int index = 0; index < 12; index++) {
                final String phone = "010-0001-%04d".formatted(index);
                results.add(executor.submit(() -> {
                    start.await();
                    try {
                        registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                                EventParticipantType.ACTOR, "동시 신청", phone, null), null, true);
                        return true;
                    } catch (BusinessException exception) {
                        assertEquals(EventErrorCode.REGISTRATION_CLOSED, exception.getErrorCode());
                        return false;
                    }
                }));
            }
            start.countDown();
            int success = 0;
            for (Future<Boolean> result : results) {
                if (result.get(10, TimeUnit.SECONDS)) {
                    success++;
                }
            }
            assertEquals(3, success);
        }
        assertEquals(3, registrationRepository.countByEventId(eventId));
    }

    @Test
    void deletionRestoresAutomaticSlotButKeepsManualClosure() {
        long eventId = capacityEvent(1);
        long id = registrationService.register(eventId, EventRegistrationForm.withoutBusinessCard(
                EventParticipantType.ACTOR, "취소 참가자", "010-1234-9004", null), null, true);
        assertEquals(EventRegistrationStatus.FULL, eventService.findPublic(eventId).registrationStatus());
        registrationService.delete(ADMIN_ID, eventId, id);
        assertTrue(eventService.findPublic(eventId).registrationOpen());
        verifyNoInteractions(cleanupExecutor);
        eventService.changeRegistrationClosed(ADMIN_ID, eventId, true);
        assertEquals(EventRegistrationStatus.CLOSED, eventService.findPublic(eventId).registrationStatus());
    }

    private long capacityEvent(Integer capacity) {
        return published(capacityContent(capacity));
    }

    private static EventContent capacityContent(Integer capacity) {
        return new EventContent("선착순 이벤트", null, "본문", null, null, null, null,
                true, "보증금 안내", null, null, true, "신청 전 안내", capacity);
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class PrecisionClockConfiguration {

        @Bean
        @Primary
        Clock highPrecisionClock() {
            // OS와 관계없이 DB의 마이크로초보다 정밀한 나노초 값을 사용한다.
            return Clock.offset(Clock.tick(Clock.systemUTC(), Duration.ofMillis(1)), Duration.ofNanos(123_456));
        }
    }

}
