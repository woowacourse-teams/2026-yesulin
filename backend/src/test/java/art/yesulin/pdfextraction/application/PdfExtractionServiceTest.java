package art.yesulin.pdfextraction.application;

import static art.yesulin.pdfextraction.application.PdfExtractionFixtures.MAPPER;
import static art.yesulin.pdfextraction.application.PdfExtractionFixtures.NOW;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.DocumentPreviewStatus;
import art.yesulin.pdfextraction.domain.PdfExtractionJob;
import art.yesulin.pdfextraction.domain.PdfExtractionJobRepository;
import art.yesulin.pdfextraction.domain.PdfExtractionPayload;
import art.yesulin.pdfextraction.domain.PdfExtractionPayloadRepository;
import art.yesulin.pdfextraction.domain.ai.PdfAiJob;
import art.yesulin.pdfextraction.domain.ai.PdfAiJobRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PdfExtractionServiceTest {

    private final Map<String, PdfExtractionJob> jobs = new HashMap<>();
    private final Map<String, PdfExtractionPayload> storedPayloads = new HashMap<>();
    private final FakePdfExtractionStorage storage = new FakePdfExtractionStorage();
    private final List<Object> events = new ArrayList<>();
    private PdfExtractionJobRepository repository;
    private PdfExtractionPayloadRepository payloads;
    private PdfExtractionService service;
    private PdfAiJobRepository aiJobs;

    @BeforeEach
    void setUp() {
        repository = mock(PdfExtractionJobRepository.class);
        payloads = mock(PdfExtractionPayloadRepository.class);
        aiJobs = mock(PdfAiJobRepository.class);
        when(repository.save(any())).thenAnswer(call -> {
            PdfExtractionJob job = call.getArgument(0);
            jobs.put(job.getId(), job);
            return job;
        });
        when(repository.findByIdAndOwnerIdAndPurpose(anyString(), anyLong(), any())).thenAnswer(call ->
                Optional.ofNullable(jobs.get(call.getArgument(0)))
                        .filter(job -> job.getOwnerId() == (long) call.getArgument(1))
                        .filter(job -> job.getPurpose() == call.getArgument(2)));
        when(repository.findOwnedForUpdate(anyString(), anyLong(), any())).thenAnswer(call ->
                Optional.ofNullable(jobs.get(call.getArgument(0)))
                        .filter(job -> job.getOwnerId() == (long) call.getArgument(1))
                        .filter(job -> job.getPurpose() == call.getArgument(2)));
        when(repository.findTop800ByOwnerIdAndPurposeOrderByCreatedAtDesc(anyLong(), any())).thenAnswer(call ->
                jobs.values().stream()
                        .filter(job -> job.getOwnerId() == (long) call.getArgument(0))
                        .filter(job -> job.getPurpose() == call.getArgument(1))
                        .toList());
        when(payloads.findById(anyString())).thenAnswer(call ->
                Optional.ofNullable(storedPayloads.get(call.getArgument(0))));
        service = serviceAt(Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @Test
    void anotherOwnerCannotConfirmOrReadAndStorageIsNeverAccessed() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        assertThrows(BusinessException.class, () -> service.complete(2L, id));
        assertThrows(BusinessException.class, () -> service.find(2L, id, true));
        assertThrows(BusinessException.class, () -> service.find(2L, id, false, true));
        assertEquals(0, storage.verifications());
        assertEquals(0, storage.signedUrls());
        verifyNoInteractions(payloads, aiJobs);
    }

    @Test
    void failedMetadataVerificationDoesNotConfirmUpload() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        storage.rejectUpload();
        assertThrows(IllegalArgumentException.class, () -> service.complete(1L, id));
        assertNull(jobs.get(id).getUploadedAt());
        assertEquals("UPLOADING", service.find(1L, id, false).status());
    }

    @Test
    void existingObjectIsConfirmedAfterUploadUrlExpiredAndRepeatIsIdempotent() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        PdfExtractionService later = serviceAt(Clock.offset(Clock.fixed(NOW, ZoneOffset.UTC), Duration.ofDays(1)));
        assertEquals("UPLOAD_EXPIRED", later.find(1L, id, false).status());
        assertEquals("QUEUED", later.complete(1L, id).status());
        assertEquals("QUEUED", later.complete(1L, id).status());
        assertEquals(1, storage.verifications());
    }

    @Test
    void lateCompletionIsNotConfirmedWhenMetadataVerificationFails() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        PdfExtractionService later = serviceAt(Clock.offset(Clock.fixed(NOW, ZoneOffset.UTC), Duration.ofDays(1)));
        storage.rejectUpload();
        assertThrows(IllegalArgumentException.class, () -> later.complete(1L, id));
        assertNull(jobs.get(id).getUploadedAt());
        assertEquals("UPLOAD_EXPIRED", later.find(1L, id, false).status());
    }

    @Test
    void duplicateCompletionDoesNotRevalidateOrRestartExtraction() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        service.complete(1L, id);
        service.complete(1L, id);
        assertEquals(1, storage.verifications());
        verify(payloads, never()).findById(anyString());
        assertEquals(List.of(new PdfExtractionUploadedEvent(id)), events);
    }

    @Test
    void completionAfterCallbackKeepsFinalStatusAndSkipsSourceVerification() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        jobs.get(id).receiveResult("COMPLETED", NOW.plusSeconds(30));
        PdfExtractionView view = service.complete(1L, id);
        assertEquals("COMPLETED", view.status());
        assertEquals(NOW.plusSeconds(30), view.uploadedAt());
        assertEquals(0, storage.verifications());
    }

    @Test
    void callbackThatWinsWhileStorageIsReadKeepsFinalStatusAndSuppressesSecondEvent() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        when(repository.findOwnedForUpdate(anyString(), anyLong(), any())).thenAnswer(call -> {
            PdfExtractionJob current = spy(jobs.get(id));
            current.identifySourceSha256("a".repeat(64));
            current.receiveResult("COMPLETED", NOW);
            return Optional.of(current);
        });
        assertEquals("COMPLETED", service.complete(1L, id).status());
        assertEquals(1, storage.verifications());
        assertEquals(List.of(), events);
    }

    @Test
    void originalDeletedWhileStorageIsReadCannotBeConfirmed() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        when(repository.findOwnedForUpdate(anyString(), anyLong(), any())).thenAnswer(call -> {
            PdfExtractionJob current = jobs.get(id);
            current.markDeleted(NOW);
            return Optional.of(current);
        });
        assertThrows(BusinessException.class, () -> service.complete(1L, id));
        assertNull(jobs.get(id).getUploadedAt());
        assertEquals(List.of(), events);
    }

    @Test
    void detailReadsStoredPayloadAndSignsOnlyAtReadTimeWhilePollingReadsNothing() throws Exception {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        service.complete(1L, id);
        jobs.get(id).receiveResult("PARTIAL", NOW);
        PdfExtractionResult stored = new PdfExtractionResult("PARTIAL", "abc", "", List.of("LOW_TEXT (1쪽)"),
                List.of(new PdfExtractionResult.Page(1, "본문", false,
                        List.of(new PdfExtractionResult.Image(storage.imageFileKeyPrefix(jobs.get(id)) + "p1.png",
                                null, "UNCLASSIFIED")))));
        storedPayloads.put(id, new PdfExtractionPayload(id, MAPPER.writeValueAsString(stored), "digest", NOW));

        assertEquals("PARTIAL", service.find(1L, id, false).status());
        assertNull(service.find(1L, id, false).result());
        assertEquals(0, storage.signedUrls());
        verify(payloads, never()).findById(anyString());

        PdfExtractionView detail = service.find(1L, id, true);
        assertEquals(stored.warnings(), detail.result().warnings());
        assertEquals("본문", detail.result().pages().get(0).text());
        assertEquals("http://localhost/" + stored.pages().get(0).images().get(0).fileKey(),
                detail.result().pages().get(0).images().get(0).url());
        assertNotNull(detail.sourceUrl());
        assertEquals(detail, service.find(1L, id, true, true));
    }

    @Test
    void documentLookupSignsOnlyAvailableFilesAndNeverLoadsExtractionOrAi() {
        String id = service.prepare(1L, UUID.randomUUID().toString(), "resume.docx", 100).jobId();
        PdfExtractionView uploading = service.find(1L, id, false, true);
        assertNull(uploading.originalUrl());
        assertNull(uploading.sourceUrl());

        service.complete(1L, id);
        PdfExtractionView pending = service.find(1L, id, false, true);
        assertEquals(DocumentPreviewStatus.PENDING, pending.previewStatus());
        assertEquals("http://localhost/download", pending.originalUrl());
        assertNull(pending.sourceUrl());

        jobs.get(id).acceptPreview("1".repeat(64), NOW);
        jobs.get(id).receiveResult("COMPLETED", NOW);
        PdfExtractionView finished = service.find(1L, id, false, true);
        assertEquals("COMPLETED", finished.status());
        assertEquals("docx", finished.extension());
        assertEquals(DocumentPreviewStatus.READY, finished.previewStatus());
        assertEquals("http://localhost/download", finished.originalUrl());
        assertEquals("http://localhost/source.pdf", finished.sourceUrl());
        assertNull(finished.result());
        assertEquals(3, storage.signedUrls());
        verifyNoInteractions(payloads, aiJobs);
    }

    @Test
    void unfinishedJobDetailHasNoResultEvenWhenRequested() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        service.complete(1L, id);
        PdfExtractionView detail = service.find(1L, id, true);
        assertEquals("QUEUED", detail.status());
        assertNull(detail.result());
        verify(payloads, never()).findById(anyString());
    }

    @Test
    void delayedJobsAreNotMisreportedAsFailedAndListDoesNotSignUrls() {
        String id = service.prepare(1L, "a.pdf", 100).jobId();
        service.complete(1L, id);
        PdfExtractionService later = serviceAt(Clock.offset(Clock.fixed(NOW, ZoneOffset.UTC), Duration.ofMinutes(11)));
        assertEquals("DELAYED", later.find(1L, id, false).status());
        int signedBefore = storage.signedUrls();
        assertEquals(1, later.list(1L).size());
        assertEquals(signedBefore, storage.signedUrls());
    }

    @Test
    void presentsAiResultThroughExistingContractWithoutRewritingImmutablePayload() {
        String id = service.prepare(1L, "synthetic.pdf", 100).jobId();
        jobs.get(id).receiveResult("COMPLETED", NOW);
        PdfExtractionResult original = new PdfExtractionResult("COMPLETED", "sha", null, List.of(), List.of());
        String originalJson = MAPPER.writeValueAsString(original);
        storedPayloads.put(id, new PdfExtractionPayload(id, originalJson, "original-sha", NOW));
        PdfAiJob aiJob = new PdfAiJob(id, "review", 1L, "[]", NOW);
        String lease = aiJob.acquire(NOW, Duration.ofMinutes(2), "bedrock", "model", "v1");
        PdfApplicantInfo info = new PdfApplicantInfo("applicant-info-v2", "COMPLETED", "bedrock", "model",
                "가상배우", "가상배우", null, null, "");
        aiJob.complete(lease, MAPPER.writeValueAsString(info), NOW);
        when(aiJobs.findById(id)).thenReturn(Optional.of(aiJob));
        assertEquals("가상배우", service.find(1L, id, true).result().applicantInfo().applicantName());
        assertEquals(originalJson, storedPayloads.get(id).getPayloadJson());
        assertEquals("original-sha", storedPayloads.get(id).getPayloadSha256());
    }

    private PdfExtractionService serviceAt(Clock clock) {
        return new PdfExtractionService(repository, payloads, storage, MAPPER, clock,
                aiJobs, new ReviewUploadReceipt(repository, events::add, clock));
    }
}
