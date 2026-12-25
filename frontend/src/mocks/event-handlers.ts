import { eventBankAccountProblem } from "@/features/events/bank-account";
import { businessCardProfileUrlProblem } from "@/features/events/business-card";
import { consumeMockMemberLinkCode, invalidMemberLinkCode, realMemberLinkEnabled } from "./member-link-codes";
import { delay, http, HttpResponse, passthrough } from "msw";
import type { AdminEvent, AdminEventBusinessCard, AdminEventRegistration, AdminEventStatus, AdminEventWrite } from "@/features/admin/types";
import { MAX_EVENT_DETAIL_IMAGES, registrationClosedMessage } from "@/features/events/types";
import type { EventBanner, EventPhase, EventRegistrationStatus, EventRegistrationWrite, PublicEvent, PublicEventSummary } from "@/features/events/types";
import { mockSessionRole } from "./auth-handlers";
import { MockReviewSubmissions } from "./admin-profile-review-handlers";
import { lastProfileReviewDay, validProfileReviewEnd } from "@/features/events/korea-time";
import { mockProfileReviewTransfer, profileReviewHandlers } from "./profile-review-handlers";
import { cleanRegistrationWrite, EVENT_BODY_MAX_LENGTH } from "@/features/events/draft";
import {
  invalidCareerMonth, invalidRegistration, registrationInput, sameRegistration, validRegistrationRequest, type RegistrationInput,
} from "./event-registration-input";

/**
 * 이벤트 화면과 운영자 이벤트 관리 확인용 메모리 목. 운영자가 공개한 글만 이벤트 화면에 보이고, 배너를 켠 글은 노출 종료일까지
 * 메인 배너에도 보인다. 참가 신청서를 켠 글은 로그인 없이 신청을 받고 운영자가 신청자를 본다. 새로고침하면 초기화된다.
 */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

// 실제 회원 코드를 쓰는 환경에서는 신청·사진·QR·운영 관리도 같은 백엔드에 저장한다.
const realEventsEnabled = realMemberLinkEnabled;
const MOCK_STORAGE = "/mock-storage/event-images";
const mockImages = new Map<string, Blob>();
const cardVisits = new Map<number, string[]>();
const now = new Date().toISOString();

const events: Mutable<AdminEvent>[] = [
  {
    id: 1,
    title: "예술in 1기 서포터즈 모집",
    summary: "1기 서포터즈 모집을 마쳤어요. 함께해 주신 분들께 감사드려요.",
    body: "예술in과 함께 공연예술 오디션 소식을 알릴 1기 서포터즈를 모집했어요.\n\n· 신청 마감: 10월 16일\n· 활동 혜택: 활동을 마치면 3만 원 상당 기프티콘\n\n다음 기수 모집도 이곳에서 알려 드릴게요.",
    detailBody: null,
    detailImageUrls: [],
    startsOn: null,
    endsOn: "2026-10-16",
    applyUrl: "https://forms.gle/5g4qGphqcugfMYFc6",
    applyLabel: "서포터즈 신청하기",
    registrationEnabled: false,
    registrationType: "EXTERNAL",
    registrationCapacity: null,
    registrationCount: 0,
    registrationClosed: false,
    registrationStatus: "DISABLED",
    registrationNotice: null,
    registrationConfirmationEnabled: false,
    registrationConfirmationMessage: null,
    businessCardClosesAt: null,
    coverImageUrl: null,
    banner: { enabled: false, desktopImageUrl: null, mobileImageUrl: null, alt: null, endsOn: null, order: 0 },
    bannerVisible: false,
    status: "PUBLISHED",
    phase: "ENDED",
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 2,
    title: "월요살롱 vol.1 배우·제작자 교류의 밤",
    summary: "공연 없는 월요일, 샤로수길 남극장에서 배우와 공연 제작자가 만나요.",
    body: "극장이 쉬는 월요일 저녁, 배우와 공연을 만드는 사람들이 한자리에 모여요.\n\n· 일시: 11월 9일(월) 17:00~19:00\n· 장소: 남극장 (서울 관악로14나길 13, 4층)\n· 참가비 무료, 저녁 식사(피자) 제공",
    detailBody: null,
    detailImageUrls: [],
    startsOn: null,
    endsOn: "2026-11-09",
    applyUrl: null,
    applyLabel: "참가 신청하기",
    registrationEnabled: true,
    registrationType: "GENERAL",
    registrationCapacity: null,
    registrationCount: 0,
    registrationClosed: false,
    registrationStatus: "OPEN",
    registrationNotice: "노쇼 방지를 위해 보증금 5,000원을 받습니다. 11월 9일 현장에 오시면 그대로 돌려드립니다.\n입금 계좌: (추후 안내)",
    registrationConfirmationEnabled: true,
    registrationConfirmationMessage: "참가 신청 후 신청서 위의 보증금 안내를 확인해 주세요.\n행사 소식은 남겨 주신 휴대폰 번호로 안내합니다.",
    businessCardClosesAt: "2026-11-02T00:00:00.000Z",
    coverImageUrl: null,
    banner: { enabled: false, desktopImageUrl: null, mobileImageUrl: null, alt: null, endsOn: null, order: 0 },
    bannerVisible: false,
    status: "PUBLISHED",
    phase: "ONGOING",
    createdAt: now,
    updatedAt: now,
  },
];

let nextEventId = Math.max(...events.map((event) => event.id)) + 1;
let nextRegistrationId = 1;
const registrations: AdminEventRegistration[] = [];
const registrationSources = new Map<number, { eventId: number; requestId?: string; photoKey?: string }>();
const photoUploads = new Map<string, "issued" | "uploaded" | "claimed">();

const apiError = (status: number, code: string, message: string) =>
  HttpResponse.json({ code, message }, { status });

function rejectNonAdmin() {
  const role = mockSessionRole();
  if (!role) return apiError(401, "AUTH_UNAUTHENTICATED", "로그인이 필요합니다.");
  if (role !== "ADMIN") return apiError(403, "AUTH_FORBIDDEN", "접근 권한이 없습니다.");
  return null;
}

/** 서버처럼 한국 날짜로 단계와 배너 노출을 다시 계산한다. */
function koreaToday(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function phaseOf(event: AdminEvent, today: string): EventPhase {
  if (event.startsOn && today < event.startsOn) return "UPCOMING";
  if (event.endsOn && today > event.endsOn) return "ENDED";
  return "ONGOING";
}

const MAX_BANNERS = 5;

function isPublic(event: AdminEvent) {
  return event.status === "PUBLISHED";
}

/** 서버처럼 공개 중·배너 켬·노출 종료일 전인 후보를 순서대로 줄 세워 앞의 5개만 메인에 보인다. */
function shownBanners(today: string): readonly AdminEvent[] {
  return events
    .filter((event) => isPublic(event) && event.banner.enabled && (!event.banner.endsOn || today <= event.banner.endsOn))
    .sort((left, right) => left.banner.order - right.banner.order || right.id - left.id)
    .slice(0, MAX_BANNERS);
}

function refreshed(event: Mutable<AdminEvent>): AdminEvent {
  const today = koreaToday();
  event.phase = phaseOf(event, today);
  event.registrationCount = countOf(event.id);
  event.registrationStatus = registrationStatusOf(event);
  event.bannerVisible = shownBanners(today).some((shown) => shown.id === event.id);
  return { ...event, hasRetainedImprovements: reviews.improvements(event.id).length > 0 };
}

function toSummary(event: AdminEvent): PublicEventSummary {
  return {
    id: event.id,
    title: event.title,
    summary: event.summary,
    startsOn: event.startsOn,
    endsOn: event.endsOn,
    phase: event.phase,
    coverImageUrl: event.coverImageUrl,
    registrationStatus: registrationStatusOf(event),
  };
}

const reviews = new MockReviewSubmissions();
const reviewEndLimits = new Map<number, string>();

function recordReviewLimit(eventId: number, retentionExpiresAt: string) {
  const limit = lastProfileReviewDay(retentionExpiresAt);
  const previous = reviewEndLimits.get(eventId);
  if (!previous || previous > limit) reviewEndLimits.set(eventId, limit);
}

function countOf(eventId: number): number {
  return generalCount(eventId) + [...reviews.active().values()].filter((review) => review.eventId === eventId).length;
}

function generalCount(eventId: number): number {
  return registrations.filter((registration) => registrationSources.get(registration.id)?.eventId === eventId).length;
}

function registrationStatusOf(event: AdminEvent): EventRegistrationStatus {
  if (!isPublic(event) || event.registrationType === "EXTERNAL") return "DISABLED";
  const limit = reviewEndLimits.get(event.id);
  if (event.phase === "ENDED" || (event.registrationType === "PROFILE_REVIEW" && limit && koreaToday() > limit)) return "ENDED";
  if (event.registrationClosed) return "CLOSED";
  if (event.registrationCapacity !== null && countOf(event.id) >= event.registrationCapacity) return "FULL";
  if (event.registrationType === "PROFILE_REVIEW" && !validProfileReviewEnd(event.endsOn)) return "DISABLED";
  return "OPEN";
}

function acceptsRegistrations(event: AdminEvent): boolean {
  return registrationStatusOf(event) === "OPEN";
}

function toPublic(event: AdminEvent): PublicEvent {
  return {
    ...toSummary(event),
    ...reviewNotice(event),
    body: event.body,
    detailBody: event.detailBody,
    detailImageUrls: event.detailImageUrls,
    applyUrl: event.applyUrl,
    applyLabel: event.applyLabel,
    registrationEnabled: event.registrationEnabled,
    registrationType: event.registrationType,
    registrationOpen: acceptsRegistrations(event),
    registrationCapacity: event.registrationCapacity,
    registrationCount: countOf(event.id),
    registrationClosed: event.registrationClosed,
    registrationNotice: event.registrationNotice,
    registrationConfirmationEnabled: event.registrationConfirmationEnabled,
    registrationConfirmationMessage: event.registrationConfirmationMessage,
    registrationBankAccount: event.registrationBankAccount ?? null,
    businessCardClosesAt: event.businessCardClosesAt,
    businessCardOpen: acceptsBusinessCards(event),
  };
}

function reviewNotice(event: AdminEvent) {
  if (event.registrationType !== "PROFILE_REVIEW") return {};
  return { profileReviewTransfer: mockProfileReviewTransfer };
}

function acceptsBusinessCards(event: AdminEvent): boolean {
  return event.registrationType === "GENERAL" && acceptsRegistrations(event) && (!event.businessCardClosesAt || Date.now() < Date.parse(event.businessCardClosesAt));
}

function previousRegistration(eventId: number, requestId?: string) {
  if (!requestId) return;
  return registrations.find(({ id }) => {
    const source = registrationSources.get(id);
    return source?.eventId === eventId && source.requestId === requestId;
  });
}

function refusal(event: AdminEvent, input: RegistrationInput, privacyAgreed: boolean) {
  if (!acceptsRegistrations(event)) return apiError(409, "EVENT_REGISTRATION_CLOSED", registrationClosedMessage(registrationStatusOf(event)));
  if (!privacyAgreed) return consentRequired();
  if (registrations.some((item) => registrationSources.get(item.id)?.eventId === event.id && item.phone === input.phone)) {
    return apiError(409, "EVENT_REGISTRATION_DUPLICATE", "이미 이 휴대폰 번호로 신청했습니다.");
  }
  if (input.businessCardRequested && !acceptsBusinessCards(event)) {
    return apiError(409, "EVENT_BUSINESS_CARD_CLOSED", "프로필 명함 제작 신청 기간이 끝났습니다. 명함 희망을 끄고 신청해 주십시오.");
  }
}

function consentRequired() {
  return apiError(400, "EVENT_INVALID_INPUT", "개인정보 수집·이용에 동의해 주세요.");
}

function newBusinessCard(requested: boolean): AdminEventBusinessCard | null {
  if (!requested) return null;
  const publicId = crypto.randomUUID();
  return { publicId, url: `${window.location.origin}/events/cards/${publicId}`, profileUrl: null, memberId: null };
}

function saveRegistration(eventId: number, input: RegistrationInput, write: EventRegistrationWrite) {
  const photoKey = (input.businessCardRequested && write.photoUploadKey) || undefined;
  if (photoKey && photoUploads.get(photoKey) !== "uploaded") {
    return apiError(400, "EVENT_INVALID_INPUT", "사진을 찾을 수 없습니다. 다시 올려 주세요.");
  }
  const id = nextRegistrationId++;
  registrations.push({
    ...input, id, createdAt: new Date().toISOString(), businessCard: newBusinessCard(input.businessCardRequested),
    paymentStatus: "PENDING", paymentConfirmedAt: null,
  });
  registrationSources.set(id, { eventId, requestId: write.requestId?.toLowerCase(), photoKey });
  if (photoKey) photoUploads.set(photoKey, "claimed");
  return HttpResponse.json({ id }, { status: 201 });
}

function removeRegistration(index: number) {
  const [{ id }] = registrations.splice(index, 1);
  const photoKey = registrationSources.get(id)?.photoKey;
  registrationSources.delete(id);
  if (!photoKey) return;
  photoUploads.delete(photoKey);
  mockImages.delete(photoKey);
}

function register(event: AdminEvent, write: EventRegistrationWrite) {
  if (write.requestId && !write.privacyAgreed) return consentRequired();
  const previous = previousRegistration(event.id, write.requestId?.toLowerCase());
  const input = registrationInput(write, MOCK_STORAGE);
  if (!previous) {
    const error = refusal(event, input, write.privacyAgreed);
    if (error) return error;
  }
  const invalid = invalidRegistration(input, koreaToday());
  if (invalid) return apiError(400, "EVENT_INVALID_INPUT", invalid);
  if (!previous) return saveRegistration(event.id, input, write);
  if (!sameRegistration(previous, input)) {
    return apiError(409, "EVENT_REGISTRATION_REQUEST_MISMATCH", "처음 제출한 신청 내용과 다릅니다.");
  }
  return HttpResponse.json({ id: previous.id }, { status: 201 });
}

function toBanner(event: AdminEvent): EventBanner {
  return {
    eventId: event.id,
    title: event.title,
    alt: event.banner.alt ?? "",
    desktopImageUrl: event.banner.desktopImageUrl ?? "",
    mobileImageUrl: event.banner.mobileImageUrl ?? "",
  };
}

function invalidWrite(write: AdminEventWrite, event?: AdminEvent): string | null {
  if (!["EXTERNAL", "GENERAL", "PROFILE_REVIEW"].includes(write.registrationType)) return "신청 방식을 확인해 주세요.";
  if (event && (write.registrationType === "PROFILE_REVIEW") !== (event.registrationType === "PROFILE_REVIEW")) {
    if (event.status === "PUBLISHED") return "신청 방식을 변경하려면 먼저 이벤트를 숨겨 주세요.";
    if (countOf(event.id)) return "기존 신청자가 있어 신청 방식을 변경할 수 없습니다.";
    if (reviews.improvements(event.id).length) return "품질 개선용 PDF를 모두 파기한 뒤 신청 방식을 변경할 수 있어요.";
  }
  if (!write.title?.trim() || !write.body?.trim()) return "제목과 본문은 필수입니다.";
  if ((write.body?.length ?? 0) > EVENT_BODY_MAX_LENGTH || (write.detailBody?.length ?? 0) > EVENT_BODY_MAX_LENGTH) {
    return `개요와 상세 설명은 ${EVENT_BODY_MAX_LENGTH}자 이내여야 합니다.`;
  }
  const detailUrls = write.detailImageUrls ?? [];
  if (detailUrls.length > MAX_EVENT_DETAIL_IMAGES || detailUrls.some((url) => !url?.trim()) || new Set(detailUrls).size !== detailUrls.length) return "상세 이미지 개수와 중복을 확인해 주세요.";
  if (write.startsOn && write.endsOn && write.endsOn < write.startsOn) return "종료일은 시작일보다 앞설 수 없습니다.";
  const limit = event && reviewEndLimits.get(event.id);
  if (write.registrationType === "PROFILE_REVIEW" && limit && write.endsOn && write.endsOn > limit) {
    return `기존 신청의 기본 보관 기한(${limit})을 넘겨 모집하려면 새 이벤트를 만들어 주세요.`;
  }
  if (write.applyUrl && !/^https?:\/\//i.test(write.applyUrl)) return "신청 링크는 http:// 또는 https://로 시작하는 주소여야 합니다.";
  if (write.registrationCapacity != null && (!Number.isInteger(write.registrationCapacity) || write.registrationCapacity < 1 || write.registrationCapacity > 2147483647)) return "모집 정원은 1명 이상의 정수여야 합니다.";
  if (write.registrationEnabled && write.registrationConfirmationEnabled) {
    if (!write.registrationConfirmationMessage?.trim()) return "신청 전 팝업 안내 내용을 입력해 주세요.";
    if (write.registrationConfirmationMessage.length > 2000) return "신청 전 팝업 안내는 2000자 이내여야 합니다.";
  }
  const bankProblem = write.registrationEnabled && write.registrationConfirmationEnabled ? eventBankAccountProblem(write.registrationBankAccount) : null;
  if (bankProblem) return bankProblem;
  const banner = write.banner;
  if (banner?.enabled && (!banner.desktopImageUrl || !banner.mobileImageUrl || !banner.alt?.trim())) {
    return "배너를 노출하려면 PC·모바일 배너 이미지와 대체 문구가 모두 필요합니다.";
  }
  return null;
}

function markUpdated(event: Mutable<AdminEvent>) {
  const next = Math.max(Date.now(), Date.parse(event.updatedAt) + 1);
  event.updatedAt = new Date(next).toISOString();
}

function isStale(event: AdminEvent, expected: string | null | undefined) {
  if (expected == null) return event.registrationType === "PROFILE_REVIEW";
  return expected !== event.updatedAt;
}

function eventChanged() {
  return apiError(409, "EVENT_CHANGED", "이벤트가 변경됐어요. 최신 상태를 확인한 뒤 다시 시도해 주세요.");
}

function apply(target: Mutable<AdminEvent>, write: AdminEventWrite) {
  target.title = write.title.trim();
  target.summary = write.summary?.trim() || null;
  target.body = write.body.trim();
  target.detailBody = write.detailBody?.trim() || null;
  target.detailImageUrls = [...(write.detailImageUrls ?? [])];
  target.startsOn = write.startsOn || null;
  target.endsOn = write.endsOn || null;
  target.applyUrl = write.applyUrl?.trim() || null;
  target.registrationType = write.registrationType;
  target.registrationEnabled = write.registrationEnabled;
  target.registrationCapacity = write.registrationCapacity ?? null;
  target.registrationNotice = write.registrationNotice?.trim() || null;
  target.registrationConfirmationEnabled = target.registrationEnabled && Boolean(write.registrationConfirmationEnabled);
  target.registrationConfirmationMessage = target.registrationConfirmationEnabled ? write.registrationConfirmationMessage?.trim().replace(/\r\n?/g, "\n") || null : null;
  target.registrationBankAccount = target.registrationConfirmationEnabled && write.registrationBankAccount ? {
    bankName: write.registrationBankAccount.bankName.trim(), accountNumber: write.registrationBankAccount.accountNumber.trim(), accountHolder: write.registrationBankAccount.accountHolder.trim(),
  } : null;
  target.businessCardClosesAt = target.registrationEnabled ? write.businessCardClosesAt || null : null;
  target.applyLabel = write.applyLabel?.trim() || null;
  if (!target.applyUrl && write.registrationType === "EXTERNAL") target.applyLabel = null;
  target.coverImageUrl = write.coverImageUrl || null;
  target.banner = {
    enabled: Boolean(write.banner?.enabled),
    desktopImageUrl: write.banner?.desktopImageUrl || null,
    mobileImageUrl: write.banner?.mobileImageUrl || null,
    alt: write.banner?.alt?.trim() || null,
    endsOn: write.banner?.endsOn || null,
    order: write.banner?.order ?? 0,
  };
  markUpdated(target);
}

const published = () => events.filter(isPublic).map(refreshed);

function createDraft(write: AdminEventWrite) {
  const createdAt = new Date().toISOString();
  const created: Mutable<AdminEvent> = {
    ...events[0], id: nextEventId++, status: "PENDING", registrationClosed: false, createdAt, updatedAt: createdAt,
  };
  apply(created, write);
  events.push(created);
  return HttpResponse.json(refreshed(created), { status: 201 });
}

function checkWriteRoute(input: AdminEventWrite, review: boolean, event?: AdminEvent) {
  if ((input.registrationType === "PROFILE_REVIEW") !== review) {
    return apiError(400, "EVENT_INVALID_INPUT", "신청 방식에 맞는 저장 경로를 사용해 주세요.");
  }
  if (!input.registrationType && event?.registrationType === "PROFILE_REVIEW") {
    return apiError(400, "EVENT_INVALID_INPUT", "AI 프로필 점검 리포트를 수정하려면 신청 방식을 지정해 주세요.");
  }
}

async function saveDraft(request: Request, review: boolean, eventId?: number) {
  if (realEventsEnabled) return passthrough();
  await delay(150);
  const rejected = rejectNonAdmin();
  if (rejected) return rejected;
  const input = await request.json().catch(() => null) as AdminEventWrite | null;
  if (typeof input?.registrationEnabled !== "boolean" || typeof input.registrationConfirmationEnabled !== "boolean") {
    return apiError(400, "INVALID_REQUEST", "이벤트 입력을 확인해 주세요.");
  }
  const event = events.find((candidate) => candidate.id === eventId);
  if (eventId !== undefined && !event) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
  return applyDraft(input, review, event);
}

function applyDraft(input: AdminEventWrite, review: boolean, event?: Mutable<AdminEvent>) {
  const wrongRoute = checkWriteRoute(input, review, event);
  if (wrongRoute) return wrongRoute;
  const write = cleanRegistrationWrite(input);
  const invalid = invalidWrite(write, event);
  if (invalid) return apiError(400, "EVENT_INVALID_INPUT", invalid);
  if (!event) return createDraft(write);
  apply(event, write);
  return HttpResponse.json(refreshed(event));
}

export const eventHandlers = [
  ...profileReviewHandlers((id) => {
    const match = published().find((event) => event.id === id && event.registrationType === "PROFILE_REVIEW");
    if (!match) return;
    const registrationClosed = match.registrationClosed || match.registrationStatus === "ENDED";
    return { ...match, registrationClosed, registrationCount: generalCount(id) };
  }, (id) => events.some((event) => event.id === id && event.registrationType === "PROFILE_REVIEW"), reviews, recordReviewLimit),
  http.get("/api/v1/public/events", async () => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    return HttpResponse.json({ events: published().sort((left, right) => right.id - left.id).map(toSummary) });
  }),

  // `:eventId`보다 먼저 둬야 `banners`를 이벤트 번호로 읽지 않는다.
  http.get("/api/v1/public/events/banners", async () => {
    if (realEventsEnabled) return passthrough();
    await delay(80);
    return HttpResponse.json({ banners: shownBanners(koreaToday()).map(toBanner) });
  }),

  http.get("/api/v1/public/events/:eventId", async ({ params }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const event = published().find((candidate) => candidate.id === Number(params.eventId));
    return event ? HttpResponse.json(toPublic(event)) : apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
  }),

  http.post("/api/v1/public/events/:eventId/registrations/photo-uploads", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const event = published().find((candidate) => candidate.id === Number(params.eventId));
    if (!event || event.registrationType === "PROFILE_REVIEW") return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    if (!acceptsRegistrations(event)) return apiError(409, "EVENT_REGISTRATION_CLOSED", registrationClosedMessage(registrationStatusOf(event)));
    if (!acceptsBusinessCards(event)) return apiError(409, "EVENT_BUSINESS_CARD_CLOSED", "프로필 명함 제작 신청 기간이 끝났습니다. 명함 희망을 끄고 신청해 주십시오.");
    const upload = await request.json() as { readonly contentType: string; readonly size: number };
    if (!["image/jpeg", "image/png", "image/webp"].includes(upload.contentType)) {
      return apiError(400, "EVENT_INVALID_INPUT", "사진은 JPG·PNG·WebP만 올릴 수 있습니다.");
    }
    if (upload.size <= 0 || upload.size > 5 * 1024 * 1024) return apiError(400, "EVENT_INVALID_INPUT", "사진은 5MB까지 올릴 수 있습니다.");
    const key = crypto.randomUUID();
    photoUploads.set(key, "issued");
    return HttpResponse.json({
      url: `${MOCK_STORAGE}/${key}`,
      method: "PUT",
      headers: { "Content-Type": upload.contentType, "If-None-Match": "*" },
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      uploadKey: key,
    }, { status: 201 });
  }),

  http.post("/api/v1/public/events/:eventId/registrations", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const write = await request.json().catch(() => null) as EventRegistrationWrite | null;
    if (!write || !validRegistrationRequest(write)) return apiError(400, "INVALID_REQUEST", "신청 입력을 확인해 주세요.");
    if (invalidCareerMonth(write)) return apiError(400, "EVENT_INVALID_INPUT", "경력 시기는 연월(예: 2026-03)로 적어 주세요.");
    await delay(150);
    const event = published().find((candidate) => candidate.id === Number(params.eventId));
    if (!event || event.registrationType === "PROFILE_REVIEW") return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    return register(event, write);
  }),

  http.patch("/api/v1/admin/events/:eventId/registration-status", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin(); if (rejected) return rejected;
    const event = events.find((item) => item.id === Number(params.eventId));
    if (!event) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    const write = await request.json() as { closed: boolean };
    if (typeof write.closed !== "boolean" || event.registrationType === "EXTERNAL") return apiError(400, "EVENT_INVALID_INPUT", "모집 상태를 확인해 주세요.");
    event.registrationClosed = write.closed;
    markUpdated(event);
    return HttpResponse.json(refreshed(event));
  }),

  http.patch("/api/v1/admin/events/:eventId/registrations/:registrationId/payment-status", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin(); if (rejected) return rejected;
    if (!events.some((item) => item.id === Number(params.eventId))) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    const index = registrations.findIndex((item) => item.id === Number(params.registrationId) && registrationSources.get(item.id)?.eventId === Number(params.eventId));
    if (index < 0) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "참가 신청을 찾을 수 없습니다.");
    const write = await request.json() as { paymentStatus: "PENDING" | "CONFIRMED" };
    if (!["PENDING", "CONFIRMED"].includes(write.paymentStatus)) return apiError(400, "EVENT_INVALID_INPUT", "입금 상태를 선택해 주세요.");
    const current = registrations[index];
    if (current.paymentStatus !== write.paymentStatus) registrations[index] = { ...current, paymentStatus: write.paymentStatus, paymentConfirmedAt: write.paymentStatus === "CONFIRMED" ? new Date().toISOString() : null };
    return HttpResponse.json(registrations[index]);
  }),

  http.get("/api/v1/admin/events/:eventId/registrations", async ({ params }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const eventId = Number(params.eventId);
    if (!events.some((event) => event.id === eventId)) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    return HttpResponse.json({ registrations: registrations.filter((item) => registrationSources.get(item.id)?.eventId === eventId) });
  }),

  // 목에서는 zip 대신 명함 희망자 JSON만 내려 준다. 실제 서버는 CSV·JSON·사진을 묶은 zip을 준다.
  http.get("/api/v1/admin/events/:eventId/registrations/business-card-archive", async ({ params }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const eventId = Number(params.eventId);
    const cards = registrations.filter((item) => registrationSources.get(item.id)?.eventId === eventId && item.businessCardRequested);
    return new HttpResponse(JSON.stringify(cards, null, 2), { headers: { "Content-Type": "application/zip" } });
  }),

  http.get("/api/v1/public/business-cards/:publicId", ({ params }) => {
    if (realEventsEnabled) return passthrough();
    const card = registrations.find((item) => item.businessCard?.publicId === params.publicId)?.businessCard;
    if (!card) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "명함을 찾을 수 없습니다.");
    return HttpResponse.json({ profileUrl: card.profileUrl }, { headers: { "Cache-Control": "no-store" } });
  }),

  http.get("/api/v1/public/business-cards/:publicId/visit", ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const registration = registrations.find((item) => item.businessCard?.publicId === params.publicId);
    const card = registration?.businessCard;
    if (!registration || !card) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "명함을 찾을 수 없습니다.");
    if (request.method === "GET") {
      const eventId = registrationSources.get(registration.id)!.eventId;
      const visits = cardVisits.get(eventId) ?? [];
      visits.push(koreaToday());
      cardVisits.set(eventId, visits);
    }
    return HttpResponse.json({ profileUrl: card.profileUrl }, { headers: { "Cache-Control": "no-store" } });
  }),

  http.get("/api/v1/admin/events/:eventId/business-card/visits", ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const days = Number(new URL(request.url).searchParams.get("days") ?? 14);
    if (!Number.isInteger(days) || days < 1 || days > 90) return apiError(400, "EVENT_INVALID_INPUT", "조회 기간은 1일부터 90일까지 선택해 주세요.");
    const eventId = Number(params.eventId);
    if (!events.some((event) => event.id === eventId)) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    const toDate = koreaToday();
    const dates = Array.from({ length: days }, (_, index) => new Date(Date.parse(`${toDate}T00:00:00Z`) - (days - index - 1) * 86_400_000).toISOString().slice(0, 10));
    const visits = cardVisits.get(eventId) ?? [];
    return HttpResponse.json({ fromDate: dates[0], toDate,
      daily: dates.map((date) => ({ date, visits: visits.filter((visitedOn) => visitedOn === date).length })) },
    { headers: { "Cache-Control": "no-store" } });
  }),

  http.put("/api/v1/admin/events/:eventId/registrations/:registrationId/business-card", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const index = registrations.findIndex((item) => item.id === Number(params.registrationId)
      && registrationSources.get(item.id)?.eventId === Number(params.eventId));
    const registration = registrations[index];
    if (!registration?.businessCard) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "명함을 찾을 수 없습니다.");
    const write = await request.json() as Pick<AdminEventBusinessCard, "profileUrl">;
    const invalid = businessCardProfileUrlProblem(write.profileUrl ?? "");
    if (invalid) return apiError(400, "EVENT_INVALID_INPUT", invalid);
    const businessCard = { ...registration.businessCard, profileUrl: write.profileUrl?.trim() || null };
    registrations[index] = { ...registration, businessCard };
    return HttpResponse.json(businessCard);
  }),

  http.post("/api/v1/admin/events/:eventId/registrations/:registrationId/business-card/member", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const index = registrations.findIndex((item) => item.id === Number(params.registrationId)
      && registrationSources.get(item.id)?.eventId === Number(params.eventId));
    const registration = registrations[index];
    if (!registration?.businessCard) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "명함을 찾을 수 없습니다.");
    const write = await request.json() as { code?: unknown };
    if (typeof write.code !== "string") return invalidMemberLinkCode();
    const memberId = consumeMockMemberLinkCode(write.code);
    if (memberId === null) return invalidMemberLinkCode();
    const businessCard = { ...registration.businessCard, memberId };
    registrations[index] = { ...registration, businessCard };
    return HttpResponse.json(businessCard);
  }),

  http.delete("/api/v1/admin/events/:eventId/registrations/:registrationId/business-card/member", ({ params }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const index = registrations.findIndex((item) => item.id === Number(params.registrationId)
      && registrationSources.get(item.id)?.eventId === Number(params.eventId));
    const registration = registrations[index];
    if (!registration?.businessCard) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "명함을 찾을 수 없습니다.");
    const businessCard = { ...registration.businessCard, memberId: null };
    registrations[index] = { ...registration, businessCard };
    return HttpResponse.json(businessCard);
  }),

  http.delete("/api/v1/admin/events/:eventId/registrations/:registrationId", async ({ params }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const index = registrations.findIndex((item) => item.id === Number(params.registrationId)
      && registrationSources.get(item.id)?.eventId === Number(params.eventId));
    if (index < 0) return apiError(404, "EVENT_REGISTRATION_NOT_FOUND", "참가 신청을 찾을 수 없습니다.");
    removeRegistration(index);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post("/api/v1/admin/event-images/uploads", async ({ request }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const upload = await request.json() as { readonly contentType: string; readonly size: number };
    if (!["image/jpeg", "image/png", "image/webp"].includes(upload.contentType)) {
      return apiError(400, "EVENT_INVALID_INPUT", "이미지는 JPG·PNG·WebP만 올릴 수 있습니다.");
    }
    if (upload.size <= 0 || upload.size > 5 * 1024 * 1024) return apiError(400, "EVENT_INVALID_INPUT", "이미지는 5MB까지 올릴 수 있습니다.");
    const key = crypto.randomUUID();
    return HttpResponse.json({
      url: `${MOCK_STORAGE}/${key}`,
      method: "PUT",
      headers: { "Content-Type": upload.contentType },
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      imageUrl: `${MOCK_STORAGE}/${key}`,
    }, { status: 201 });
  }),

  http.put(`${MOCK_STORAGE}/:key`, async ({ params, request }) => {
    const key = String(params.key);
    const body = await request.blob();
    if (photoUploads.has(key) || request.headers.has("If-None-Match")) {
      if (request.headers.get("If-None-Match") !== "*") return new HttpResponse(null, { status: 403 });
      if (photoUploads.get(key) !== "issued") return new HttpResponse(null, { status: 412 });
      photoUploads.set(key, "uploaded");
    }
    mockImages.set(key, body);
    return new HttpResponse(null, { status: 200 });
  }),

  http.get(`${MOCK_STORAGE}/:key`, ({ params }) => {
    const image = mockImages.get(String(params.key));
    return image
      ? new HttpResponse(image, { headers: { "Content-Type": image.type } })
      : new HttpResponse(null, { status: 404 });
  }),

  http.get("/api/v1/admin/events", async () => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    return HttpResponse.json({ events: [...events].sort((left, right) => right.id - left.id).map(refreshed) });
  }),

  http.post("/api/v1/admin/events", ({ request }) => saveDraft(request, false)),
  http.post("/api/v1/admin/events/profile-review", ({ request }) => saveDraft(request, true)),

  http.get("/api/v1/admin/events/:eventId", async ({ params }) => {
    if (realEventsEnabled) return passthrough();
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const event = events.find((candidate) => candidate.id === Number(params.eventId));
    return event ? HttpResponse.json(refreshed(event)) : apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
  }),

  http.put("/api/v1/admin/events/:eventId", ({ params, request }) =>
    saveDraft(request, false, Number(params.eventId))),
  http.put("/api/v1/admin/events/:eventId/profile-review", ({ params, request }) =>
    saveDraft(request, true, Number(params.eventId))),

  http.delete("/api/v1/admin/events/:eventId", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const index = events.findIndex((candidate) => candidate.id === Number(params.eventId));
    if (index < 0) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    const event = events[index];
    const eventId = event.id;
    const expected = new URL(request.url).searchParams.get("expectedUpdatedAt");
    if (isStale(event, expected)) return eventChanged();
    if (event.registrationType === "PROFILE_REVIEW" && (isPublic(event) || countOf(eventId) > 0)) return eventChanged();
    if (reviews.improvements(eventId).length) {
      return apiError(409, "EVENT_CHANGED", "품질 개선용 PDF를 모두 파기한 뒤 이벤트를 삭제할 수 있어요.");
    }
    for (let registrationIndex = registrations.length - 1; registrationIndex >= 0; registrationIndex--) {
      if (registrationSources.get(registrations[registrationIndex].id)?.eventId !== eventId) continue;
      removeRegistration(registrationIndex);
    }
    cardVisits.delete(eventId);
    reviewEndLimits.delete(eventId);
    events.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),

  http.patch("/api/v1/admin/events/:eventId/status", async ({ params, request }) => {
    if (realEventsEnabled) return passthrough();
    await delay(120);
    const rejected = rejectNonAdmin();
    if (rejected) return rejected;
    const { status, expectedUpdatedAt } = await request.json() as { status: AdminEventStatus; expectedUpdatedAt?: string };
    const event = events.find((candidate) => candidate.id === Number(params.eventId));
    if (!event) return apiError(404, "EVENT_NOT_FOUND", "이벤트를 찾을 수 없습니다.");
    if (isStale(event, expectedUpdatedAt)) return eventChanged();
    if (status === "PENDING" && event.status !== "PENDING") {
      return apiError(400, "EVENT_INVALID_INPUT", "공개 여부를 정한 이벤트는 검토 전으로 돌릴 수 없습니다.");
    }
    if (status !== event.status) markUpdated(event);
    event.status = status;
    return HttpResponse.json(refreshed(event));
  }),
];
