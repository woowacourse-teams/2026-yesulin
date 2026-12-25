package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.CHANGED;
import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;
import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.EventErrorCode.PDF_UPLOAD_LIMIT;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_DUPLICATE;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import art.yesulin.event.application.EventService;
import art.yesulin.event.application.review.ProfileReviewService.Receipt;
import art.yesulin.event.application.review.ProfileReviewService.UploadTarget;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventContent;
import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.event.domain.EventRegistrationStatus;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.EventStatus;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewForm.Consent;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.support.FakeObjectStorage;
import art.yesulin.support.ObjectStorageTestConfiguration;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:profile-review-registration;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate"
})
@Import(ObjectStorageTestConfiguration.class)
class ProfileReviewServiceTest {

    private static final String PDF = "application/pdf";
    private static final LocalDate END = LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(10);
    private static final String VERSION = "profile-review-v2";
    private static final Consent CONSENT = new Consent(VERSION, END, true, true, true, "US", "TEST ONLY");
    private static final byte[] SOURCE = document(true, false);
    private static final byte[] BROKEN = ("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
            + "xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n45\n%%EOF\n")
            .getBytes(StandardCharsets.US_ASCII);

    @Autowired
    private ProfileReviewService service;
    @Autowired
    private ProfileReviewCleanup cleanup;
    @Autowired
    private ProfileReviewRetention retention;
    @Autowired
    private ProfileReviewRegistrationRepository registrations;
    @Autowired
    private ProfileReviewUploadRepository uploads;
    @Autowired
    private EventRepository events;
    @Autowired
    private EventService admin;
    @Autowired
    private JdbcTemplate jdbc;
    @MockitoSpyBean
    private FakeObjectStorage storage;

    @BeforeAll
    static void createApplicants(@Autowired JdbcTemplate database) {
        database.update("""
                insert into members (id, type, status, created_at) values
                (1, 'APPLICANT', 'ACTIVE', current_timestamp), (2, 'APPLICANT', 'ACTIVE', current_timestamp)
                """);
    }

    @AfterEach
    void clearPendingUploads() {
        jdbc.update("delete from profile_review_uploads where cleanup_at is not null");
    }

    @Test
    void pendingUploadsAreLimitedAcrossEventsButAnIssuedKeyCanStillBeClaimed() {
        long event = accepting(2);
        long other = accepting(2);
        final String key = uploaded(event, 1);
        issueFour(other);
        rejected(PDF_UPLOAD_LIMIT, () -> prepare(event, 1));
        verify(storage, times(5)).createUploadIfAbsent(any(), eq(PDF), eq((long) SOURCE.length));
        assertNotNull(prepare(other, 2));
        service.register(event, 1, form(key));
        assertNotNull(prepare(other, 1));
        rejected(REGISTRATION_DUPLICATE, () -> prepare(event, 1));
        rejected(PDF_UPLOAD_LIMIT, () -> prepare(other, 1));
    }

    @Test
    void cleanupRetriesAndExpiredKeysStillCountUntilCleanupSucceeds() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        issueFour(event);
        expire(key);
        rejected(PDF_UPLOAD_LIMIT, () -> prepare(event, 1));
        storage.failNextDelete();
        cleanup.sweep();
        rejected(PDF_UPLOAD_LIMIT, () -> prepare(event, 1));
        expire(key);
        cleanup.sweep();
        assertNotNull(prepare(event, 1));
    }

    @Test
    void applicationAndInputErrorsTakePrecedenceOverUploadLimit() {
        long event = accepting(1);
        issueFour(event);
        prepare(event, 1);
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.ppt", PDF, 10, CONSENT));
        close(event);
        rejected(REGISTRATION_CLOSED, () -> prepare(event, 1));
        rejected(NOT_FOUND, () -> prepare(draft(1), 1));
    }

    @Test
    void missingMemberCannotObtainUpload() {
        long event = accepting(1);
        rejected(EventErrorCode.MEMBER_CHANGED, () -> prepare(event, 9999));
        verify(storage, never()).createUploadIfAbsent(any(), any(), eq((long) SOURCE.length));
    }

    @Test
    void concurrentIssuesForDifferentEventsShareTheLastSlot() throws Exception {
        long event = accepting(2);
        final long other = accepting(2);
        issueFour(event);
        CyclicBarrier start = new CyclicBarrier(2);
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Future<String> first = pool.submit(() -> tryPrepare(event, start));
            Future<String> second = pool.submit(() -> tryPrepare(other, start));
            List<String> results = List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
            assertTrue(results.containsAll(List.of("issued", PDF_UPLOAD_LIMIT.code())), results::toString);
        }
        verify(storage, times(5)).createUploadIfAbsent(any(), eq(PDF), eq((long) SOURCE.length));
    }

    private void issueFour(long event) {
        for (int issued = 0; issued < 4; issued++) {
            prepare(event, 1);
        }
    }

    private String tryPrepare(long event, CyclicBarrier start) throws Exception {
        start.await(5, TimeUnit.SECONDS);
        try {
            prepare(event, 1);
            return "issued";
        } catch (BusinessException exception) {
            return exception.getErrorCode().code();
        }
    }

    @Test
    void draftDoesNotAcceptApplications() {
        long event = draft(5);
        rejected(NOT_FOUND, () -> prepare(event, 1));
        rejected(NOT_FOUND, () -> service.register(event, 1, form("unknown")));
        rejected(NOT_FOUND, () -> service.mine(event, 1));
        verify(storage, never()).createUploadIfAbsent(any(), any(), eq((long) SOURCE.length));
    }

    @Test
    void onlyTheOwnerCanReuseAnAcceptedPdfEvenAfterClosing() {
        long event = accepting(2);
        String key = uploaded(event, 1);
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(event, 1));
        service.register(event, 1, form(key));
        close(event);
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(event, 2));
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(accepting(1), 1));
        assertEquals("private/event-profile-reviews/" + key + ".pdf", service.submittedPdf(event, 1).objectKey());
        assertEquals(SOURCE.length, service.submittedPdf(event, 1).size());
        assertSaved(event, key);
    }

    @Test
    void unconfirmedOrMismatchedFilesCannotBeCopied() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        service.register(event, 1, form(key));
        jdbc.update("update profile_review_uploads set member_id = 2 where upload_key = ?", key);
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(event, 1));
        jdbc.update("update profile_review_uploads set member_id = 1, cleanup_at = ? where upload_key = ?",
                Instant.now(), key);
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(event, 1));
        jdbc.update("update profile_review_uploads set cleanup_at = null where upload_key = ?", key);
    }

    @Test
    void onlyOwnerCanClaimOnceAndReadReceiptAfterClose() {
        long event = accepting(3);
        long other = accepting(3);
        String key = uploaded(event, 1);
        assertNull(service.mine(event, 1).id());
        rejected(INVALID_INPUT, () -> service.register(event, 2, form(key)));
        rejected(INVALID_INPUT, () -> service.register(other, 1, form(key)));
        Receipt receipt = service.register(event, 1, form(key));
        close(event);
        assertEquals(receipt.id(), service.mine(event, 1).id());
        assertNull(service.mine(event, 2).id());
        rejected(REGISTRATION_DUPLICATE, () -> service.register(event, 1, form(key)));
        assertEquals(1, registrations.countByEventId(event));
        assertSaved(event, key);
    }

    @Test
    void publicationCapacityAndClosingPreserveReceiptsAndPreventConversion() {
        long id = accepting(1);
        final Receipt receipt = service.register(id, 1, form(uploaded(id, 1)));
        assertEquals(EventRegistrationStatus.FULL, admin.findPublic(id).registrationStatus());
        assertEquals(EventRegistrationStatus.FULL, admin.findPublished().stream().filter(row -> row.id() == id)
                .findFirst().orElseThrow().registrationStatus());
        close(id);
        assertEquals(EventRegistrationStatus.CLOSED, admin.findPublic(id).registrationStatus());
        admin.changeRegistrationClosed(1, id, false);
        rejected(REGISTRATION_CLOSED, () -> prepare(id, 2));
        admin.update(1, id, content(2), null, null);
        assertTrue(admin.findPublic(id).registrationOpen());
        hideAndReopen(id, receipt);
    }

    private void hideAndReopen(long id, Receipt receipt) {
        admin.changeStatus(1, id, EventStatus.HIDDEN, admin.findForAdmin(id).updatedAt());
        rejected(NOT_FOUND, () -> prepare(id, 2));
        rejected(NOT_FOUND, () -> service.mine(id, 2));
        assertEquals(receipt.id(), service.mine(id, 1).id());
        EventContent general = new EventContent("명함", null, "안내", null, null, null, null, true,
                null, null, null, false, null, 3, null, EventRegistrationType.GENERAL);
        rejected(INVALID_INPUT, () -> admin.update(1, id, general, null, null));
        admin.changeStatus(1, id, EventStatus.PUBLISHED, admin.findForAdmin(id).updatedAt());
        assertEquals(1, admin.findPublic(id).registrationCount());
        assertNotNull(prepare(id, 2));
    }

    private void assertSaved(long event, String key) {
        ProfileReviewRegistration row = registrations.findByEventIdAndMemberId(event, 1).orElseThrow();
        assertEquals("배우", row.getName());
        assertEquals("010-1234-5678", row.getPhone());
        assertEquals("review@example.test", row.getEmail());
        assertEquals(VERSION, row.getNoticeVersion());
        assertEquals("US", row.getTransferCountries());
        assertEquals("TEST ONLY", row.getTransferRetention());
        assertEquals(row.getCreatedAt(), row.getPrivacyAgreedAt());
        assertEquals(row.getCreatedAt(), row.getAiReviewAgreedAt());
        assertEquals(row.getCreatedAt(), row.getOverseasTransferAgreedAt());
        assertNull(row.getImprovementAgreedAt());
        assertNull(row.getImprovementExpiresAt());
        ProfileReviewUpload pdf = uploads.findById(row.getUploadKey()).orElseThrow();
        assertEquals(key, pdf.getUploadKey());
        assertEquals(SOURCE.length, pdf.getSizeBytes());
        assertNull(pdf.getCleanupAt());
        assertTrue(pdf.objectKey().startsWith("private/event-profile-reviews/"));
    }

    @Test
    void acceptsOnlyPdfWithinLimitAndPreventsOverwrite() {
        long event = accepting(1);
        final long limit = 25L * 1024 * 1024;
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.ppt", PDF, 10, CONSENT));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", "image/png", 10, CONSENT));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", PDF, 0, CONSENT));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", PDF, limit + 1, CONSENT));
        UploadTarget target = service.prepare(event, 1, "profile.PDF", PDF, limit, CONSENT);
        assertEquals(VERSION, target.noticeVersion());
        assertEquals("*", target.headers().get("If-None-Match"));
        assertEquals(limit, uploads.findById(target.uploadKey()).orElseThrow().getSizeBytes());
        verify(storage).createUploadIfAbsent(any(), eq(PDF), eq(limit));
        storage.upload(target.url(), PDF, SOURCE);
        assertThrows(IllegalStateException.class, () -> storage.upload(target.url(), PDF, SOURCE));
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(target.uploadKey())));
    }

    @Test
    void unreadableFilesDoNotUseTheOnlySeatOrPreventReplacement() {
        long event = accepting(1);
        invalidObject(event, PDF, BROKEN);
        invalidObject(event, PDF, document(false, false));
        invalidObject(event, PDF, document(true, true));
        assertNull(service.mine(event, 1).id());
        String replacement = uploaded(event, 1);
        service.register(event, 1, form(replacement));
        assertSaved(event, replacement);
    }

    private static byte[] document(boolean hasPage, boolean locked) {
        try (PDDocument document = new PDDocument()) {
            if (hasPage) {
                document.addPage(new PDPage());
            }
            if (locked) {
                document.protect(new StandardProtectionPolicy("owner", "reader", new AccessPermission()));
            }
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            document.save(output);
            return output.toByteArray();
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    @Test
    void rejectsMissingDisguisedAndTruncatedObjects() {
        long event = accepting(1);
        UploadTarget target = prepare(event, 1);
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(target.uploadKey())));
        invalidObject(event, "text/plain", SOURCE);
        invalidObject(event, PDF, new byte[SOURCE.length]);
        byte[] truncated = SOURCE.clone();
        truncated[truncated.length - 2] = 0;
        invalidObject(event, PDF, truncated);
        assertEquals(0, registrations.countByEventId(event));
    }

    private void invalidObject(long event, String type, byte[] bytes) {
        UploadTarget target = service.prepare(event, 1, "profile.pdf", PDF, bytes.length, CONSENT);
        storage.upload(target.url(), type, bytes);
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(target.uploadKey())));
    }

    @Test
    void requiresAllThreeConsentsAndCurrentVersion() {
        rejected(INVALID_INPUT, () -> consent(false, true, true, VERSION));
        rejected(INVALID_INPUT, () -> consent(true, false, true, VERSION));
        rejected(INVALID_INPUT, () -> consent(true, true, false, VERSION));
        rejected(INVALID_INPUT, () -> consent(true, true, true, "profile-review-v1"));
    }

    private Consent consent(boolean privacy, boolean ai, boolean transfer, String version) {
        return new Consent(version, END, privacy, ai, transfer, "US", "TEST ONLY");
    }

    @Test
    void staleEndDateCannotIssueAnUploadTargetOrConsumeCapacity() {
        long event = accepting(1);
        Consent outdated = new Consent(VERSION, END.plusDays(1), true, true, true, "US", "TEST ONLY");
        rejected(CHANGED, () -> service.prepare(event, 1, "profile.pdf", PDF, SOURCE.length, outdated));
        assertEquals(0, uploads.countByMemberIdAndCleanupAtIsNotNull(1));
        verify(storage, never()).createUploadIfAbsent(any(), any(), eq((long) SOURCE.length));
    }

    @Test
    void recordsImprovementConsentOnlyWhenExplicitlyGrantedAtRegistration() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        ProfileReviewForm optIn = form(key, true);
        Receipt receipt = service.register(event, 1, optIn);

        ProfileReviewRegistration row = registrations.findById(receipt.id()).orElseThrow();
        assertEquals(row.getCreatedAt(), row.getImprovementAgreedAt());
    }

    @Test
    void rejectsInvalidContactsEvenWithRequiredConsents() {
        rejected(INVALID_INPUT, () -> new ProfileReviewForm(
                "key", "배우", "010", "a@b.co", CONSENT, false));
        rejected(INVALID_INPUT, () -> new ProfileReviewForm(
                "key", "배우", "01012345678", "a", CONSENT, false));
    }

    @Test
    void rejectsEndedEventAndOrdinaryEvent() {
        EventContent general = new EventContent("명함", null, "안내", null, null, null, null, true,
                null, null, null, false, null, 3, null, EventRegistrationType.GENERAL);
        Event event = new Event(general, null, null, 1, Instant.now());
        event.changeStatus(EventStatus.PUBLISHED, Instant.now());
        long generalId = events.save(event).getId();
        rejected(NOT_FOUND, () -> prepare(generalId, 1));
        long ended = accepting(1);
        jdbc.update("update events set ends_on = '2000-01-01' where id = ?", ended);
        rejected(REGISTRATION_CLOSED, () -> prepare(ended, 1));
    }

    @Test
    void noUploadWithoutEventEndDate() {
        long event = accepting(1);
        jdbc.update("update events set ends_on = null where id = ?", event);
        rejected(REGISTRATION_CLOSED, () -> prepare(event, 1));
    }

    @Test
    void changingEndDateDuringVerificationRequiresReviewingTheNewNotice() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        doAnswer(invocation -> {
            jdbc.update("update events set ends_on = ? where id = ?", END.plusDays(1), event);
            return invocation.callRealMethod();
        }).when(storage).readExact(any(), any(), any());

        rejected(CHANGED, () -> service.register(event, 1, form(key)));
        assertNotNull(uploads.findById(key).orElseThrow().getCleanupAt());
        assertEquals(0, registrations.countByEventId(event));
    }

    @Test
    void finalCheckSeesClosureDuringVerificationOutsideTransaction() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        doAnswer(invocation -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            close(event);
            return invocation.callRealMethod();
        }).when(storage).readExact(any(), any(), any());
        rejected(REGISTRATION_CLOSED, () -> service.register(event, 1, form(key)));
        assertEquals(0, registrations.countByEventId(event));
        rejected(REGISTRATION_CLOSED, () -> prepare(event, 2));
    }

    @Test
    void legacyRegistrationClosesBothUploadAndFinalAdmission() {
        long event = accepting(1);
        final String key = uploaded(event, 1);
        insertLegacyRegistration(event);
        assertEquals(1, admin.findForAdmin(event).registrationCount());
        rejected(REGISTRATION_CLOSED, () -> prepare(event, 2));
        rejected(REGISTRATION_CLOSED, () -> service.register(event, 1, form(key)));
        assertEquals(0, registrations.countByEventId(event));
    }

    @Test
    void hiddenReviewWithOnlyLegacyRegistrationsCannotBeDeleted() {
        long event = accepting(1);
        insertLegacyRegistration(event);
        Instant published = admin.findForAdmin(event).updatedAt();
        Instant hidden = admin.changeStatus(1, event, EventStatus.HIDDEN, published).updatedAt();
        rejected(CHANGED, () -> admin.delete(1, event, hidden));
        assertEquals(1, admin.findForAdmin(event).registrationCount());
        assertEquals(0, registrations.countByEventId(event));
    }

    @Test
    void legacyAndProfileRegistrationsCompeteForTheSameCapacity() throws Exception {
        long event = accepting(2);
        insertLegacyRegistration(event);
        race(event, 2, REGISTRATION_CLOSED);
        assertEquals(2, admin.findForAdmin(event).registrationCount());
        assertEquals(2, admin.findAllForAdmin().stream().filter(row -> row.id() == event)
                .findFirst().orElseThrow().registrationCount());
    }

    private void insertLegacyRegistration(long event) {
        jdbc.update("""
                insert into event_registrations (event_id, participant_type, name, phone, created_at)
                values (?, 'ACTOR', '기존 참가자', '010-0000-0001', current_timestamp)
                """, event);
    }

    @Test
    void concurrentFinalSeatAndSameMemberAreSerialized() throws Exception {
        race(accepting(1), 2, REGISTRATION_CLOSED);
        race(accepting(2), 1, REGISTRATION_DUPLICATE);
    }

    private void race(long event, long second, EventErrorCode expected) throws Exception {
        String key = uploaded(event, 1);
        String another = uploaded(event, second);
        CyclicBarrier start = new CyclicBarrier(2);
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Future<String> first = pool.submit(() -> attempt(event, 1, key, start));
            Future<String> next = pool.submit(() -> attempt(event, second, another, start));
            List<String> results = List.of(first.get(10, TimeUnit.SECONDS), next.get(10, TimeUnit.SECONDS));
            assertTrue(results.containsAll(List.of("accepted", expected.code())), results::toString);
        }
        assertEquals(1, registrations.countByEventId(event));
    }

    private String attempt(long event, long member, String key, CyclicBarrier start) throws Exception {
        start.await(5, TimeUnit.SECONDS);
        try {
            service.register(event, member, form(key));
            return "accepted";
        } catch (BusinessException exception) {
            return exception.getErrorCode().code();
        }
    }

    @Test
    void failedVerificationIsRetryableAndConfirmedPdfIsRetained() {
        long event = accepting(2);
        String key = uploaded(event, 1);
        final String object = uploads.findById(key).orElseThrow().objectKey();
        doThrow(new TemporaryStorageException(new IOException())).doCallRealMethod()
                .when(storage).readExact(any(), any(), any());
        rejected(PDF_UNAVAILABLE, () -> service.register(event, 1, form(key)));
        service.register(event, 1, form(key));
        assertEquals(1, admin.findAllForAdmin().stream().filter(row -> row.id() == event)
                .findFirst().orElseThrow().registrationCount());
        assertEquals(1, admin.update(1, event, content(2), null, null).registrationCount());
        cleanup.sweep();
        assertTrue(storage.contains(object));
    }

    @Test
    void deletionNeverReleasesRegisteredPdfEvenAfterHiding() {
        long event = accepting(1);
        Instant published = admin.findForAdmin(event).updatedAt();
        rejected(CHANGED, () -> admin.delete(1, event, published));
        ProfileReviewUpload retained = registeredPdf(event);
        Instant hidden = admin.changeStatus(1, event, EventStatus.HIDDEN, published).updatedAt();
        rejected(CHANGED, () -> admin.delete(1, event, published));
        rejected(CHANGED, () -> admin.delete(1, event, hidden));
        assertStillRegistered(retained);
    }

    @Test
    void retainedImprovementProtectsHiddenEventWithoutCountingAsRegistration() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        Receipt receipt = service.register(event, 1, form(key, true));
        ProfileReviewRegistration row = registrations.findById(receipt.id()).orElseThrow();
        assertFalse(admin.findForAdmin(event).hasRetainedImprovements());
        sweepAt(row.getRetentionExpiresAt());
        assertTrue(admin.changeStatus(1, event, EventStatus.HIDDEN, admin.findForAdmin(event).updatedAt())
                .hasRetainedImprovements());
        assertProtectedImprovement(event);
        assertProtectedThroughDeletionRetry(event, key, row.getImprovementExpiresAt());
    }

    private void assertProtectedImprovement(long event) {
        assertEquals(0, admin.findForAdmin(event).registrationCount());
        assertTrue(admin.findForAdmin(event).hasRetainedImprovements());
        assertTrue(admin.findAllForAdmin().stream().filter(row -> row.id() == event)
                .findFirst().orElseThrow().hasRetainedImprovements());
        Instant hidden = admin.findForAdmin(event).updatedAt();
        rejected(CHANGED, () -> admin.delete(1, event, hidden));
        EventContent general = new EventContent("명함", null, "안내", null, END, null, null,
                true, null, null, null, false, null, 3, null, EventRegistrationType.GENERAL);
        rejected(INVALID_INPUT, () -> admin.update(1, event, general, null, null));
    }

    private void assertProtectedThroughDeletionRetry(long event, String key, Instant due) {
        String object = uploads.findById(key).orElseThrow().objectKey();
        doThrow(new IllegalStateException("삭제 실패")).doCallRealMethod().when(storage).delete(object);
        sweepAt(due);
        assertTrue(storage.contains(object));
        assertProtectedImprovement(event);
        sweepAt(uploads.findById(key).orElseThrow().getCleanupAt());
        assertFalse(storage.contains(object));
        assertFalse(admin.findForAdmin(event).hasRetainedImprovements());
        admin.delete(1, event, admin.findForAdmin(event).updatedAt());
        assertFalse(events.existsById(event));
    }

    @Test
    void deletingAnEmptyHiddenReviewPreservesTemporaryPdfExpiry() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        ProfileReviewUpload released = uploads.findById(key).orElseThrow();
        final ProfileReviewUpload retained = registeredPdf(accepting(1));
        Instant due = released.getCleanupAt();
        Instant published = admin.findForAdmin(event).updatedAt();
        Instant hidden = admin.changeStatus(1, event, EventStatus.HIDDEN, published).updatedAt();
        admin.delete(1, event, hidden);
        assertFalse(events.existsById(event));
        sweepAt(due.minusSeconds(1));
        assertTrue(storage.contains(released.objectKey()));
        sweepAt(due);
        assertFalse(storage.contains(released.objectKey()));
        assertFalse(uploads.existsById(released.getUploadKey()));
        assertStillRegistered(retained);
    }

    private void assertStillRegistered(ProfileReviewUpload retained) {
        assertEquals(1, registrations.countByEventId(retained.getEventId()));
        assertTrue(storage.contains(retained.objectKey()));
        assertNull(uploads.findById(retained.getUploadKey()).orElseThrow().getCleanupAt());
    }

    private ProfileReviewUpload registeredPdf(long event) {
        String key = uploaded(event, 1);
        service.register(event, 1, form(key));
        return uploads.findById(key).orElseThrow();
    }

    private void sweepAt(Instant instant) {
        Clock clock = Clock.fixed(instant, ZoneOffset.UTC);
        new ProfileReviewCleanup(retention, uploads, storage, clock).sweep();
    }

    @Test
    void invalidClaimsCannotDeleteAnAttachedPdfOrBlockOtherExpiredRegistrations() {
        ProfileReviewUpload attached = registeredPdf(accepting(1));
        ProfileReviewUpload healthy = registeredPdf(accepting(1));
        expireRegistration(attached);
        expireRegistration(healthy);
        expire(attached.getUploadKey());
        Instant now = Instant.now();
        assertEquals(0, uploads.reserveCleanup(attached.getUploadKey(), now, now.plusSeconds(60)));
        assertEquals(1, retention.blockedCount(now));

        assertEquals(List.of("만료된 점검 신청 정리 보류 1건. PDF 연결 및 보관 기한 확인 필요"), sweepWarnings());

        jdbc.update("update profile_review_uploads set cleanup_at = null where upload_key = ?",
                attached.getUploadKey());
        assertStillRegistered(attached);
        assertFalse(storage.contains(healthy.objectKey()));
        assertTrue(sweepWarnings().isEmpty());
        assertFalse(storage.contains(attached.objectKey()));
    }

    private List<String> sweepWarnings() {
        Logger logger = (Logger) LoggerFactory.getLogger(ProfileReviewCleanup.class);
        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        logger.addAppender(logs);
        try {
            cleanup.sweep();
            return logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
        } finally {
            logger.detachAppender(logs);
            logs.stop();
        }
    }

    @Test
    void mismatchedOwnerAndMissingImprovementDeadlineStayProtectedUntilRepaired() {
        ProfileReviewUpload wrongOwner = registeredPdf(accepting(1));
        ProfileReviewUpload noDeadline = registeredPdf(accepting(1));
        expireRegistration(wrongOwner);
        expireRegistration(noDeadline);
        jdbc.update("update profile_review_uploads set member_id = 2 where upload_key = ?", wrongOwner.getUploadKey());
        jdbc.update("update profile_review_registrations set improvement_agreed_at = ? where upload_key = ?",
                Instant.now(), noDeadline.getUploadKey());
        assertEquals(2, retention.blockedCount(Instant.now()));
        cleanup.sweep();
        assertStillRegistered(wrongOwner);
        assertStillRegistered(noDeadline);
        jdbc.update("update profile_review_uploads set member_id = 1 where upload_key = ?", wrongOwner.getUploadKey());
        jdbc.update("update profile_review_registrations set improvement_agreed_at = null where upload_key = ?",
                noDeadline.getUploadKey());
        cleanup.sweep();
        assertEquals(0, retention.blockedCount(Instant.now()));
        assertFalse(storage.contains(wrongOwner.objectKey()));
        assertFalse(storage.contains(noDeadline.objectKey()));
    }

    @Test
    void monitorFailureCannotBlockTemporaryFileDeletion() {
        String key = uploaded(accepting(1), 1);
        expire(key);
        ProfileReviewRetention failing = mock(ProfileReviewRetention.class);
        doThrow(new IllegalStateException()).when(failing).blockedCount(any());
        new ProfileReviewCleanup(failing, uploads, storage, Clock.systemUTC()).sweep();
        assertFalse(uploads.existsById(key));
    }

    @Test
    void expiredTemporaryPdfStillGetsDeletedWhenRegistrationSweepFails() {
        String key = uploaded(accepting(1), 1);
        expire(key);
        ProfileReviewRetention failing = mock(ProfileReviewRetention.class);
        doThrow(new IllegalStateException()).when(failing).expire(any(), any());

        new ProfileReviewCleanup(failing, uploads, storage, Clock.systemUTC()).sweep();

        assertFalse(uploads.existsById(key));
    }

    @Test
    void ordinaryRetentionBlocksReadsBeforeSweepAndRetriesFailedPdfDeletion() {
        long event = accepting(1);
        ProfileReviewUpload upload = registeredPdf(event);
        expireRegistration(upload);
        assertNull(service.mine(event, 1).id());
        rejected(EventErrorCode.REGISTRATION_NOT_FOUND, () -> service.submittedPdf(event, 1));
        storage.failNextDelete();
        cleanup.sweep();

        assertEquals(0, registrations.countByEventId(event));
        ProfileReviewUpload pending = uploads.findById(upload.getUploadKey()).orElseThrow();
        assertNull(pending.getMemberId());
        assertNull(pending.getImprovementRegistrationId());
        assertTrue(storage.contains(upload.objectKey()));
        sweepAt(pending.getCleanupAt());
        assertFalse(storage.contains(upload.objectKey()));
        assertFalse(uploads.existsById(upload.getUploadKey()));
    }

    @Test
    void optedInPdfOutlivesContactDataOnlyUntilItsOriginalDeadline() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        Receipt receipt = service.register(event, 1, form(key, true));
        ProfileReviewRegistration row = registrations.findById(receipt.id()).orElseThrow();
        jdbc.update("update events set ends_on = ? where id = ?", END.plusYears(2), event);
        sweepAt(row.getRetentionExpiresAt().minusSeconds(1));
        assertTrue(registrations.existsById(receipt.id()));

        sweepAt(row.getRetentionExpiresAt());

        ProfileReviewUpload upload = uploads.findById(key).orElseThrow();
        assertDetached(row, upload);
        rejected(INVALID_INPUT, () -> upload.requireAvailable(Instant.now()));
        sweepAt(row.getImprovementExpiresAt().minusSeconds(1));
        assertTrue(storage.contains(upload.objectKey()));
        sweepAt(row.getImprovementExpiresAt());
        assertFalse(storage.contains(upload.objectKey()));
        assertFalse(uploads.existsById(key));
    }

    private void assertDetached(ProfileReviewRegistration row, ProfileReviewUpload upload) {
        assertFalse(registrations.existsById(row.getId()));
        assertNull(upload.getMemberId());
        assertEquals(row.getId(), upload.getImprovementRegistrationId());
        assertEquals(row.getImprovementAgreedAt(), upload.getImprovementAgreedAt());
        assertEquals(VERSION, upload.getImprovementNoticeVersion());
        assertEquals(row.getImprovementExpiresAt(), upload.getCleanupAt());
        assertEquals(0, uploads.countByMemberIdAndCleanupAtIsNotNull(1));
    }

    private void expireRegistration(ProfileReviewUpload upload) {
        Instant past = Instant.now().minusSeconds(60);
        jdbc.update("update profile_review_registrations set retention_expires_at = ? where upload_key = ?",
                past, upload.getUploadKey());
        jdbc.update("update profile_review_uploads set expires_at = ? where upload_key = ?",
                past, upload.getUploadKey());
    }

    @Test
    void expiredUploadCannotBeClaimedAndFailedDeletionRetries() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        final String object = uploads.findById(key).orElseThrow().objectKey();
        expire(key);
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(key)));
        storage.failNextDelete();
        cleanup.sweep();
        assertTrue(storage.contains(object));
        assertTrue(uploads.findById(key).orElseThrow().getCleanupAt().isAfter(Instant.now()));
        expire(key);
        cleanup.sweep();
        assertFalse(storage.contains(object));
    }

    private void expire(String key) {
        jdbc.update("update profile_review_uploads set expires_at = ?, cleanup_at = ? where upload_key = ?",
                Instant.now().minusSeconds(30), Instant.now().minusSeconds(10), key);
    }

    private void close(long event) {
        admin.changeRegistrationClosed(1, event, true);
    }

    private long accepting(int capacity) {
        long id = draft(capacity);
        admin.changeStatus(1, id, EventStatus.PUBLISHED, admin.findForAdmin(id).updatedAt());
        return id;
    }

    private long draft(int capacity) {
        Event event = new Event(content(capacity), null, null, 1, Instant.now());
        return events.save(event).getId();
    }

    private EventContent content(int capacity) {
        return new EventContent("점검", null, "안내", null, END, null, null, false, null, null,
                null, false, null, capacity, null, EventRegistrationType.PROFILE_REVIEW);
    }

    private UploadTarget prepare(long event, long member) {
        return service.prepare(event, member, "profile.pdf", PDF, SOURCE.length, CONSENT);
    }

    private String uploaded(long event, long member) {
        UploadTarget target = prepare(event, member);
        storage.upload(target.url(), PDF, SOURCE);
        return target.uploadKey();
    }

    private ProfileReviewForm form(String key) {
        return form(key, false);
    }

    private ProfileReviewForm form(String key, boolean improvement) {
        return new ProfileReviewForm(key, " 배우 ", "01012345678", "review@example.test", CONSENT, improvement);
    }

    private void rejected(EventErrorCode code, Runnable action) {
        BusinessException error = assertThrows(BusinessException.class, action::run);
        assertEquals(code, error.getErrorCode());
    }

    @Test
    void purgingReceiptsCannotReopenAnExtendedReviewForTheSameMember() {
        long id = accepting(1);
        registeredPdf(id);
        changeReviewEnd(id, END.plusDays(30));
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusDays(31)));
        sweepAt(END.plusDays(31).atStartOfDay(ZoneId.of("Asia/Seoul")).toInstant());

        assertFalse(registrations.existsByEventIdAndMemberId(id, 1));
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusDays(31)));
        assertEquals(END.plusDays(30), admin.findForAdmin(id).endsOn());
    }

    @Test
    void hidingOrClearingEndDateCannotRemoveAnAcceptedReviewLimit() {
        long id = accepting(1);
        registeredPdf(id);
        admin.changeStatus(1, id, EventStatus.HIDDEN, admin.findForAdmin(id).updatedAt());
        changeReviewEnd(id, null);
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusYears(1)));
        admin.changeStatus(1, id, EventStatus.PUBLISHED, admin.findForAdmin(id).updatedAt());
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusYears(1)));
        assertFalse(admin.findPublic(id).registrationOpen());
    }

    @Test
    void firstExpiringReceiptDeterminesTheLastPossibleReviewEndDate() {
        long id = accepting(3);
        registeredPdf(id);
        registerOn(id, 2, END.plusDays(10));
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusDays(31)));

        long earlier = accepting(2);
        registeredPdf(earlier);
        registerOn(earlier, 2, END.minusDays(3));
        changeReviewEnd(earlier, END.plusDays(27));
        rejected(INVALID_INPUT, () -> changeReviewEnd(earlier, END.plusDays(28)));
    }

    private void registerOn(long id, long member, LocalDate end) {
        changeReviewEnd(id, end);
        Consent consent = new Consent(VERSION, end, true, true, true, "US", "TEST ONLY");
        UploadTarget target = service.prepare(id, member, "profile.pdf", PDF, SOURCE.length, consent);
        storage.upload(target.url(), PDF, SOURCE);
        service.register(id, member, new ProfileReviewForm(
                target.uploadKey(), "배우", "01012345678", "review@example.test", consent, true));
    }

    @Test
    void unclaimedUploadsDoNotLimitScheduleChanges() {
        long id = accepting(1);
        String key = uploaded(id, 1);
        expire(key);
        rejected(INVALID_INPUT, () -> service.register(id, 1, form(key)));
        changeReviewEnd(id, END.plusYears(1));
        assertEquals(END.plusYears(1), admin.findForAdmin(id).endsOn());
    }

    @Test
    void admissionAlsoHonorsTheLimitIfTheScheduleWasChangedOutsideTheAdminForm() {
        long id = accepting(2);
        registeredPdf(id);
        jdbc.update("update events set profile_review_end_limit = '2000-01-01' where id = ?", id);

        assertEquals(EventRegistrationStatus.ENDED, admin.findForAdmin(id).registrationStatus());
        assertFalse(admin.findPublic(id).registrationOpen());
        rejected(REGISTRATION_CLOSED, () -> prepare(id, 2));
    }

    @Test
    void changingReviewTypeAfterPurgeKeepsTheLimitOnlyForReviews() {
        long id = accepting(1);
        registeredPdf(id);
        sweepAt(END.plusDays(31).atStartOfDay(ZoneId.of("Asia/Seoul")).toInstant());
        admin.changeStatus(1, id, EventStatus.HIDDEN, admin.findForAdmin(id).updatedAt());
        EventContent general = new EventContent("명함", null, "안내", null, END.plusYears(1), null, null,
                true, null, null, null, false, null, 3, null, EventRegistrationType.GENERAL);
        admin.update(1, id, general, null, null);
        rejected(INVALID_INPUT, () -> changeReviewEnd(id, END.plusYears(1)));
    }

    private void changeReviewEnd(long id, LocalDate end) {
        EventContent review = new EventContent("점검", null, "안내", null, end, null, null, false, null, null,
                null, false, null, 3, null, EventRegistrationType.PROFILE_REVIEW);
        admin.update(1, id, review, null, null);
    }
}
