package art.yesulin.auditionpost.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import art.yesulin.auditionpost.application.AuditionPostEditResult.Attachment;
import art.yesulin.auditionpost.application.AuditionPostImportServiceTest.FakeSource;
import art.yesulin.auditionpost.domain.AuditionPost;
import art.yesulin.auditionpost.domain.AuditionPostContent;
import art.yesulin.auditionpost.domain.AuditionPostCreation;
import art.yesulin.auditionpost.domain.AuditionPostErrorCode;
import art.yesulin.auditionpost.domain.AuditionPostFileKind;
import art.yesulin.auditionpost.domain.AuditionPostRepository;
import art.yesulin.auditionpost.domain.AuditionPostStatus;
import art.yesulin.auditionpost.domain.alertchat.AlertChatMemberCount;
import art.yesulin.auditionpost.domain.alertchat.AlertChatMemberCountRepository;
import art.yesulin.auditionpost.domain.upload.AuditionPostUploadRepository;
import art.yesulin.auditionpost.presentation.scheduler.counter.AuditionPostCountFlusher;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.producer.domain.Producer;
import art.yesulin.producer.domain.ProducerRepository;
import art.yesulin.support.FakeObjectStorage;
import art.yesulin.support.ObjectStorageTestConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:audition-post-owner-write;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.flyway.enabled=false"
})
@Import({ObjectStorageTestConfiguration.class, AuditionPostImportServiceTest.FakeSourceConfiguration.class})
@RecordApplicationEvents
@MockitoBean(types = AuditionPostCountFlusher.class)
class AuditionPostOwnerWriteTest {

    private static final long ADMIN_ID = 1L;
    private static final long PRODUCER_ID = 10L;
    private static final long OTHER_PRODUCER_ID = 20L;
    private static final String COMPANY = "극단 예술in";

    @Autowired
    private AuditionPostWriteService writeService;

    @Autowired
    private AuditionPostService auditionPostService;

    @Autowired
    private AuditionPostViewCountService viewCounts;

    @Autowired
    private AuditionPostImportService importService;

    @Autowired
    private AuditionPostUploadService uploadService;

    @Autowired
    private AuditionPostRepository repository;

    @MockitoSpyBean
    private AlertChatMemberCountRepository memberCounts;

    @Autowired
    private AuditionPostUploadRepository uploadRepository;

    @Autowired
    private ProducerRepository producerRepository;

    @Autowired
    private AdminAuditLogRepository auditLogRepository;

    @Autowired
    private FakeObjectStorage storage;

    @Autowired
    private FakeSource source;

    @Autowired
    private ApplicationEvents events;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        uploadRepository.deleteAll();
        auditLogRepository.deleteAll();
        producerRepository.deleteAll();
        source.reset();
        producerRepository.save(new Producer(PRODUCER_ID, COMPANY, "01012345678"));
        producerRepository.save(new Producer(OTHER_PRODUCER_ID, "다른 극단", "01022223333"));
    }

    @Test
    void producerPostIsPublishedUnderCompanyNameAndAnnounced() {
        String imageUrl = upload(PRODUCER_ID, AuditionPostFileKind.IMAGE, "포스터.png", "image/png");
        String attachmentUrl = upload(PRODUCER_ID, AuditionPostFileKind.ATTACHMENT, "지원서.hwp", "");

        ProducerAuditionPostResult published = writeService.publishByOwner(PRODUCER_ID, command(
                "배우 모집", "<p>지원은 메일로</p><img src=\"" + imageUrl + "\">", List.of(attachmentUrl)
        ));

        assertEquals(AuditionPostStatus.PUBLISHED, published.status());
        AuditionPostEditResult detail = writeService.findOwnedForEdit(PRODUCER_ID, published.id());
        assertEquals(COMPANY, detail.authorName());
        assertEquals("<p>지원은 메일로</p><img src=\"" + imageUrl + "\">", detail.bodyHtml());
        assertEquals(List.of("지원서.hwp"), detail.attachments().stream().map(Attachment::name).toList());
        assertEquals(new AuditionPostEditResult.Owner(PRODUCER_ID, COMPANY), detail.owner());
        assertTrue(auditionPostService.findPublicPost(published.id()) instanceof PublicAuditionPostView.Published);
        assertEquals(
                List.of(new ProducerAuditionPostPublishedEvent(published.id(), COMPANY, "뮤지컬", "배우 모집", "", "상시")),
                events.stream(ProducerAuditionPostPublishedEvent.class).toList()
        );
        AdminAuditionPostResult listed = auditionPostService.findAllForAdmin(null).getFirst();
        assertEquals(COMPANY, listed.ownerName());
        assertEquals(AuditionPostCreation.PRODUCER_WRITE, listed.createdVia());
    }

    @Test
    @Transactional
    void producerAndPublicViewsUseTheSameOriginalPostingTimeAndChatMembers() {
        Instant postedAt = Instant.parse("2026-10-04T01:16:00Z");
        memberCounts.save(new AlertChatMemberCount(150, ADMIN_ID, postedAt));
        memberCounts.save(new AlertChatMemberCount(200, ADMIN_ID, postedAt.plusSeconds(1)));
        source.post("<p>원문</p>", List.of(), List.of());
        long id = importService.importPost(ADMIN_ID, "22397").post().id();
        writeService.changeOwner(ADMIN_ID, id, PRODUCER_ID);
        auditionPostService.changeStatus(ADMIN_ID, id, AuditionPostStatus.PUBLISHED);
        viewCounts.record(id, false);
        assertEquals(1, viewCounts.pendingCount(id));
        viewCounts.flush();
        assertEquals(0, viewCounts.pendingCount(id));

        var edited = writeService.editOwned(PRODUCER_ID, id, command("수정 공고", null, List.of()));
        var owned = writeService.findOwned(PRODUCER_ID).getFirst();
        assertEquals(postedAt, edited.postedAt());
        assertEquals(0, edited.alertChatMembers());
        assertEquals(150, owned.alertChatMembers());

        var detail = ((PublicAuditionPostView.Published) auditionPostService.findPublicPost(id)).post();
        assertEquals(detail.postedAt(), owned.postedAt());
        assertEquals(detail.alertChatMembers(), owned.alertChatMembers());
        assertEquals(1, owned.viewCount());
        assertEquals(1, auditionPostService.findAllForAdmin(PRODUCER_ID).getFirst().viewCount());
    }

    @Test
    void savesWithoutHistoryAndUsesMeasuredViewsUntilHistoryRecovers() {
        doThrow(new DataAccessResourceFailureException("history unavailable"))
                .when(memberCounts).findAllByOrderByRecordedAtAscIdAsc();
        var published = writeService.publishByOwner(PRODUCER_ID, command("공고", "", List.of()));
        var edited = writeService.editOwned(PRODUCER_ID, published.id(), command("수정 공고", null, List.of()));
        verify(memberCounts, never()).findAllByOrderByRecordedAtAscIdAsc();
        assertEquals(0, published.alertChatMembers());
        assertEquals(0, edited.alertChatMembers());
        viewCounts.record(published.id(), false);
        viewCounts.flush();

        var fallback = writeService.findOwned(PRODUCER_ID).getFirst();
        assertEquals("수정 공고", fallback.title());
        assertEquals(1, fallback.viewCount());
        assertEquals(0, fallback.alertChatMembers());
        verify(memberCounts).findAllByOrderByRecordedAtAscIdAsc();

        doReturn(List.of(new AlertChatMemberCount(150, ADMIN_ID, Instant.EPOCH)))
                .when(memberCounts).findAllByOrderByRecordedAtAscIdAsc();
        assertEquals(150, writeService.findOwned(PRODUCER_ID).getFirst().alertChatMembers());
    }

    @Test
    void skipsHistoryForEmptyAndUnpublishedLists() {
        assertTrue(writeService.findOwned(PRODUCER_ID).isEmpty());
        long id = writeService.write(ADMIN_ID, command("공고", "", List.of())).id();
        writeService.changeOwner(ADMIN_ID, id, PRODUCER_ID);

        var pending = writeService.findOwned(PRODUCER_ID).getFirst();
        assertEquals(AuditionPostStatus.PENDING, pending.status());
        assertEquals(0, pending.alertChatMembers());
        verify(memberCounts, never()).findAllByOrderByRecordedAtAscIdAsc();
    }

    @Test
    void filtersProducerPostsBeforeApplyingTheAdminListLimit() {
        long older = writeService.publishByOwner(PRODUCER_ID, command("이전 공고", "", List.of())).id();
        final long other = writeService.publishByOwner(OTHER_PRODUCER_ID, command("다른 회원 공고", "", List.of())).id();
        auditionPostService.changeStatus(ADMIN_ID, older, AuditionPostStatus.HIDDEN);
        repository.saveAll(IntStream.range(0, 200).mapToObj(index -> AuditionPost.write(
                new AuditionPostContent("뮤지컬", "운영자 공고 " + index, "", "상시", "", null, ""),
                List.of(), List.of(), ADMIN_ID, Instant.EPOCH
        )).toList());

        var recent = auditionPostService.findAllForAdmin(null);
        assertEquals(200, recent.size());
        assertTrue(recent.stream().allMatch(post -> post.createdVia() == AuditionPostCreation.ADMIN_WRITE));
        var producerPosts = auditionPostService.findAllForAdmin(null, AuditionPostCreation.PRODUCER_WRITE);
        assertEquals(List.of(other, older), producerPosts.stream().map(AdminAuditionPostResult::id).toList());
        var ownedPosts = auditionPostService.findAllForAdmin(PRODUCER_ID, AuditionPostCreation.PRODUCER_WRITE);
        assertEquals(List.of(older), ownedPosts.stream().map(AdminAuditionPostResult::id).toList());
    }

    @Test
    void producerCannotUseUploadsOfOthers() {
        String adminImage = upload(ADMIN_ID, AuditionPostFileKind.IMAGE, "a.png", "image/png");
        String adminAttachment = upload(ADMIN_ID, AuditionPostFileKind.ATTACHMENT, "a.pdf", "");

        ProducerAuditionPostResult published = writeService.publishByOwner(
                PRODUCER_ID, command("배우 모집", "<img src=\"" + adminImage + "\">", List.of())
        );

        assertEquals("", writeService.findOwnedForEdit(PRODUCER_ID, published.id()).bodyHtml());
        assertCode(AuditionPostErrorCode.INVALID_INPUT, () -> writeService.publishByOwner(
                PRODUCER_ID, command("배우 모집", "<p>본문</p>", List.of(adminAttachment))
        ));
        assertEquals(2, uploadRepository.count());
    }

    @Test
    void producerSeesAndEditsOnlyOwnPosts() {
        long id = writeService.publishByOwner(PRODUCER_ID, command("배우 모집", "<p>본문</p>", List.of())).id();

        assertEquals(List.of(id), writeService.findOwned(PRODUCER_ID).stream().map(ProducerAuditionPostResult::id)
                .toList());
        assertTrue(writeService.findOwned(OTHER_PRODUCER_ID).isEmpty());
        assertCode(AuditionPostErrorCode.NOT_FOUND, () -> writeService.findOwnedForEdit(OTHER_PRODUCER_ID, id));
        assertCode(AuditionPostErrorCode.NOT_FOUND, () -> writeService.editOwned(
                OTHER_PRODUCER_ID, id, command("가로챈 제목", null, List.of())
        ));
        assertEquals("배우 모집", writeService.findForEdit(id).title());
    }

    @Test
    void ownerEditKeepsAuthorAndAnnouncesOnlyRealChanges() {
        String attachmentUrl = upload(PRODUCER_ID, AuditionPostFileKind.ATTACHMENT, "지원서.hwp", "");
        long id = writeService.publishByOwner(
                PRODUCER_ID, command("배우 모집", "<p>본문</p>", List.of(attachmentUrl))
        ).id();

        writeService.editOwned(PRODUCER_ID, id, command("배우 추가 모집", null, List.of()));
        writeService.editOwned(PRODUCER_ID, id, command("배우 추가 모집", null, List.of()));

        assertEquals(COMPANY, writeService.findOwnedForEdit(PRODUCER_ID, id).authorName());
        assertEquals(
                List.of(new ProducerAuditionPostEditedEvent(
                        id, COMPANY, "배우 추가 모집", List.of(AuditionPostChange.TITLE, AuditionPostChange.ATTACHMENTS)
                )),
                events.stream(ProducerAuditionPostEditedEvent.class).toList()
        );
    }

    @Test
    void adminConnectsImportedPostToProducer() {
        source.post("<p>원문</p>", List.of(), List.of());
        long id = importService.importPost(ADMIN_ID, "22397").post().id();

        AdminAuditionPostResult connected = writeService.changeOwner(ADMIN_ID, id, PRODUCER_ID);

        assertEquals(COMPANY, connected.ownerName());
        assertEquals(List.of(id), writeService.findOwned(PRODUCER_ID).stream().map(ProducerAuditionPostResult::id)
                .toList());
        writeService.editOwned(PRODUCER_ID, id, command("고친 제목", null, List.of()));
        assertEquals("고친 제목", writeService.findForEdit(id).title());
        assertCode(AuditionPostErrorCode.INVALID_INPUT, () -> writeService.changeOwner(ADMIN_ID, id, 999L));

        AdminAuditionPostResult disconnected = writeService.changeOwner(ADMIN_ID, id, null);

        assertNull(disconnected.ownerId());
        assertCode(AuditionPostErrorCode.NOT_FOUND, () -> writeService.findOwnedForEdit(PRODUCER_ID, id));
        assertEquals(2, auditLogRepository.findAll().stream()
                .filter(log -> log.getAction() == AdminAction.AUDITION_POST_OWNER_CHANGED).count());
    }

    @Test
    void linkedPostShowsCurrentCompanyNameAsAuthor() {
        source.post("<p>원문</p>", List.of(), List.of());
        long id = importService.importPost(ADMIN_ID, "22397").post().id();
        auditionPostService.changeStatus(ADMIN_ID, id, AuditionPostStatus.PUBLISHED);
        assertEquals("예술극단", publicAuthor(id));

        writeService.changeOwner(ADMIN_ID, id, PRODUCER_ID);
        assertEquals(COMPANY, publicAuthor(id));
        Producer producer = producerRepository.findByMemberId(PRODUCER_ID).orElseThrow();
        producer.updateCompanyName("극단 새이름");
        producerRepository.save(producer);
        importService.importPost(ADMIN_ID, "22397", true);

        assertEquals("극단 새이름", publicAuthor(id));
        assertEquals(
                "극단 새이름", auditionPostService.findPublishedPage(0, 12, true, null).posts().getFirst().authorName()
        );
        assertEquals("예술극단", writeService.findForEdit(id).authorName());
        writeService.changeOwner(ADMIN_ID, id, null);
        assertEquals("예술극단", publicAuthor(id));
    }

    @Test
    void ownerChangeWaitsForConcurrentChangeBeforeComparing() throws Exception {
        long id = writeService.publishByOwner(PRODUCER_ID, command("배우 모집", "<p>본문</p>", List.of())).id();
        writeService.changeOwner(ADMIN_ID, id, null);
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch released = new CountDownLatch(1);
        ExecutorService executor = Executors.newFixedThreadPool(2);
        final Future<?> link = executor.submit(() -> new TransactionTemplate(transactionManager)
                .executeWithoutResult(status -> {
                    AuditionPost post = repository.findByIdForUpdate(id).orElseThrow();
                    post.changeOwner(OTHER_PRODUCER_ID);
                    locked.countDown();
                    awaitQuietly(released);
                }));
        assertTrue(locked.await(5, TimeUnit.SECONDS));

        Future<AdminAuditionPostResult> unlink = executor.submit(() -> writeService.changeOwner(ADMIN_ID, id, null));

        try {
            assertThrows(TimeoutException.class, () -> unlink.get(500, TimeUnit.MILLISECONDS));
        } finally {
            // 단언이 실패해도 잠금을 풀어 다음 테스트가 이 공고 잠금을 기다리지 않게 한다.
            released.countDown();
        }
        link.get(5, TimeUnit.SECONDS);
        assertNull(unlink.get(5, TimeUnit.SECONDS).ownerId());
        executor.shutdown();
        assertNull(writeService.findForEdit(id).owner());
    }

    private static void awaitQuietly(CountDownLatch latch) {
        try {
            assertTrue(latch.await(5, TimeUnit.SECONDS));
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(exception);
        }
    }

    private String publicAuthor(long postId) {
        return ((PublicAuditionPostView.Published) auditionPostService.findPublicPost(postId)).post().authorName();
    }

    private String upload(long uploaderId, AuditionPostFileKind kind, String filename, String reportedType) {
        AuditionPostUploadResult prepared = uploadService.prepare(uploaderId, kind, filename, reportedType, 100);
        storage.upload(prepared.url(), prepared.headers().get("Content-Type"), 100);
        return prepared.publicUrl();
    }

    private static AuditionPostWriteCommand command(String title, String bodyHtml, List<String> attachmentUrls) {
        return new AuditionPostWriteCommand(
                "뮤지컬", title, "", "상시", "사칭한 이름", bodyHtml, List.of(), attachmentUrls
        );
    }

    private static void assertCode(AuditionPostErrorCode expected, Executable executable) {
        BusinessException exception = assertThrows(BusinessException.class, executable);
        assertEquals(expected, exception.getErrorCode());
    }
}
