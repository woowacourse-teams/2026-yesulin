package art.yesulin.auth.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import art.yesulin.auth.domain.EmailVerification;
import art.yesulin.auth.domain.EmailVerificationRepository;
import art.yesulin.auth.domain.VerificationCode;
import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.infrastructure.mail.MailSender;
import art.yesulin.producer.application.ProducerResult;
import art.yesulin.producer.application.ProducerSignUpService;
import art.yesulin.producer.application.SignUpProducerCommand;
import art.yesulin.producer.domain.ProducerRepository;
import art.yesulin.support.ObjectStorageTestConfiguration;
import jakarta.mail.internet.InternetAddress;
import java.net.SocketTimeoutException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.eclipse.angus.mail.smtp.SMTPAddressFailedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.mail.MailSendException;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:producer-auth-recovery;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.flyway.enabled=false"
})
@Import(ObjectStorageTestConfiguration.class)
@AutoConfigureMockMvc
class ProducerAuthRecoveryTest {

    private static final String EMAIL = "recovery@yesulin.art";
    private static final String PASSWORD = "password1234";
    private static final Instant NOW = Instant.parse("2026-11-02T00:00:00Z");
    private static final String ADMIN_RESEND = "/api/v1/admin/members/{memberId}/email-verifications";
    private static final MemberPrincipal ADMIN = new MemberPrincipal(900L, MemberType.ADMIN, MemberStatus.ACTIVE);

    @Autowired
    private MockMvc mvc;
    @Autowired
    private ProducerSignUpService signUpService;
    @Autowired
    private AuthService authService;
    @Autowired
    private EmailVerificationService verificationService;
    @Autowired
    private MemberRepository memberRepository;
    @Autowired
    private ProducerRepository producerRepository;
    @Autowired
    private PlatformTransactionManager transactionManager;
    @MockitoBean
    private MailSender mailSender;
    @Autowired
    private EmailVerificationRepository verifications;
    @MockitoBean
    private Clock clock;
    @MockitoBean
    private VerificationCodeGenerator codeGenerator;

    @BeforeEach
    void cleanUp() {
        producerRepository.deleteAll();
        memberRepository.deleteAll();
        when(clock.instant()).thenReturn(NOW);
        when(codeGenerator.generate()).thenReturn(new VerificationCode("000123"));
    }

    @Test
    void smtpFailureKeepsSuccessfulSignupAndAllowsLoginAndResend() {
        doThrow(new MailSendException("smtp unavailable")).when(mailSender).send(any());
        ProducerResult result = signUpService.signUp(command());
        assertThat(result.verificationStatus()).isEqualTo(MemberStatus.PENDING);
        assertThat(authService.login(EMAIL, PASSWORD).status()).isEqualTo(MemberStatus.PENDING);
        assertResendFailureAndRecovery(result.memberId());
    }

    private void assertResendFailureAndRecovery(long memberId) {
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        assertThatThrownBy(() -> verificationService.resendVerification(memberId))
                .isInstanceOfSatisfying(BusinessException.class, failure ->
                        assertThat(failure.getErrorCode()).isEqualTo(AuthErrorCode.EMAIL_VERIFICATION_DELIVERY_FAILED));
        doNothing().when(mailSender).send(any());
        when(clock.instant()).thenReturn(NOW.plusSeconds(122));
        verificationService.resendVerification(memberId);
        assertThat(authService.findCurrent(memberId).status()).isEqualTo(MemberStatus.PENDING);
    }

    @Test
    void adminResendIssuesNewCodeToTheRegisteredAddressAndSharesCooldown() throws Exception {
        ProducerResult producer = signUpService.signUp(command());
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        when(codeGenerator.generate()).thenReturn(new VerificationCode("456789"));
        adminResend(producer.memberId()).andExpect(status().isNoContent());
        verify(mailSender).send(argThat(mail ->
                EMAIL.equals(mail.recipient()) && mail.textContent().contains("456789")));
        assertAdminResendCodeIsCurrent(producer.memberId());
    }

    private void assertAdminResendCodeIsCurrent(long memberId) {
        assertThatThrownBy(() -> verificationService.resendVerification(memberId))
                .isInstanceOfSatisfying(BusinessException.class, failure ->
                        assertThat(failure.getErrorCode()).isEqualTo(AuthErrorCode.EMAIL_VERIFICATION_RESEND_TOO_SOON));
        assertThatThrownBy(() -> verificationService.verifyCode(memberId, new VerificationCode("000123")))
                .isInstanceOf(BusinessException.class);
        assertThat(verificationService.verifyCode(memberId, new VerificationCode("456789")).status())
                .isEqualTo(MemberStatus.ACTIVE);
    }

    @Test
    void adminResendRejectsOtherRolesAndRequestsWithoutCsrf() throws Exception {
        ProducerResult producer = signUpService.signUp(command());
        mvc.perform(post(ADMIN_RESEND, producer.memberId()).with(csrf()))
                .andExpect(status().isUnauthorized());
        mvc.perform(post(ADMIN_RESEND, producer.memberId()).with(csrf())
                        .sessionAttr(MemberPrincipal.SESSION_ATTRIBUTE, authService.login(EMAIL, PASSWORD)))
                .andExpect(status().isForbidden());
        mvc.perform(post(ADMIN_RESEND, producer.memberId()).sessionAttr(MemberPrincipal.SESSION_ATTRIBUTE, ADMIN))
                .andExpect(status().isForbidden());
        verify(mailSender, times(1)).send(any());
    }

    @Test
    void adminResendRejectsActivatedAndMissingAccounts() throws Exception {
        ProducerResult producer = signUpService.signUp(command());
        verificationService.verifyCode(producer.memberId(), new VerificationCode("000123"));
        adminResend(producer.memberId()).andExpect(status().isBadRequest());
        adminResend(Long.MAX_VALUE).andExpect(status().isBadRequest());
        verify(mailSender, times(1)).send(any());
    }

    @Test
    void adminResendReturnsSafeFailureAndKeepsTheExistingCooldown() throws Exception {
        ProducerResult producer = signUpService.signUp(command());
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        doThrow(new MailSendException(EMAIL + " 000123")).when(mailSender).send(any());
        adminResend(producer.memberId()).andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.code").value("AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED"))
                .andExpect(jsonPath("$.message").value("인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요."));
        adminResend(producer.memberId()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON"));
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    @DisplayName("본인과 관리자 재전송 모두 메일 거절 시 기존 인증 기록을 보존한다")
    void preservesThePreviousCodeWhenTheMailServerRejectsResend(boolean admin) {
        long memberId = signUpService.signUp(command()).memberId();
        assertThatThrownBy(() -> verificationService.verifyCode(memberId, new VerificationCode("999999")))
                .isInstanceOf(BusinessException.class);
        EmailVerification previous = verifications.findByMemberId(memberId).orElseThrow();
        prepareResend(rejectedMail());

        assertThat(resultOf(resendRequest(memberId, admin))).isEqualTo("AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED");
        assertThat(verifications.findByMemberId(memberId)).contains(previous);
        assertThat(verificationService.verifyCode(memberId, new VerificationCode("000123")).status())
                .isEqualTo(MemberStatus.ACTIVE);
    }

    private Runnable resendRequest(long memberId, boolean admin) {
        if (admin) {
            return () -> verificationService.resendVerificationByAdmin(ADMIN.memberId(), memberId);
        }
        return () -> verificationService.resendVerification(memberId);
    }

    private MailSendException rejectedMail() {
        return new MailSendException("rejected",
                new SMTPAddressFailedException(new InternetAddress(), "RCPT TO", 550, "550 rejected"));
    }

    @Test
    @DisplayName("타임아웃은 발송 미확인으로 응답하고 기존 인증번호와 재전송 간격을 유지한다")
    void keepsThePreviousCodeWhenDeliveryAcceptanceIsUnknown() throws Exception {
        long memberId = signUpService.signUp(command()).memberId();
        final EmailVerification previous = verifications.findByMemberId(memberId).orElseThrow();
        prepareResend(new MailSendException("unconfirmed", new SocketTimeoutException("mail timeout")));

        adminResend(memberId).andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.code").value("AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED"))
                .andExpect(jsonPath("$.message").value("인증 메일 발송 여부를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요."));
        when(clock.instant()).thenReturn(NOW.plusSeconds(120));
        assertThat(resultOf(resendRequest(memberId, false))).isEqualTo("AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON");
        assertThat(verifications.findByMemberId(memberId)).contains(previous);
        verify(mailSender, times(2)).send(any());
    }

    @Test
    @DisplayName("메일이 지연되는 동안에도 기존 번호를 쓸 수 있고 다른 재전송은 차단한다")
    void reservesResendWhileExistingCodeCanStillBeVerified() throws Exception {
        long memberId = startDelayedResend();
        CountDownLatch sending = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        delayMail(sending, release);
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<String> resend = executor.submit(() -> resultOf(resendRequest(memberId, false)));
            verifyDuringResend(executor, memberId, sending, release);
            assertThat(resend.get(10, TimeUnit.SECONDS)).isEqualTo("AUTH_INVALID_EMAIL_VERIFICATION");
        }
        assertThat(verifications.findByMemberId(memberId)).isEmpty();
        verify(mailSender, times(2)).send(any());
    }

    private void verifyDuringResend(
            ExecutorService executor, long memberId, CountDownLatch sending, CountDownLatch release
    ) throws Exception {
        try {
            assertThat(sending.await(5, TimeUnit.SECONDS)).isTrue();
            Future<String> blocked = executor.submit(() -> resultOf(resendRequest(memberId, true)));
            assertThat(blocked.get(5, TimeUnit.SECONDS)).isEqualTo("AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON");
            Future<MemberPrincipal> verified = executor.submit(
                    () -> verificationService.verifyCode(memberId, new VerificationCode("000123")));
            assertThat(verified.get(5, TimeUnit.SECONDS).status()).isEqualTo(MemberStatus.ACTIVE);
        } finally {
            release.countDown();
        }
    }

    @Test
    @DisplayName("이전 재전송의 늦은 성공 응답은 더 최근에 발급한 번호를 덮어쓰지 않는다")
    void lateMailAcceptanceCannotOverwriteNewerResend() throws Exception {
        long memberId = startDelayedResend();
        CountDownLatch sending = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        delayMail(sending, release);
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<String> old = executor.submit(() -> resultOf(resendRequest(memberId, false)));
            issueNewerResend(executor, memberId, sending, release);
            assertThat(old.get(10, TimeUnit.SECONDS)).isEqualTo("AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON");
        }
        assertThat(verificationService.verifyCode(memberId, new VerificationCode("789012")).status())
                .isEqualTo(MemberStatus.ACTIVE);
    }

    private void issueNewerResend(
            ExecutorService executor, long memberId, CountDownLatch sending, CountDownLatch release
    ) throws Exception {
        try {
            assertThat(sending.await(5, TimeUnit.SECONDS)).isTrue();
            when(clock.instant()).thenReturn(NOW.plusSeconds(121));
            when(codeGenerator.generate()).thenReturn(new VerificationCode("789012"));
            Future<String> newer = executor.submit(() -> resultOf(resendRequest(memberId, true)));
            assertThat(newer.get(5, TimeUnit.SECONDS)).isEqualTo("SUCCESS");
        } finally {
            release.countDown();
        }
    }

    @Test
    @DisplayName("동시에 저장된 비밀번호 변경이 재전송 예약을 덮어쓰지 않는다")
    void passwordUpdateDoesNotOverwriteTheResendReservation() throws Exception {
        long memberId = startDelayedResend();
        CountDownLatch memberRead = new CountDownLatch(1);
        CountDownLatch writePassword = new CountDownLatch(1);
        CountDownLatch sending = new CountDownLatch(1);
        CountDownLatch releaseMail = new CountDownLatch(1);
        delayMail(sending, releaseMail);
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<?> password = changePasswordAfterReservation(executor, memberId, memberRead, writePassword);
            Future<String> resend = overlapPasswordUpdate(
                    executor, memberId, memberRead, sending, password, writePassword, releaseMail);
            assertThat(resend.get(10, TimeUnit.SECONDS)).isEqualTo("SUCCESS");
        }
        assertThat(memberRepository.findById(memberId).orElseThrow().getPassword())
                .isEqualTo("synthetic-password-hash");
        assertThat(verificationService.verifyCode(memberId, new VerificationCode("456789")).status())
                .isEqualTo(MemberStatus.ACTIVE);
    }

    private Future<?> changePasswordAfterReservation(
            ExecutorService executor, long memberId, CountDownLatch memberRead, CountDownLatch writePassword
    ) {
        return executor.submit(() -> new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            Member member = memberRepository.findById(memberId).orElseThrow();
            memberRead.countDown();
            await(writePassword);
            member.changePassword("synthetic-password-hash");
        }));
    }

    private Future<String> overlapPasswordUpdate(
            ExecutorService executor, long memberId, CountDownLatch memberRead, CountDownLatch sending,
            Future<?> password, CountDownLatch writePassword, CountDownLatch releaseMail
    ) throws Exception {
        try {
            await(memberRead);
            final Future<String> resend = executor.submit(() -> resultOf(resendRequest(memberId, false)));
            await(sending);
            writePassword.countDown();
            password.get(5, TimeUnit.SECONDS);
            return resend;
        } finally {
            writePassword.countDown();
            releaseMail.countDown();
        }
    }

    private void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(5, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("동시성 검증을 중단했습니다.", exception);
        }
    }

    private long startDelayedResend() {
        long memberId = signUpService.signUp(command()).memberId();
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        when(codeGenerator.generate()).thenReturn(new VerificationCode("456789"));
        return memberId;
    }

    private void delayMail(CountDownLatch sending, CountDownLatch release) {
        doAnswer(invocation -> {
            sending.countDown();
            assertThat(release.await(15, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(mailSender).send(argThat(mail -> mail.textContent().contains("456789")));
    }

    private void prepareResend(MailSendException failure) {
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        when(codeGenerator.generate()).thenReturn(new VerificationCode("456789"));
        doThrow(failure).when(mailSender).send(any());
    }

    private ResultActions adminResend(long memberId) throws Exception {
        return mvc.perform(post(ADMIN_RESEND, memberId).with(csrf())
                .sessionAttr(MemberPrincipal.SESSION_ATTRIBUTE, ADMIN));
    }

    @Test
    void readsActivationPerformedOutsideExistingSession() {
        ProducerResult result = signUpService.signUp(command());
        MemberPrincipal oldSession = authService.login(EMAIL, PASSWORD);
        Member member = memberRepository.findById(result.memberId()).orElseThrow();
        member.activate();
        memberRepository.save(member);

        assertThat(oldSession.status()).isEqualTo(MemberStatus.PENDING);
        assertThat(authService.findCurrent(oldSession.memberId()).status()).isEqualTo(MemberStatus.ACTIVE);
    }

    @Test
    void rejectsSessionWhoseMemberWasDeleted() {
        ProducerResult result = signUpService.signUp(command());
        producerRepository.deleteAll();
        memberRepository.deleteById(result.memberId());

        assertThatThrownBy(() -> authService.findCurrent(result.memberId()))
                .isInstanceOfSatisfying(BusinessException.class, exception ->
                        assertThat(exception.getErrorCode()).isEqualTo(AuthErrorCode.UNAUTHENTICATED));
    }

    private SignUpProducerCommand command() {
        return new SignUpProducerCommand("복구 극단", "01012345678", EMAIL, PASSWORD);
    }

    @Test
    void persistsWrongCodeAttemptsAcrossTransactions() {
        // given
        ProducerResult result = signUpService.signUp(command());
        // when
        for (int attempt = 0; attempt < 5; attempt++) {
            assertThatThrownBy(() -> verificationService.verifyCode(result.memberId(), new VerificationCode("999999")))
                    .isInstanceOf(BusinessException.class);
        }
        // then
        assertThat(verifications.findByMemberId(result.memberId()).orElseThrow().failedAttempts()).isEqualTo(5);
        assertThatThrownBy(() -> verificationService.verifyCode(result.memberId(), new VerificationCode("000123")))
                .isInstanceOfSatisfying(BusinessException.class, exception -> assertThat(exception.getErrorCode())
                        .isEqualTo(AuthErrorCode.EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED));
    }

    @Test
    void enforcesResendDelayAndInvalidatesPreviousCode() {
        // given
        ProducerResult result = signUpService.signUp(command());
        assertThatThrownBy(() -> verificationService.resendVerification(result.memberId()))
                .isInstanceOfSatisfying(BusinessException.class, exception -> assertThat(exception.getErrorCode())
                        .isEqualTo(AuthErrorCode.EMAIL_VERIFICATION_RESEND_TOO_SOON));
        // when
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        when(codeGenerator.generate()).thenReturn(new VerificationCode("456789"));
        verificationService.resendVerification(result.memberId());
        // then
        assertThatThrownBy(() -> verificationService.verifyCode(result.memberId(), new VerificationCode("000123")))
                .isInstanceOf(BusinessException.class);
        MemberPrincipal principal = verificationService.verifyCode(result.memberId(), new VerificationCode("456789"));
        assertThat(principal.status()).isEqualTo(MemberStatus.ACTIVE);
        assertThat(verifications.findByMemberId(result.memberId())).isEmpty();
    }

    @Test
    void consumesConcurrentLegacyRequestsOnceWithoutUnexpectedFailure() throws Exception {
        // given
        ProducerResult result = signUpService.signUp(command());
        verifications.save(new EmailVerification("legacy-token", result.memberId(), EMAIL, NOW.plusSeconds(300)), NOW);
        // when
        List<String> outcomes = race(() -> verificationService.verify("legacy-token"),
                () -> verificationService.verify("legacy-token"));
        // then
        assertThat(outcomes).containsExactlyInAnyOrder("SUCCESS", "AUTH_INVALID_EMAIL_VERIFICATION");
    }

    @Test
    void serializesLegacyVerificationAndResendWithoutUnexpectedFailure() throws Exception {
        // given
        ProducerResult result = signUpService.signUp(command());
        verifications.save(new EmailVerification("legacy-token", result.memberId(), EMAIL, NOW.plusSeconds(300)), NOW);
        // when
        List<String> outcomes = race(() -> verificationService.verify("legacy-token"),
                () -> verificationService.resendVerification(result.memberId()));
        // then
        assertThat(outcomes).containsExactlyInAnyOrder("SUCCESS", "AUTH_INVALID_EMAIL_VERIFICATION");
    }

    @Test
    void serializesCodeVerificationAndResendWithoutUnexpectedFailure() throws Exception {
        // given
        ProducerResult result = signUpService.signUp(command());
        when(clock.instant()).thenReturn(NOW.plusSeconds(61));
        when(codeGenerator.generate()).thenReturn(new VerificationCode("456789"));
        // when
        List<String> outcomes = race(
                () -> verificationService.verifyCode(result.memberId(), new VerificationCode("000123")),
                () -> verificationService.resendVerification(result.memberId()));
        // then
        assertThat(outcomes).containsExactlyInAnyOrder("SUCCESS", "AUTH_INVALID_EMAIL_VERIFICATION");
    }

    private List<String> race(Runnable first, Runnable second) throws Exception {
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            CountDownLatch ready = new CountDownLatch(2);
            CountDownLatch start = new CountDownLatch(1);
            Future<String> firstResult = executor.submit(afterStart(first, ready, start));
            Future<String> secondResult = executor.submit(afterStart(second, ready, start));
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            return List.of(firstResult.get(10, TimeUnit.SECONDS), secondResult.get(10, TimeUnit.SECONDS));
        }
    }

    private Callable<String> afterStart(Runnable action, CountDownLatch ready, CountDownLatch start) {
        return () -> {
            ready.countDown();
            start.await();
            return resultOf(action);
        };
    }

    private String resultOf(Runnable action) {
        try {
            action.run();
            return "SUCCESS";
        } catch (BusinessException exception) {
            return exception.getErrorCode().code();
        }
    }
}
