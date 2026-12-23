package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;
import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_CLOSED;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_DUPLICATE;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import art.yesulin.event.application.EventService;
import art.yesulin.event.application.review.ProfileReviewService.Receipt;
import art.yesulin.event.application.review.ProfileReviewService.UploadTarget;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventContent;
import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.EventStatus;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.support.FakeObjectStorage;
import art.yesulin.support.ObjectStorageTestConfiguration;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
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
    private static final String VERSION = "profile-review-v1";
    private static final byte[] SOURCE = ("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
            + "xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n45\n%%EOF\n")
            .getBytes(StandardCharsets.US_ASCII);

    @Autowired
    private ProfileReviewService service;
    @Autowired
    private ProfileReviewCleanup cleanup;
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
    @MockitoSpyBean
    private ProfileReviewAdmission admission;

    @Test
    void closedUntilLaunch() {
        long event = draft(5);
        rejected(NOT_FOUND, () -> prepare(event, 1));
        rejected(NOT_FOUND, () -> service.register(event, 1, form("unknown")));
        rejected(NOT_FOUND, () -> service.mine(event, 1));
        verify(storage, never()).createUploadIfAbsent(any(), any(), eq((long) SOURCE.length));
    }

    @Test
    void onlyOwnerCanClaimOnceAndReadReceiptAfterClose() {
        long event = accepting(3);
        long other = draft(3);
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

    private void assertSaved(long event, String key) {
        ProfileReviewRegistration row = registrations.findByEventIdAndMemberId(event, 1).orElseThrow();
        assertEquals("배우", row.getName());
        assertEquals("010-1234-5678", row.getPhone());
        assertEquals("review@example.test", row.getEmail());
        assertEquals(VERSION, row.getNoticeVersion());
        assertEquals(row.getCreatedAt(), row.getPrivacyAgreedAt());
        assertEquals(row.getCreatedAt(), row.getAiReviewAgreedAt());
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
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.ppt", PDF, 10));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", "image/png", 10));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", PDF, 0));
        rejected(INVALID_INPUT, () -> service.prepare(event, 1, "profile.pdf", PDF, limit + 1));
        UploadTarget target = service.prepare(event, 1, "profile.PDF", PDF, limit);
        assertEquals("*", target.headers().get("If-None-Match"));
        assertEquals(limit, uploads.findById(target.uploadKey()).orElseThrow().getSizeBytes());
        verify(storage).createUploadIfAbsent(any(), eq(PDF), eq(limit));
        storage.upload(target.url(), PDF, SOURCE);
        assertThrows(IllegalStateException.class, () -> storage.upload(target.url(), PDF, SOURCE));
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(target.uploadKey())));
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
        UploadTarget target = prepare(event, 1);
        storage.upload(target.url(), type, bytes);
        rejected(INVALID_INPUT, () -> service.register(event, 1, form(target.uploadKey())));
    }

    @Test
    void requiresBothConsentsAndCurrentVersion() {
        rejected(INVALID_INPUT, () -> consent(false, true, VERSION));
        rejected(INVALID_INPUT, () -> consent(true, false, VERSION));
        rejected(INVALID_INPUT, () -> consent(true, true, "old"));
        rejected(INVALID_INPUT, () -> new ProfileReviewForm("key", "배우", "010", "a@b.co", VERSION, true, true));
        rejected(INVALID_INPUT, () -> new ProfileReviewForm("key", "배우", "01012345678", "a", VERSION, true, true));
    }

    private ProfileReviewForm consent(boolean privacy, boolean ai, String version) {
        return new ProfileReviewForm("key", "배우", "01012345678", "a@b.co", version, privacy, ai);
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
    void finalCheckSeesClosureDuringVerificationOutsideTransaction() {
        long event = accepting(1);
        String key = uploaded(event, 1);
        doAnswer(invocation -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            close(event);
            return invocation.callRealMethod();
        }).when(storage).inspectOnce(any(), any());
        rejected(REGISTRATION_CLOSED, () -> service.register(event, 1, form(key)));
        assertEquals(0, registrations.countByEventId(event));
        rejected(REGISTRATION_CLOSED, () -> prepare(event, 2));
    }

    @Test
    void concurrentFinalSeatAndSameMemberAreSerialized() throws Exception {
        race(1, 2, REGISTRATION_CLOSED);
        race(2, 1, REGISTRATION_DUPLICATE);
    }

    private void race(int capacity, long second, EventErrorCode expected) throws Exception {
        long event = accepting(capacity);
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
    void failedVerificationIsRetryableAndEventDeletionSchedulesOnlyItsOwnPdf() {
        long event = accepting(2);
        String key = uploaded(event, 1);
        final String object = uploads.findById(key).orElseThrow().objectKey();
        doThrow(IllegalStateException.class).doCallRealMethod().when(storage).inspectOnce(any(), any());
        rejected(PDF_UNAVAILABLE, () -> service.register(event, 1, form(key)));
        service.register(event, 1, form(key));
        assertEquals(1, admin.findAllForAdmin().stream().filter(row -> row.id() == event)
                .findFirst().orElseThrow().registrationCount());
        rejected(INVALID_INPUT, () -> admin.update(1, event, content(2), null, null));
        cleanup.sweep();
        assertTrue(storage.contains(object));
        admin.delete(1, event);
        assertEquals(0, registrations.countByEventId(event));
        assertTrue(storage.contains(object));
        expire(key);
        cleanup.sweep();
        assertFalse(storage.contains(object));
        assertFalse(uploads.existsById(key));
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
        jdbc.update("update events set registration_closed = true where id = ?", event);
    }

    private long accepting(int capacity) {
        doNothing().when(admission).requirePublished(any());
        return draft(capacity);
    }

    private long draft(int capacity) {
        Event event = new Event(content(capacity), null, null, 1, Instant.now());
        return events.save(event).getId();
    }

    private EventContent content(int capacity) {
        return new EventContent("점검", null, "안내", null, null, null, null, false, null, null,
                null, false, null, capacity, null, EventRegistrationType.PROFILE_REVIEW);
    }

    private UploadTarget prepare(long event, long member) {
        return service.prepare(event, member, "profile.pdf", PDF, SOURCE.length);
    }

    private String uploaded(long event, long member) {
        UploadTarget target = prepare(event, member);
        storage.upload(target.url(), PDF, SOURCE);
        return target.uploadKey();
    }

    private ProfileReviewForm form(String key) {
        return new ProfileReviewForm(key, " 배우 ", "01012345678", "review@example.test", VERSION, true, true);
    }

    private void rejected(EventErrorCode code, Runnable action) {
        BusinessException error = assertThrows(BusinessException.class, action::run);
        assertEquals(code, error.getErrorCode());
    }
}
