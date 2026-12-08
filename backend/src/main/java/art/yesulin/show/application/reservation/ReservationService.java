package art.yesulin.show.application.reservation;

import static art.yesulin.show.domain.ShowErrorCode.SESSION_NOT_FOUND;
import static art.yesulin.show.domain.reservation.ReservationErrorCode.DUPLICATE;
import static art.yesulin.show.domain.reservation.ReservationErrorCode.INVALID_INPUT;
import static art.yesulin.show.domain.reservation.ReservationErrorCode.NOT_FOUND;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.show.domain.Show;
import art.yesulin.show.domain.ShowErrorCode;
import art.yesulin.show.domain.ShowRepository;
import art.yesulin.show.domain.ShowSession;
import art.yesulin.show.domain.ShowSessionRepository;
import art.yesulin.show.domain.reservation.Booker;
import art.yesulin.show.domain.reservation.Reservation;
import art.yesulin.show.domain.reservation.ReservationRepository;
import art.yesulin.show.domain.reservation.ReservationStatus;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class ReservationService {

    /** 예매 화면에 보여 주는 개인정보 수집·이용 안내 문구의 버전. 문구를 바꾸면 함께 올린다. */
    static final String PRIVACY_DOCUMENT_VERSION = "show-reservation-privacy-2026-09-28";

    private final ShowRepository showRepository;
    private final ShowSessionRepository sessionRepository;
    private final ReservationRepository reservationRepository;
    private final Clock clock;

    /**
     * 공연 행을 먼저 잠가 숨김 변경과 예매를 순서대로 처리한다.
     * 한 회차의 예매는 모두 회차 행 잠금을 거친다. 잠금 안에서 중복 번호와 확정 매수를 다시 읽어
     * 동시에 들어온 예매가 정원을 넘기거나 같은 번호로 두 번 확정되지 않게 한다.
     * MySQL 기본 격리 수준(REPEATABLE READ)은 잠금 전 첫 조회의 스냅샷을 계속 읽어 먼저 확정된 예매를
     * 보지 못하므로, 잠금 뒤 조회가 최신 확정 데이터를 읽도록 READ COMMITTED로 실행한다.
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ReservationReceiptResult reserve(UUID showId, long sessionId, ReserveCommand command) {
        Show show = showRepository.findByPublicIdForUpdate(showId)
                .filter(Show::isPublic)
                .orElseThrow(() -> new BusinessException(ShowErrorCode.NOT_FOUND, "공연을 찾을 수 없습니다."));
        show.ensureReservableHere();
        ShowSession session = sessionRepository.findByIdForUpdate(sessionId)
                .filter(found -> found.getShowId() == show.getId())
                .orElseThrow(() -> new BusinessException(SESSION_NOT_FOUND, "공연 회차를 찾을 수 없습니다."));
        return previousRequest(sessionId, command.requestId())
                .map(reservation -> recoverReceipt(show, session, reservation, command))
                .orElseGet(() -> createReservation(show, session, command));
    }

    private Optional<Reservation> previousRequest(long sessionId, UUID requestId) {
        if (requestId == null) {
            return Optional.empty();
        }
        return reservationRepository.findBySessionIdAndRequestKey(sessionId, requestId.toString());
    }

    private ReservationReceiptResult recoverReceipt(
            Show show, ShowSession session, Reservation reservation, ReserveCommand command
    ) {
        Booker booker = agreedBooker(command);
        reservation.requireSameConfirmedRequest(booker, command.ticketCount());
        return receipt(show, session, reservation);
    }

    private ReservationReceiptResult createReservation(Show show, ShowSession session, ReserveCommand command) {
        show.ensureOpen();
        Booker booker = agreedBooker(command);
        Reservation reservation = newReservation(session, booker, command);
        requireAvailableSeats(session, booker, reservation.getTicketCount());
        return receipt(show, session, reservationRepository.save(reservation));
    }

    private Booker agreedBooker(ReserveCommand command) {
        if (!command.privacyAgreed()) {
            throw new BusinessException(INVALID_INPUT, "개인정보 수집·이용에 동의해야 예매할 수 있습니다.");
        }
        return new Booker(command.bookerName(), command.bookerPhone());
    }

    private void requireAvailableSeats(ShowSession session, Booker booker, int requestedTickets) {
        if (reservationRepository.existsBySessionIdAndBookerPhoneAndStatus(
                session.getId(), booker.getPhone(), ReservationStatus.CONFIRMED)) {
            throw new BusinessException(DUPLICATE, "이 휴대폰 번호로 이미 예매한 회차입니다.");
        }
        long reservedTickets = reservationRepository.sumTicketCountBySessionIdAndStatus(
                session.getId(), ReservationStatus.CONFIRMED
        );
        session.ensureReservable(clock.instant(), reservedTickets, requestedTickets);
    }

    private ReservationReceiptResult receipt(Show show, ShowSession session, Reservation saved) {
        return new ReservationReceiptResult(
                saved.getCode(), show.getTitle(), session.getStartsAt(), saved.getTicketCount(),
                saved.getBooker().getName()
        );
    }

    @Transactional(readOnly = true)
    public ProducerReservationListResult findSessionReservations(long ownerId, UUID showId, long sessionId) {
        Show show = showRepository.findByPublicIdAndOwnerId(showId, ownerId)
                .orElseThrow(() -> new BusinessException(ShowErrorCode.NOT_FOUND, "공연을 찾을 수 없습니다."));
        ShowSession session = sessionRepository.findById(sessionId)
                .filter(found -> found.getShowId() == show.getId())
                .orElseThrow(() -> new BusinessException(SESSION_NOT_FOUND, "공연 회차를 찾을 수 없습니다."));
        return new ProducerReservationListResult(
                reservationRepository.findAllBySessionIdOrderByCreatedAtAscIdAsc(session.getId()).stream()
                        .map(ProducerReservationResult::from)
                        .toList()
        );
    }

    /** 관객의 전화 요청을 받은 기획사가 취소한다. 다른 기획사 공연의 예매는 찾을 수 없는 것으로 다룬다. */
    @Transactional
    public ProducerReservationResult cancel(long ownerId, long reservationId) {
        Reservation reservation = getOwnedReservationForUpdate(ownerId, reservationId);
        reservation.cancel(clock.instant());
        return ProducerReservationResult.from(reservationRepository.save(reservation));
    }

    /**
     * 관객의 전화 요청을 받은 기획사가 매수를 바꾼다. 예매와 같은 회차 행 잠금을 잡아 동시에 들어온 예매와 함께
     * 정원을 넘지 않게 하고, 잠금 뒤 확정 매수를 최신 값으로 읽도록 READ COMMITTED로 실행한다.
     * 예매 취소는 회차를 잠그지 않으므로, 예매는 회차를 잠근 뒤에 행 잠금과 함께 새로 읽는다. 그래야 잠금을
     * 기다리는 사이 취소되거나 매수가 바뀐 예매를 낡은 상태로 바꾸지 않는다.
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ProducerReservationResult changeTicketCount(long ownerId, long reservationId, int ticketCount) {
        long sessionId = reservationRepository.findSessionIdById(reservationId)
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
        ShowSession session = sessionRepository.findByIdForUpdate(sessionId)
                .filter(found -> isShowOwnedBy(found.getShowId(), ownerId))
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
        Reservation reservation = reservationRepository.findByIdForUpdate(reservationId)
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
        if (reservation.isConfirmed()) {
            long otherReservedTickets = reservationRepository.sumTicketCountBySessionIdAndStatusExcluding(
                    session.getId(), ReservationStatus.CONFIRMED, reservation.getId()
            );
            session.ensureTicketChangeFits(otherReservedTickets, ticketCount);
        }
        reservation.changeTicketCount(ticketCount);
        return ProducerReservationResult.from(reservationRepository.save(reservation));
    }

    @Transactional
    public ProducerReservationResult updateMemo(long ownerId, long reservationId, String memo) {
        Reservation reservation = getOwnedReservation(ownerId, reservationId);
        reservation.updateMemo(memo);
        return ProducerReservationResult.from(reservationRepository.save(reservation));
    }

    private Reservation getOwnedReservation(long ownerId, long reservationId) {
        return reservationRepository.findById(reservationId)
                .filter(found -> isSessionOwnedBy(found.getSessionId(), ownerId))
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
    }

    private Reservation getOwnedReservationForUpdate(long ownerId, long reservationId) {
        reservationRepository.findSessionIdById(reservationId)
                .filter(sessionId -> isSessionOwnedBy(sessionId, ownerId))
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
        return reservationRepository.findByIdForUpdate(reservationId)
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "예매를 찾을 수 없습니다."));
    }

    private boolean isSessionOwnedBy(long sessionId, long ownerId) {
        return sessionRepository.findById(sessionId)
                .filter(session -> isShowOwnedBy(session.getShowId(), ownerId))
                .isPresent();
    }

    private boolean isShowOwnedBy(long showId, long ownerId) {
        return showRepository.findById(showId)
                .filter(show -> show.getOwnerId() == ownerId)
                .isPresent();
    }

    /** 예매번호 충돌 확률은 매우 낮지만 unique 제약 위반으로 트랜잭션이 깨지지 않게 저장 전에 한 번 더 고른다. */
    private Reservation newReservation(ShowSession session, Booker booker, ReserveCommand command) {
        Reservation reservation = new Reservation(
                session.getId(), booker, command.ticketCount(), PRIVACY_DOCUMENT_VERSION, command.requestId()
        );
        while (reservationRepository.existsByCode(reservation.getCode())) {
            reservation = new Reservation(
                    session.getId(), booker, command.ticketCount(), PRIVACY_DOCUMENT_VERSION, command.requestId()
            );
        }
        return reservation;
    }
}
