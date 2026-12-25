import { http, HttpResponse, passthrough } from "msw";
import type { AdminProfileReview, AdminProfileReviewImprovement } from "@/features/admin/types";
import { PROFILE_REVIEW_NOTICE_VERSION } from "@/features/events/profile-review";
import type { ProfileReviewTransfer } from "@/features/events/types";
import { mockCurrentSession } from "./auth-handlers";
import { realMemberLinkEnabled } from "./member-link-codes";

type ReviewSubmission = { eventId: number; row: Omit<AdminProfileReview, "transferCurrent">; file: Blob };

export class MockReviewSubmissions {
  private readonly submissions = new Map<string, ReviewSubmission>();
  private readonly retained = new Map<number, { eventId: number; consent: AdminProfileReviewImprovement }>();
  private nextId = 1;

  issueReceipt() {
    return { id: this.nextId++, createdAt: new Date().toISOString() };
  }

  active() {
    const now = Date.now();
    for (const [owner, { row, eventId }] of this.submissions) {
      if (!row.retentionExpiresAt || Date.parse(row.retentionExpiresAt) > now) continue;
      this.submissions.delete(owner);
      this.retainConsent(eventId, row);
    }
    for (const [id, { consent }] of this.retained) {
      if (consent.improvementExpiresAt && Date.parse(consent.improvementExpiresAt) <= now) this.retained.delete(id);
    }
    return this.submissions;
  }

  private retainConsent(eventId: number, row: ReviewSubmission["row"]) {
    const { id, noticeVersion, improvementAgreedAt, improvementExpiresAt } = row;
    if (!improvementAgreedAt || !improvementExpiresAt) return;
    const now = Date.now();
    const usable = noticeVersion === PROFILE_REVIEW_NOTICE_VERSION && Date.parse(improvementAgreedAt) <= now
      && Date.parse(improvementExpiresAt) > now;
    const consent = { registrationId: id, noticeVersion, improvementAgreedAt, improvementExpiresAt, usable };
    this.retained.set(id, { eventId, consent });
  }

  improvements(eventId: number) {
    this.active();
    return [...this.retained.values()].filter(item => item.eventId === eventId).map(item => item.consent)
      .sort((left, right) => left.registrationId - right.registrationId);
  }
}

const route = "/api/v1/admin/events/:eventId/profile-review-registrations";
const headers = { "Cache-Control": "no-store" };

function error(status: number, code: string, message: string) {
  return HttpResponse.json({ code, message }, { status });
}

function missing() {
  return error(404, "EVENT_REGISTRATION_NOT_FOUND", "프로필 점검 신청을 찾을 수 없습니다.");
}

function attachment(data: ArrayBuffer, type: string, filename: string) {
  return new HttpResponse(data, { headers: {
    ...headers, "Content-Type": type, "Content-Disposition": 'attachment; filename="' + filename + '"',
  } });
}

export function adminProfileReviewHandlers(
  submissions: MockReviewSubmissions, isReview: (id: number) => boolean, transfer: ProfileReviewTransfer,
) {
  function entries(id: number) {
    if (realMemberLinkEnabled) return passthrough();
    const session = mockCurrentSession();
    if (!session) return error(401, "AUTH_UNAUTHENTICATED", "로그인이 필요합니다.");
    if (session.role !== "ADMIN") return error(403, "AUTH_FORBIDDEN", "권한이 없습니다.");
    if (!isReview(id)) return error(404, "EVENT_NOT_FOUND", "점검 이벤트를 찾을 수 없습니다.");
    return [...submissions.active().values()].filter((submission) => submission.eventId === id);
  }

  return [
    http.get(route, ({ params }) => {
      const rows = entries(Number(params.eventId));
      if (!Array.isArray(rows)) return rows;
      const registrations = rows.map(({ row }) => {
        const agreedTransfer = row.overseasTransferAgreedAt && row.agreedTransfer || null;
        const transferCurrent = row.noticeVersion === PROFILE_REVIEW_NOTICE_VERSION
          && agreedTransfer?.countries === transfer.countries && agreedTransfer.retentionPeriod === transfer.retentionPeriod;
        return { ...row, agreedTransfer, transferCurrent };
      });
      let averageSizeBytes = null;
      if (rows.length) averageSizeBytes = registrations.reduce((sum, row) => sum + row.sizeBytes, 0) / rows.length;
      const improvements = submissions.improvements(Number(params.eventId));
      return HttpResponse.json({ registrations, averageSizeBytes, improvements }, { headers });
    }),
    http.get(route + "/:registrationId/pdf", async ({ params }) => {
      const rows = entries(Number(params.eventId));
      if (!Array.isArray(rows)) return rows;
      const item = rows.find(({ row }) => row.id === Number(params.registrationId));
      if (!item) return missing();
      return attachment(await item.file.arrayBuffer(), "application/pdf", "profile-" + item.row.id + ".pdf");
    }),
    http.get(route + "/archive", async ({ params }) => {
      const rows = entries(Number(params.eventId));
      if (!Array.isArray(rows)) return rows;
      if (!rows.length) return missing();
      const { zipSync } = await import("fflate");
      const files: Record<string, Uint8Array> = {};
      for (const { row, file } of rows) files["profile-" + row.id + ".pdf"] = new Uint8Array(await file.arrayBuffer());
      const zip = zipSync(files, { level: 0 });
      return attachment(new Uint8Array(zip).buffer, "application/zip", "profiles-event-" + params.eventId + ".zip");
    }),
  ];
}
