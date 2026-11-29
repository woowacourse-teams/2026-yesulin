package art.yesulin.pdfextraction.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.infrastructure.persistence.QueryDslConfiguration;
import art.yesulin.pdfextraction.domain.DocumentConversionOutbox;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import art.yesulin.pdfextraction.infrastructure.DocumentConversionQueueConfiguration;
import art.yesulin.pdfextraction.presentation.event.DocumentConversionRequestedListener;
import art.yesulin.pdfextraction.presentation.event.DocumentConversionRequestedListener.OutboxReady;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.localstack.LocalStackContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.sqs.SqsClient;
import software.amazon.awssdk.services.sqs.model.Message;
import tools.jackson.databind.json.JsonMapper;

@DataJpaTest(showSql = false)
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({QueryDslConfiguration.class, DocumentConversionRequestedListener.class,
        DocumentConversionOutboxContainerTest.ClockConfig.class})
@EnabledIf("dockerAvailable")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DocumentConversionOutboxContainerTest {

    private static final Instant NOW = Instant.parse("2026-11-28T00:00:00Z");
    private static final GenericContainer<?> MYSQL = new GenericContainer<>("mysql:8.4")
            .withEnv("MYSQL_DATABASE", "conversion").withEnv("MYSQL_ROOT_PASSWORD", "test")
            .withExposedPorts(3306).waitingFor(Wait.forLogMessage(".*ready for connections.*port: 3306.*\\n", 1));
    private static final LocalStackContainer AWS = new LocalStackContainer(
            DockerImageName.parse("localstack/localstack:3.8.1"))
            .withEnv("SQS_ENDPOINT_STRATEGY", "dynamic")
            .withServices(LocalStackContainer.Service.SQS, LocalStackContainer.Service.S3);

    @Autowired
    private DocumentConversionOutbox outbox;

    @Autowired
    private MemberRepository members;

    @Autowired
    private PdfExtractionJobRepository jobs;

    @Autowired
    private ApplicationEventPublisher events;

    @Autowired
    private WakeupProbe wakeups;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private JdbcTemplate jdbc;

    private SqsClient sqs;
    private String queueUrl;
    private DocumentConversionQueue sender;
    private long ownerId;

    static boolean dockerAvailable() {
        return DockerClientFactory.instance().isDockerAvailable();
    }

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry registry) {
        MYSQL.start();
        AWS.start();
        registry.add("spring.datasource.url", () -> "jdbc:mysql://" + MYSQL.getHost() + ":"
                + MYSQL.getMappedPort(3306) + "/conversion?allowPublicKeyRetrieval=true&useSSL=false");
        registry.add("spring.datasource.driver-class-name", () -> "com.mysql.cj.jdbc.Driver");
        registry.add("spring.datasource.username", () -> "root");
        registry.add("spring.datasource.password", () -> "test");
    }

    @AfterAll
    static void stopContainers() {
        AWS.stop();
        MYSQL.stop();
    }

    @BeforeEach
    void setUp() {
        jdbc.update("DELETE FROM document_conversion_outbox");
        jobs.deleteAllInBatch();
        ownerId = members.save(new Member(UUID.randomUUID() + "@example.test", "password",
                MemberType.PRODUCER, MemberStatus.ACTIVE)).getId();
        sqs = SqsClient.builder().endpointOverride(AWS.getEndpoint()).region(Region.of(AWS.getRegion()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(AWS.getAccessKey(), AWS.getSecretKey()))).build();
        queueUrl = sqs.createQueue(r -> r.queueName("test-" + UUID.randomUUID())).queueUrl();
        sender = new DocumentConversionQueueConfiguration().documentConversionQueue(sqs, new JsonMapper(), queueUrl);
    }

    @AfterEach
    void closeClient() {
        sqs.close();
    }

    @Test
    void jobReceiptAndConversionRequestCommitTogetherWithoutSendingToSqs() {
        String document = job("hwp");
        tx.executeWithoutResult(status -> {
            confirmAndNotify(document);
            status.setRollbackOnly();
        });
        assertThat(jobs.findById(document).orElseThrow().getUploadedAt()).isNull();
        assertThat(outbox.due(NOW)).isEmpty();

        String nativePdf = job("pdf");
        tx.executeWithoutResult(status -> {
            confirmAndNotify(document);
            confirmAndNotify(nativePdf);
            events.publishEvent(new PdfExtractionUploadedEvent(document));
        });
        assertThat(outbox.due(NOW)).containsExactly(document);
        assertThat(sqs.receiveMessage(r -> r.queueUrl(queueUrl)).messages()).isEmpty();
        relay(sender, NOW).publishDue();
        assertBody(receive(), document);
    }

    @Test
    void interruptedJobRetriesOnceAndPublishedCommandIdentifiesTheNewAttempt() throws Exception {
        String id = job("docx");
        tx.executeWithoutResult(status -> confirmAndNotify(id));
        relay(sender, NOW).publishDue();
        Message original = receive();
        sqs.deleteMessage(r -> r.queueUrl(queueUrl).receiptHandle(original.receiptHandle()));
        assertThat(jobs.dueConversions(NOW.plusSeconds(899))).isEmpty();
        var waiting = jobs.dueConversions(NOW.plusSeconds(900)).getFirst();
        DocumentPreviewTransfers transfers = org.mockito.Mockito.mock(DocumentPreviewTransfers.class);
        DocumentConversionRecovery recovery = new DocumentConversionRecovery(jobs, outbox, transfers,
                Clock.fixed(NOW.plusSeconds(901), ZoneOffset.UTC));
        tx.executeWithoutResult(status -> recovery.check(id, waiting.getDueAt()));
        assertThat(jobs.findById(id).orElseThrow().previewStatus().name()).isEqualTo("DELAYED");
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> recovery.retry(ownerId + 1, id, 0)))
                .isInstanceOf(art.yesulin.global.exception.BusinessException.class);
        var bothReady = new CyclicBarrier(2);
        Callable<Integer> click = () -> {
            bothReady.await(10, TimeUnit.SECONDS);
            return tx.execute(status -> recovery.retry(ownerId, id, 0).generation());
        };
        try (var performers = Executors.newFixedThreadPool(2)) {
            var first = performers.submit(click);
            var second = performers.submit(click);
            assertThat(first.get(10, TimeUnit.SECONDS)).isEqualTo(1);
            assertThat(second.get(10, TimeUnit.SECONDS)).isEqualTo(1);
        }
        relay(sender, NOW.plusSeconds(902)).publishDue();
        assertThat(new JsonMapper().readTree(receive().body()).get("generation").asInt()).isEqualTo(1);
        assertThat(sqs.receiveMessage(r -> r.queueUrl(queueUrl)).messages()).isEmpty();
    }

    @Test
    void wakesRelayOnlyAfterDocumentUploadCommits() {
        int before = wakeups.count.get();
        String document = job("docx");
        tx.executeWithoutResult(status -> {
            confirmAndNotify(document);
            status.setRollbackOnly();
        });
        String pdf = job("pdf");
        tx.executeWithoutResult(status -> confirmAndNotify(pdf));
        assertThat(wakeups.count.get()).isEqualTo(before);
        tx.executeWithoutResult(status -> {
            confirmAndNotify(document);
            assertThat(wakeups.count.get()).isEqualTo(before);
        });
        assertThat(wakeups.count.get()).isEqualTo(before + 1);
    }

    @Test
    void sendAcceptedButAckLostUsesSameJobAndLeaseExpiryAfterRestart() {
        String id = job("docx");
        tx.executeWithoutResult(status -> confirmAndNotify(id));
        DocumentConversionQueue lostResponse = (jobId, generation) -> {
            sender.send(jobId, generation);
            throw new IllegalStateException("injected after SendMessage");
        };
        relay(lostResponse, NOW).publishDue();
        assertThat(outbox.due(NOW.plusSeconds(29))).isEmpty();
        Message first = receive();
        assertBody(first, id);
        sqs.changeMessageVisibility(r -> r.queueUrl(queueUrl).receiptHandle(first.receiptHandle())
                .visibilityTimeout(0));
        Message redelivered = receive();
        assertThat(redelivered.messageId()).isEqualTo(first.messageId());
        sqs.deleteMessage(r -> r.queueUrl(queueUrl).receiptHandle(redelivered.receiptHandle()));

        relay(sender, NOW.plusSeconds(30)).publishDue();
        Message repeatedSend = receive();
        assertBody(repeatedSend, id);
        assertThat(repeatedSend.messageId()).isNotEqualTo(first.messageId());
        assertThat(outbox.due(NOW.plusSeconds(90))).isEmpty();
        tx.executeWithoutResult(status -> events.publishEvent(new PdfExtractionUploadedEvent(id)));
        assertThat(outbox.due(NOW.plusSeconds(90))).isEmpty();
    }

    @Test
    void legacyPendingAndReadyWithoutExtractionAreRecoveredButTerminalAndDeletedJobsAreSkipped() {
        String pending = job("pptx");
        String ready = job("hwpx");
        update(pending, job -> job.confirmUpload(NOW));
        update(ready, job -> job.acceptPreview("f".repeat(64), NOW));
        update(job("hwp"), job -> job.receiveResult("FAILED", NOW));
        update(job("docx"), job -> {
            job.confirmUpload(NOW);
            job.markDeleted(NOW);
        });
        update(job("pdf"), job -> job.confirmUpload(NOW));
        job("hwp");

        DocumentConversionRelay relay = relay(sender, NOW);
        relay.backfill();
        relay.backfill();
        assertThat(outbox.due(NOW)).containsExactlyInAnyOrder(pending, ready);
        assertThat(outbox.claim(pending, "first", NOW, NOW.plusSeconds(30))).isOne();
        assertThat(outbox.claim(pending, "overlap", NOW, NOW.plusSeconds(30))).isZero();
        assertThat(outbox.claim(pending, "second", NOW.plusSeconds(30), NOW.plusSeconds(60))).isOne();
        assertThat(outbox.acknowledge(pending, "first", NOW.plusSeconds(31))).isZero();
        assertThat(outbox.acknowledge(pending, "second", NOW.plusSeconds(31))).isOne();
    }

    @Test
    void operatorRearmsOnlyObservedPendingOrReadyWithVerifiedMissingExtractionInput() throws Exception {
        final String pending = sentJob("docx");
        String ready = sentJob("pptx");
        String present = sentJob("hwpx");
        String sha = "b".repeat(64);
        update(ready, job -> job.acceptPreview(sha, NOW));
        update(present, job -> job.acceptPreview(sha, NOW));
        final String sql = Files.readString(Path.of("scripts", "rearm_document_conversion.sql"));
        final String observedSent = sentAt(ready);

        try (S3Client s3 = s3Client()) {
            String bucket = "retention-" + UUID.randomUUID();
            s3.createBucket(r -> r.bucket(bucket));
            s3.putObject(r -> r.bucket(bucket).key(inputKey(present)), RequestBody.fromString("existing input"));
            boolean presentMissing = inputMissing(s3, bucket, inputKey(present));
            boolean readyMissing = inputMissing(s3, bucket, inputKey(ready));
            assertThat(presentMissing).isFalse();
            assertThat(readyMissing).isTrue();
            assertThat(rearm(sql, present, sentAt(present), sha, presentMissing)).isZero();
            assertThat(rearm(sql, ready, "2000-01-01 00:00:00.001000", sha, readyMissing)).isZero();
            assertThat(rearm(sql, ready, observedSent, null, readyMissing)).isZero();
            assertThat(rearm(sql, ready, observedSent, "a".repeat(64), readyMissing)).isZero();
            assertThat(rearm(sql, ready, observedSent, sha, readyMissing)).isOne();
        }
        String pendingSent = sentAt(pending);
        assertThat(rearm(sql, pending, pendingSent, null, false)).isOne();
        assertThat(rearm(sql, pending, pendingSent, null, false)).isZero();
        assertThat(outbox.due(Instant.now().plusSeconds(15))).containsExactlyInAnyOrder(pending, ready);
    }

    @Test
    void operatorCannotRearmTerminalDeletedOrNativeDocuments() throws Exception {
        final String sql = Files.readString(Path.of("scripts", "rearm_document_conversion.sql"));
        String terminal = sentJob("hwp");
        update(terminal, job -> job.receiveResult("FAILED", NOW));
        assertThat(rearm(sql, terminal, sentAt(terminal), null, true)).isZero();

        String deleted = sentJob("pptx");
        update(deleted, job -> job.markDeleted(NOW));
        assertThat(rearm(sql, deleted, sentAt(deleted), null, true)).isZero();

        String pdf = job("pdf");
        tx.executeWithoutResult(status -> confirmAndNotify(pdf));
        jdbc.update("INSERT INTO document_conversion_outbox (job_id, created_at, sent_at) VALUES (?, ?, ?)",
                pdf, Timestamp.from(NOW), Timestamp.from(NOW));
        assertThat(rearm(sql, pdf, sentAt(pdf), null, true)).isZero();
        assertThat(outbox.due(Instant.now().plusSeconds(15))).isEmpty();
    }

    private String sentJob(String format) {
        String id = job(format);
        tx.executeWithoutResult(status -> confirmAndNotify(id));
        relay(sender, NOW).publishDue();
        return id;
    }

    private String sentAt(String id) {
        return jdbc.queryForObject("SELECT CAST(sent_at AS CHAR) FROM document_conversion_outbox WHERE job_id = ?",
                String.class, id);
    }

    private int rearm(String sql, String id, String sentAt, String observedSha, boolean missing) {
        return jdbc.execute((ConnectionCallback<Integer>) connection -> {
            try (var variables = connection.prepareStatement("SET @verified_job_id=?, @observed_sent_at=?, "
                    + "@observed_preview_sha256=?, @verified_input_missing=?");
                    var update = connection.createStatement()) {
                variables.setString(1, id);
                variables.setString(2, sentAt);
                variables.setString(3, observedSha);
                variables.setInt(4, Boolean.compare(missing, false));
                variables.execute();
                return update.executeUpdate(sql);
            }
        });
    }

    private S3Client s3Client() {
        return S3Client.builder().endpointOverride(AWS.getEndpoint()).forcePathStyle(true)
                .region(Region.of(AWS.getRegion())).credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(AWS.getAccessKey(), AWS.getSecretKey()))).build();
    }

    private String inputKey(String id) {
        return "inputs/" + jobs.findById(id).orElseThrow().getReviewId() + "/" + id + "/source.pdf";
    }

    private boolean inputMissing(S3Client s3, String bucket, String key) {
        try {
            s3.headObject(r -> r.bucket(bucket).key(key));
            return false;
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404) {
                return true;
            }
            throw failure;
        }
    }

    private void assertBody(Message message, String id) {
        var fields = new JsonMapper().readTree(message.body());
        assertThat(fields.size()).isEqualTo(2);
        assertThat(fields.get("jobId").asString()).isEqualTo(id);
        assertThat(fields.get("operation").asString()).isEqualTo("CONVERT");
    }

    private Message receive() {
        return sqs.receiveMessage(r -> r.queueUrl(queueUrl).waitTimeSeconds(2)).messages().getFirst();
    }

    private DocumentConversionRelay relay(DocumentConversionQueue queue, Instant now) {
        return new DocumentConversionRelay(outbox, queue, Clock.fixed(now, ZoneOffset.UTC));
    }

    private String job(String extension) {
        return jobs.save(new PdfExtractionJob(ownerId, "profile." + extension, 123, NOW, NOW.plusSeconds(600),
                UUID.randomUUID().toString())).getId();
    }

    private void update(String id, Consumer<PdfExtractionJob> action) {
        tx.executeWithoutResult(status -> action.accept(jobs.findForUpdate(id).orElseThrow()));
    }

    private void confirmAndNotify(String id) {
        jobs.findForUpdate(id).orElseThrow().confirmUpload(NOW);
        events.publishEvent(new PdfExtractionUploadedEvent(id));
    }

    static class WakeupProbe {

        private final AtomicInteger count = new AtomicInteger();

        @TransactionalEventListener
        public void observe(OutboxReady event) {
            count.incrementAndGet();
        }
    }

    @TestConfiguration
    static class ClockConfig {

        @Bean
        WakeupProbe wakeupProbe() {
            return new WakeupProbe();
        }

        @Bean
        Clock clock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }
}
