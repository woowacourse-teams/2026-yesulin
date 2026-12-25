import { request } from "@/features/auditions/api-client";
import { reportUploadDiagnostic } from "@/features/files/upload-diagnostics";
import { safeUpload } from "@/features/files/safe-upload";
import type { ProfileReviewTransfer } from "./types";

export const MAX_PROFILE_REVIEW_BYTES = 25 * 1024 * 1024;
export const MAX_PENDING_PROFILE_REVIEW_UPLOADS = 5;
export const PROFILE_REVIEW_UPLOAD_LIMIT_MESSAGE =
  `임시 PDF 업로드 한도(${MAX_PENDING_PROFILE_REVIEW_UPLOADS}개)에 도달했어요. 임시 파일이 정리된 뒤 다시 시도해 주세요.`;
export const PROFILE_REVIEW_NOTICE_VERSION = "profile-review-v2";

export type ProfileReviewContext = {
  readonly eventId: number;
  readonly expectedMemberId: number;
};

export type ProfileReviewRegistration = {
  readonly uploadKey: string;
  readonly name: string;
  readonly phone: string;
  readonly email: string;
  readonly noticeVersion: string;
  readonly noticeEndsOn: string;
  readonly noticeTransfer: ProfileReviewTransfer;
  readonly privacyAgreed: boolean;
  readonly aiReviewAgreed: boolean;
  readonly overseasTransferAgreed: boolean;
  readonly improvementAgreed?: boolean;
};

export type ProfileReviewUploadConsent = Pick<ProfileReviewRegistration,
  "noticeEndsOn" | "noticeTransfer" | "privacyAgreed" | "aiReviewAgreed" | "overseasTransferAgreed">;

type UploadTarget = {
  readonly uploadKey: string;
  readonly url: string;
  readonly method: "PUT";
  readonly headers: Readonly<Record<string, string>>;
  readonly expiresAt: string;
  readonly noticeVersion: string;
};

export type ProfileReviewReceipt = { readonly id: number; readonly createdAt: string };
type MyRegistration = ProfileReviewReceipt | { readonly id: null; readonly createdAt: null };

export function reviewHeaders({ expectedMemberId }: Pick<ProfileReviewContext, "expectedMemberId">) {
  return { "X-Expected-Member-Id": String(expectedMemberId) };
}

function path({ eventId }: ProfileReviewContext) {
  return `/v1/events/${eventId}/profile-review-registrations`;
}

export function profileReviewPdfError(file: File) {
  if (file.name.length > 255 || !/^.+\.pdf$/i.test(file.name)
    || /\p{Cc}/u.test(file.name)
    || (file.type && file.type !== "application/pdf")
    || !file.size || file.size > MAX_PROFILE_REVIEW_BYTES) {
    return "프로필은 25MB 이하 PDF 한 개만 올릴 수 있어요. 파일명은 255자 이내로 지정해 주세요.";
  }
}

function uploadConsentFields(consent: ProfileReviewUploadConsent) {
  const { noticeEndsOn, noticeTransfer, privacyAgreed, aiReviewAgreed, overseasTransferAgreed } = consent;
  const { countries, retentionPeriod } = noticeTransfer;
  return {
    noticeVersion: PROFILE_REVIEW_NOTICE_VERSION, noticeEndsOn, noticeTransfer: { countries, retentionPeriod },
    privacyAgreed, aiReviewAgreed, overseasTransferAgreed,
  };
}

export async function uploadProfileReviewPdf(
  review: ProfileReviewContext, file: File, consent: ProfileReviewUploadConsent, signal?: AbortSignal,
) {
  const error = profileReviewPdfError(file);
  if (error) throw new Error(error);
  let key = "";
  await safeUpload({
    flow: "EVENT_PROFILE_PDF",
    source: file,
    reportDiagnostic: reportUploadDiagnostic,
    originalFilename: file.name,
    signal,
    requestUpload: async ({ originalFilename, size }, { incidentId }) => {
      const target = await request<UploadTarget>(`${path(review)}/pdf-uploads`, {
        method: "POST", signal, headers: { ...reviewHeaders(review), "X-Request-Id": incidentId },
        body: JSON.stringify({ originalFilename, size, contentType: "application/pdf", ...uploadConsentFields(consent) }),
      });
      if (target.noticeVersion !== PROFILE_REVIEW_NOTICE_VERSION || !target.uploadKey
        || target.method !== "PUT" || new Headers(target.headers).get("If-None-Match") !== "*") {
        throw new Error("최신 신청 안내와 업로드 정보를 확인해 주세요.");
      }
      key = target.uploadKey;
      return { fileId: 0, uploadUrl: target.url, method: target.method, headers: target.headers };
    },
    completeUpload: async () => {},
  });
  return key;
}

export async function registerForProfileReview(review: ProfileReviewContext, form: ProfileReviewRegistration, signal?: AbortSignal) {
  let status: number | undefined;
  const receipt = await request<ProfileReviewReceipt>(path(review), {
    method: "POST", signal, headers: reviewHeaders(review), body: JSON.stringify(form),
  }, (_, code) => { status = code; });
  if (status !== 201 || !validReceipt(receipt)) {
    throw new Error("신청 결과를 확인하지 못했어요.");
  }
  return receipt;
}

function validReceipt(receipt: MyRegistration) {
  return Number.isSafeInteger(receipt?.id) && receipt.id !== null && receipt.id > 0
    && typeof receipt.createdAt === "string" && Number.isFinite(Date.parse(receipt.createdAt));
}

export async function getMyProfileReviewRegistration(review: ProfileReviewContext, signal?: AbortSignal) {
  const result = await request<MyRegistration>(`${path(review)}/me`, { signal, headers: reviewHeaders(review), cache: "no-store" });
  if (result?.id === null && result.createdAt === null) return result;
  if (validReceipt(result)) return result;
  throw new Error("신청 내역을 확인하지 못했어요.");
}
