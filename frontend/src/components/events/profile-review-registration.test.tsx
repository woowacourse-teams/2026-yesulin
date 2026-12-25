// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EventNotFound from "@/app/events/not-found";
import type { FrontendAuthSession } from "@/components/auth/auth-session";
import { startReviewProfileImport } from "@/features/applicants/profile-import";
import { ApplicantRequestError } from "@/features/applicants/request";
import { AuditionRequestError, request } from "@/features/auditions/api-client";
import { getMyProfileReviewRegistration, registerForProfileReview, uploadProfileReviewPdf } from "@/features/events/profile-review";
import type { PublicEvent } from "@/features/events/types";
import { AUTH_UNAUTHORIZED_EVENT } from "@/features/auth/unauthorized";
import { SafeUploadError } from "@/features/files/safe-upload";
import { EventRoute } from "./event-detail";
import { EventRegistrationRoute } from "./event-registration";

const auth = vi.hoisted(() => ({ sessionReady: true, session: null as FrontendAuthSession | null, setSession: vi.fn(), replace: vi.fn(), push: vi.fn() }));
const pathname = vi.hoisted(() => vi.fn<() => string>());
vi.mock("next/navigation", () => ({ useRouter: () => auth, usePathname: pathname }));
vi.mock("@sentry/nextjs", () => ({ captureEvent: vi.fn() }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => auth }));
vi.mock("./event-screen", () => ({
  EventScreen: ({ children }: { children: React.ReactNode }) => children, EventPhaseBadge: () => null,
}));
vi.mock("@/features/applicants/profile-import", () => ({ startReviewProfileImport: vi.fn() }));
vi.mock("@/features/applicants/profile-mode", () => ({ applicantProfileApiEnabled: true }));
vi.mock("@/features/auditions/api-client", async (original) => ({
  ...await original<typeof import("@/features/auditions/api-client")>(), request: vi.fn(),
}));
vi.mock("@/features/events/profile-review", async (original) => ({
  ...await original<typeof import("@/features/events/profile-review")>(),
  getMyProfileReviewRegistration: vi.fn(), registerForProfileReview: vi.fn(), uploadProfileReviewPdf: vi.fn(),
}));

const event: PublicEvent = {
  id: 7, title: "프로필 점검", body: "신청 안내", summary: null, detailBody: null, detailImageUrls: [],
  startsOn: null, endsOn: "2028-02-29", phase: "ONGOING", coverImageUrl: null, applyUrl: "https://example.test", applyLabel: null,
  registrationType: "PROFILE_REVIEW", registrationEnabled: false, registrationOpen: true, registrationStatus: "OPEN",
  profileReviewTransfer: { countries: "미국", retentionPeriod: "테스트 안내" },
  registrationCapacity: 2, registrationCount: 0, registrationClosed: false, registrationNotice: "점검 안내",
  registrationConfirmationEnabled: false, registrationConfirmationMessage: null, businessCardOpen: false, businessCardClosesAt: null,
};
const login = "/login?returnTo=%2Fevents%2F7%2Fregister";
const review = { eventId: 7, expectedMemberId: 1 };
const person = { name: "배우", phone: "010-1234-5678", email: "member@example.test" };
const receipt = { id: 13, createdAt: "2026-12-22T20:30:00Z" };
const empty = { id: null, createdAt: null };
const file = new File(["%PDF"], "배우.PDF", { type: "application/pdf" });
const lookup = vi.mocked(getMyProfileReviewRegistration);
const register = vi.mocked(registerForProfileReview);
const upload = vi.mocked(uploadProfileReviewPdf);
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  auth.session = { role: "APPLICANT", memberId: 1, credential: "member-1", displayName: "배우" };
  auth.sessionReady = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  lookup.mockResolvedValue(empty);
  vi.mocked(request).mockResolvedValue({ basicInformation: person });
  upload.mockResolvedValue("key");
  register.mockResolvedValue(receipt);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function emulateOlderBrowser() {
  vi.stubGlobal("AbortSignal", class {});
  vi.stubGlobal("AbortController", class extends AbortController {
    constructor() {
      super();
      Object.defineProperty(this.signal, "reason", { value: undefined });
      Object.defineProperty(this.signal, "throwIfAborted", { value: undefined, writable: true });
    }
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function expectNoTimersAfterIdle() {
  await advance(1);
  expect(vi.getTimerCount()).toBe(0);
}

async function open(overrides: Partial<PublicEvent> = {}) {
  await act(async () => root.render(<EventRegistrationRoute eventId="7" initial={{ ...event, ...overrides }} />));
}
function field(key: string) {
  return container.querySelector<HTMLInputElement>("#review-" + key)!;
}
async function edit(key: string, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(key), value);
    field(key).dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(pdf = file) {
  await act(async () => {
    Object.defineProperty(field("file"), "files", { configurable: true, value: [pdf] });
    field("file").dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function send() {
  container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}
async function submit() {
  await act(async () => send());
}
async function ready() {
  await open();
  await choose();
  await act(async () => { field("privacy").click(); field("ai").click(); field("transfer").click(); });
}

it("공개 글은 외부 링크 대신 비회원 로그인과 회원 신청 진입을 구분한다", async () => {
  const member = auth.session;
  auth.session = null;
  await act(async () => root.render(<EventRoute eventId="7" initial={event} />));
  expect(container.textContent).toContain("무료 점검 신청하기");
  expect(container.textContent).toContain("OpenAI");
  expect(container.textContent).toContain("직접 검토");
  expect(container.querySelector("a")?.getAttribute("href")).toBe(login);
  auth.session = member;
  await act(async () => root.render(<EventRoute eventId="7" initial={event} />));
  expect(container.querySelector("a")?.getAttribute("href")).toBe("/events/7/register");
  expect(lookup).not.toHaveBeenCalled();
});

it("로그인하지 않아도 종료된 점검 행사에서 철회 연락처와 접수 번호 분실 안내를 본다", async () => {
  auth.session = null;
  const ended = { ...event, phase: "ENDED", registrationOpen: false, registrationStatus: "ENDED" } as const;
  await act(async () => root.render(<EventRoute eventId="7" initial={ended} />));
  expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
  expect(container.textContent).toContain("동의 철회");
  expect(container.textContent).toContain("접수 번호를 모르면");
  expect(container.textContent).toContain("신청할 때 사용한 이메일");
  expect(container.textContent).toContain("행사 번호 7");
  expect(lookup).not.toHaveBeenCalled();
});

it.each(["/events/73", "/events/73/register"])("서버가 %s를 찾지 못해도 주소의 행사 번호와 철회 방법만 안내한다", async path => {
  auth.session = null;
  pathname.mockReturnValue(path);
  await act(async () => root.render(<EventNotFound />));
  expect(container.textContent).toContain("이벤트를 찾을 수 없어요");
  expect(container.textContent).toContain("프로필 점검을 신청하셨다면");
  expect(container.textContent).toContain("행사 번호 73");
  expect(container.textContent).toContain("접수 번호를 모르면");
  expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
  expect(container.textContent).not.toContain(event.body);
  expect(request).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
});

it("이벤트 주소가 잘못된 경우 주소 문자열을 행사 번호로 보여주지 않는다", async () => {
  pathname.mockReturnValue("/events/73example");
  await act(async () => root.render(<EventNotFound />));
  expect(container.textContent).not.toContain("73example");
  expect(container.textContent).not.toContain("행사 번호");
});

it.each([EventRoute, EventRegistrationRoute])("브라우저에서 404를 받아도 행사 번호와 철회 문의처를 유지한다", async Route => {
  const logger = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    vi.mocked(request).mockRejectedValueOnce(new AuditionRequestError("", 404, "", "EVENT_NOT_FOUND"));
    await act(async () => root.render(<Route eventId="73" initial={null} />));
    expect(container.textContent).toContain("행사 번호 73");
    expect(container.textContent).toContain("동의 철회");
    expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  } finally {
    logger.mockRestore();
  }
});

it("일반 명함 행사는 비로그인으로 신청서에 진입하고 외부 행사는 새 창을 유지한다", async () => {
  auth.session = null;
  const general = { ...event, registrationType: "GENERAL", registrationEnabled: true, businessCardOpen: true } as const;
  await act(async () => root.render(<EventRoute eventId="7" initial={general} />));
  expect(container.querySelector("a")?.getAttribute("href")).toBe("/events/7/register");
  expect(container.textContent).not.toContain("OpenAI");
  expect(container.textContent).not.toContain("minjun@yesulin.art");
  await act(async () => root.render(<EventRoute key="external" eventId="7" initial={{ ...event, registrationType: "EXTERNAL" }} />));
  expect(container.querySelector("a")?.getAttribute("href")).toBe(event.applyUrl);
  expect(container.querySelector("a")?.target).toBe("_blank");
  expect(lookup).not.toHaveBeenCalled();
});

it("신청서 직행은 세션 확인 후 비회원만 복귀 주소와 함께 로그인으로 보낸다", async () => {
  auth.session = null;
  auth.sessionReady = false;
  await open();
  expect(auth.replace).not.toHaveBeenCalled();
  auth.sessionReady = true;
  await open();
  expect(auth.replace).toHaveBeenCalledWith(login);
  expect(lookup).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(container.querySelector("form")).toBeNull();
});

it("공연사 이메일 인증 도중 세션이 만료되면 로그인을 다시 안내한다", async () => {
  auth.session = { memberId: 2, credential: "member-2", role: "PRODUCER", displayName: "극단", producerStatus: "PENDING" };
  await open();
  await act(async () => { window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT)); });
  expect(auth.setSession).toHaveBeenCalledWith(null);
  auth.session = null;
  await open();
  expect(auth.replace).toHaveBeenCalledWith(login);
  expect(lookup).not.toHaveBeenCalled();
});

it("인증 대기 중 계정이 바뀌면 이전 공연사의 인증번호를 지운다", async () => {
  auth.session = { memberId: 2, credential: "member-2", role: "PRODUCER", displayName: "극단", producerStatus: "PENDING" };
  await open();
  const code = () => container.querySelector<HTMLInputElement>("#producer-verification-code")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(code(), "012345");
    code().dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(code().value).toBe("012345");
  auth.session = { ...auth.session, memberId: 3, credential: "member-3" };
  await open();
  expect(code().value).toBe("");
  expect(lookup).not.toHaveBeenCalled();
});

it("공연사 인증 후 담당자 정보로 채우고 없는 이름은 비워 둔다", async () => {
  auth.session = { memberId: 2, credential: "member-2", role: "PRODUCER", displayName: "극단", producerStatus: "PENDING" };
  await open();
  expect(container.textContent).toContain("인증번호 6자리");
  expect(lookup).not.toHaveBeenCalled();
  auth.session = { ...auth.session, producerStatus: "ACTIVE" };
  vi.mocked(request).mockResolvedValueOnce({ ...person, companyName: "극단", contactName: null });
  await open();
  expect(request).toHaveBeenCalledWith("/v1/producers/me", expect.objectContaining({
    cache: "no-store", headers: { "X-Expected-Member-Id": "2" },
  }), expect.any(Function));
  expect(field("name").value).toBe("");
  expect(field("email").value).toBe(person.email);
});

it("늦은 회원 정보는 수동 수정과 삭제를 덮지 않고 계정 전환 시 입력을 비운다", async () => {
  const delayed = Promise.withResolvers<unknown>();
  vi.mocked(request).mockReturnValueOnce(delayed.promise);
  await ready();
  await edit("name", "수정");
  await edit("phone", "010");
  await edit("phone", "");
  await act(async () => delayed.resolve({ basicInformation: person }));
  expect(request).toHaveBeenCalledWith("/v1/applicants/me/profile", expect.objectContaining({
    cache: "no-store", headers: { "X-Expected-Member-Id": "1" },
  }), expect.any(Function));
  expect(field("name").value).toBe("수정");
  expect(field("phone").value).toBe("");
  expect(field("email").value).toBe(person.email);
  auth.session = { memberId: 3, credential: "member-3", role: "APPLICANT", displayName: "다른 회원" };
  vi.mocked(request).mockRejectedValueOnce(new TypeError());
  await open();
  expect(field("name").value).toBe("");
  expect(field("email").value).toBe("");
  expect(field("ai").checked).toBe(false);
  expect(field("transfer").checked).toBe(false);
  expect(field("improvement").checked).toBe(false);
  expect(container.textContent).not.toContain(file.name);
  expect(container.textContent).toContain("직접 입력");
  expect(container.textContent).toContain("계정이 변경");
  expect(lookup).toHaveBeenLastCalledWith({ eventId: 7, expectedMemberId: 3 }, expect.anything());
});

it.each(["APPLICANT", "PRODUCER"] as const)("%s 연락처 조회 중 계정이 바뀌면 기존 입력을 폐기한다", async (role) => {
  const contact = Promise.withResolvers<unknown>();
  auth.session = { memberId: 1, credential: "member-1", role, displayName: "회원" };
  vi.mocked(request).mockReturnValueOnce(contact.promise);
  await ready();
  await edit("name", "수동 입력");
  await act(async () => contact.reject(new AuditionRequestError("", 409, "", "AUTH_MEMBER_CHANGED")));
  expect(container.textContent).toContain("계정이 변경");
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).not.toContain(file.name);
  expect(upload).not.toHaveBeenCalled();
  expect(register).not.toHaveBeenCalled();
});

it("계정 전환 전의 늦은 연락처 응답은 새 신청서에 반영하지 않는다", async () => {
  const contact = Promise.withResolvers<unknown>();
  vi.mocked(request).mockReturnValueOnce(contact.promise);
  await open();
  auth.session = { memberId: 3, credential: "member-3", role: "APPLICANT", displayName: "다른 회원" };
  await open();
  await act(async () => contact.resolve({ basicInformation: { name: "이전 회원" } }));
  expect(field("name").value).toBe(person.name);
  expect(field("email").value).toBe(person.email);
});

it("처음 로그인한 계정으로 돌아와도 직전 계정의 입력을 지우고 전환을 알린다", async () => {
  const initial = auth.session;
  await open();
  auth.session = { memberId: 2, credential: "member-2", role: "APPLICANT", displayName: "다른 회원" };
  await ready();
  await edit("name", "다른 회원");
  await act(async () => field("improvement").click());
  auth.session = initial;
  await open();
  expect(field("name").value).toBe(person.name);
  expect(field("privacy").checked).toBe(false);
  expect(field("ai").checked).toBe(false);
  expect(container.textContent).not.toContain(file.name);
  expect(container.textContent).toContain("계정이 변경");
  expect(lookup).toHaveBeenLastCalledWith(review, expect.anything());
});

it("누락된 항목 오류를 모두 연결하고 입력을 마친 항목만 다시 검사한다", async () => {
  vi.mocked(request).mockResolvedValueOnce({ basicInformation: {} });
  await open();
  await submit();
  expect(document.activeElement).toBe(field("name"));
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(7);
  for (const key of ["name", "phone", "email", "file", "privacy", "ai", "transfer"]) {
    expect(field(key).getAttribute("aria-invalid")).toBe("true");
    const errorId = field(key).getAttribute("aria-errormessage")!;
    expect(document.getElementById(errorId)?.textContent).toBeTruthy();
  }
  await edit("name", person.name);
  await act(async () => field("name").blur());
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(6);
  expect(field("name").getAttribute("aria-invalid")).not.toBe("true");
  await act(async () => field("privacy").click());
  await choose();
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(4);
  expect(field("ai").getAttribute("aria-invalid")).toBe("true");
  expect(upload).not.toHaveBeenCalled();
});

it("연락처, PDF 한 개와 필수 동의 세 항목을 모두 검증하기 전에는 업로드하지 않는다", async () => {
  await open();
  await choose(new File(["ppt"], "profile.ppt"));
  expect(container.textContent).toContain("25MB 이하 PDF");
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  await submit();
  expect(document.activeElement).toBe(field("file"));
  await choose();
  await submit();
  expect(document.activeElement).toBe(field("privacy"));
  await act(async () => field("privacy").click());
  await submit();
  expect(document.activeElement).toBe(field("ai"));
  await act(async () => field("ai").click());
  await submit();
  expect(document.activeElement).toBe(field("transfer"));
  expect(upload).not.toHaveBeenCalled();
  await act(async () => field("transfer").click());
  for (const [key, value] of Object.entries(person)) {
    await edit(key, " ");
    await submit();
    expect(document.activeElement).toBe(field(key));
    await edit(key, value);
  }
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="PDF 삭제"]')!.click());
  await submit();
  expect(upload).not.toHaveBeenCalled();
  expect(register).not.toHaveBeenCalled();
});

it("상세보기를 열어도 동의하지 않으며 연장 보관은 별도 선택으로만 전송한다", async () => {
  await open();
  const details = [...container.querySelectorAll("details")];
  expect(details).toHaveLength(4);
  for (const panel of details) await act(async () => panel.querySelector("summary")!.click());
  expect(container.querySelectorAll("input:checked")).toHaveLength(0);
  expect(container.querySelectorAll('input[type="checkbox"]:required')).toHaveLength(3);
  expect(field("improvement").required).toBe(false);
  expect(container.textContent).toContain("2028-03-30까지");
  expect(container.textContent).toContain("2029-02-28까지");
  expect(container.textContent).toContain("테스트 안내");
  expect(container.textContent).toContain("dsar@openai.com");
  expect(container.textContent).toContain("privacykorea@openai.com");
  expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
  await ready();
  await act(async () => field("improvement").click());
  await submit();
  expect(register.mock.calls[0][1].improvementAgreed).toBe(true);
  expect(container.textContent).toContain("신청서에 적은 이메일");
  expect(container.textContent).toContain("행사 번호 7");
  expect(container.textContent).toContain("행사 번호와 접수 번호를 보관해 주세요");
  expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
});

it("종료일 또는 국외 이전 조건이 비면 신규 신청은 막고 접수 내역 조회는 유지한다", async () => {
  await open({ profileReviewTransfer: null });
  expect(container.querySelector("form")).toBeNull();
  expect(lookup).toHaveBeenCalledOnce();
  await open({ endsOn: null });
  expect(container.querySelector("form")).toBeNull();
  expect(upload).not.toHaveBeenCalled();
});

it("발급 전에 국외 이전 안내가 바뀌면 파일과 기존 동의를 폐기하고 접수를 중단한다", async () => {
  const cause = new AuditionRequestError("", 409, "", "EVENT_CHANGED");
  upload.mockRejectedValueOnce(new SafeUploadError({
    stage: "UPLOAD_REQUEST", flow: "EVENT_PROFILE_PDF", incidentId: "changed", attempt: 1,
    code: "UPLOAD_REQUEST_FAILED", cause,
  }));
  await ready();
  await submit();
  expect(container.textContent).toContain("행사 안내가 바뀌었어요");
  expect(container.querySelector("form")).toBeNull();
  expect(register).not.toHaveBeenCalled();
});

it("접수 중 안내가 변경되면 예전 동의로 재제출할 수 없다", async () => {
  register.mockRejectedValueOnce(new AuditionRequestError("", 409, "", "EVENT_CHANGED"));
  await ready();
  await submit();
  expect(container.textContent).toContain("행사 안내가 바뀌었어요");
  expect(container.querySelector("form")).toBeNull();
  expect(register).toHaveBeenCalledOnce();
});

it("중복 클릭은 한 번만 전송하고 PUT 후 실제 접수가 끝날 때만 완료를 표시한다", async () => {
  const delayed = Promise.withResolvers<typeof receipt>();
  register.mockReturnValueOnce(delayed.promise);
  await ready();
  await act(async () => { send(); send(); });
  expect(upload).toHaveBeenCalledOnce();
  expect(lookup).toHaveBeenCalledWith(review, expect.anything());
  expect(upload).toHaveBeenCalledWith(review, file, expect.objectContaining({
    noticeEndsOn: event.endsOn, noticeTransfer: event.profileReviewTransfer,
    privacyAgreed: true, aiReviewAgreed: true, overseasTransferAgreed: true,
  }), expect.any(AbortSignal));
  expect(register).toHaveBeenCalledExactlyOnceWith(review, {
    ...person, uploadKey: "key", privacyAgreed: true, aiReviewAgreed: true, noticeVersion: "profile-review-v2",
    noticeEndsOn: event.endsOn, noticeTransfer: event.profileReviewTransfer,
    overseasTransferAgreed: true, improvementAgreed: false,
  }, expect.anything());
  expect(container.textContent).not.toContain("접수됐어요");
  await act(async () => delayed.resolve(receipt));
  expect(container.textContent).toContain("접수 번호 13");
  expect(container.textContent).toContain("2026-12-23 05:30");
  expect(container.querySelector("form")).toBeNull();
});

it("보관 기한이 지나 내 접수 정보가 없어도 철회 방법을 볼 수 있다", async () => {
  await open({ phase: "ENDED", registrationOpen: false, registrationStatus: "ENDED" });
  expect(lookup).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("참가 신청 기간이 끝났습니다.");
  expect(container.textContent).toContain("동의 철회");
  expect(container.textContent).toContain("접수 번호를 모르면");
  expect(container.querySelector('a[href="mailto:minjun@yesulin.art"]')).not.toBeNull();
  expect(container.textContent).not.toContain("접수 번호 13");
  expect(container.textContent).not.toContain(person.email);
  expect(request).not.toHaveBeenCalled();
});

it("마감 후에도 본인 접수만 확인하고 연락처는 조회하지 않는다", async () => {
  lookup.mockResolvedValueOnce(receipt);
  await open({ registrationOpen: false, registrationStatus: "ENDED" });
  expect(container.textContent).toContain("접수 번호 13");
  expect(request).not.toHaveBeenCalled();
});

it.each([{ registrationStatus: "FULL" }, { registrationClosed: true }, { registrationCount: 2 }, { phase: "ENDED" }] as const)(
  "접수할 수 없을 때 신청 입력을 막는다 %o", async (closed) => {
    await open(closed);
    expect(container.querySelector("form")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  },
);

it("첫 조회 실패는 재확인 전까지 신청을 막는다", async () => {
  lookup.mockRejectedValueOnce(new TypeError());
  await open();
  expect(container.querySelector("form")).toBeNull();
  await act(async () => container.querySelector("button")!.click());
  expect(field("email").value).toBe(person.email);
});

it("임시 발급 한도에 도달하면 재시도 안내와 사용자가 입력한 연락처·파일·동의를 유지한다", async () => {
  await ready();
  await edit("name", "직접 수정");
  upload.mockRejectedValueOnce(new SafeUploadError({
    stage: "UPLOAD_REQUEST", flow: "EVENT_PROFILE_PDF", incidentId: "sample", attempt: 1,
    code: "UPLOAD_REQUEST_FAILED", cause: new AuditionRequestError("", 429, "", "EVENT_PDF_UPLOAD_LIMIT"),
  }));
  await submit();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("임시 PDF 업로드 한도(5개)");
  expect(field("name").value).toBe("직접 수정");
  expect(field("privacy").checked).toBe(true);
  expect(field("ai").checked).toBe(true);
  expect(register).not.toHaveBeenCalled();
  expect(lookup).toHaveBeenCalledOnce();
  await submit();
  expect(upload).toHaveBeenLastCalledWith(review, file, expect.anything(), expect.any(AbortSignal));
  expect(container.textContent).toContain("접수 번호 13");
});

it("저장소 확인 장애는 같은 키로 재시도하고 잘못된 PDF와 교체한 파일은 새로 올린다", async () => {
  register.mockRejectedValueOnce(new AuditionRequestError("", 502, "", "EVENT_PDF_UNAVAILABLE"))
    .mockRejectedValueOnce(new AuditionRequestError("", 400, "", "EVENT_INVALID_INPUT"))
    .mockRejectedValueOnce(new AuditionRequestError("", 502, "", "EVENT_PDF_UNAVAILABLE"));
  await ready();
  await submit();
  await submit();
  expect(upload).toHaveBeenCalledOnce();
  expect(field("privacy").checked).toBe(true);
  await submit();
  expect(upload).toHaveBeenCalledTimes(2);
  await choose(new File(["%PDF"], "새.pdf"));
  await submit();
  expect(upload).toHaveBeenCalledTimes(3);
  expect(container.textContent).toContain("접수 번호 13");
});

it("최종 응답과 조회를 둘 다 잃어도 재전송 없이 접수를 확인할 수 있다", async () => {
  emulateOlderBrowser();
  await ready();
  register.mockRejectedValueOnce(new TypeError());
  lookup.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(receipt);
  await submit();
  expect(container.textContent).toContain("접수 내역 다시 확인하기");
  await submit();
  expect(register).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("접수 번호 13");
});

it("응답 유실 후 본인 접수가 없을 때만 수동 재신청할 수 있다", async () => {
  register.mockRejectedValueOnce(new TypeError());
  await ready();
  await submit();
  expect(container.textContent).toContain("접수 내역이 없어요");
  expect(register).toHaveBeenCalledOnce();
  await submit();
  expect(upload).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("접수 번호 13");
});

it.each(["발급", "최종 접수"])("%s 단계의 중복 오류도 본인 접수 결과를 조회한다", async (stage) => {
  emulateOlderBrowser();
  await ready();
  const duplicate = new AuditionRequestError("", 409, "", "EVENT_REGISTRATION_DUPLICATE");
  if (stage === "발급") upload.mockRejectedValueOnce(new SafeUploadError({
    stage: "UPLOAD_REQUEST", flow: "EVENT_PROFILE_PDF", incidentId: "sample", attempt: 1,
    code: "UPLOAD_REQUEST_FAILED", cause: duplicate,
  }));
  if (stage === "최종 접수") register.mockRejectedValueOnce(duplicate);
  lookup.mockResolvedValueOnce(receipt);
  await submit();
  if (stage === "발급") expect(register).not.toHaveBeenCalled();
  if (stage === "최종 접수") expect(register).toHaveBeenCalledOnce();
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("접수 번호 13");
});

it.each([[401, "회원 로그인"], [403, "이 계정"], [404, "현재 신청"], [409, "모집이 마감"]] as const)(
  "최종 요청 실패를 구분하고 다시 제출하지 않는다 %i", async (status, title) => {
    register.mockRejectedValueOnce(new AuditionRequestError("", status, "", "EVENT_REGISTRATION_CLOSED"));
    await ready();
    await submit();
    expect(container.textContent).toContain(title);
    expect(container.querySelector("form")).toBeNull();
    if (status === 401) {
      expect(auth.setSession).toHaveBeenCalledWith(null);
      auth.session = null;
      await open();
      expect(auth.replace).toHaveBeenCalledWith(login);
    }
  },
);

it("전송 도중 로그아웃하면 요청을 중단하고 최종 신청을 보내지 않는다", async () => {
  emulateOlderBrowser();
  const delayed = Promise.withResolvers<string>();
  upload.mockReturnValueOnce(delayed.promise);
  await ready();
  await submit();
  const signal = upload.mock.calls[0][3]!;
  auth.session = null;
  await open();
  expect(signal.aborted).toBe(true);
  expect(() => signal.throwIfAborted()).toThrow(expect.objectContaining({ name: "AbortError" }));
  await expectNoTimersAfterIdle();
  await act(async () => delayed.resolve("late"));
  expect(register).not.toHaveBeenCalled();
});

it("회원 번호가 확인되지 않으면 접수 내역도 신청서도 열지 않는다", async () => {
  auth.session = { credential: "mock", role: "APPLICANT", displayName: "배우" };
  await open();
  expect(lookup).not.toHaveBeenCalled();
  expect(container.querySelector("form")).toBeNull();
});

it.each(["첫 조회", "발급", "최종 접수", "결과 재확인"])("%s 중 작성자 불일치 시 이전 신청서를 폐기한다", async (step) => {
  const changed = new AuditionRequestError("", 409, "", "EVENT_MEMBER_CHANGED");
  if (step === "첫 조회") {
    lookup.mockRejectedValueOnce(changed);
    await open();
  }
  if (step !== "첫 조회") {
    await ready();
    if (step === "발급") upload.mockRejectedValueOnce(new SafeUploadError({
      stage: "UPLOAD_REQUEST", flow: "EVENT_PROFILE_PDF", incidentId: "mismatch", attempt: 1,
      code: "UPLOAD_REQUEST_FAILED", cause: changed,
    }));
    if (step === "최종 접수") register.mockRejectedValueOnce(changed);
    if (step === "결과 재확인") {
      register.mockRejectedValueOnce(new TypeError());
      lookup.mockRejectedValueOnce(changed);
    }
    await submit();
  }
  expect(container.textContent).toContain("계정이 변경");
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).not.toContain(file.name);
  expect(container.textContent).not.toContain("접수됐어요");
  expect(lookup).toHaveBeenLastCalledWith(review, expect.anything());
  if (step === "첫 조회" || step === "발급") expect(register).not.toHaveBeenCalled();
  if (step !== "결과 재확인") expect(lookup).toHaveBeenCalledOnce();
});

it("AbortSignal 보조 메서드 없이 조회·자동 입력·PDF 업로드·최종 신청을 마치고 타이머를 해제한다", async () => {
  emulateOlderBrowser();
  await ready();
  expect(field("email").value).toBe(person.email);
  await submit();
  const contact = vi.mocked(request).mock.calls[0][1]?.signal;
  for (const signal of [lookup.mock.calls[0][1], contact, upload.mock.calls[0][3], register.mock.calls[0][2]]) {
    expect(() => signal!.throwIfAborted()).not.toThrow();
  }
  expect(container.textContent).toContain("접수 번호 13");
  await expectNoTimersAfterIdle();
});

it("첫 조회는 15초 뒤 재확인, 연락처는 10초 뒤 직접 입력으로 전환하고 늦은 응답은 무시한다", async () => {
  emulateOlderBrowser();
  const first = Promise.withResolvers<typeof receipt>();
  const contact = Promise.withResolvers<unknown>();
  lookup.mockReturnValueOnce(first.promise);
  vi.mocked(request).mockReturnValueOnce(contact.promise);
  await open();
  await advance(15_000);
  expect(lookup.mock.calls[0][1]?.aborted).toBe(true);
  expect(container.textContent).toContain("다시 확인하기");
  await act(async () => container.querySelector("button")!.click());
  await advance(10_000);
  expect(vi.mocked(request).mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(container.textContent).toContain("직접 입력");
  await act(async () => { first.resolve(receipt); contact.resolve({ basicInformation: person }); });
  expect(field("email").value).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

it("최종 신청이 60초, 재확인이 15초 지나면 재전송 없이 다시 조회한다", async () => {
  emulateOlderBrowser();
  await ready();
  const stalled = Promise.withResolvers<typeof receipt>();
  register.mockReturnValueOnce(stalled.promise);
  lookup.mockReturnValueOnce(stalled.promise).mockResolvedValueOnce(receipt);
  await submit();
  await advance(60_000);
  expect(register.mock.calls[0][2]?.aborted).toBe(true);
  expect(container.textContent).toContain("접수 확인 중");
  await advance(15_000);
  expect(lookup.mock.calls[1][1]?.aborted).toBe(true);
  expect(container.textContent).toContain("접수 내역 다시 확인하기");
  await submit();
  await act(async () => stalled.resolve({ ...receipt, id: 99 }));
  expect(register).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("접수 번호 13");
  await expectNoTimersAfterIdle();
});

it("PDF 읽기 지연은 180초 후 잠금을 풀고 파일 교체 후 늦은 완료를 무시한다", async () => {
  emulateOlderBrowser();
  await ready();
  const stalled = Promise.withResolvers<string>();
  upload.mockReturnValueOnce(stalled.promise);
  await submit();
  await advance(179_999);
  expect(field("file").matches(":disabled")).toBe(true);
  await advance(1);
  expect(upload.mock.calls[0][3]?.aborted).toBe(true);
  expect(field("file").matches(":disabled")).toBe(false);
  expect(container.textContent).toContain("시간");
  expect(field("name").value).toBe(person.name);
  expect(field("privacy").checked).toBe(true);
  expect(field("ai").checked).toBe(true);
  expect(register).not.toHaveBeenCalled();
  await choose(new File(["%PDF"], "교체.pdf"));
  await submit();
  await act(async () => stalled.resolve("late"));
  expect(register).toHaveBeenCalledExactlyOnceWith(review, expect.objectContaining({ uploadKey: "key" }), expect.anything());
  expect(container.textContent).toContain("접수 번호 13");
});

function reviewImportButton() {
  return [...container.querySelectorAll("button")].find(item => item.textContent?.includes("제출한 PDF로 프로필 채우기"));
}

it("접수 뒤 배우가 선택할 때만 PDF를 가져오며 중복 클릭해도 한 번만 시작한다", async () => {
  await ready();
  await submit();
  expect(startReviewProfileImport).not.toHaveBeenCalled();
  const button = reviewImportButton()!;
  await act(async () => { button.click(); button.click(); });
  expect(startReviewProfileImport).toHaveBeenCalledExactlyOnceWith(7, 1, expect.any(AbortSignal));
  expect(auth.push).toHaveBeenCalledWith("/applicants/profile#pdf-import");
});

it("공연사 접수증에는 프로필 가져오기를 제공하지 않는다", async () => {
  auth.session = { memberId: 2, credential: "p", role: "PRODUCER", displayName: "극단", producerStatus: "ACTIVE" };
  lookup.mockResolvedValue(receipt);
  await open();
  expect(container.textContent).toContain("접수 번호 13");
  expect(reviewImportButton()).toBeUndefined();
});

it.each([
  [409, "PROFILE_IMPORT_IN_PROGRESS", "PDF로 채우기 현황 보기"],
  [409, "PROFILE_IMPORT_DAILY_LIMIT", "PDF로 채우기 현황 보기"],
  [409, "PROFILE_IMPORT_RESULT_EXISTS", "PDF로 채우기 현황 보기"],
  [409, "EVENT_MEMBER_CHANGED", "계정 다시 확인하기"],
  [404, "EVENT_REGISTRATION_NOT_FOUND", "내 프로필 작성하기"],
  [502, "PROFILE_IMPORT_COPY_FAILED", "다시 시도"],
] as const)("접수 기록 재방문 시 %s %s 오류 뒤에도 신청서를 다시 보내지 않는다", async (status, code, message) => {
  lookup.mockResolvedValue(receipt);
  vi.mocked(startReviewProfileImport).mockRejectedValue(new ApplicantRequestError("안내", status, code, {}, ""));
  await open({ registrationOpen: false, registrationStatus: "CLOSED" });
  await act(async () => reviewImportButton()!.click());
  expect(container.textContent).toContain(message);
  expect(container.textContent).toContain("접수 번호 13");
  expect(register).not.toHaveBeenCalled();
  expect(auth.push).not.toHaveBeenCalled();
});

async function pendingReviewImport() {
  emulateOlderBrowser();
  lookup.mockResolvedValue(receipt);
  vi.mocked(startReviewProfileImport).mockReturnValue(new Promise(() => {}));
  await open();
  await act(async () => reviewImportButton()!.click());
  return vi.mocked(startReviewProfileImport).mock.calls[0]![2];
}

it("가져오는 중 계정을 바꾸면 요청을 중단하고 이전 계정의 프로필로 이동하지 않는다", async () => {
  const signal = await pendingReviewImport();
  auth.session = { role: "APPLICANT", memberId: 3, credential: "member-3", displayName: "다른 배우" };
  lookup.mockResolvedValue(empty);
  await open();
  expect(signal.aborted).toBe(true);
  expect(auth.push).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain("접수 번호 13");
  await expectNoTimersAfterIdle();
});

it("가져오기 응답이 없으면 60초 후 접수증에서 다시 시도할 수 있다", async () => {
  const signal = await pendingReviewImport();
  await advance(60_000);
  expect(signal.aborted).toBe(true);
  expect(reviewImportButton()?.disabled).toBe(false);
  expect(container.textContent).toContain("접수 번호 13");
  expect(auth.push).not.toHaveBeenCalled();
  await expectNoTimersAfterIdle();
});
