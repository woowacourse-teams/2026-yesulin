package art.yesulin.show.application.reservation;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.show.domain.reservation.ReservationErrorCode;
import java.util.UUID;

public record ReserveCommand(String bookerName, String bookerPhone, int ticketCount, boolean privacyAgreed,
                             UUID requestId) {

    public ReserveCommand {
        if (requestId != null && (requestId.version() != 4 || requestId.variant() != 2)) {
            throw new BusinessException(ReservationErrorCode.INVALID_INPUT, "예매 요청 번호 형식이 올바르지 않습니다.");
        }
    }

    public ReserveCommand(String bookerName, String bookerPhone, int ticketCount, boolean privacyAgreed) {
        this(bookerName, bookerPhone, ticketCount, privacyAgreed, null);
    }
}
