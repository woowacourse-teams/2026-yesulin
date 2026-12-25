import { http, HttpResponse, passthrough } from "msw";
import {
  MAX_PENDING_PROFILE_REVIEW_UPLOADS, MAX_PROFILE_REVIEW_BYTES, PROFILE_REVIEW_NOTICE_VERSION,
  PROFILE_REVIEW_UPLOAD_LIMIT_MESSAGE, type ProfileReviewRegistration,
} from "@/features/events/profile-review";
import { formatPhoneInput } from "@/features/events/registration-draft";
import { adminProfileReviewHandlers, type ReviewSubmission } from "./admin-profile-review-handlers";
import { importSubmittedReview } from "./applicants/profile-import-handlers";
import { mockCurrentSession } from "./auth-handlers";
import { realMemberLinkEnabled } from "./member-link-codes";
import { validMemberId } from "./profile-member";

const route = "/api/v1/events/:eventId/profile-review-registrations";
const storage = "/mock-storage/event-profile-reviews";
const retentionMs = 24 * 60 * 60 * 1000;
type Upload = { owner: string; size: number; expires: number; valid?: boolean; file?: Blob };
type ReviewEvent = {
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

function validForm(form: ProfileReviewRegistration) {
  return form.privacyAgreed === true && form.aiReviewAgreed === true
    && form.noticeVersion === PROFILE_REVIEW_NOTICE_VERSION
    && form.name.length <= 50 && form.uploadKey.length <= 36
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

  function admission(id: number, owner: string) {
    const event = published(id);
    if (!event) return missing();
    if (receipts.has(owner)) return failure(409, "EVENT_REGISTRATION_DUPLICATE", "이미 신청한 이벤트입니다.");
    const reviews = [...receipts.keys()].filter((key) => key.startsWith(id + "/")).length;
    const count = event.registrationCount + reviews;
    if (event.registrationClosed || event.phase === "ENDED"
      || (event.registrationCapacity !== null && count >= event.registrationCapacity)) {
      return failure(409, "EVENT_REGISTRATION_CLOSED", "모집이 마감되었습니다.");
    }
  }

  return [
    ...adminProfileReviewHandlers(receipts, isReview),
    http.post(route + "/pdf-uploads", async ({ request, params }) => {
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      const owner = params.eventId + "/" + member;
      const input = await request.json().catch(() => null) as {
        originalFilename: string; contentType: string; size: number;
      } | null;
      if (!input || !present(input.originalFilename) || !present(input.contentType)
        || !Number.isSafeInteger(input.size) || input.size < 1) return malformed();
      const { originalFilename, contentType, size } = input;
      const error = admission(Number(params.eventId), owner);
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
      if (!form || ![form.name, form.email, form.phone, form.uploadKey, form.noticeVersion].every(present)) {
        return malformed();
      }
      if (!validForm(form)) return invalid();
      const error = admission(Number(params.eventId), owner);
      if (error) return error;
      const pdf = uploads.get(form.uploadKey);
      if (!pdf?.file || pdf.owner !== owner || pdf.expires <= Date.now()) return invalid();
      uploads.delete(form.uploadKey);
      const receipt = { id: nextId++, createdAt: new Date().toISOString() };
      const { name, phone, email, noticeVersion } = form;
      const row = { ...receipt, name: name.trim(), phone: formatPhoneInput(phone), email: email.trim(),
        noticeVersion, sizeBytes: pdf.size,
        privacyAgreedAt: receipt.createdAt, aiReviewAgreedAt: receipt.createdAt };
      receipts.set(owner, { row, eventId: Number(params.eventId), file: pdf.file });
      return HttpResponse.json(receipt, { status: 201 });
    }),
    http.post("/api/v1/applicants/me/profile-imports/from-profile-review", async ({ request }) => {
      if (realMemberLinkEnabled) return passthrough();
      const body = await request.json().catch(() => null) as { eventId?: number } | null;
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      if (mockCurrentSession()?.role !== "APPLICANT") return failure(403, "AUTH_FORBIDDEN", "권한이 없습니다.");
      if (!body?.eventId || body.eventId < 1 || !Number.isSafeInteger(body.eventId)) return malformed();
      const receipt = receipts.get(body.eventId + "/" + member);
      if (!receipt?.file) return failure(404, "EVENT_REGISTRATION_NOT_FOUND", "본인이 제출한 점검 PDF를 찾을 수 없습니다.");
      return importSubmittedReview();
    }),
    http.get(route + "/me", ({ request, params }) => {
      const member = currentMember(request);
      if (typeof member !== "number") return member;
      const receipt = receipts.get(params.eventId + "/" + member);
      if (!receipt && !published(Number(params.eventId))) return missing();
      return HttpResponse.json({ id: receipt?.row.id ?? null, createdAt: receipt?.row.createdAt ?? null });
    }),
  ];
}
