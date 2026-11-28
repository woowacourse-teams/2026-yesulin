package art.yesulin.audit.application;

import art.yesulin.audit.domain.AuditApplicant;
import art.yesulin.audit.domain.AuditApplicantStatus;
import art.yesulin.audit.domain.AuditDecision;
import art.yesulin.audit.domain.AuditMatchStatus;
import art.yesulin.pdfextraction.domain.DocumentPreviewStatus;

public record AuditApplicantView(
        String id,
        String jobId,
        String originalFilename,
        String title,
        String applicantName,
        String roleId,
        AuditMatchStatus matchStatus,
        String matchEvidence,
        String memo,
        AuditDecision decision,
        AuditApplicantStatus processingStatus,
        DocumentPreviewStatus previewStatus
) {

    public static AuditApplicantView of(AuditApplicant entry, DocumentPreviewStatus previewStatus) {
        return new AuditApplicantView(entry.getId(), entry.getJobId(), entry.getOriginalFilename(), entry.getTitle(),
                entry.getApplicantName(), entry.getRoleId(), entry.getMatchStatus(), entry.getMatchEvidence(),
                entry.getMemo(), entry.getDecision(), entry.getProcessingStatus(), previewStatus);
    }
}
