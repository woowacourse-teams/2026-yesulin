import { startReviewProfileImport } from "@/features/applicants/profile-import";
import { unzipSync } from "fflate";
import { fetchAdminProfileReviews, downloadProfileReviewArchive, downloadProfileReviewPdf } from "@/features/admin/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";
import { adminProfileReviewHandlers, MockReviewSubmissions } from "@/mocks/admin-profile-review-handlers";
import { mockProfileReviewTransfer, profileReviewHandlers } from "@/mocks/profile-review-handlers";
import {
  getMyProfileReviewRegistration, MAX_PROFILE_REVIEW_BYTES, profileReviewPdfError, PROFILE_REVIEW_NOTICE_VERSION,
  registerForProfileReview, uploadProfileReviewPdf,
} from "./profile-review";

const session = vi.hoisted(() => ({ memberId: 10, role: "APPLICANT", status: "ACTIVE" }));
vi.mock("@/mocks/auth-handlers", () => ({ mockCurrentSession: () => session }));
vi.mock("@/mocks/member-link-codes", () => ({ realMemberLinkEnabled: false }));
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
const origin = "https://example.test";
const server = setupServer();
const pdf = new File([
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
  "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
  "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources <<>> >>\nendobj\n",
  "xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n",
  "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n202\n%%EOF\n",
], "actor.PDF", { type: "application/pdf" });
const consent = {
  privacyAgreed: true, aiReviewAgreed: true, overseasTransferAgreed: true,
  noticeEndsOn: "2030-11-09", noticeTransfer: mockProfileReviewTransfer,
};
const notice = { ...consent, noticeVersion: PROFILE_REVIEW_NOTICE_VERSION };
const form = { ...notice, name: "배우", email: "actor@example.test", phone: "01012345678" };
const review = { eventId: 7, expectedMemberId: 10 };
const other = { ...review, expectedMemberId: 11 };
const base = "/api/v1/events/7/profile-review-registrations";
const event = { registrationClosed: false, registrationCount: 0, registrationCapacity: 1, phase: "ONGOING", endsOn: null as string | null };

beforeEach(() => {
  Object.assign(session, { memberId: 10, role: "APPLICANT", status: "ACTIVE" });
  event.registrationClosed = false;
  event.endsOn = form.noticeEndsOn;
  event.registrationCount = 0;
  event.registrationCapacity = 1;
  vi.stubGlobal("location", new URL(origin));
  vi.stubGlobal("window", { location: new URL(origin) });
  vi.stubGlobal("document", { cookie: "XSRF-TOKEN=csrf" });
  server.listen({ onUnhandledRequest: "error" });
  server.use(...profileReviewHandlers((id) => {
    if ([7, 8].includes(id)) return event;
    return undefined;
  }));
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(new URL(url, origin), init));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  server.resetHandlers();
  server.close();
});

it("회원이 PDF를 확정하고 마감 뒤에도 본인 접수만 확인한다", async () => {
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  const write = { ...form, uploadKey };
  const receipt = await registerForProfileReview(review, write);
  expect(Object.keys(receipt).sort()).toEqual(["createdAt", "id"]);
  await expect(registerForProfileReview(review, write)).rejects.toMatchObject({ code: "EVENT_REGISTRATION_DUPLICATE" });
  event.registrationClosed = true;
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual(receipt);
  session.memberId++;
  await expect(getMyProfileReviewRegistration(other)).resolves.toEqual({ id: null, createdAt: null });
});

function requestUpload(size = pdf.size, overrides: Record<string, unknown> = {}) {
  return fetch(base + "/pdf-uploads", {
    method: "POST", headers: { "X-Expected-Member-Id": String(session.memberId) },
    body: JSON.stringify({ originalFilename: pdf.name, contentType: pdf.type, size, ...notice, ...overrides }),
  });
}

it("PDF 발급 요청에는 파일 정보와 고지·필수 동의만 포함하고 연락처와 선택 동의는 보내지 않는다", async () => {
  const requests = vi.spyOn(globalThis, "fetch");
  const input = {
    ...form, improvementAgreed: true, noticeVersion: "wrong-version",
    noticeTransfer: { ...mockProfileReviewTransfer, email: form.email },
  };
  await uploadProfileReviewPdf(review, pdf, input);
  const [, init] = requests.mock.calls.find(([url]) => String(url).endsWith("/pdf-uploads"))!;
  expect(JSON.parse(String(init?.body))).toEqual({
    originalFilename: pdf.name, contentType: pdf.type, size: pdf.size, ...notice,
  });
});

it("고지나 필수 동의 오류는 임시 PDF 키 발급 전에 거절하며 발급 한도를 차감하지 않는다", async () => {
  const cases = [
    { status: 400, code: "INVALID_REQUEST", variants: [
      { noticeVersion: undefined }, { noticeEndsOn: undefined }, { noticeTransfer: undefined },
      { noticeTransfer: { ...mockProfileReviewTransfer, countries: " " } },
      { noticeTransfer: { ...mockProfileReviewTransfer, retentionPeriod: "" } },
    ] },
    { status: 400, code: "EVENT_INVALID_INPUT", variants: [
      { noticeVersion: "profile-review-v1" }, { privacyAgreed: false }, { aiReviewAgreed: null },
      { overseasTransferAgreed: undefined }, { overseasTransferAgreed: "true" },
    ] },
    { status: 409, code: "EVENT_CHANGED", variants: [
      { noticeEndsOn: "2030-11-10" }, { noticeTransfer: { ...mockProfileReviewTransfer, countries: "다른 국가" } },
      { noticeTransfer: { ...mockProfileReviewTransfer, retentionPeriod: "다른 기간" } },
    ] },
  ];
  for (const { status, code, variants } of cases) {
    for (const variant of variants) {
      const response = await requestUpload(pdf.size, variant);
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code });
    }
  }
  const requests = await Promise.all(Array.from({ length: 5 }, () => requestUpload()));
  expect(requests.every((response) => response.status === 201)).toBe(true);
  expect((await requestUpload()).status).toBe(429);
});

it("여러 행사의 미확정 발급 5건을 회원별로 합산하고 유효한 키로 접수하면 한도가 복구된다", async () => {
  server.use(http.post("/api/v1/upload-diagnostics", () => new HttpResponse(null, { status: 204 })));
  const next = { ...review, eventId: 8 };
  const uploadKey = await uploadProfileReviewPdf(next, pdf, consent);
  const requests = await Promise.all(Array.from({ length: 5 }, () => requestUpload()));
  expect(requests.map(response => response.status).sort()).toEqual([201, 201, 201, 201, 429]);
  await expect(uploadProfileReviewPdf(review, pdf, consent)).rejects.toMatchObject({
    stage: "UPLOAD_REQUEST", cause: { status: 429, code: "EVENT_PDF_UPLOAD_LIMIT" },
  });
  expect((await requestUpload(MAX_PROFILE_REVIEW_BYTES + 1)).status).toBe(400);
  event.registrationClosed = true;
  expect((await requestUpload()).status).toBe(409);
  event.registrationClosed = false;
  session.memberId = other.expectedMemberId;
  expect((await requestUpload()).status).toBe(201);
  session.memberId = review.expectedMemberId;
  await expect(registerForProfileReview(next, { ...form, uploadKey })).resolves.toHaveProperty("id", 1);
  expect((await requestUpload()).status).toBe(201);
  expect((await requestUpload()).status).toBe(429);
  await expect(uploadProfileReviewPdf(next, pdf, consent)).rejects.toMatchObject({
    cause: { status: 409, code: "EVENT_REGISTRATION_DUPLICATE" },
  });
});

it("PUT 재시도 도중 발급 한도에 도달하면 저장소 전송을 반복하지 않는다", async () => {
  await Promise.all(Array.from({ length: 4 }, () => requestUpload()));
  const put = vi.fn(() => new HttpResponse(null, { status: 412 }));
  server.use(http.put("/mock-storage/event-profile-reviews/:key", put),
    http.post("/api/v1/upload-diagnostics", () => new HttpResponse(null, { status: 204 })));
  await expect(uploadProfileReviewPdf(review, pdf, consent)).rejects.toMatchObject({
    stage: "UPLOAD_REQUEST", attempt: 2, cause: { status: 429, code: "EVENT_PDF_UPLOAD_LIMIT" },
  });
  expect(put).toHaveBeenCalledOnce();
});

it("PUT하지 않은 키도 서명 만료 후 24시간 동안 합산하고 정리 후 다시 발급한다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const pending = await Promise.all(Array.from({ length: 5 }, () => requestUpload()));
  const { expiresAt } = await pending[0].json();
  const cleanupAt = Date.parse(expiresAt) + 24 * 60 * 60 * 1000;
  vi.setSystemTime(cleanupAt - 1);
  expect((await requestUpload()).status).toBe(429);
  vi.setSystemTime(cleanupAt);
  expect((await requestUpload()).status).toBe(201);
});

it("손상된 PDF를 거절한 뒤 같은 회원이 정상 PDF로 신청할 수 있다", async () => {
  const broken = new File([
    "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n",
    "xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n45\n%%EOF\n",
  ], "broken.pdf", { type: "application/pdf" });
  const uploadKey = await uploadProfileReviewPdf(review, broken, consent);
  await expect(registerForProfileReview(review, { ...form, uploadKey }))
    .rejects.toMatchObject({ status: 400, code: "EVENT_INVALID_INPUT" });
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
  const replacement = await uploadProfileReviewPdf(review, pdf, consent);
  await expect(registerForProfileReview(review, { ...form, uploadKey: replacement })).resolves.toHaveProperty("id", 1);
});

it("일반 신청과 점검 신청의 합이 정원에 이르면 업로드 발급과 최종 신청을 모두 막는다", async () => {
  server.use(http.post("/api/v1/upload-diagnostics", () => new HttpResponse(null, { status: 204 })));
  event.registrationCapacity = 2;
  event.registrationCount = 1;
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  session.memberId++;
  await registerForProfileReview(other, { ...form, uploadKey: await uploadProfileReviewPdf(other, pdf, consent) });
  session.memberId--;
  const closed = { status: 409, code: "EVENT_REGISTRATION_CLOSED" };
  await expect(uploadProfileReviewPdf(review, pdf, consent)).rejects.toMatchObject({ cause: closed });
  await expect(registerForProfileReview(review, { ...form, uploadKey })).rejects.toMatchObject(closed);
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
});

it("과거 고지나 명시적으로 동의하지 않은 항목이 있으면 거절하고 같은 키로 다시 신청할 수 있다", async () => {
  const write = { ...form, uploadKey: await uploadProfileReviewPdf(review, pdf, consent) };
  expect(write.noticeVersion).toBe("profile-review-v2");
  for (const invalid of [
    { noticeVersion: "profile-review-v1" }, { privacyAgreed: false }, { aiReviewAgreed: false },
    { overseasTransferAgreed: false }, { overseasTransferAgreed: null }, { overseasTransferAgreed: undefined },
    { overseasTransferAgreed: "true" }, { overseasTransferAgreed: 1 },
  ]) {
    const response = await fetch(base, {
      method: "POST", headers: { "X-Expected-Member-Id": "10" }, body: JSON.stringify({ ...write, ...invalid }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "EVENT_INVALID_INPUT" });
  }
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
  await expect(registerForProfileReview(review, write)).resolves.toHaveProperty("id", 1);
});

it.each([undefined, false, "true", 1])("품질 개선 동의가 %s여도 접수하고 동의 시각을 기록하지 않는다", async (improvementAgreed) => {
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  const response = await fetch(base, {
    method: "POST", headers: { "X-Expected-Member-Id": "10" }, body: JSON.stringify({ ...form, uploadKey, improvementAgreed }),
  });
  expect(response.status).toBe(201);
  session.role = "ADMIN";
  const summary = await fetchAdminProfileReviews(7, new AbortController().signal);
  expect(summary.registrations[0]).toMatchObject({ improvementAgreedAt: null, improvementExpiresAt: null });
});

it("국외 이전 국가와 보유 기간을 모두 보내야 하며 고지한 내용이 바뀌면 접수하지 않는다", async () => {
  const write = { ...form, uploadKey: await uploadProfileReviewPdf(review, pdf, consent) };
  for (const noticeTransfer of [undefined, null, {}, { countries: "한국" }, { ...form.noticeTransfer, countries: "" }]) {
    const response = await fetch(base, {
      method: "POST", headers: { "X-Expected-Member-Id": "10" }, body: JSON.stringify({ ...write, noticeTransfer }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  }
  for (const change of [{ countries: "다른 국가" }, { retentionPeriod: "다른 기간" }]) {
    const noticeTransfer = { ...form.noticeTransfer, ...change };
    await expect(registerForProfileReview(review, { ...write, noticeTransfer })).rejects.toMatchObject({ status: 409, code: "EVENT_CHANGED" });
  }
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
});

it("종료일 미정이면 발급·접수를 닫고 고지한 종료일이 바뀌면 새 동의를 요구한다", async () => {
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  const write = { ...form, uploadKey };
  event.endsOn = null;
  expect((await requestUpload()).status).toBe(409);
  await expect(registerForProfileReview(review, write)).rejects.toMatchObject({ code: "EVENT_REGISTRATION_CLOSED" });
  event.endsOn = "2030-11-10";
  await expect(registerForProfileReview(review, write)).rejects.toMatchObject({ code: "EVENT_CHANGED" });
  for (const noticeEndsOn of [undefined, null, "2030-02-29", "2030-11-10T00:00:00Z"]) {
    const response = await fetch(base, {
      method: "POST", headers: { "X-Expected-Member-Id": "10" }, body: JSON.stringify({ ...write, noticeEndsOn }),
    });
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  }
  await expect(registerForProfileReview(review, { ...write, noticeEndsOn: event.endsOn })).resolves.toHaveProperty("id", 1);
});

it("접수 뒤 행사 기간을 늘려도 원래 약속한 기한까지 본인·관리자만 접근하고 개선 동의로 연장하지 않는다", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  const receipt = await registerForProfileReview(review, { ...form, uploadKey, improvementAgreed: true });
  event.endsOn = "2030-11-20";
  vi.setSystemTime(new Date("2030-12-09T14:59:59.999Z"));
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual(receipt);
  vi.setSystemTime(new Date("2030-12-09T15:00:00Z"));
  session.role = "ADMIN";
  const signal = new AbortController().signal;
  const improvement = {
    registrationId: receipt.id, noticeVersion: PROFILE_REVIEW_NOTICE_VERSION, improvementAgreedAt: receipt.createdAt,
    improvementExpiresAt: "2031-11-09T15:00:00.000Z", usable: true,
  };
  await expect(fetchAdminProfileReviews(7, signal)).resolves.toEqual({
    registrations: [], averageSizeBytes: null, improvements: [improvement],
  });
  await expect(fetchAdminProfileReviews(8, signal)).resolves.toMatchObject({ improvements: [] });
  const path = "/api/v1/admin/events/7/profile-review-registrations";
  expect((await fetch(path + "/1/pdf")).status).toBe(404);
  expect((await fetch(path + "/archive")).status).toBe(404);
  session.role = "APPLICANT";
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual({ id: null, createdAt: null });
  await expect(startReviewProfileImport(7, 10, signal)).rejects.toMatchObject({ status: 404 });
  await expect(fetchAdminProfileReviews(7, signal)).rejects.toMatchObject({ status: 403 });
  session.role = "ADMIN";
  vi.setSystemTime(new Date("2031-11-09T15:00:00Z"));
  await expect(fetchAdminProfileReviews(7, signal)).resolves.toEqual({ registrations: [], averageSizeBytes: null, improvements: [] });
});

it("다른 신청자와 행사, 최종 마감을 구분한다", async () => {
  const write = { ...form, uploadKey: await uploadProfileReviewPdf(review, pdf, consent) };
  session.memberId++;
  await expect(registerForProfileReview(other, write)).rejects.toMatchObject({ status: 400 });
  session.memberId--;
  await expect(registerForProfileReview({ ...review, eventId: 8 }, write)).rejects.toMatchObject({ status: 400 });
  event.registrationClosed = true;
  await expect(registerForProfileReview(review, write)).rejects.toMatchObject({ status: 409 });
});

it("비공개 행사와 운영자·인증 대기 회원을 차단한다", async () => {
  await expect(getMyProfileReviewRegistration({ ...review, eventId: 9 })).rejects.toMatchObject({ status: 404 });
  session.role = "ADMIN";
  await expect(getMyProfileReviewRegistration(review)).rejects.toMatchObject({ code: "AUTH_FORBIDDEN" });
  Object.assign(session, { role: "PRODUCER", status: "PENDING" });
  await expect(getMyProfileReviewRegistration(review)).rejects.toMatchObject({ code: "AUTH_INACTIVE_MEMBER" });
});

it("재시도는 새 키로 전송하고 쓰기 요청에만 CSRF 헤더를 붙인다", async () => {
  const puts: string[] = [];
  const diagnostic = Promise.withResolvers<string>();
  server.use(http.post("/api/v1/upload-diagnostics", async ({ request }) => {
    expect(request.headers.has("X-Expected-Member-Id")).toBe(false);
    diagnostic.resolve(await request.text());
    return new HttpResponse(null, { status: 204 });
  }));
  server.use(http.put("/mock-storage/event-profile-reviews/:key", ({ request, params }) => {
    expect(request.headers.get("If-None-Match")).toBe("*");
    expect(request.headers.has("X-CSRF-Token")).toBe(false);
    expect(request.headers.has("X-Expected-Member-Id")).toBe(false);
    puts.push(String(params.key));
    if (puts.length === 1) return new HttpResponse(null, { status: 412 });
    return new HttpResponse(null, { status: 200 });
  }));
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  expect(new Set(puts).size).toBe(2);
  expect(uploadKey).toBe(puts[1]);
  const payload = await diagnostic.promise;
  expect(JSON.parse(payload)).toMatchObject({ uploadFlow: "EVENT_PROFILE_PDF", result: "RETRY_SUCCEEDED" });
  for (const secret of [...puts, pdf.name, form.email, form.phone, "%PDF", "mock-storage"]) {
    expect(payload).not.toContain(secret);
  }
  server.use(http.post(base, ({ request }) => {
    expect(request.headers.get("X-Expected-Member-Id")).toBe("10");
    expect(request.headers.get("X-CSRF-Token")).toBe("csrf");
    return HttpResponse.json({ id: 1 }, { status: 201 });
  }));
  await expect(registerForProfileReview(review, { ...form, uploadKey })).rejects.toThrow("신청 결과");
});

it("정확히 25MiB인 PDF와 비어 있는 MIME은 허용하고 잘못된 MIME이나 파일명은 거절한다", () => {
  expect(profileReviewPdfError(new File([new Uint8Array(MAX_PROFILE_REVIEW_BYTES)], "최대.PDF"))).toBeUndefined();
  expect(profileReviewPdfError(new File(["a"], "test.pdf", { type: "text/plain" }))).toBeTruthy();
  expect(profileReviewPdfError(new File(["a"], "a".repeat(252) + ".pdf"))).toBeTruthy();
});

it("불완전한 본인 조회 응답을 접수 또는 미신청으로 오인하지 않는다", async () => {
  for (const body of [{ id: null }, { id: 0, createdAt: "2026-01-01" }, { id: 1, createdAt: "unknown" }]) {
    server.use(http.get(base + "/me", () => HttpResponse.json(body)));
    await expect(getMyProfileReviewRegistration(review)).rejects.toThrow("신청 내역");
  }
});

it("빈 문서, 다른 형식과 용량 초과는 읽기 전에 거절한다", async () => {
  for (const file of [new File([], "empty.pdf"), new File(["a"], "wrong.docx"),
    new File([new Uint8Array(MAX_PROFILE_REVIEW_BYTES + 1)], "large.pdf")]) {
    await expect(uploadProfileReviewPdf(review, file, consent)).rejects.toThrow("25MB");
  }
});

it("PDF 전송 실패에는 PDF 안내와 오류 ID를 표시한다", async () => {
  server.use(http.post("/api/v1/upload-diagnostics", () => new HttpResponse(null, { status: 204 })),
    http.put("/mock-storage/event-profile-reviews/:key", () => new HttpResponse(null, { status: 403 })));
  await expect(uploadProfileReviewPdf(review, pdf, consent)).rejects.toThrow(/PDF 전송.*오류 ID/);
});

it("요청 형식과 실제 업로드 파일 오류를 구분한다", async () => {
  for (const body of [null, { originalFilename: "actor.pdf", contentType: "application/pdf", size: 0 }]) {
    const response = await fetch(base + "/pdf-uploads", { method: "POST", headers: { "X-Expected-Member-Id": "10" }, body: JSON.stringify(body) });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  }
  await expect(registerForProfileReview(review, { ...form, name: " ", uploadKey: "key" }))
    .rejects.toMatchObject({ code: "INVALID_REQUEST" });
  for (const offset of [0, 99999]) {
    const file = new File(["%PDF-1.7\n1 0 obj\nstartxref\n" + offset + "\n%%EOF\n"], "invalid.pdf");
    const uploadKey = await uploadProfileReviewPdf(review, file, consent);
    await expect(registerForProfileReview(review, { ...form, uploadKey })).rejects.toMatchObject({ code: "EVENT_INVALID_INPUT" });
  }
});

it("작성자와 현재 세션이 다르면 발급·확정·본인 조회를 모두 거절한다", async () => {
  server.use(http.post("/api/v1/upload-diagnostics", () => new HttpResponse(null, { status: 204 })));
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  session.memberId = other.expectedMemberId;
  const changed = { status: 409, code: "EVENT_MEMBER_CHANGED" };
  await expect(uploadProfileReviewPdf(review, pdf, consent)).rejects.toMatchObject({ cause: changed });
  await expect(registerForProfileReview(review, { ...form, uploadKey })).rejects.toMatchObject(changed);
  await expect(getMyProfileReviewRegistration(review)).rejects.toMatchObject(changed);
  await expect(getMyProfileReviewRegistration(other)).resolves.toEqual({ id: null, createdAt: null });
});

it("작성자 헤더가 없거나 잘못된 회원 번호이면 조회하지 않는다", async () => {
  for (const value of [null, "0", "010", "-1", "10, 10", "9223372036854775808"]) {
    const headers = new Headers();
    if (value) headers.set("X-Expected-Member-Id", value);
    const response = await fetch(base + "/me", { headers });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  }
});

it("취소된 파일 읽기가 늦게 끝나도 업로드 요청을 발급하지 않는다", async () => {
  const read = Promise.withResolvers<ArrayBuffer>();
  const file = new File([pdf], "delayed.pdf");
  vi.spyOn(file, "arrayBuffer").mockReturnValueOnce(read.promise);
  const controller = new AbortController();
  const requests = vi.spyOn(globalThis, "fetch");
  const upload = uploadProfileReviewPdf(review, file, consent, controller.signal);
  expect(file.arrayBuffer).toHaveBeenCalledOnce();
  controller.abort(new DOMException("expired", "TimeoutError"));
  read.resolve(await pdf.arrayBuffer());
  await expect(upload).rejects.toMatchObject({ name: "TimeoutError" });
  expect(requests).not.toHaveBeenCalled();
});

it("관리자는 확정한 PDF만 조회하며 개별 파일과 ZIP에 신청자 이름과 내부 키가 섞이지 않는다", async () => {
  const signal = new AbortController().signal;
  const path = "/api/v1/admin/events/7/profile-review-registrations";
  event.registrationCapacity = 2;
  await uploadProfileReviewPdf(review, pdf, consent);
  const receipt = await registerForProfileReview(review, {
    ...form, name: " 배우 ", email: " actor@example.test ", uploadKey: await uploadProfileReviewPdf(review, pdf, consent),
    improvementAgreed: true,
  });
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual(receipt);
  await expect(fetchAdminProfileReviews(7, signal)).rejects.toMatchObject({ status: 403 });
  session.memberId++;
  const longer = new File([pdf, "\n"], "second.pdf", { type: "application/pdf" });
  await registerForProfileReview(other, { ...form, uploadKey: await uploadProfileReviewPdf(other, longer, consent) });
  session.role = "ADMIN";
  const summary = await fetchAdminProfileReviews(7, signal);
  expect(summary.averageSizeBytes).toBe(pdf.size + 0.5);
  expect(summary.registrations).toHaveLength(2);
  expect(summary.registrations[0]).toEqual({
    ...receipt, name: form.name, phone: "010-1234-5678", email: form.email, sizeBytes: pdf.size,
    privacyAgreedAt: receipt.createdAt, aiReviewAgreedAt: receipt.createdAt, overseasTransferAgreedAt: receipt.createdAt,
    agreedTransfer: form.noticeTransfer, transferCurrent: true,
    improvementAgreedAt: receipt.createdAt, noticeVersion: form.noticeVersion,
    retentionExpiresAt: "2030-12-09T15:00:00.000Z", improvementExpiresAt: "2031-11-09T15:00:00.000Z",
  });
  const individual = await fetch(path + "/1/pdf");
  expect(individual.headers.get("Cache-Control")).toContain("no-store");
  expect(await individual.text()).toEqual(await pdf.text());
  const archive = await fetch(path + "/archive");
  const contents = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect(Object.keys(contents)).toEqual(["profile-1.pdf", "profile-2.pdf"]);
  expect(new TextDecoder().decode(contents["profile-2.pdf"])).toEqual(await longer.text());
  await expect(fetchAdminProfileReviews(8, signal)).resolves.toEqual({ registrations: [], averageSizeBytes: null, improvements: [] });
  await expect(fetchAdminProfileReviews(9, signal)).rejects.toMatchObject({ status: 404 });
  await expect(downloadProfileReviewPdf(8, summary.registrations[0], signal)).rejects.toMatchObject({ status: 404 });
  await expect(downloadProfileReviewArchive(8, signal)).rejects.toMatchObject({ status: 404 });
});

it("관리자 조회 시 신청 당시 고지 내용을 보존하고 현재 이전 조건과 일치하는지 다시 비교한다", async () => {
  const receipts = new MockReviewSubmissions();
  server.use(...profileReviewHandlers(() => event, () => true, receipts));
  const uploadKey = await uploadProfileReviewPdf(review, pdf, consent);
  await registerForProfileReview(review, { ...form, uploadKey });
  session.role = "ADMIN";
  const signal = new AbortController().signal;
  const current = await fetchAdminProfileReviews(7, signal);
  expect(current.registrations[0]).toMatchObject({ agreedTransfer: form.noticeTransfer, transferCurrent: true });
  const changed = { ...form.noticeTransfer, retentionPeriod: "이전과 다른 기간" };
  server.use(...adminProfileReviewHandlers(receipts, () => true, changed));
  const stale = await fetchAdminProfileReviews(7, signal);
  expect(stale.registrations[0]).toMatchObject({ agreedTransfer: form.noticeTransfer, transferCurrent: false });
});

it("전송 중 잘린 PDF나 ZIP, 로그인 HTML을 파일로 저장하지 않는다", async () => {
  session.role = "ADMIN";
  const path = "/api/v1/admin/events/7/profile-review-registrations";
  const signal = new AbortController().signal;
  const row = {
    id: 2, ...form, createdAt: "", privacyAgreedAt: "", aiReviewAgreedAt: "", sizeBytes: pdf.size,
    overseasTransferAgreedAt: null, improvementAgreedAt: null, agreedTransfer: null, transferCurrent: false,
    retentionExpiresAt: null, improvementExpiresAt: null,
  };
  server.use(http.get(path + "/2/pdf", () => new HttpResponse(pdf.slice(0, -1), {
    headers: { "Content-Type": "application/pdf" },
  })));
  server.use(http.get(path + "/archive", () => new HttpResponse(new Uint8Array(256), {
    headers: { "Content-Type": "application/zip" },
  })));
  await expect(downloadProfileReviewPdf(7, row, signal)).rejects.toThrow("PDF 전송");
  await expect(downloadProfileReviewArchive(7, signal)).rejects.toThrow("ZIP 전송");
  server.use(http.get(path + "/archive", () => HttpResponse.html("로그인")));
  await expect(downloadProfileReviewArchive(7, signal)).rejects.toThrow("파일 형식");
});

it("본인이 접수한 PDF만 배우 가져오기로 연결하고 점검 접수는 그대로 유지한다", async () => {
  const start = (member = 10) => startReviewProfileImport(7, member, new AbortController().signal);
  await expect(start()).rejects.toMatchObject({ status: 404 });
  const key = await uploadProfileReviewPdf(review, pdf, consent);
  await expect(start()).rejects.toMatchObject({ status: 404 });
  const saved = await registerForProfileReview(review, { ...form, uploadKey: key });
  session.memberId = 11;
  await expect(start()).rejects.toMatchObject({ status: 409, code: "EVENT_MEMBER_CHANGED" });
  await expect(start(11)).rejects.toMatchObject({ status: 404 });
  session.memberId = 10;
  session.role = "PRODUCER";
  await expect(start()).rejects.toMatchObject({ status: 403 });
  session.role = "APPLICANT";
  event.registrationClosed = true;
  await expect(start()).resolves.toMatchObject({ status: "QUEUED" });
  await expect(start()).rejects.toMatchObject({ code: "PROFILE_IMPORT_IN_PROGRESS" });
  await expect(getMyProfileReviewRegistration(review)).resolves.toEqual(saved);
});
