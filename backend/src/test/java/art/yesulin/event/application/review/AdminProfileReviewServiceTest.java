package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_NOT_FOUND;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import art.yesulin.event.application.EventRegistrationPolicy;
import art.yesulin.event.application.EventRegistrationPolicy.Transfer;
import art.yesulin.event.application.review.AdminProfileReviewService.Applicant;
import art.yesulin.event.application.review.AdminProfileReviewService.Document;
import art.yesulin.event.application.review.AdminProfileReviewService.Improvement;
import art.yesulin.event.application.review.AdminProfileReviewService.Summary;
import art.yesulin.event.domain.Event;
import art.yesulin.event.domain.EventContent;
import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.support.FakeObjectStorage;
import art.yesulin.support.ObjectStorageTestConfiguration;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:admin-profile-review;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate"
})
@Import(ObjectStorageTestConfiguration.class)
class AdminProfileReviewServiceTest {

    private static final LocalDate END = LocalDate.of(2040, 2, 29);
    private static final Instant AT = Instant.parse("2026-12-01T03:00:00Z");
    private static final byte[] FIRST = "%PDF-a".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] SECOND = "%PDF-bb".getBytes(StandardCharsets.US_ASCII);

    @Autowired
    private AdminProfileReviewService service;
    @Autowired
    private ProfileReviewDownloads downloads;
    @Autowired
    private ProfileReviewRegistrationRepository registrations;
    @Autowired
    private ProfileReviewUploadRepository uploads;
    @Autowired
    private ProfileReviewRetention retention;
    @Autowired
    private EventRepository events;
    @Autowired
    private FakeObjectStorage storage;
    @Autowired
    private AdminAuditLogRepository audit;
    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void listsOnlyAcceptedDocumentsAndExcludesLegacyAndUnclaimedFilesFromMean() {
        long event = draft();
        final long first = register(event, 21, FIRST);
        final long second = register(event, 22, SECOND);
        register(draft(), 21, SECOND);
        uploads.save(upload(event, 23, new byte[100]));
        jdbc.update("""
                insert into event_registrations (event_id, participant_type, name, phone, created_at)
                values (?, 'ACTOR', '기존 참가자', '010-0000-0001', current_timestamp)
                """, event);

        Summary summary = service.list(event);

        assertEquals(6.5, summary.averageSizeBytes());
        assertEquals(List.of(first, second), summary.registrations().stream().map(Applicant::id).toList());
        assertEquals(new Applicant(first, "배우", "010-1234-5678", "a@example.test", AT, FIRST.length,
                ProfileReviewForm.NOTICE_VERSION, AT, AT, AT, AT, Instant.parse("2040-03-30T15:00:00Z"),
                Instant.parse("2041-02-28T15:00:00Z"), new Transfer("US", "TEST ONLY"), true),
                summary.registrations().getFirst());
    }

    @Test
    void changedOrUnavailableTransferTermsKeepTheOriginalNoticeAndHoldTransfer() {
        long event = draft();
        final long id = register(event, 24, FIRST);
        assertTransferOnHold(event, new EventRegistrationPolicy("CA", "TEST ONLY"));
        assertTransferOnHold(event, new EventRegistrationPolicy("US", "NEW PERIOD"));
        assertTransferOnHold(event, new EventRegistrationPolicy("", ""));
        assertArrayEquals(FIRST, downloads.read(service.preparePdf(7, event, id)));
    }

    private void assertTransferOnHold(long event, EventRegistrationPolicy policy) {
        AdminProfileReviewService changed = new AdminProfileReviewService(events, policy, registrations, uploads, audit,
                Clock.systemUTC());
        Applicant applicant = changed.list(event).registrations().getFirst();
        assertEquals(new Transfer("US", "TEST ONLY"), applicant.agreedTransfer());
        assertFalse(applicant.transferCurrent());
    }

    @Test
    void missingConsentDetailNeverFallsBackToCurrentConfiguration() {
        long event = draft();
        long id = register(event, 33, FIRST);
        jdbc.update("update profile_review_registrations set transfer_countries = null where id = ?", id);
        Applicant applicant = service.list(event).registrations().getFirst();
        assertNull(applicant.agreedTransfer());
        assertFalse(applicant.transferCurrent());
    }

    @Test
    void legacyRegistrationRemainsDownloadableWithoutInferringTransferConsent() {
        long event = draft();
        long id = register(event, 25, FIRST);
        jdbc.update("""
                update profile_review_registrations
                set notice_version = 'profile-review-v1', overseas_transfer_agreed_at = null,
                    improvement_agreed_at = null, retention_expires_at = null, improvement_expires_at = null
                where id = ?
                """, id);

        Applicant applicant = service.list(event).registrations().getFirst();

        assertEquals("profile-review-v1", applicant.noticeVersion());
        assertNull(applicant.overseasTransferAgreedAt());
        assertNull(applicant.agreedTransfer());
        assertFalse(applicant.transferCurrent());
        assertNull(applicant.improvementAgreedAt());
        assertNull(applicant.retentionExpiresAt());
        assertNull(applicant.improvementExpiresAt());
        assertArrayEquals(FIRST, downloads.read(service.preparePdf(7, event, id)));
    }

    @Test
    void expiredRegistrationsAreImmediatelyExcludedFromAllExportsAndAverages() {
        long event = draft();
        long expired = register(event, 31, FIRST);
        long current = register(event, 32, SECOND);
        jdbc.update("update profile_review_registrations set retention_expires_at = ? where id = ?", AT, expired);

        Summary result = service.list(event);
        assertEquals((double) SECOND.length, result.averageSizeBytes());
        assertEquals(List.of(current), result.registrations().stream().map(Applicant::id).toList());
        assertEquals(List.of(current), service.prepareArchive(7, event).stream().map(Document::id).toList());
        rejected(REGISTRATION_NOT_FOUND, () -> service.preparePdf(7, event, expired));
    }

    @Test
    void onlyDetachedConsentRemainsAfterBaseExpiryAndItCannotReopenExports() {
        long event = draft();
        long id = register(event, 51, FIRST);
        assertTrue(service.list(event).improvements().isEmpty());
        expireBase(id);
        assertTrue(service.list(event).improvements().isEmpty());
        assertTrue(service.list(event).registrations().isEmpty());
        detach();

        Summary summary = service.list(event);
        assertEquals(List.of(new Improvement(id, ProfileReviewForm.NOTICE_VERSION, AT,
                Instant.parse("2041-02-28T15:00:00Z"), true)), summary.improvements());
        assertTrue(summary.registrations().isEmpty());
        assertNull(summary.averageSizeBytes());
        assertTrue(service.list(draft()).improvements().isEmpty());
        rejected(REGISTRATION_NOT_FOUND, () -> service.preparePdf(7, event, id));
        rejected(REGISTRATION_NOT_FOUND, () -> service.prepareArchive(7, event));
    }

    @Test
    void expiryAndDeletionRetryCannotExtendOrReactivateImprovementConsent() {
        long event = draft();
        long id = register(event, 52, FIRST);
        expireBase(id);
        detach();
        Instant end = Instant.parse("2041-02-28T15:00:00Z");
        assertTrue(at(event, end.minusSeconds(1)).usable());
        assertFalse(at(event, end).usable());

        Instant withdrawn = end.minusSeconds(3600);
        jdbc.update("update profile_review_uploads set cleanup_at = ? where improvement_registration_id = ?",
                withdrawn, id);
        assertFalse(at(event, withdrawn).usable());
        ProfileReviewUpload upload = uploads.retainedImprovements(event).getFirst();
        assertEquals(1, uploads.reserveCleanup(upload.getUploadKey(), withdrawn, end));
        Improvement retrying = at(event, withdrawn.plusSeconds(1));
        assertEquals(end, retrying.improvementExpiresAt());
        assertFalse(retrying.usable());
    }

    @Test
    void incompleteOrStoppedGrantFailsClosedWithoutChangingTheOtherReceipts() {
        long event = draft();
        long first = register(event, 53, FIRST);
        long second = register(event, 54, SECOND);
        expireBase(first);
        expireBase(second);
        detach();
        jdbc.update("update profile_review_uploads set improvement_expires_at = null "
                + "where improvement_registration_id = ?", first);
        List<Improvement> results = service.list(event).improvements();
        assertEquals(List.of(first, second), results.stream().map(Improvement::registrationId).toList());
        assertNull(results.getFirst().improvementExpiresAt());
        assertFalse(results.getFirst().usable());
        assertTrue(results.getLast().usable());
        jdbc.update("update profile_review_uploads set improvement_use_stopped = true "
                + "where improvement_registration_id = ?", second);
        assertFalse(service.list(event).improvements().getLast().usable());
    }

    private Improvement at(long event, Instant now) {
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);
        EventRegistrationPolicy policy = new EventRegistrationPolicy("US", "TEST ONLY");
        return new AdminProfileReviewService(events, policy, registrations, uploads, audit, clock)
                .list(event).improvements().getFirst();
    }

    private void expireBase(long id) {
        jdbc.update("update profile_review_registrations set retention_expires_at = ? where id = ?", AT, id);
    }

    private void detach() {
        retention.expire(AT, PageRequest.of(0, 200));
    }

    @Test
    void rejectsOtherEventsAndEmptyDownloads() {
        long empty = draft();
        final long otherId = register(draft(), 47, FIRST);
        EventContent general = new EventContent("일반", null, "안내", null, null, null, null, true, null);
        final long other = events.save(new Event(general, null, null, 1, AT)).getId();

        assertTrue(service.list(empty).registrations().isEmpty());
        assertNull(service.list(empty).averageSizeBytes());
        rejected(REGISTRATION_NOT_FOUND, () -> service.prepareArchive(1, empty));
        rejected(REGISTRATION_NOT_FOUND, () -> service.preparePdf(1, empty, otherId));
        rejected(NOT_FOUND, () -> service.list(other));
        rejected(NOT_FOUND, () -> service.prepareArchive(1, other));
        rejected(NOT_FOUND, () -> service.preparePdf(1, -1, otherId));
    }

    @Test
    void readsAcceptedPdfsAfterUploadDeadlineAndAuditsRequestsWithoutContacts() throws IOException {
        long event = draft();
        final long first = register(event, 21, FIRST);
        final long second = register(event, 22, SECOND);
        Document document = service.preparePdf(7, event, first);
        assertArrayEquals(FIRST, downloads.read(document));
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        downloads.writeArchive(service.prepareArchive(7, event), output);

        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(output.toByteArray()))) {
            assertEquals("profile-" + first + ".pdf", zip.getNextEntry().getName());
            assertArrayEquals(FIRST, zip.readAllBytes());
            assertEquals("profile-" + second + ".pdf", zip.getNextEntry().getName());
            assertArrayEquals(SECOND, zip.readAllBytes());
            assertNull(zip.getNextEntry());
        }
        List<AdminAuditLog> logs = audit.findAll().stream().filter(row -> row.getTargetId() == event).toList();
        assertEquals(2, logs.size());
        for (AdminAuditLog row : logs) {
            assertEquals(AdminAction.EVENT_REGISTRATION_EXPORTED, row.getAction());
            assertEquals(7, row.getActorMemberId());
            assertFalse(row.getDetail().contains("배우") || row.getDetail().contains("@"));
            assertFalse(row.getDetail().contains(document.upload().getUploadKey()));
        }
    }

    @Test
    void missingPdfDoesNotFinalizePartialZip() {
        long event = draft();
        register(event, 2, FIRST);
        register(event, 3, SECOND);
        List<Document> documents = service.prepareArchive(7, event);
        storage.delete(documents.getLast().upload().objectKey());
        ByteArrayOutputStream output = new ByteArrayOutputStream();

        BusinessException error = assertThrows(BusinessException.class,
                () -> downloads.writeArchive(documents, output));

        assertEquals(PDF_UNAVAILABLE, error.getErrorCode());
        assertTrue(output.size() > 0);
        assertFalse(output.toString(StandardCharsets.ISO_8859_1).contains("PK\005\006"));
        rejected(PDF_UNAVAILABLE, () -> downloads.read(documents.getLast()));
    }

    @Test
    void refusesMismatchedFilesAndCrossMemberReferences() {
        long event = draft();
        long id = register(event, 12, FIRST);
        jdbc.update("update profile_review_uploads set size_bytes = 8 where event_id = ?", event);
        rejected(PDF_UNAVAILABLE, () -> downloads.read(service.preparePdf(1, event, id)));
        jdbc.update("update profile_review_uploads set member_id = 99 where event_id = ?", event);
        rejected(PDF_UNAVAILABLE, () -> service.preparePdf(1, event, id));
        rejected(PDF_UNAVAILABLE, () -> service.prepareArchive(1, event));
    }

    private long draft() {
        EventContent content = new EventContent("점검", null, "안내", null, END, null, null, false, null,
                null, null, false, null, 30, null, EventRegistrationType.PROFILE_REVIEW);
        return events.save(new Event(content, null, null, 1, AT)).getId();
    }

    private long register(long event, long member, byte[] file) {
        ProfileReviewUpload upload = upload(event, member, file);
        ProfileReviewForm.Consent consent = new ProfileReviewForm.Consent(
                ProfileReviewForm.NOTICE_VERSION, END, true, true, true, "US", "TEST ONLY");
        ProfileReviewForm form = new ProfileReviewForm(upload.getUploadKey(), "배우", "01012345678",
                "a@example.test", consent, true);
        ProfileReviewRegistration registration = new ProfileReviewRegistration(upload, form, AT);
        uploads.save(upload);
        return registrations.save(registration).getId();
    }

    private ProfileReviewUpload upload(long event, long member, byte[] file) {
        ProfileReviewUpload upload = new ProfileReviewUpload(event, member, "동일.pdf", ProfileReviewUpload.PDF,
                file.length);
        upload.issuedUntil(AT.plusSeconds(60));
        PresignedUpload target = storage.createUploadIfAbsent(upload.objectKey(), ProfileReviewUpload.PDF, file.length);
        storage.upload(target.url(), ProfileReviewUpload.PDF, file);
        return upload;
    }

    private void rejected(EventErrorCode code, Runnable action) {
        BusinessException error = assertThrows(BusinessException.class, action::run);
        assertEquals(code, error.getErrorCode());
    }
}
