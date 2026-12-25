import { request } from "@/features/auditions/api-client";
import { safeUpload } from "@/features/files/safe-upload";
import { reportError } from "@/features/monitoring/report-error";
import { createRequestId } from "@/features/monitoring/request-id";
import {
  eventApiPaths,
  type EventBanner,
  type EventRegistrationPhotoUpload,
  type EventRegistrationWrite,
  type PublicEvent,
  type PublicEventSummary,
} from "./types";

export async function getEvents(): Promise<readonly PublicEventSummary[]> {
  const response = await request<{ readonly events: readonly PublicEventSummary[] }>(eventApiPaths.list);
  return response.events;
}

export function getEvent(eventId: number | string): Promise<PublicEvent> {
  return request<PublicEvent>(eventApiPaths.detail(eventId));
}

export async function getEventBanners(): Promise<readonly EventBanner[]> {
  const response = await request<{ readonly banners: readonly EventBanner[] }>(eventApiPaths.banners);
  return response.banners;
}

const REGISTRATION_TIMEOUT_MS = 15_000;

export async function registerForEvent(eventId: number | string, write: EventRegistrationWrite, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const traceId = createRequestId();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => expireRegistration(controller, traceId), REGISTRATION_TIMEOUT_MS);
  try {
    return await submitRegistration(eventId, write, controller.signal, traceId);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

function expireRegistration(controller: AbortController, traceId: string) {
  const error = new DOMException("신청 응답 시간 초과", "TimeoutError");
  controller.abort(error);
  reportError(error, { feature: "events", operation: "register_timeout", requestId: traceId });
}

async function waitForRegistration<T>(response: Promise<T>, signal: AbortSignal) {
  let abort!: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  try {
    return await Promise.race([response, interrupted]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function submitRegistration(eventId: number | string, write: EventRegistrationWrite, signal: AbortSignal, traceId: string) {
  let status: number | undefined;
  const response = request<{ readonly id: number }>(eventApiPaths.registrations(eventId), {
    method: "POST", body: JSON.stringify(write), signal, headers: { "X-Request-Id": traceId },
  }, (_, httpStatus) => { status = httpStatus; });
  const receipt = await waitForRegistration(response, signal).catch((cause: unknown) => {
    if (status === undefined) throw cause;
    return null;
  });
  signal.throwIfAborted();
  if (status === 201 && receipt && Number.isSafeInteger(receipt.id) && receipt.id > 0) return receipt;
  const error = new Error("신청 결과를 확인하지 못했어요.");
  reportError(error, { feature: "events", operation: "register_response", status, requestId: traceId });
  throw error;
}

/**
 * 줄인 프로필 사진을 비공개 경로로 바로 올리고 업로드 키를 준다. 신청을 보낼 때 서버가 이 키로 사진을 확정한다.
 * 로그인 없이 쓰는 화면이라 인증 전용 업로드 진단 API는 호출하지 않는다.
 */
export async function uploadEventRegistrationPhoto(
  eventId: number | string,
  photo: Blob,
  options: { readonly signal?: AbortSignal; readonly incidentId?: string } = {},
): Promise<string> {
  let uploadKey = "";
  await safeUpload({
    flow: "EVENT_IMAGE",
    source: photo,
    signal: options.signal,
    createIncidentId: options.incidentId ? () => options.incidentId! : undefined,
    originalFilename: "profile-photo.jpg",
    requestUpload: async (metadata, context) => {
      const upload = await request<EventRegistrationPhotoUpload>(eventApiPaths.registrationPhotoUploads(eventId), {
        method: "POST",
        signal: options.signal,
        headers: { "X-Request-Id": context.incidentId },
        body: JSON.stringify({ contentType: metadata.contentType, size: metadata.size }),
      });
      uploadKey = upload.uploadKey;
      return { fileId: 0, uploadUrl: upload.url, method: upload.method, headers: upload.headers };
    },
    completeUpload: async () => {},
  });
  return uploadKey;
}
