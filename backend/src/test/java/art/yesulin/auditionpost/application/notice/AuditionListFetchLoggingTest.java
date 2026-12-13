package art.yesulin.auditionpost.application.notice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.RETURNS_SELF;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.when;

import art.yesulin.auditionpost.domain.notice.Notice;
import art.yesulin.auditionpost.domain.notice.NoticeRepository;
import art.yesulin.auditionpost.domain.notice.NoticeStatus;
import art.yesulin.auditionpost.infrastructure.crawler.OtrAuditionSource;
import art.yesulin.global.logging.ApplicationServiceLoggingAspect;
import art.yesulin.global.logging.ServiceLoggingTimeSource;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import org.jsoup.Connection;
import org.jsoup.HttpStatusException;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.aop.aspectj.annotation.AspectJProxyFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

class AuditionListFetchLoggingTest {

    private static final String OTR_LIST = "https://otr.co.kr/audition/";
    private static final String EVENT = "AUDITION_LIST_FETCH";
    private static final String LIST_HTML = """
            <table><tr id="mb_audition_tr_22310">
            <td>22310</td><td><span class="category1-text">뮤지컬</span>
            <a href="https://otr.co.kr/audition/?vid=22310" title="배우 모집">배우 모집</a></td>
            <td></td><td>협의</td><td>2026-12-31</td>
            </tr></table>
            """;

    private final NoticeRepository repository = mock(NoticeRepository.class);
    private final AuditionNoticeNotifier notifier = mock(AuditionNoticeNotifier.class);
    private final PlatformTransactionManager transactionManager = mock(PlatformTransactionManager.class);
    private final AuditionImporter importer = mock(AuditionImporter.class);
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final List<Logger> loggers = List.of(logger(OtrAuditionSource.class),
            logger(ApplicationServiceLoggingAspect.class));

    @BeforeEach
    void setUp() {
        appender.start();
        loggers.forEach(logger -> logger.addAppender(appender));
        when(transactionManager.getTransaction(any())).thenAnswer(invocation -> new SimpleTransactionStatus());
    }

    @AfterEach
    void tearDown() {
        loggers.forEach(logger -> logger.detachAppender(appender));
        appender.stop();
    }

    @Test
    @DisplayName("첫 목록 조회는 실제 HTTP 타임아웃, 다음 조회는 성공으로 기록하고 기존 알림을 유지한다")
    void logsTimeoutAndRecoveryWithoutChangingNotifications() throws IOException {
        Notice notice = preparePendingNotice();
        runLoopbackScenario();
        assertThat(notice.getStatus()).isEqualTo(NoticeStatus.SENT);
        assertUnchangedNotifications();
        assertThat(events("SLOW_SERVICE")).anySatisfy(row -> assertThat(row).containsEntry("outcome", "SUCCESS"));
        assertFetchEvents();
    }

    @Test
    @DisplayName("HTTP 응답 오류는 상태 코드만 기록하고 빈 정상 목록과 구분한다")
    void distinguishesHttpFailureFromEmptySuccess() throws IOException {
        Connection unavailable = mock(Connection.class, RETURNS_SELF);
        Connection empty = mock(Connection.class, RETURNS_SELF);
        when(unavailable.get()).thenThrow(new HttpStatusException("응답 오류", 503, OTR_LIST));
        when(empty.get()).thenReturn(Jsoup.parse(LIST_HTML.replace("<tr id=", "<tr class=\"mb-notice\" id=")));
        runWithConnections(unavailable, empty);
        assertHttpFailureAndEmptySuccess();
    }

    private Notice preparePendingNotice() {
        Notice notice = Notice.pending("OTR", "22310");
        when(repository.findAllBySourceAndStatusOrderByIdAsc(any(), any(), any()))
                .thenReturn(List.of()).thenReturn(List.of(notice));
        when(repository.findAllBySourceAndExternalIdIn("OTR", List.of("22310"))).thenReturn(List.of(notice));
        return notice;
    }

    private void runLoopbackScenario() throws IOException {
        CountDownLatch release = new CountDownLatch(1);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                startLoopback(server, executor, release);
                runWithRedirectedConnections(server.getAddress().getPort());
            } finally {
                release.countDown();
                server.stop(0);
            }
        }
    }

    private void startLoopback(HttpServer server, Executor executor, CountDownLatch release) {
        server.setExecutor(executor);
        server.createContext("/timeout", exchange -> holdResponse(exchange, release));
        server.createContext("/audition/", this::serveList);
        server.start();
    }

    private void runWithRedirectedConnections(int port) {
        String base = "http://127.0.0.1:" + port;
        runWithConnections(Jsoup.connect(base + "/timeout"), Jsoup.connect(base + "/audition/"));
    }

    private void runWithConnections(Connection first, Connection second) {
        var connections = List.of(first, second).iterator();
        try (var jsoup = mockStatic(Jsoup.class, invocation -> {
            if (invocation.getMethod().getName().equals("connect")) {
                assertThat(invocation.getArguments()).containsExactly(OTR_LIST);
                return connections.next();
            }
            return invocation.callRealMethod();
        })) {
            AuditionNoticeService service = service(new OtrAuditionSource());
            service.importAndNotifyAuditions();
            service.importAndNotifyAuditions();
        }
    }

    private void holdResponse(HttpExchange exchange, CountDownLatch release) {
        try (exchange) {
            release.await();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
        }
    }

    private void serveList(HttpExchange exchange) throws IOException {
        try (exchange) {
            byte[] body = LIST_HTML.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "text/html; charset=utf-8");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
        }
    }

    private AuditionNoticeService service(AuditionSource source) {
        var target = new AuditionNoticeService(source, notifier, repository, transactionManager,
                importer, new OtrNoticeLink("https://yesulin.art"));
        var factory = new AspectJProxyFactory(target);
        factory.addAspect(new ApplicationServiceLoggingAspect(new ServiceLoggingTimeSource()));
        return factory.getProxy();
    }

    private void assertUnchangedNotifications() {
        var order = inOrder(notifier);
        order.verify(notifier).sendError("[OTR] 공고 목록 조회 실패: OTR 공고 페이지를 읽지 못했습니다.");
        order.verify(notifier).sendAlerts(argThat(alerts -> alerts.size() == 1));
        order.verifyNoMoreInteractions();
    }

    private void assertFetchEvents() {
        assertThat(events(EVENT)).as("수집기 전체 로그 %s", appender.list.stream().map(this::fields).toList())
                .satisfiesExactly(row -> {
                    assertThat(row).containsEntry("source", "OTR").containsEntry("result", "FAILURE")
                            .doesNotContainKeys("httpStatus", "fetchedCount");
                    assertThat(row.get("errorType")).isIn("SocketTimeoutException", "HttpTimeoutException");
                    assertThat((Long) row.get("elapsedMs")).isPositive();
                }, row -> assertThat(row).containsEntry("source", "OTR").containsEntry("result", "SUCCESS")
                        .containsEntry("fetchedCount", 1).doesNotContainKeys("errorType", "httpStatus"));
    }

    private void assertHttpFailureAndEmptySuccess() {
        assertThat(events(EVENT)).satisfiesExactly(row -> assertThat(row)
                .containsEntry("result", "FAILURE").containsEntry("errorType", "HttpStatusException")
                .containsEntry("httpStatus", 503).doesNotContainKey("fetchedCount"),
                row -> assertThat(row).containsEntry("result", "SUCCESS").containsEntry("fetchedCount", 0));
    }

    private List<Map<String, Object>> events(String event) {
        return appender.list.stream().map(this::fields).filter(row -> event.equals(row.get("event"))).toList();
    }

    private Map<String, Object> fields(ILoggingEvent event) {
        Map<String, Object> fields = new LinkedHashMap<>();
        if (event.getKeyValuePairs() != null) {
            event.getKeyValuePairs().forEach(pair -> fields.put(pair.key, pair.value));
        }
        return fields;
    }

    private Logger logger(Class<?> type) {
        return (Logger) LoggerFactory.getLogger(type);
    }
}
