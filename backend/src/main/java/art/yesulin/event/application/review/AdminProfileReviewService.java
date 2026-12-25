package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.NOT_FOUND;
import static art.yesulin.event.domain.EventErrorCode.PDF_UNAVAILABLE;
import static art.yesulin.event.domain.EventErrorCode.REGISTRATION_NOT_FOUND;

import art.yesulin.event.application.EventRegistrationPolicy;
import art.yesulin.event.application.EventRegistrationPolicy.Transfer;
import art.yesulin.event.domain.EventRegistrationType;
import art.yesulin.event.domain.EventRepository;
import art.yesulin.event.domain.review.ProfileReviewForm;
import art.yesulin.event.domain.review.ProfileReviewRegistration;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository.Entry;
import art.yesulin.event.domain.review.ProfileReviewUpload;
import art.yesulin.event.domain.review.ProfileReviewUploadRepository;
import art.yesulin.global.audit.AdminAction;
import art.yesulin.global.audit.AdminAuditLog;
import art.yesulin.global.audit.AdminAuditLogRepository;
import art.yesulin.global.exception.BusinessException;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class AdminProfileReviewService {

    private final EventRepository events;
    private final EventRegistrationPolicy policy;
    private final ProfileReviewRegistrationRepository registrations;
    private final ProfileReviewUploadRepository uploads;
    private final AdminAuditLogRepository audit;
    private final Clock clock;

    @Transactional(readOnly = true)
    public Summary list(long eventId) {
        List<Applicant> applicants = entries(eventId, null).stream()
                .map(entry -> Applicant.from(entry, policy)).toList();
        List<ProfileReviewUpload> retained = uploads.retainedImprovements(eventId);
        Instant now = clock.instant();
        return new Summary(applicants, averageSize(applicants),
                retained.stream().map(upload -> Improvement.from(upload, now)).toList());
    }

    private Double averageSize(List<Applicant> applicants) {
        if (applicants.isEmpty()) {
            return null;
        }
        return applicants.stream().mapToLong(Applicant::sizeBytes).average().orElseThrow();
    }

    @Transactional
    public Document preparePdf(long adminId, long eventId, long registrationId) {
        Document document = documents(eventId, registrationId).getFirst();
        recordExport(adminId, eventId, "점검 신청 %d PDF 다운로드 요청".formatted(registrationId));
        return document;
    }

    @Transactional
    public List<Document> prepareArchive(long adminId, long eventId) {
        List<Document> documents = documents(eventId, null);
        recordExport(adminId, eventId, "점검 PDF %d건 ZIP 다운로드 요청".formatted(documents.size()));
        return documents;
    }

    private void recordExport(long adminId, long eventId, String detail) {
        audit.save(new AdminAuditLog(adminId, AdminAction.EVENT_REGISTRATION_EXPORTED, "EVENT", eventId, detail));
    }

    private List<Document> documents(long eventId, Long registrationId) {
        List<Entry> entries = entries(eventId, registrationId);
        if (entries.isEmpty()) {
            throw new BusinessException(REGISTRATION_NOT_FOUND, "프로필 점검 신청을 찾을 수 없습니다.");
        }
        return entries.stream().map(entry -> new Document(entry.getRegistration().getId(), entry.getUpload())).toList();
    }

    private List<Entry> entries(long eventId, Long registrationId) {
        events.findById(eventId).filter(event -> event.getRegistrationType() == EventRegistrationType.PROFILE_REVIEW)
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "점검 이벤트를 찾을 수 없습니다."));
        List<Entry> entries = registrations.adminEntries(eventId, registrationId, clock.instant());
        entries.forEach(entry -> requireClaimed(entry.getRegistration(), entry.getUpload()));
        return entries;
    }

    private void requireClaimed(ProfileReviewRegistration registration, ProfileReviewUpload upload) {
        if (!upload.claimedBy(registration)) {
            throw new BusinessException(PDF_UNAVAILABLE, "신청한 PDF 정보를 확인할 수 없습니다.");
        }
    }

    public record Summary(List<Applicant> registrations, Double averageSizeBytes, List<Improvement> improvements) {
    }

    public record Improvement(
            long registrationId, String noticeVersion, Instant improvementAgreedAt, Instant improvementExpiresAt,
            boolean usable
    ) {
        static Improvement from(ProfileReviewUpload upload, Instant now) {
            return new Improvement(upload.getImprovementRegistrationId(), upload.getImprovementNoticeVersion(),
                    upload.getImprovementAgreedAt(), upload.getImprovementExpiresAt(), upload.canImproveAt(now));
        }
    }

    public record Applicant(
            long id, String name, String phone, String email, Instant createdAt, long sizeBytes,
            String noticeVersion, Instant privacyAgreedAt, Instant aiReviewAgreedAt,
            Instant overseasTransferAgreedAt, Instant improvementAgreedAt,
            Instant retentionExpiresAt, Instant improvementExpiresAt,
            Transfer agreedTransfer, boolean transferCurrent
    ) {
        static Applicant from(Entry entry, EventRegistrationPolicy policy) {
            ProfileReviewRegistration row = entry.getRegistration();
            Transfer agreed = agreedTransfer(row);
            boolean current = ProfileReviewForm.NOTICE_VERSION.equals(row.getNoticeVersion())
                    && policy.matchesCurrent(agreed);
            return new Applicant(row.getId(), row.getName(), row.getPhone(), row.getEmail(), row.getCreatedAt(),
                    entry.getUpload().getSizeBytes(), row.getNoticeVersion(), row.getPrivacyAgreedAt(),
                    row.getAiReviewAgreedAt(), row.getOverseasTransferAgreedAt(), row.getImprovementAgreedAt(),
                    row.getRetentionExpiresAt(), row.getImprovementExpiresAt(), agreed, current);
        }

        private static Transfer agreedTransfer(ProfileReviewRegistration row) {
            Transfer recorded = new Transfer(row.getTransferCountries(), row.getTransferRetention());
            if (row.getOverseasTransferAgreedAt() == null || !recorded.complete()) {
                return null;
            }
            return recorded;
        }
    }

    public record Document(long id, ProfileReviewUpload upload) {
        public String filename() {
            return "profile-%d.pdf".formatted(id);
        }
    }
}
