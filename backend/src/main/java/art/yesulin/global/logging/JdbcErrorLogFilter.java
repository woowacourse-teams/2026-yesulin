package art.yesulin.global.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.turbo.TurboFilter;
import ch.qos.logback.core.spi.FilterReply;
import java.util.regex.Pattern;
import org.slf4j.Marker;
import org.slf4j.event.LoggingEvent;

public final class JdbcErrorLogFilter extends TurboFilter {

    private static final ScopedValue<Boolean> CODES_ONLY = ScopedValue.newInstance();
    private static final Pattern ERROR_CODES =
            Pattern.compile("HHH000247: ErrorCode: -?[0-9]{1,10}, SQLState: (?:[A-Z0-9]{5}|null)");

    public static void withCodesOnly(Runnable operation) {
        ScopedValue.where(CODES_ONLY, true).run(operation);
    }

    @Override
    public FilterReply decide(Marker marker, Logger logger, Level level, String format, Object[] params,
                              Throwable error) {
        if (!isProtected(logger)) {
            return FilterReply.NEUTRAL;
        }
        if (marker != null || error != null || (params != null && params.length > 0)) {
            return FilterReply.DENY;
        }
        if (format == null || ERROR_CODES.matcher(format).matches()) {
            return FilterReply.NEUTRAL;
        }
        return FilterReply.DENY;
    }

    @Override
    public FilterReply decide(Logger logger, LoggingEvent event) {
        if (isProtected(logger) && event.getKeyValuePairs() != null && !event.getKeyValuePairs().isEmpty()) {
            return FilterReply.DENY;
        }
        return super.decide(logger, event);
    }

    private static boolean isProtected(Logger logger) {
        return CODES_ONLY.isBound() && "org.hibernate.orm.jdbc.error".equals(logger.getName());
    }
}
