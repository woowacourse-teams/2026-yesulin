package art.yesulin.event.application.registration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.file.application.storage.TemporaryStorageException;
import art.yesulin.global.exception.BusinessException;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class PhotoVerificationBudgetTest {

    private final AtomicLong now = new AtomicLong();
    private final PhotoVerificationBudget budget = new PhotoVerificationBudget(now::get);

    @Test
    @DisplayName("개별 조회는 2초로 제한하고 앞선 조회와 재시도에 쓴 시간을 차감한다")
    void sharesDeadline() {
        assertEquals(Duration.ofSeconds(2), budget.read(timeout -> timeout));
        now.set(Duration.ofMillis(3850).toNanos());
        assertEquals(Duration.ofMillis(1150), budget.read(timeout -> timeout));
    }

    @Test
    @DisplayName("첫 단계가 재시도 기회를 쓰면 다음 단계의 일시 오류는 즉시 종료한다")
    void sharesRetryAcrossSteps() {
        AtomicInteger attempts = new AtomicInteger();
        budget.read(timeout -> {
            if (attempts.incrementAndGet() == 1) {
                throw new TemporaryStorageException(new IllegalStateException());
            }
            return timeout;
        });
        assertThrows(BusinessException.class, () -> budget.read(timeout -> failRead(attempts)));
        assertEquals(3, attempts.get());
    }

    @Test
    @DisplayName("기한이 지난 뒤 도착한 성공은 승인하지 않고 추가 조회도 보내지 않는다")
    void rejectsLateResult() {
        BusinessException error = assertThrows(BusinessException.class, () -> budget.read(timeout -> {
            now.set(Duration.ofSeconds(5).toNanos());
            return true;
        }));
        assertEquals(EventErrorCode.PHOTO_UNAVAILABLE, error.getErrorCode());
        AtomicInteger attempts = new AtomicInteger();
        assertThrows(BusinessException.class, () -> budget.read(timeout -> attempts.incrementAndGet()));
        assertEquals(0, attempts.get());
    }

    private boolean failRead(AtomicInteger attempts) {
        attempts.incrementAndGet();
        throw new TemporaryStorageException(new IllegalStateException());
    }
}
