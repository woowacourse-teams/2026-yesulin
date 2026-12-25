import { http, HttpResponse, passthrough } from "msw";
import {
  MAX_PENDING_PROFILE_REVIEW_UPLOADS, MAX_PROFILE_REVIEW_BYTES, PROFILE_REVIEW_NOTICE_VERSION,
  PROFILE_REVIEW_UPLOAD_LIMIT_MESSAGE, type ProfileReviewRegistration, type ProfileReviewUploadConsent,
} from "@/features/events/profile-review";
import { formatPhoneInput } from "@/features/events/registration-draft";
import { isEventDate, profileReviewExpiry, validProfileReviewEnd } from "@/features/events/korea-time";
import { activeReviews, adminProfileReviewHandlers, type ReviewSubmission } from "./admin-profile-review-handlers";
import { importSubmittedReview } from "./applicants/profile-import-handlers";
import { mockCurrentSession } from "./auth-handlers";
import { realMemberLinkEnabled } from "./member-link-codes";
import { validMemberId } from "./profile-member";

const route = "/api/v1/events/:eventId/profile-review-registrations";
const storage = "/mock-storage/event-profile-reviews";
const retentionMs = 24 * 60 * 60 * 1000;
export const mockProfileReviewTransfer = {
  countries: "미국 (가상 자료 테스트용)", retentionPeriod: "테스트에서는 외부로 전송하지 않습니다.",
} as const;
type Upload = { owner: string; size: number; expires: number; valid?: boolean; file?: Blob };
type Notice = ProfileReviewUploadConsent & { noticeVersion: string };
type UploadRequest = Notice & { originalFilename: string; contentType: string; size: number };
type ReviewEvent = {
  endsOn: string | null;
  registrationClosed: boolean;
  registrationCapacity: number | null;
  registrationCount: number;
  phase: string;
};

function failure(status: number, code: string, message: string) {
  return HttpResponse.json({ code, message }, { status });
}

function malformed() {
  return failure(400, "INVALID_REQUEST", "요청 값을 확인해 주세요.");
}

function present(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function invalid() {
  return failure(400, "EVENT_INVALID_INPUT", "신청 정보와 PDF를 확인해 주세요.");
}

function currentMember(request: Request) {
  if (realMemberLinkEnabled) return passthrough();
  const session = mockCurrentSession();
  if (!session) return failure(401, "AUTH_UNAUTHENTICATED", "로그인이 필요합니다.");
  if (session.role === "ADMIN") return failure(403, "AUTH_FORBIDDEN", "권한이 없습니다.");
  if (session.status !== "ACTIVE") return failure(403, "AUTH_INACTIVE_MEMBER", "인증이 필요합니다.");
  const expected = request.headers.get("X-Expected-Member-Id");
  if (!validMemberId(expected)) return malformed();
  if (expected !== String(session.memberId)) return failure(409, "EVENT_MEMBER_CHANGED", "로그인 계정이 변경되었습니다.");
  return session.memberId;
}

function agreedToCurrentNotice(form: Notice) {
  return form.privacyAgreed === true && form.aiReviewAgreed === true
    && form.overseasTransferAgreed === true && form.noticeVersion === PROFILE_REVIEW_NOTICE_VERSION;
}

function noticeError(form: Notice) {
  if (!isEventDate(form.noticeEndsOn) || !present(form.noticeVersion)
    || !present(form.noticeTransfer?.countries) || !present(form.noticeTransfer?.retentionPeriod)) return malformed();
  if (form.noticeTransfer.countries !== mockProfileReviewTransfer.countries
    || form.noticeTransfer.retentionPeriod !== mockProfileReviewTransfer.retentionPeriod) {
    return failure(409, "EVENT_CHANGED", "국외 이전 안내가 변경됐어요. 신청서를 다시 확인해 주세요.");
  }
  if (!agreedToCurrentNotice(form)) {
    return failure(400, "EVENT_INVALID_INPUT", "최신 개인정보 수집·이용, AI 점검, 국외 이전 안내에 각각 동의해 주세요.");
  }
  if (!validProfileReviewEnd(form.noticeEndsOn)) return invalid();
}

function improvementConsent(form: ProfileReviewRegistration, createdAt: string) {
  const { retentionExpiresAt, improvementExpiresAt } = profileReviewExpiry(form.noticeEndsOn);
  if (form.improvementAgreed === true) return { retentionExpiresAt, improvementAgreedAt: createdAt, improvementExpiresAt };
  return { retentionExpiresAt, improvementAgreedAt: null, improvementExpiresAt: null };
}

function validForm(form: ProfileReviewRegistration) {
  return form.name.length <= 50 && form.uploadKey.length <= 36
    && !/\p{Cc}/u.test(form.name + form.phone + form.email + form.uploadKey)
    && /^[0-9 -]{10,20}$/.test(form.phone) && /^01[016789]\d{7,8}$/.test(form.phone.replace(/\D/g, ""))
    && form.email?.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(form.email.trim());
}

async function hasPdfMarkers(file: Blob) {
  const head = await file.slice(0, 16).text();
  const tail = new TextDecoder("latin1").decode(await file.slice(-1024).arrayBuffer());
  const trailer = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(tail);
  if (!/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(head) || !trailer) return false;
  const offset = Number(trailer[1]);
  if (offset < 9 || offset >= file.size - tail.length + trailer.index) return false;
  if (tail.includes("trailer") && !/\/(?:Root|Prev)\b/.test(tail)) return false;
  const reference = await file.slice(offset, offset + 32).text();
  return /^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(reference);
}

export function profileReviewHandlers(
  published: (id: number) => ReviewEvent | undefined,
  isReview = (id: number) => Boolean(published(id)),
  receipts = new Map<string, ReviewSubmission>(),
  onAccepted?: (eventId: number, retentionExpiresAt: string) => void,
) {
  const uploads = new Map<string, Upload>();
  let nextId = 1;
  for (const { row } of receipts.values()) nextId = Math.max(nextId, row.id + 1);
  const missing = () => failure(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");

  function pendingUploadCount(member: number) {
    const now = Date.now();
    let count = 0;
    for (const [key, upload] of uploads) {
      if (upload.expires + retentionMs <= now) {
        uploads.delete(key);
        continue;
      }
      if (upload.owner.endsWith("/" + member)) count++;
    }
    return count;
  }

  function admission(id: number, owner: string, noticeEndsOn: string) {
    const event = published(id);
    if (!event) return missing();
    if (activeReviews(receipts).has(owner)) return failure(409, "EVENT_REGISTRATION_DUPLICATE", "이미 신청한 이벤트입니다.");
    const reviews = [...receipts.keys()].filter((key) => key.startsWith(id + "/")).length;
    const count = event.registrationCount + reviews;
    if (!validProfileReviewEnd(event.endsOn) || event.registrationClosed || event.phase === "ENDED"
      || (event.registrationCapacity !== null && count >= event.registrationCapacity)) {
      return failure(409, "EVENT_REGISTRATION_CLOSED", "모집이 마감되었습니다.");
    }
    if (noticeEndsOn !== event.endsOn) {
      return failure(409, "EVENT_CHANGED", "행사 종료일이 변경됐어요. 신청서를 새로 열고 보관 기간을 확인해 주세요.");
    }
  }

  return [
    ...adminProfileReviewHandlers(receipts, isReview, mockProfileReviewTransfer),
    http.post(route + "/pdf-uploads", async ({ request, params }) => {
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      const owner = params.eventId + "/" + member;
      const input = await request.json().catch(() => null) as UploadRequest | null;
      if (!input || !present(input.originalFilename) || !present(input.contentType)
        || !Number.isSafeInteger(input.size) || input.size < 1) return malformed();
      const { originalFilename, contentType, size } = input;
      const error = noticeError(input) ?? admission(Number(params.eventId), owner, input.noticeEndsOn);
      if (error) return error;
      if (!/^.+\.pdf$/i.test(originalFilename) || originalFilename.length > 255 || contentType !== "application/pdf"
        || size > MAX_PROFILE_REVIEW_BYTES) return invalid();
      if (pendingUploadCount(member) >= MAX_PENDING_PROFILE_REVIEW_UPLOADS) {
        return failure(429, "EVENT_PDF_UPLOAD_LIMIT", PROFILE_REVIEW_UPLOAD_LIMIT_MESSAGE);
      }
      const uploadKey = crypto.randomUUID();
      const expires = Date.now() + 600_000;
      uploads.set(uploadKey, { owner, size, expires });
      return HttpResponse.json({ uploadKey, method: "PUT", url: storage + "/" + uploadKey,
        expiresAt: new Date(expires).toISOString(), noticeVersion: PROFILE_REVIEW_NOTICE_VERSION,
        headers: { "Content-Type": "application/pdf", "If-None-Match": "*" } }, { status: 201 });
    }),
    http.put(storage + "/:key", async ({ request, params }) => {
      const upload = uploads.get(String(params.key));
      if (!upload || upload.expires <= Date.now() || request.headers.get("If-None-Match") !== "*"
        || request.headers.get("Content-Type") !== "application/pdf") return new HttpResponse(null, { status: 403 });
      const file = await request.blob();
      if (upload.valid !== undefined) return new HttpResponse(null, { status: 412 });
      if (file.size !== upload.size) return new HttpResponse(null, { status: 403 });
      upload.valid = false;
      upload.valid = await hasPdfMarkers(file);
      if (upload.valid) upload.file = file;
      return new HttpResponse(null, { status: 200 });
    }),
    http.post(route, async ({ request, params }) => {
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      const owner = params.eventId + "/" + member;
      const form = await request.json().catch(() => null) as ProfileReviewRegistration | null;
      if (!form || ![form.name, form.email, form.phone, form.uploadKey].every(present)) return malformed();
      const consentError = noticeError(form);
      if (consentError) return consentError;
      if (!validForm(form)) return invalid();
      const error = admission(Number(params.eventId), owner, form.noticeEndsOn);
      if (error) return error;
      const pdf = uploads.get(form.uploadKey);
      if (!pdf?.file || pdf.owner !== owner || pdf.expires <= Date.now()) return invalid();
      uploads.delete(form.uploadKey);
      const receipt = { id: nextId++, createdAt: new Date().toISOString() };
      const { name, phone, email, noticeVersion } = form;
      const row = { ...receipt, name: name.trim(), phone: formatPhoneInput(phone), email: email.trim(),
        noticeVersion, sizeBytes: pdf.size, agreedTransfer: { ...mockProfileReviewTransfer },
        privacyAgreedAt: receipt.createdAt, aiReviewAgreedAt: receipt.createdAt, overseasTransferAgreedAt: receipt.createdAt,
        ...improvementConsent(form, receipt.createdAt) };
      receipts.set(owner, { row, eventId: Number(params.eventId), file: pdf.file });
      onAccepted?.(Number(params.eventId), row.retentionExpiresAt);
      return HttpResponse.json(receipt, { status: 201 });
    }),
    http.post("/api/v1/applicants/me/profile-imports/from-profile-review", async ({ request }) => {
      if (realMemberLinkEnabled) return passthrough();
      const body = await request.json().catch(() => null) as { eventId?: number } | null;
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      if (mockCurrentSession()?.role !== "APPLICANT") return failure(403, "AUTH_FORBIDDEN", "권한이 없습니다.");
      if (!body?.eventId || body.eventId < 1 || !Number.isSafeInteger(body.eventId)) return malformed();
      const receipt = activeReviews(receipts).get(body.eventId + "/" + member);
      if (!receipt?.file) return failure(404, "EVENT_REGISTRATION_NOT_FOUND", "본인이 제출한 점검 PDF를 찾을 수 없습니다.");
      return importSubmittedReview();
    }),
    http.get(route + "/me", ({ request, params }) => {
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      const receipt = activeReviews(receipts).get(params.eventId + "/" + member);
      if (!receipt && !published(Number(params.eventId))) return missing();
      return HttpResponse.json({ id: receipt?.row.id ?? null, createdAt: receipt?.row.createdAt ?? null });
    }),
  ];
}
