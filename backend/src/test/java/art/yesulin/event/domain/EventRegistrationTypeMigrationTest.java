package art.yesulin.event.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

class EventRegistrationTypeMigrationTest {

    private final DriverManagerDataSource source = new DriverManagerDataSource(
            "jdbc:h2:mem:event-type-" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""
    );
    private final JdbcTemplate jdbc = new JdbcTemplate(source);

    @Test
    void repairsPublishedReviewsAndPreventsOldServersReopeningThem() {
        migrate("20261223140000");
        insertPublished(1, "PROFILE_REVIEW", true);
        insertPublished(2, "GENERAL", false);
        insertPublished(3, "EXTERNAL", true);
        insertPublished(4, null, true);
        migrate("20261223143500");

        assertEquals("HIDDEN", value(1, "status"));
        assertEquals("PROFILE_REVIEW", value(1, "registration_type"));
        assertFalse(enabled(1));
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("update events set status = 'PUBLISHED' where id = 1"));
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("update events set registration_enabled = true where id = 1"));
        assertNull(value(2, "registration_type"));
        assertFalse(enabled(2));
        assertNull(value(3, "registration_type"));
        assertTrue(enabled(3));
        assertEquals("PUBLISHED", value(4, "status"));
        assertTrue(enabled(4));
    }

    @Test
    void publishingMigrationKeepsDraftsHiddenAndGeneralIntakeDisabled() {
        migrate("20261223140000");
        insertPublished(1, "PROFILE_REVIEW", true);
        insertPublished(2, null, true);
        migrate("20261224153000");

        assertEquals("HIDDEN", value(1, "status"));
        assertTrue(enabled(2));
        assertEquals(1, jdbc.update("update events set status = 'PUBLISHED' where id = 1"));
        assertFalse(enabled(1));
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("update events set registration_enabled = true where id = 1"));
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("update events set registration_type = 'UNKNOWN' where id = 1"));
    }

    @Test
    void legacyCleanupScheduleCannotBecomeEvidenceOfActiveConsent() {
        migrate("20261225140900");
        jdbc.update("""
                insert into profile_review_uploads (upload_key, event_id, size_bytes, expires_at, cleanup_at,
                    improvement_registration_id, improvement_notice_version, improvement_agreed_at)
                values ('detached', 1, 10, current_timestamp, '2030-01-01', 17, 'profile-review-v2', current_timestamp)
                """);

        migrate("20261225143500");

        assertEquals(1, jdbc.queryForObject("""
                select count(*) from profile_review_uploads where improvement_registration_id = 17
                    and improvement_expires_at is null and improvement_use_stopped = true
                    and cleanup_at = '2030-01-01'
                """, Integer.class));
    }

    @Test
    void addingRetentionDoesNotInventConsentOrExpiryForAcceptedLegacyReviews() {
        migrate("20261225110600");
        insertPublished(1, "PROFILE_REVIEW", false);
        jdbc.update("""
                insert into profile_review_uploads (upload_key, event_id, member_id, size_bytes, expires_at)
                values ('legacy', 1, 2, 99, current_timestamp)
                """);
        jdbc.update("""
                insert into profile_review_registrations (event_id, member_id, upload_key, name, phone, email,
                    notice_version, privacy_agreed_at, ai_review_agreed_at, created_at)
                values (1, 2, 'legacy', '배우', '010-0000-0001', 'old@example.test', 'profile-review-v1',
                    current_timestamp, current_timestamp, current_timestamp)
                """);

        migrate("20261225140900");

        assertNull(value(1, "profile_review_end_limit"));
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from profile_review_registrations r
                join profile_review_uploads u on r.upload_key = u.upload_key
                where r.notice_version = 'profile-review-v1' and r.overseas_transfer_agreed_at is null
                    and r.improvement_agreed_at is null and r.retention_expires_at is null
                    and r.transfer_countries is null and r.transfer_retention is null
                    and r.improvement_expires_at is null and u.member_id = 2 and u.cleanup_at is null
                """, Integer.class));
    }

    private void migrate(String version) {
        Flyway.configure().dataSource(source).locations("classpath:db/migration")
                .target(MigrationVersion.fromVersion(version)).load().migrate();
    }

    private void insertPublished(long id, String type, boolean enabled) {
        jdbc.update("""
                insert into events (id, title, body, status, created_by, created_at, updated_at,
                                    registration_type, registration_enabled)
                values (?, '행사', '개요', 'PUBLISHED', 1, current_timestamp, current_timestamp, ?, ?)
                """, id, type, enabled);
    }

    private boolean enabled(long id) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "select registration_enabled from events where id = ?", Boolean.class, id));
    }

    private String value(long id, String column) {
        return jdbc.queryForObject("select " + column + " from events where id = ?", String.class, id);
    }
}
