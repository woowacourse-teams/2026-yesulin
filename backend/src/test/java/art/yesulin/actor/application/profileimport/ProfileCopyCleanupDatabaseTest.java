package art.yesulin.actor.application.profileimport;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.infrastructure.persistence.QueryDslConfiguration;
import art.yesulin.pdfextraction.application.FakePdfExtractionStorage;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@DataJpaTest(showSql = false, properties = {
        "spring.datasource.url=jdbc:h2:mem:profile-copy-cleanup;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=validate"
})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import(QueryDslConfiguration.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class ProfileCopyCleanupDatabaseTest {

    private static final Instant NOW = Instant.parse("2026-12-25T02:00:00Z");

    @Autowired
    private PdfExtractionJobRepository jobs;

    @Autowired
    private MemberRepository members;

    private final FakePdfExtractionStorage storage = new FakePdfExtractionStorage();
    private long ownerId;

    @BeforeEach
    void setUp() {
        jobs.deleteAllInBatch();
        ownerId = members.save(Member.ofApplicant()).getId();
    }

    @Test
    @Transactional
    void onlyTheOwnersUnconfirmedActorUploadsAreLockedForReplacement() {
        long otherId = members.save(Member.ofApplicant()).getId();
        jobs.save(PdfExtractionJob.forActorProfile(otherId, "other.pdf", 100, NOW, NOW.plusSeconds(600)));
        jobs.save(new PdfExtractionJob(ownerId, "review.pdf", 100, NOW, NOW.plusSeconds(600)));
        cancelled(NOW);
        PdfExtractionJob confirmed = newUpload();
        confirmed.confirmUpload(NOW);
        jobs.save(confirmed);
        PdfExtractionJob pending = jobs.save(newUpload());

        assertEquals(List.of(pending), jobs.findUnconfirmedActorImportsForUpdate(ownerId));
    }

    @Test
    void lostCallbackDoesNotLeaveAnImageAfterRestart() {
        PdfExtractionJob cancelled = cancelled(NOW);
        PdfExtractionJob next = jobs.save(newUpload());
        serviceAt(0).cleanCancelledCopy(cancelled.getId());
        String lateImage = storeImage(cancelled);
        final String currentImage = storeImage(next);
        serviceAt(1).cleanCancelledCopy(cancelled.getId());

        serviceAt(119).retryDueCopies();
        assertTrue(storage.readImage(cancelled, lateImage, 10).isPresent());
        serviceAt(120).retryDueCopies();
        assertTrue(storage.readImage(cancelled, lateImage, 10).isEmpty());
        assertTrue(storage.readImage(next, currentImage, 10).isPresent());
        assertTrue(reload(cancelled).isCopyCleanupPending());

        serviceAt(240).retryDueCopies();
        serviceAt(360).retryDueCopies();
        assertFalse(reload(cancelled).isCopyCleanupPending());
        assertEquals(List.of(cancelled.getId(), cancelled.getId(), cancelled.getId()), storage.deletedJobs());
    }

    @Test
    void failedFirstBatchDoesNotBlockTheNextCopyOrLoseRetries() {
        final List<PdfExtractionJob> blocked = IntStream.range(0, 100)
                .mapToObj(i -> cancelled(NOW.minusSeconds(100 - i))).toList();
        final PdfExtractionJob last = cancelled(NOW);
        storage.failNextDeletes(100);

        serviceAt(0).retryDueCopies();
        assertTrue(storage.deletedJobs().isEmpty());
        serviceAt(30).retryDueCopies();
        assertEquals(last.getId(), storage.deletedJobs().getFirst());
        assertEquals(100, storage.deletedJobs().size());
        serviceAt(60).retryDueCopies();
        assertEquals(101, storage.deletedJobs().size());
        assertTrue(blocked.stream().allMatch(job -> storage.deletedJobs().contains(job.getId())));
    }

    @Test
    void cancelledCopyIsRetriedUntilCleanupSucceedsWithoutTouchingNewUpload() {
        PdfExtractionJob cancelled = cancelled(NOW);
        final PdfExtractionJob next = jobs.save(newUpload());
        storage.failNextDeletes(2);
        serviceAt(0).cleanCancelledCopy(cancelled.getId());
        serviceAt(30).retryDueCopies();
        assertTrue(storage.deletedJobs().isEmpty());
        serviceAt(60).retryDueCopies();
        assertTrue(reload(cancelled).isCopyCleanupPending());
        serviceAt(180).retryDueCopies();
        serviceAt(210).retryDueCopies();
        assertFalse(reload(cancelled).isCopyCleanupPending());
        assertFalse(reload(next).isDeleted());
        assertEquals(List.of(cancelled.getId(), cancelled.getId()), storage.deletedJobs());
    }

    @Test
    void staleAttemptCannotClearRescheduledCopy() {
        PdfExtractionJob cancelled = cancelled(NOW);
        serviceAt(0).cleanCancelledCopy(cancelled.getId());
        jobs.updateCopyCleanup(cancelled.getId(), NOW, null, false, false);
        assertTrue(reload(cancelled).isCopyCleanupPending());
        assertEquals(NOW.plus(Duration.ofHours(2)), reload(cancelled).getNextCopyCleanupAt());
    }

    private String storeImage(PdfExtractionJob job) {
        String key = storage.imageFileKeyPrefix(job) + "p1.png";
        storage.storeImage(key, new byte[]{1});
        return key;
    }

    private PdfExtractionJob cancelled(Instant at) {
        PdfExtractionJob job = newUpload();
        job.cancelUnconfirmedImport(at);
        return jobs.save(job);
    }

    private PdfExtractionJob newUpload() {
        return PdfExtractionJob.forActorProfile(ownerId, "profile.pdf", 100,
                NOW.minusSeconds(200), NOW.plusSeconds(600));
    }

    private PdfExtractionJob reload(PdfExtractionJob job) {
        return jobs.findById(job.getId()).orElseThrow();
    }

    private ProfileCopyCleanup serviceAt(int minutes) {
        Clock clock = Clock.fixed(NOW.plus(Duration.ofMinutes(minutes)), ZoneOffset.UTC);
        return new ProfileCopyCleanup(jobs, storage, clock);
    }
}
