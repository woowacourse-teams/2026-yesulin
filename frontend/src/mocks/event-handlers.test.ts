import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { profileReviewOpen } from "@/features/events/types";

const flags = vi.hoisted(() => ({ producerLoginEnabled: false, socialLoginEnabled: false, applicantProfileApiEnabled: false }));
vi.mock("@/config/environment", () => ({ frontendEnvironment: flags }));
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
const session = vi.hoisted(() => ({ memberId: 10, role: "ADMIN", status: "ACTIVE" }));
vi.mock("./auth-handlers", () => ({ mockSessionRole: () => session.role, mockCurrentSession: () => session }));
let worker: ReturnType<typeof setupServer> | undefined;
let backend: Server;
let origin: string;
let seen: string[];

beforeEach(async () => {
  vi.resetModules();
  Object.assign(session, { memberId: 10, role: "ADMIN" });
  Object.assign(flags, { producerLoginEnabled: false, socialLoginEnabled: false, applicantProfileApiEnabled: false });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-29T09:00:00Z"));
  seen = [];
  backend = createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`);
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ fromBackend: true }));
  });
  await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const address = backend.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address");
  origin = `http://127.0.0.1:${address.port}`;
  vi.stubGlobal("location", new URL(origin));
  vi.stubGlobal("window", { location: new URL(origin) });
});

afterEach(async () => {
  worker?.close();
  worker = undefined;
  backend.closeAllConnections();
  await new Promise<void>((resolve, reject) => backend.close((error) => error ? reject(error) : resolve()));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start() {
  const [{ eventHandlers }, { memberLinkCodeHandlers }] = await Promise.all([
    import("./event-handlers"), import("./member-link-codes"),
  ]);
  worker = setupServer(...eventHandlers, ...memberLinkCodeHandlers);
  worker.listen({ onUnhandledRequest: "error" });
}

function request(path: string, method = "GET", body?: unknown) {
  return fetch(`${origin}/api/v1${path}`, { method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

it.each(["producerLoginEnabled", "socialLoginEnabled", "applicantProfileApiEnabled"] as const)(
  "keeps event registrations and member codes on one backend with %s", async (flag) => {
    flags[flag] = true;
    await start();
    const routes = [
      ["/public/events", "GET"], ["/public/events/banners", "GET"], ["/public/events/2", "GET"],
      ["/public/events/2/registrations/photo-uploads", "POST"], ["/public/events/2/registrations", "POST"],
      ["/events/2/profile-review-registrations/pdf-uploads", "POST"],
      ["/events/2/profile-review-registrations", "POST"], ["/events/2/profile-review-registrations/me", "GET"],
      ["/admin/events/profile-review", "POST"], ["/admin/events/2/profile-review", "PUT"],
      ["/admin/events/2/registrations", "GET"], ["/public/business-cards/any-card", "GET"],
      ["/public/business-cards/any-card/visit", "GET"],
      ["/admin/events/2/registrations/1/business-card", "PUT"],
      ["/applicants/me/member-link-code", "POST"],
      ["/admin/events/2/registrations/1/business-card/member", "POST"],
      ["/admin/events/2/registrations/1/business-card/member", "DELETE"],
    ];
    for (const [path, method] of routes) {
      const response = await request(path, method);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ fromBackend: true });
    }
    expect(seen).toEqual(routes.map(([path, method]) => `${method} /api/v1${path}`));
  },
);

async function putPhoto(upload: { url: string; headers: Record<string, string> }) {
  return fetch(new URL(upload.url, origin), { method: "PUT", headers: upload.headers, body: new Uint8Array(100) });
}

it("removes an event's registrations and QR destinations when the mock event is deleted", async () => {
  await start();
  const upload = await (await request("/public/events/2/registrations/photo-uploads", "POST", {
    contentType: "image/jpeg", size: 100,
  })).json();
  expect((await putPhoto({ ...upload, headers: {} })).status).toBe(403);
  expect((await putPhoto(upload)).status).toBe(200);
  expect((await putPhoto(upload)).status).toBe(412);
  const registration = await request("/public/events/2/registrations", "POST", {
    participantType: "ACTOR", name: "테스트 배우", phone: "010-1234-5678", businessCardRequested: true,
    email: "actor@example.test", birthDate: "2000-01-01", photoUploadKey: upload.uploadKey,
    activityFields: ["THEATER"], noCareer: true, careers: [], privacyAgreed: true,
  });
  expect(registration.status).toBe(201);
  expect((await putPhoto(upload)).status).toBe(412);
  const { id } = await registration.json();
  const { registrations } = await (await request("/admin/events/2/registrations")).json();
  const key = registrations[0].businessCard.publicId;
  expect((await request(`/admin/events/2/registrations/${id}/business-card`, "PUT", {
    profileUrl: "https://example.test/actor",
  })).status).toBe(200);
  expect(await (await request(`/public/business-cards/${key}/visit`)).json()).toEqual({ profileUrl: "https://example.test/actor" });
  expect((await request("/admin/events/2", "DELETE")).status).toBe(204);
  expect((await request(`/public/business-cards/${key}`)).status).toBe(404);
  expect((await request(`/public/business-cards/${key}/visit`)).status).toBe(404);
});

it.each([
  { status: 502, code: "EVENT_PHOTO_UNAVAILABLE", message: "일시적으로 사진을 확인하지 못했습니다. 잠시 후 같은 사진으로 다시 신청해 주세요." },
  { status: 500, code: "EVENT_REGISTRATION_SAVE_FAILED", message: "신청을 저장하지 못했습니다. 잠시 후 다시 신청해 주세요." },
])("$code 오류를 전달하고 같은 사진으로 직접 재신청할 수 있다", async ({ status, code, message }) => {
  await start();
  const { registerForEvent } = await import("@/features/events/api");
  const { emptyRegistrationDraft, writeOfRegistration } = await import("@/features/events/registration-draft");
  const path = "/public/events/2/registrations";
  const upload = await (await request(path + "/photo-uploads", "POST", { contentType: "image/jpeg", size: 100 })).json();
  expect((await putPhoto(upload)).status).toBe(200);
  const write = writeOfRegistration({
    ...emptyRegistrationDraft(), participantType: "ACTOR", name: "테스트 배우", phone: "010-1234-5678",
    businessCardRequested: true, email: "actor@example.test", birthDate: "2000-01-01", photoUploadKey: upload.uploadKey,
    activityFields: ["THEATER"], noCareer: true, privacyAgreed: true,
  });
  worker!.use(http.post(origin + "/api/v1" + path, () => HttpResponse.json(
    { code, message, detail: null }, { status },
  ), { once: true }));
  vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
  const localFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => localFetch(new URL(url, origin), init));
  await expect(registerForEvent(2, write)).rejects.toMatchObject({ status, code, message });
  await expect(registerForEvent(2, write)).resolves.toMatchObject({ id: expect.any(Number) });
});

const reviewWrite = {
  endsOn: "2026-11-09",
  title: "점검", body: "본문", registrationType: "PROFILE_REVIEW", registrationEnabled: false,
  registrationConfirmationEnabled: false, registrationCapacity: 4, registrationNotice: "안내", applyLabel: "점검하기",
};
const legacyWrite = { title: "이전 요청", body: "본문", registrationEnabled: true, registrationConfirmationEnabled: false };

async function submitReview(eventId: number, memberId: number, improvementAgreed = false) {
  session.role = "APPLICANT";
  session.memberId = memberId;
  const event = await (await request("/public/events/" + eventId)).json();
  const { PROFILE_REVIEW_NOTICE_VERSION } = await import("@/features/events/profile-review");
  const url = origin + "/api/v1/events/" + eventId + "/profile-review-registrations";
  const headers = { "Content-Type": "application/json", "X-Expected-Member-Id": String(memberId) };
  const notice = {
    privacyAgreed: true, aiReviewAgreed: true, overseasTransferAgreed: true,
    noticeVersion: PROFILE_REVIEW_NOTICE_VERSION, noticeEndsOn: event.endsOn, noticeTransfer: event.profileReviewTransfer,
  };
  const pdf = new Blob(["%PDF-1.7\nxref\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n"]);
  const file = { ...notice, originalFilename: "profile.pdf", size: pdf.size, contentType: "application/pdf" };
  const upload = await fetch(url + "/pdf-uploads", { method: "POST", headers, body: JSON.stringify(file) });
  expect(upload.status).toBe(201);
  const target = await upload.json();
  expect((await fetch(new URL(target.url, origin), { method: "PUT", headers: target.headers, body: pdf })).status).toBe(200);
  const form = { ...notice, improvementAgreed, uploadKey: target.uploadKey, name: "배우", phone: "01012345678", email: "actor@example.test" };
  expect((await fetch(url, { method: "POST", headers, body: JSON.stringify(form) })).status).toBe(201);
  session.role = "ADMIN";
}

it("점검 신청의 가장 이른 기본 보관일까지 연장할 수 있고 파기 뒤에도 같은 행사를 연장할 수 없다", async () => {
  await start();
  const draft = await (await request("/admin/events/profile-review", "POST", reviewWrite)).json();
  const path = "/admin/events/" + draft.id;
  const change = (endsOn: string | null) => request(path + "/profile-review", "PUT", { ...reviewWrite, endsOn });
  await request(path + "/status", "PATCH", { status: "PUBLISHED", expectedUpdatedAt: draft.updatedAt });
  await submitReview(draft.id, 10);
  expect((await change("2026-12-09")).status).toBe(200);
  await submitReview(draft.id, 11);
  const tooLate = await change("2026-12-10");
  expect(tooLate.status).toBe(400);
  expect(await tooLate.json()).toMatchObject({ code: "EVENT_INVALID_INPUT", message: expect.stringContaining("2026-12-09") });
  expect((await change(null)).status).toBe(200);
  vi.setSystemTime(new Date("2027-01-10T00:00:00+09:00"));
  const current = await (await request(path)).json();
  expect(current).toMatchObject({ registrationCount: 0, registrationStatus: "ENDED" });
  await request(path + "/status", "PATCH", { status: "HIDDEN", expectedUpdatedAt: current.updatedAt });
  await rejected(await change("2027-01-31"), 400, "EVENT_INVALID_INPUT");
  expect((await (await request(path)).json()).endsOn).toBeNull();
});

it("개선용 PDF만 보관하는 동안 숨겨도 삭제와 유형 변경을 막고 최종 파기 후 해제한다", async () => {
  await start();
  const draft = await (await request("/admin/events/profile-review", "POST", reviewWrite)).json();
  const path = "/admin/events/" + draft.id;
  const published = await (await request(path + "/status", "PATCH", { status: "PUBLISHED", expectedUpdatedAt: draft.updatedAt })).json();
  await submitReview(draft.id, 10, true);
  await submitReview(draft.id, 11);
  const visible = await (await request("/public/events/" + draft.id)).json();
  expect(visible).not.toHaveProperty("hasRetainedImprovements");
  vi.setSystemTime(new Date("2026-12-10T00:00:00+09:00"));
  const hidden = await (await request(path + "/status", "PATCH", { status: "HIDDEN", expectedUpdatedAt: published.updatedAt })).json();
  expect(hidden).toMatchObject({ registrationCount: 0, hasRetainedImprovements: true });
  const summary = await (await request(path + "/profile-review-registrations")).json();
  expect(summary.improvements).toHaveLength(1);
  expect(summary.improvements[0]).toMatchObject({ registrationId: 1, usable: true });
  expect(summary.registrations).toEqual([]);
  const remove = () => request(path + "?expectedUpdatedAt=" + encodeURIComponent(hidden.updatedAt), "DELETE");
  await rejected(await remove(), 409, "EVENT_CHANGED");
  await rejected(await request(path, "PUT", { ...legacyWrite, registrationType: "GENERAL" }), 400, "EVENT_INVALID_INPUT");
  vi.setSystemTime(new Date("2027-11-10T00:00:00+09:00"));
  expect(await (await request(path)).json()).toMatchObject({ hasRetainedImprovements: false });
  expect((await remove()).status).toBe(204);
});

it("종료일이 없는 점검 글은 공개해도 관리자와 공개 화면 모두 접수 불가다", async () => {
  await start();
  const draft = await (await request("/admin/events/profile-review", "POST", { ...reviewWrite, endsOn: null })).json();
  const publish = await request("/admin/events/" + draft.id + "/status", "PATCH", {
    status: "PUBLISHED", expectedUpdatedAt: draft.updatedAt,
  });
  expect(await publish.json()).toMatchObject({ status: "PUBLISHED", registrationStatus: "DISABLED" });
  const event = await (await request("/public/events/" + draft.id)).json();
  expect(event).toMatchObject({ registrationStatus: "DISABLED", registrationOpen: false });
  expect(profileReviewOpen({ ...event, registrationStatus: "OPEN", registrationOpen: true })).toBe(false);
});

it("점검 초안은 공개 뒤에만 보이며 일반 신청과 명함 사진은 계속 차단한다", async () => {
  await start();
  const created = await request("/admin/events/profile-review", "POST", {
    ...reviewWrite, registrationEnabled: true, registrationConfirmationEnabled: true, businessCardClosesAt: "2026-11-02T00:00:00Z",
  });
  expect(created.status).toBe(201);
  const event = await created.json();
  expect(event).toMatchObject({ ...reviewWrite, registrationStatus: "DISABLED", businessCardClosesAt: null });
  const path = "/admin/events/" + event.id;
  const changed = await request(path + "/profile-review", "PUT", { ...reviewWrite, registrationCapacity: 5 });
  expect(changed.status).toBe(200);
  const edited = await changed.json();
  expect(edited).toMatchObject({ ...reviewWrite, registrationCapacity: 5 });
  const publicPath = "/public/events/" + event.id;
  expect((await request(publicPath)).status).toBe(404);
  const publish = await request(path + "/status", "PATCH", { status: "PUBLISHED", expectedUpdatedAt: edited.updatedAt });
  expect(await publish.json()).toMatchObject({ status: "PUBLISHED", registrationStatus: "OPEN" });
  const detail = await (await request(publicPath)).json();
  expect(detail).toMatchObject({
    registrationType: "PROFILE_REVIEW", registrationEnabled: false, registrationOpen: true, businessCardOpen: false,
    profileReviewTransfer: { countries: "미국 (가상 자료 테스트용)", retentionPeriod: "테스트에서는 외부로 전송하지 않습니다." },
  });
  expect(profileReviewOpen(detail)).toBe(true);
  for (const profileReviewTransfer of [null, undefined, { countries: "", retentionPeriod: "7일" }, { countries: "미국", retentionPeriod: " " }]) {
    expect(profileReviewOpen({ ...detail, profileReviewTransfer })).toBe(false);
  }
  expect((await (await request("/public/events")).json()).events).toContainEqual(
    expect.objectContaining({ id: event.id, registrationStatus: "OPEN" }),
  );
  await rejected(await request(path, "PUT", { ...legacyWrite, registrationType: "GENERAL" }), 400, "EVENT_INVALID_INPUT");
  expect((await request(publicPath + "/registrations", "POST", ordinary)).status).toBe(404);
  expect((await request(publicPath + "/registrations/photo-uploads", "POST", { contentType: "image/jpeg", size: 100 })).status).toBe(404);
  await rejected(await request("/admin/events/2/profile-review", "PUT", reviewWrite), 400, "EVENT_INVALID_INPUT");
  const close = await request(path + "/registration-status", "PATCH", { closed: true });
  expect(await close.json()).toMatchObject({ registrationStatus: "CLOSED" });
  expect(await (await request(publicPath)).json()).toMatchObject({ registrationOpen: false });
  const reopened = await request(path + "/registration-status", "PATCH", { closed: false });
  expect(await (await request(publicPath)).json()).toMatchObject({ registrationOpen: true });
  const { updatedAt } = await reopened.json();
  await rejected(await request(path + "?expectedUpdatedAt=" + encodeURIComponent(updatedAt), "DELETE"), 409, "EVENT_CHANGED");
  await request(path + "/status", "PATCH", { status: "HIDDEN", expectedUpdatedAt: updatedAt });
  expect((await request(publicPath)).status).toBe(404);
});

it("다른 탭에서 일반 신청을 점검으로 바꾸면 이전 설정으로 공개하거나 삭제할 수 없다", async () => {
  await start();
  const original = await (await request("/admin/events", "POST", legacyWrite)).json();
  const path = "/admin/events/" + original.id;
  const draft = await (await request(path + "/profile-review", "PUT", reviewWrite)).json();
  await rejected(await request(path + "/status", "PATCH", { status: "PUBLISHED" }), 409, "EVENT_CHANGED");
  await rejected(await request(path + "/status", "PATCH", {
    status: "PUBLISHED", expectedUpdatedAt: original.updatedAt,
  }), 409, "EVENT_CHANGED");
  await rejected(await request(path, "DELETE"), 409, "EVENT_CHANGED");
  await rejected(await request(path + "?expectedUpdatedAt=" + encodeURIComponent(original.updatedAt), "DELETE"), 409, "EVENT_CHANGED");
  expect((await request("/public/events/" + original.id)).status).toBe(404);
  expect((await request(path + "?expectedUpdatedAt=" + encodeURIComponent(draft.updatedAt), "DELETE")).status).toBe(204);
});

it("점검 초안 수정에서 유형 누락과 요청 형식 오류를 구분하고 초안을 보존한다", async () => {
  await start();
  const { id } = await (await request("/admin/events/profile-review", "POST", reviewWrite)).json();
  const path = "/admin/events/" + id;
  await rejected(await request(path, "PUT", legacyWrite), 400, "EVENT_INVALID_INPUT");
  await rejected(await request(path, "PUT", { ...legacyWrite, registrationConfirmationEnabled: undefined }), 400, "INVALID_REQUEST");
  expect(await (await request(path)).json()).toMatchObject(reviewWrite);
  const general = await request(path, "PUT", { ...legacyWrite, registrationType: "GENERAL" });
  expect(general.status).toBe(200);
  expect(await general.json()).toMatchObject({ registrationType: "GENERAL", registrationEnabled: true });
});

it("일반과 점검 경로의 신청 방식이 다르면 요청을 거절하고 기존 글을 유지한다", async () => {
  await start();
  await rejected(await request("/admin/events", "POST", reviewWrite), 400, "EVENT_INVALID_INPUT");
  await rejected(await request("/admin/events/profile-review", "POST", legacyWrite), 400, "EVENT_INVALID_INPUT");
  const created = await request("/admin/events", "POST", legacyWrite);
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const path = "/admin/events/" + id;
  await rejected(await request(path, "PUT", reviewWrite), 400, "EVENT_INVALID_INPUT");
  await rejected(await request(path + "/profile-review", "PUT", legacyWrite), 400, "EVENT_INVALID_INPUT");
  expect(await (await request(path)).json()).toMatchObject({ ...legacyWrite, registrationType: "GENERAL" });
  const converted = await request(path + "/profile-review", "PUT", reviewWrite);
  expect(converted.status).toBe(200);
  expect(await converted.json()).toMatchObject(reviewWrite);
  expect((await (await request("/public/events/1")).json()).registrationType).toBe("EXTERNAL");
  expect((await (await request("/public/events/2")).json()).registrationType).toBe("GENERAL");
});

const ordinary = {
  participantType: "ACTOR", name: "테스트 배우", phone: "01012345678",
  businessCardRequested: false, noCareer: false, privacyAgreed: true,
};

function submit(write: object, eventId = 2) {
  return request(`/public/events/${eventId}/registrations`, "POST", write);
}

async function registered(response: Response) {
  expect(response.status).toBe(201);
  const receipt = await response.json();
  expect(receipt).toEqual({ id: expect.any(Number) });
  return receipt.id as number;
}

async function rejected(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  const error = await response.json();
  expect(error).toMatchObject({ code });
  expect(error).not.toHaveProperty("id");
  expect(error).not.toHaveProperty("requestId");
}

async function uploadedCard() {
  const upload = await (await request("/public/events/2/registrations/photo-uploads", "POST", {
    contentType: "image/jpeg", size: 100,
  })).json();
  expect((await putPhoto(upload)).status).toBe(200);
  return {
    ...ordinary, requestId: crypto.randomUUID(), businessCardRequested: true, photoUploadKey: upload.uploadKey,
    email: "actor@example.test", birthDate: "2000-01-01", activityFields: ["THEATER", "OTHER"],
    otherActivity: "방송", careers: [
      { performedMonth: "2025-04", workTitle: "작품 하나", role: "조연" },
      { performedMonth: "2026-05", workTitle: "작품 둘", role: null },
    ],
  };
}

it("잘못된 UUID는 무키 접수로 바꾸지 않고 생략과 null은 종전대로 받는다", async () => {
  await start();
  const invalid = ["", "   ", "bad", "ab2b1cde-3aaf-1254-96a7-25aecce4678a", "ab2b1cde-3aaf-4254-76a7-25aecce4678a"];
  await Promise.all(invalid.map(async (requestId) =>
    rejected(await submit({ ...ordinary, requestId }), 400, "INVALID_REQUEST")));
  await registered(await submit(ordinary));
  await registered(await submit({ ...ordinary, requestId: null, phone: "010-0000-0002" }));
  await rejected(await submit({ ...ordinary, requestId: null, phone: "010-1234-5678" }), 409, "EVENT_REGISTRATION_DUPLICATE");
});

it.each([
  ["registration-status", { closed: true }, 409, "EVENT_REGISTRATION_CLOSED"],
  ["status", { status: "HIDDEN" }, 404, "EVENT_NOT_FOUND"],
] as const)("명함 희망 배우만 행사 %s 판정보다 경력 연월을 먼저 검사한다", async (path, patch, status, code) => {
  await start();
  const careers = [{ performedMonth: "2026-13", workTitle: "작품" }];
  const write = { ...ordinary, businessCardRequested: true, careers, requestId: crypto.randomUUID() };
  expect((await request("/admin/events/2/" + path, "PATCH", patch)).status).toBe(200);
  await rejected(await submit(write), 400, "EVENT_INVALID_INPUT");
  await rejected(await submit({ ...write, businessCardRequested: false }), status, code);
  await rejected(await submit({ ...write, participantType: "PRODUCER" }), status, code);
});

it("같은 명함이 동시에 도착해도 한 건만 저장하고 마감 후에는 입력과 동의·공개 여부를 재검사한다", async () => {
  await start();
  const card = await uploadedCard();
  const [first, next] = await Promise.all([submit(card), submit(card)]);
  const id = await registered(first);
  expect(await registered(next)).toBe(id);
  await rejected(await submit({ ...card, requestId: null }), 409, "EVENT_REGISTRATION_DUPLICATE");
  await rejected(await submit({ ...card, requestId: crypto.randomUUID() }), 409, "EVENT_REGISTRATION_DUPLICATE");
  await rejected(await submit({ ...card, requestId: crypto.randomUUID(), phone: "01000000009" }), 400, "EVENT_INVALID_INPUT");
  expect((await request("/admin/events/2/registration-status", "PATCH", { closed: true })).status).toBe(200);
  expect(await registered(await submit(card))).toBe(id);
  await rejected(await submit({ ...card, requestId: crypto.randomUUID() }), 409, "EVENT_REGISTRATION_CLOSED");
  await rejected(await submit({ ...card, privacyAgreed: false }), 400, "EVENT_INVALID_INPUT");
  await rejected(await submit({ ...card, phone: "01000000002" }), 409, "EVENT_REGISTRATION_REQUEST_MISMATCH");
  expect((await request("/admin/events/2/status", "PATCH", { status: "HIDDEN" })).status).toBe(200);
  await rejected(await submit(card), 404, "EVENT_NOT_FOUND");
});

it("전화 표기·활동 순서와 공백은 정리하고 경력 순서·사진이 바뀌면 충돌로 처리한다", async () => {
  await start();
  const card = await uploadedCard();
  const id = await registered(await submit(card));
  expect(await registered(await submit({
    ...card, requestId: card.requestId.toUpperCase(), phone: "010-1234-5678", name: " 테스트 배우 ",
    affiliation: "무시", email: " actor@example.test ", activityFields: ["OTHER", "THEATER", "OTHER"],
    otherActivity: " 방송 ", intro: " ", careers: [card.careers[0], { ...card.careers[1], role: " " }],
  }))).toBe(id);
  const changed = await uploadedCard();
  await rejected(await submit({ ...card, careers: card.careers.toReversed() }), 409, "EVENT_REGISTRATION_REQUEST_MISMATCH");
  await rejected(await submit({ ...card, photoUploadKey: changed.photoUploadKey }), 409, "EVENT_REGISTRATION_REQUEST_MISMATCH");
  await rejected(await submit({ ...card, noCareer: true }), 400, "EVENT_INVALID_INPUT");
  await registered(await submit({ ...changed, phone: "01000000002" }));
});

it("입금·명함 연결과 사진을 보존하고 마감일 뒤에도 같은 ID만 반환한다", async () => {
  await start();
  const card = await uploadedCard();
  const id = await registered(await submit(card));
  const list = "/admin/events/2/registrations";
  const profileUrl = "https://example.test/actor";
  const linked = await (await request(`${list}/${id}/business-card`, "PUT", { profileUrl })).json();
  const paid = await (await request(`${list}/${id}/payment-status`, "PATCH", { paymentStatus: "CONFIRMED" })).json();
  vi.setSystemTime(new Date("2026-11-03T09:00:00Z"));
  expect(await registered(await submit(card))).toBe(id);
  await rejected(await submit({ ...card, requestId: crypto.randomUUID(), phone: "01000000003" }), 409, "EVENT_BUSINESS_CARD_CLOSED");
  vi.setSystemTime(new Date("2026-11-10T09:00:00Z"));
  expect(await registered(await submit(card))).toBe(id);
  const admin = await (await request(list)).json();
  expect(admin.registrations).toEqual([expect.objectContaining({
    id, businessCard: linked, paymentStatus: "CONFIRMED", paymentConfirmedAt: paid.paymentConfirmedAt,
  })]);
  expect(linked.profileUrl).toBe(profileUrl);
  expect(JSON.stringify(admin)).not.toContain(card.requestId);
  expect(await (await request(list + "/business-card-archive")).text()).not.toContain(card.requestId);
});

it("관계자 신청은 유효한 칸만 대조하고 삭제한 일반 신청을 다시 보내면 새 ID를 준다", async () => {
  await start();
  const write = { ...ordinary, requestId: crypto.randomUUID(), participantType: "PRODUCER", affiliation: "극장", currentWork: "연출" };
  const id = await registered(await submit(write));
  expect(await registered(await submit({ ...write, currentWork: " 연출 ", businessCardRequested: true, email: "무시" }))).toBe(id);
  await rejected(await submit({ ...write, currentWork: "제작" }), 409, "EVENT_REGISTRATION_REQUEST_MISMATCH");
  expect((await request(`/admin/events/2/registrations/${id}`, "DELETE")).status).toBe(204);
  expect(await registered(await submit(write))).toBeGreaterThan(id);
});

it("행사마다 요청 번호와 정원을 분리하고 신청·행사 삭제 뒤 원래 결과나 사진을 제공하지 않는다", async () => {
  await start();
  const card = await uploadedCard();
  const first = await registered(await submit(card));
  const created = await (await request("/admin/events", "POST", {
    title: "두 번째 행사", body: "시험", registrationEnabled: true, registrationConfirmationEnabled: false, registrationCapacity: 1,
  })).json();
  expect((await request(`/admin/events/${created.id}/status`, "PATCH", { status: "PUBLISHED" })).status).toBe(200);
  const write = { ...ordinary, requestId: card.requestId };
  const [a, b] = await Promise.all([submit(write, created.id), submit(write, created.id)]);
  const second = await registered(a);
  expect(second).not.toBe(first);
  expect(await registered(b)).toBe(second);
  await rejected(await submit(ordinary, created.id), 409, "EVENT_REGISTRATION_CLOSED");
  expect((await request(`/admin/events/2/registrations/${first}`, "DELETE")).status).toBe(204);
  await rejected(await submit(card), 400, "EVENT_INVALID_INPUT");
  expect((await fetch(`${origin}/mock-storage/event-images/${card.photoUploadKey}`)).status).toBe(404);
  expect((await request(`/admin/events/${created.id}`, "DELETE")).status).toBe(204);
  await rejected(await submit(write, created.id), 404, "EVENT_NOT_FOUND");
});
