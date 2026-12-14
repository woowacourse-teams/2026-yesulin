package art.yesulin.auth.infrastructure.persistence.emailverification;

import art.yesulin.auth.application.AuthErrorCode;
import art.yesulin.auth.domain.EmailVerification;
import art.yesulin.auth.domain.EmailVerificationRepository;
import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.global.exception.BusinessException;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class JpaEmailVerificationRepository implements EmailVerificationRepository {

    private static final String DELETE_PREVIOUS = """
            delete from EmailVerificationEntity verification
            where verification.expiresAt <= :now or verification.memberId = :memberId or verification.token = :token
            """;

    private final EntityManager entityManager;

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void save(EmailVerification verification, Instant now) {
        Member member = lockMember(verification);
        ensureCanIssue(member, verification, now);
        replaceVerification(verification, now);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Optional<String> reserveResend(EmailVerification candidate, Instant now) {
        Member member = lockMember(candidate);
        ensurePendingProducer(member, candidate);
        Optional<EmailVerification> previous = findByMemberId(candidate.memberId());
        ensureResendAllowed(member, previous, now);
        member.reserveVerificationResend(candidate.token(), now);
        return previous.map(EmailVerification::token);
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void confirmResend(EmailVerification candidate, Optional<String> previousToken, Instant now) {
        Member member = lockMember(candidate);
        ensurePendingProducer(member, candidate);
        ensureResendStillCurrent(member, candidate, previousToken, now);
        replaceVerification(candidate, now);
    }

    private Member lockMember(EmailVerification verification) {
        return entityManager.find(Member.class, verification.memberId(), LockModeType.PESSIMISTIC_WRITE);
    }

    private void replaceVerification(EmailVerification verification, Instant now) {
        deletePrevious(verification, now);
        entityManager.clear();
        entityManager.persist(EmailVerificationEntity.from(verification));
    }

    private void deletePrevious(EmailVerification verification, Instant now) {
        entityManager.createQuery(DELETE_PREVIOUS)
                .setParameter("now", now)
                .setParameter("memberId", verification.memberId())
                .setParameter("token", verification.token())
                .executeUpdate();
    }

    private void ensureCanIssue(Member member, EmailVerification verification, Instant now) {
        if (!verification.hasCode()) {
            return;
        }
        ensurePendingProducer(member, verification);
        ensureResendAllowed(member, findByMemberId(verification.memberId()), now);
    }

    private void ensurePendingProducer(Member member, EmailVerification candidate) {
        if (member == null || member.getType() != MemberType.PRODUCER || member.getStatus() != MemberStatus.PENDING
                || !Objects.equals(member.getEmail(), candidate.email())) {
            throw new BusinessException(AuthErrorCode.INVALID_EMAIL_VERIFICATION, "인증할 계정을 찾을 수 없습니다.");
        }
    }

    private void ensureResendAllowed(Member member, Optional<EmailVerification> previous, Instant now) {
        boolean codeAllowsResend = previous.map(verification -> verification.canResendAt(now)).orElse(true);
        if (!codeAllowsResend || !member.canReserveVerificationResendAt(now)) {
            throw new BusinessException(AuthErrorCode.EMAIL_VERIFICATION_RESEND_TOO_SOON,
                    "인증번호는 요청 후 60초가 지나면 다시 요청할 수 있습니다.");
        }
    }

    private void ensureResendStillCurrent(
            Member member, EmailVerification candidate, Optional<String> previousToken, Instant now
    ) {
        Optional<String> currentToken = findByMemberId(candidate.memberId()).map(EmailVerification::token);
        if (!member.ownsVerificationResend(candidate.token())
                || (currentToken.isPresent() && !currentToken.equals(previousToken))) {
            throw new BusinessException(AuthErrorCode.EMAIL_VERIFICATION_RESEND_TOO_SOON,
                    "이미 다른 인증번호가 요청되었습니다. 받은 메일을 확인해 주세요.");
        }
        if (candidate.isExpiredAt(now)) {
            throw new BusinessException(AuthErrorCode.EXPIRED_EMAIL_VERIFICATION, "인증번호를 다시 요청해 주세요.");
        }
    }

    @Override
    public Optional<EmailVerification> findByMemberId(long memberId) {
        return entityManager.createQuery("from EmailVerificationEntity where memberId = :memberId",
                        EmailVerificationEntity.class)
                .setParameter("memberId", memberId).getResultList().stream().findFirst()
                .map(EmailVerificationEntity::toDomain);
    }

    @Override
    public Optional<Long> findMemberIdByToken(String token) {
        return entityManager.createQuery(
                        "select memberId from EmailVerificationEntity where token = :token", Long.class)
                .setParameter("token", token).getResultList().stream().findFirst();
    }

    @Override
    @Transactional
    public void recordFailure(String token) {
        EmailVerificationEntity entity = entityManager.find(EmailVerificationEntity.class, token,
                LockModeType.PESSIMISTIC_WRITE);
        entity.recordFailure();
    }

    @Override
    public Optional<EmailVerification> findByToken(String token) {
        return findEntityByToken(token).map(EmailVerificationEntity::toDomain);
    }

    @Override
    @Transactional
    public Optional<EmailVerification> removeByToken(String token) {
        Optional<EmailVerificationEntity> entity = Optional.ofNullable(entityManager.find(
                EmailVerificationEntity.class,
                token,
                LockModeType.PESSIMISTIC_WRITE
        ));
        entity.ifPresent(entityManager::remove);
        return entity.map(EmailVerificationEntity::toDomain);
    }

    private Optional<EmailVerificationEntity> findEntityByToken(String token) {
        return Optional.ofNullable(entityManager.find(EmailVerificationEntity.class, token));
    }
}
