package art.yesulin.event.application.registration;

import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.exception.BusinessException;
import java.time.Duration;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Function;
import java.util.function.LongSupplier;

final class PhotoVerificationBudget {

    private static final long ATTEMPT_NANOS = Duration.ofSeconds(2).toNanos();

    private final LongSupplier nanoTime;
    private final long deadline;
    private boolean retried;

    PhotoVerificationBudget() {
        this(System::nanoTime);
    }

    PhotoVerificationBudget(LongSupplier nanoTime) {
        this.nanoTime = nanoTime;
        this.deadline = nanoTime.getAsLong() + Duration.ofSeconds(5).toNanos();
    }

    <T> T read(Function<Duration, T> operation) {
        while (true) {
            Duration timeout = remaining();
            try {
                T result = operation.apply(timeout);
                remaining();
                return result;
            } catch (StoragePoolTimeoutException exception) {
                throw unavailable(exception);
            } catch (TemporaryStorageException exception) {
                waitForRetry(exception);
            }
        }
    }

    private Duration remaining() {
        long nanos = deadline - nanoTime.getAsLong();
        if (nanos < Duration.ofMillis(1).toNanos() || Thread.currentThread().isInterrupted()) {
            throw unavailable(null);
        }
        return Duration.ofNanos(Math.min(nanos, ATTEMPT_NANOS));
    }

    private void waitForRetry(TemporaryStorageException failure) {
        long delay = ThreadLocalRandom.current().nextLong(301);
        if (retried || remaining().toMillis() <= delay) {
            throw unavailable(failure);
        }
        retried = true;
        pause(delay);
    }

    private void pause(long delay) {
        try {
            Thread.sleep(delay);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw unavailable(exception);
        }
    }

    private BusinessException unavailable(Throwable cause) {
        BusinessException exception = new BusinessException(EventErrorCode.PHOTO_UNAVAILABLE,
                "일시적으로 사진을 확인하지 못했습니다. 잠시 후 같은 사진으로 다시 신청해 주세요.");
        exception.initCause(cause);
        return exception;
    }
}
