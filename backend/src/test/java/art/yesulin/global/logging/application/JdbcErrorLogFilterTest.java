package art.yesulin.global.logging.application;

import static ch.qos.logback.core.spi.FilterReply.DENY;
import static ch.qos.logback.core.spi.FilterReply.NEUTRAL;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import art.yesulin.global.logging.JdbcErrorLogFilter;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.core.spi.FilterReply;
import java.sql.SQLException;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.slf4j.event.DefaultLoggingEvent;

class JdbcErrorLogFilterTest {

    private static final String CODES = "HHH000247: ErrorCode: 1062, SQLState: 23000";
    private static final String RAW = "Duplicate entry 'private-value'";
    private final Logger jdbc = (Logger) LoggerFactory.getLogger("org.hibernate.orm.jdbc.error");
    private final Logger other = (Logger) LoggerFactory.getLogger(JdbcErrorLogFilterTest.class);
    private final JdbcErrorLogFilter filter = new JdbcErrorLogFilter();

    @Test
    void keepsLevelChecksAndOnlyTheDiagnosticCodes() {
        JdbcErrorLogFilter.withCodesOnly(() -> {
            assertEquals(NEUTRAL, decide(jdbc, null));
            assertEquals(NEUTRAL, decide(jdbc, CODES));
            assertEquals(DENY, decide(jdbc, RAW));
            assertEquals(DENY, decide(jdbc, CODES + "\n" + RAW));
            assertEquals(NEUTRAL, decide(other, RAW));
        });
    }

    @Test
    void blocksThrowableArgumentsAndStructuredFieldsEvenWithSafeText() {
        DefaultLoggingEvent event = new DefaultLoggingEvent(org.slf4j.event.Level.WARN, jdbc);
        event.setMessage(CODES);
        event.addKeyValue("detail", RAW);
        JdbcErrorLogFilter.withCodesOnly(() -> {
            assertEquals(DENY, filter.decide(null, jdbc, Level.DEBUG, CODES, null, new SQLException(RAW)));
            assertEquals(DENY, filter.decide(null, jdbc, Level.WARN, CODES, new Object[]{RAW}, null));
            assertEquals(DENY, filter.decide(jdbc, event));
        });
    }

    @Test
    void isolatesConcurrentWorkAndRestoresLoggingAfterFailure() {
        assertThrows(IllegalStateException.class, () -> JdbcErrorLogFilter.withCodesOnly(() -> {
            assertEquals(DENY, decide(jdbc, RAW));
            assertEquals(NEUTRAL, CompletableFuture.supplyAsync(() -> decide(jdbc, RAW)).join());
            throw new IllegalStateException();
        }));
        assertEquals(NEUTRAL, decide(jdbc, RAW));
    }

    private FilterReply decide(Logger logger, String message) {
        return filter.decide(null, logger, Level.WARN, message, null, null);
    }
}
