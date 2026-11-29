package art.yesulin.audit.application;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import art.yesulin.audit.domain.AuditApplicantStatus;
import art.yesulin.audit.presentation.event.AuditExtractionEventHandler;
import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberRepository;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.infrastructure.persistence.QueryDslConfiguration;
import art.yesulin.infrastructure.storage.S3PrivateObjects;
import art.yesulin.pdfextraction.application.PdfExtractionService;
import art.yesulin.pdfextraction.application.PdfExtractionService.PreparedUpload;
import art.yesulin.pdfextraction.application.PdfExtractionUploadedEvent;
import art.yesulin.pdfextraction.application.PdfExtractionView;
import art.yesulin.pdfextraction.application.ReviewUploadReceipt;
import art.yesulin.pdfextraction.application.ReviewUploadRecovery;
import art.yesulin.pdfextraction.application.ai.PdfAiQueueService;
import art.yesulin.pdfextraction.domain.DocumentPreviewStatus;
import art.yesulin.pdfextraction.infrastructure.PdfExtractionStorageService;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestReporter;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.localstack.LocalStackContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.ChecksumMode;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@DataJpaTest(showSql = false, properties = {
        "spring.jpa.hibernate.ddl-auto=validate", "yesulin.pdf-extraction.enabled=true",
        "yesulin.pdf-extraction.review-document-extensions=docx"
})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({AuditService.class, AuditExtractionService.class, AuditExtractionEventHandler.class,
        ReviewDocumentFormats.class, PdfExtractionService.class, ReviewUploadReceipt.class,
        ReviewUploadRecovery.class, PdfExtractionStorageService.class, QueryDslConfiguration.class,
        ReviewUploadRecoveryContainerTest.Config.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@RecordApplicationEvents
@MockitoBean(types = PdfAiQueueService.class)
@EnabledIf("dockerAvailable")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class ReviewUploadRecoveryContainerTest {

    private static final String BUCKET = "review-test";
    private static final GenericContainer<?> MYSQL = new GenericContainer<>("mysql:8.4")
            .withEnv("MYSQL_DATABASE", "review").withEnv("MYSQL_USER", "tester")
            .withEnv("MYSQL_PASSWORD", "test").withEnv("MYSQL_ROOT_PASSWORD", "root-test")
            .withExposedPorts(3306).waitingFor(Wait.forLogMessage(".*ready for connections.*port: 3306.*\\n", 1));
    private static final LocalStackContainer S3 = new LocalStackContainer(
            DockerImageName.parse("localstack/localstack:3.8.1")).withServices(LocalStackContainer.Service.S3);
    private static final HttpClient HTTP = HttpClient.newHttpClient();

    @Autowired
    private AuditService audits;
    @Autowired
    private PdfExtractionService extraction;
    @Autowired
    private ReviewUploadRecovery recovery;
    @Autowired
    private MemberRepository members;
    @Autowired
    private Clock clock;
    @Autowired
    private S3Client s3;
    @Autowired
    private ApplicationEvents events;
    @MockitoSpyBean
    private PdfExtractionStorageService storage;
    private byte[] pdf;
    private byte[] docx;
    private long ownerId;
    private String reviewId;
    private Instant issuedAt;

    static boolean dockerAvailable() {
        return DockerClientFactory.instance().isDockerAvailable();
    }

    @DynamicPropertySource
    static void configure(DynamicPropertyRegistry registry) {
        MYSQL.start();
        S3.start();
        registry.add("spring.datasource.url", () -> "jdbc:mysql://" + MYSQL.getHost() + ":"
                + MYSQL.getMappedPort(3306) + "/review");
        registry.add("spring.datasource.driver-class-name", () -> "com.mysql.cj.jdbc.Driver");
        registry.add("spring.datasource.username", () -> "tester");
        registry.add("spring.datasource.password", () -> "test");
    }

    @AfterAll
    static void stopContainers() {
        S3.stop();
        MYSQL.stop();
    }

    @BeforeEach
    void createReview() throws IOException {
        pdf = fixture("original.pdf");
        docx = fixture("original.docx");
        issuedAt = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        when(clock.instant()).thenReturn(issuedAt);
        ownerId = members.save(new Member(UUID.randomUUID() + "@example.test", "password",
                MemberType.PRODUCER, MemberStatus.ACTIVE)).getId();
        reviewId = audits.create(ownerId, "가상 접수 복구 검증", List.of()).id();
    }

    @Test
    void opensTheSamePdfAfterTheBrowserClosesAndNoLambdaRuns(TestReporter evidence) throws Exception {
        PreparedUpload upload = prepare("original.pdf", pdf);
        final String entryId = entry().id();
        put(upload, pdf);
        when(clock.instant()).thenReturn(issuedAt.plus(Duration.ofMinutes(12)));
        HeadObjectResponse head = s3.headObject(request -> request.bucket(BUCKET).key(upload.fileKey())
                .checksumMode(ChecksumMode.ENABLED));
        assertEquals((long) pdf.length, head.contentLength());
        assertArrayEquals(digest(pdf), Base64.getDecoder().decode(head.checksumSHA256()));
        PdfExtractionView before = view(upload);
        assertEquals("UPLOAD_EXPIRED", before.status());
        assertNull(before.uploadedAt());
        assertNull(before.sourceUrl());
        assertNull(before.originalUrl());
        assertEquals(AuditApplicantStatus.UPLOADING, entry().processingStatus());

        recovery.recoverDue();
        PdfExtractionView repaired = view(upload);
        assertEquals(DocumentPreviewStatus.READY, repaired.previewStatus());
        assertArrayEquals(pdf, download(repaired.sourceUrl()));
        assertArrayEquals(pdf, download(repaired.originalUrl()));
        recovery.recoverDue();
        extraction.complete(ownerId, upload.jobId());
        assertEquals(entryId, entry().id());
        assertEquals(upload.jobId(), entry().jobId());
        assertEquals(1, receiptEvents(upload));
        assertEquals(repaired.uploadedAt(), view(upload).uploadedAt());
        assertEquals(AuditApplicantStatus.EXTRACTING, entry().processingStatus());
        evidence.publishEntry("S3 HEAD", head.contentLength() + " bytes, SHA-256 verified");
        evidence.publishEntry("Before recovery", before.jobId() + " | " + before.status()
                + " | entry UPLOADING | viewer unavailable");
        evidence.publishEntry("After recovery", repaired.jobId() + " | " + repaired.previewStatus()
                + " | entry EXTRACTING | viewer HTTP 200 | bytes verified | receipts=" + receiptEvents(upload));
    }

    @Test
    void missingObjectIsRetriedAndOfficeOriginalOpensWhilePreviewIsPending() throws Exception {
        PreparedUpload upload = prepare("original.docx", docx);
        final String entryId = entry().id();
        when(clock.instant()).thenReturn(issuedAt.plusSeconds(45));
        recovery.recoverDue();
        assertNull(view(upload).uploadedAt());
        assertEquals(0, receiptEvents(upload));

        put(upload, docx);
        when(clock.instant()).thenReturn(issuedAt.plus(Duration.ofHours(1)));
        recovery.recoverDue();

        PdfExtractionView repaired = view(upload);
        assertEquals(DocumentPreviewStatus.PENDING, repaired.previewStatus());
        assertNotNull(repaired.uploadedAt());
        assertNull(repaired.sourceUrl());
        assertArrayEquals(docx, download(repaired.originalUrl()));
        assertEquals(entryId, entry().id());
        assertEquals(1, receiptEvents(upload));
    }

    @Test
    void rejectsDifferentBytesEvenWhenTheMimeSizeAndPdfHeaderMatch() throws Exception {
        PreparedUpload upload = prepare("original.pdf", pdf);
        byte[] changed = pdf.clone();
        changed[5] = '2';
        String checksum = Base64.getEncoder().encodeToString(digest(changed));
        s3.putObject(PutObjectRequest.builder().bucket(BUCKET).key(upload.fileKey()).contentType("application/pdf")
                .checksumSHA256(checksum).build(), RequestBody.fromBytes(changed));
        assertEquals((long) pdf.length, s3.headObject(r -> r.bucket(BUCKET).key(upload.fileKey())).contentLength());
        when(clock.instant()).thenReturn(issuedAt.plusSeconds(45));

        recovery.recoverDue();

        assertNull(view(upload).uploadedAt());
        assertNull(view(upload).originalUrl());
        assertEquals(0, receiptEvents(upload));
    }

    @Test
    void concurrentBrowserConfirmationAndRecoveryPublishOnlyOneReceipt() throws Exception {
        PreparedUpload upload = prepare("original.pdf", pdf);
        put(upload, pdf);
        when(clock.instant()).thenReturn(issuedAt.plusSeconds(45));
        final CountDownLatch checked = new CountDownLatch(1);
        final CountDownLatch browserCompleted = new CountDownLatch(1);
        AtomicBoolean firstCheck = new AtomicBoolean(true);
        doAnswer(call -> {
            call.callRealMethod();
            if (firstCheck.getAndSet(false)) {
                checked.countDown();
                assertTrue(browserCompleted.await(10, TimeUnit.SECONDS));
            }
            return null;
        }).when(storage).verifySource(argThat(job -> job.getId().equals(upload.jobId())));

        try (var worker = Executors.newSingleThreadExecutor()) {
            var background = worker.submit(recovery::recoverDue);
            try {
                assertTrue(checked.await(10, TimeUnit.SECONDS));
                extraction.complete(ownerId, upload.jobId());
            } finally {
                browserCompleted.countDown();
            }
            background.get(10, TimeUnit.SECONDS);
        }
        assertEquals(1, receiptEvents(upload));
        assertEquals(upload.jobId(), entry().jobId());
        assertArrayEquals(pdf, download(view(upload).sourceUrl()));
    }

    private PreparedUpload prepare(String filename, byte[] content) throws Exception {
        String sha256 = HexFormat.of().formatHex(digest(content));
        return audits.prepareUpload(ownerId, reviewId, filename, content.length, sha256);
    }

    private byte[] fixture(String name) throws IOException {
        try (InputStream input = getClass().getResourceAsStream("/review-upload/" + name)) {
            return Objects.requireNonNull(input).readAllBytes();
        }
    }

    private byte[] digest(byte[] content) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(content);
    }

    private void put(PreparedUpload upload, byte[] bytes) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(upload.upload().url()))
                .PUT(HttpRequest.BodyPublishers.ofByteArray(bytes));
        upload.upload().headers().forEach(request::header);
        assertEquals(200, HTTP.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode());
    }

    private byte[] download(String url) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url)).GET().build();
        HttpResponse<byte[]> response = HTTP.send(request, HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, response.statusCode());
        return response.body();
    }

    private PdfExtractionView view(PreparedUpload upload) {
        return extraction.find(ownerId, upload.jobId(), false, true);
    }

    private AuditApplicantView entry() {
        List<AuditApplicantView> entries = audits.find(ownerId, reviewId).entries();
        assertEquals(1, entries.size());
        return entries.getFirst();
    }

    private long receiptEvents(PreparedUpload upload) {
        return events.stream(PdfExtractionUploadedEvent.class).filter(e -> upload.jobId().equals(e.jobId())).count();
    }

    @TestConfiguration
    static class Config {
        @Bean
        Clock clock() {
            return mock(Clock.class);
        }

        @Bean
        ObjectMapper mapper() {
            return JsonMapper.builder().build();
        }

        @Bean
        StaticCredentialsProvider credentials() {
            return StaticCredentialsProvider.create(AwsBasicCredentials.create(S3.getAccessKey(), S3.getSecretKey()));
        }

        @Bean
        S3Client client(StaticCredentialsProvider credentials) {
            return S3Client.builder().credentialsProvider(credentials).region(Region.of(S3.getRegion()))
                    .endpointOverride(S3.getEndpoint()).forcePathStyle(true)
                    .httpClientBuilder(UrlConnectionHttpClient.builder()).build();
        }

        @Bean
        S3Presigner presigner(StaticCredentialsProvider credentials) {
            return S3Presigner.builder().credentialsProvider(credentials).region(Region.of(S3.getRegion()))
                    .endpointOverride(S3.getEndpoint())
                    .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build()).build();
        }

        @Bean
        S3PrivateObjects objects(S3Client client, S3Presigner presigner) {
            client.createBucket(request -> request.bucket(BUCKET));
            return new S3PrivateObjects(client, presigner, BUCKET, "synthetic", Duration.ofMinutes(10),
                    Duration.ofMinutes(10));
        }
    }
}
