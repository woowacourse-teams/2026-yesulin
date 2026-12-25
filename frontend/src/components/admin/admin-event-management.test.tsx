// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AdminApiError, changeEventRegistrationClosed, changeEventStatus, deleteEvent, downloadProfileReviewArchive,
  downloadProfileReviewPdf, fetchAdminEvent, fetchAdminEvents, fetchAdminProfileReviews, updateEvent,
} from "@/features/admin/api";
import type { AdminEvent, AdminProfileReviewSummary } from "@/features/admin/types";
import { emptyEventDraft, writeOfEvent } from "@/features/events/draft";
import { reportError } from "@/features/monitoring/report-error";
import { AdminEventManagement } from "./admin-event-management";
import { AdminEvents } from "./admin-events";
import { formatDateTime } from "./admin-format";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/features/admin/api", async original => ({
  ...await original<typeof import("@/features/admin/api")>(),
  fetchAdminProfileReviews: vi.fn(), downloadProfileReviewArchive: vi.fn(), downloadProfileReviewPdf: vi.fn(),
  fetchAdminEvent: vi.fn(), fetchAdminEvents: vi.fn(), createEvent: vi.fn(), updateEvent: vi.fn(),
  changeEventStatus: vi.fn(), changeEventRegistrationClosed: vi.fn(), deleteEvent: vi.fn(), uploadEventImage: vi.fn(),
}));
vi.mock("@/features/auth/session-api", () => ({ logout: vi.fn() }));
vi.mock("./admin-session-ended", () => ({ AdminSessionEnded: () => <p>관리자 세션 종료</p> }));
vi.mock("./admin-event-registrations", () => ({ AdminEventRegistrations: ({ eventId }: { eventId: number }) => <section aria-label="참가 신청자">행사 {eventId} 참가자</section> }));
vi.mock("./admin-event-business-card-stats", () => ({ AdminEventBusinessCardStats: ({ eventId }: { eventId: number }) => <section aria-label="명함 접속 기록">행사 {eventId} 접속 통계</section> }));
vi.mock("./admin-shell", async () => {
  const { SecondaryButton, SecondaryLink } = await import("@/components/ui/controls");
  return {
    AdminShell: ({ actions, children }: { actions: ReactNode; children: ReactNode }) => <main>{actions}{children}</main>,
    AdminActionButton: SecondaryButton, AdminActionLink: SecondaryLink,
    AdminEmptyState: ({ title }: { title: string }) => <p>{title}</p>,
  };
});
const event: AdminEvent = {
  ...writeOfEvent({ ...emptyEventDraft(), title: "첫 번째 행사", body: "행사 개요", registrationType: "GENERAL" as const, registrationCapacity: "3", registrationNotice: "보증금 안내" }),
  id: 6, status: "PUBLISHED", phase: "ONGOING", bannerVisible: false,
  registrationCount: 2, registrationClosed: false, registrationStatus: "OPEN",
  createdAt: "2026-10-28T06:00:00Z", updatedAt: "2026-10-28T06:00:00Z",
};
const review: AdminEvent = {
  ...event, status: "PENDING", registrationType: "PROFILE_REVIEW", registrationEnabled: false,
  registrationStatus: "DISABLED", registrationCount: 0,
};
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.clearAllMocks();
  vi.mocked(updateEvent).mockReset();
  vi.mocked(changeEventStatus).mockReset();
  vi.mocked(changeEventRegistrationClosed).mockReset();
  vi.mocked(deleteEvent).mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  vi.mocked(fetchAdminEvents).mockResolvedValue([event]); vi.mocked(fetchAdminEvent).mockResolvedValue(event);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it("목록은 관리 링크만 제공하고 참가자나 수정 폼을 펼치지 않는다", async () => {
  await act(async () => root.render(<AdminEvents />));
  expect(container.querySelector('a[href="/admin/events/6"]')).not.toBeNull();
  expect(container.textContent).toContain("관리하기");
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.querySelector("form")).toBeNull();
});
it("행사 번호로 직접 조회하고 참가자 관리와 설정 주소를 제공한다", async () => {
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(fetchAdminEvent).toHaveBeenCalledWith(6);
  expect(fetchAdminEvents).not.toHaveBeenCalled();
  expect(container.textContent).toContain("행사 6 참가자");
  expect(container.querySelector('a[href="/admin/events/6?tab=settings"]')).not.toBeNull();
  expect(container.querySelector('a[href="/admin/events/6?tab=history"]')?.textContent).toBe("기록");
  expect(container.querySelector('[aria-label="명함 접속 기록"]')).toBeNull();
  vi.mocked(changeEventRegistrationClosed).mockResolvedValue({ ...event, registrationClosed: true, registrationStatus: "CLOSED" });
  await act(async () => [...container.querySelectorAll("button")].find((button) => button.textContent === "모집 마감")!.click());
  expect(changeEventRegistrationClosed).toHaveBeenCalledWith(6, true);
  expect(container.textContent).toContain("모집 다시 열기");
  expect(container.textContent).toContain("2명 접수");
});
it("설정 탭의 정원 변경을 같은 행사에 저장하며 안내를 유지한다", async () => {
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.querySelector('[aria-label="명함 접속 기록"]')).toBeNull();
  await editCapacity("5");
  vi.mocked(updateEvent).mockResolvedValue({ ...event, registrationCapacity: 5 });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(updateEvent).toHaveBeenCalledWith(6, expect.objectContaining({ registrationCapacity: 5, registrationNotice: "보증금 안내" }));
  expect(container.textContent).toContain("이벤트 설정을 저장했습니다.");
});

it("기록 탭은 해당 행사의 명함 접속 통계를 참가자와 설정 폼 없이 보여 준다", async () => {
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="history" />));
  expect(container.querySelector('[aria-label="명함 접속 기록"]')?.textContent).toBe("행사 6 접속 통계");
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.querySelector("form")).toBeNull();
  expect(container.querySelector('nav a[aria-current="page"]')?.textContent).toBe("기록");
});

it("다른 행사 주소를 여는 동안 이전 행사의 참가자와 작업 버튼을 노출하지 않는다", async () => {
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  vi.mocked(fetchAdminEvent).mockReturnValue(new Promise(() => {}));
  await act(async () => root.render(<AdminEventManagement eventId={7} tab="participants" />));
  expect(container.textContent).not.toContain("첫 번째 행사");
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.textContent).toContain("이벤트를 불러오는 중");
});

it("기존 신청자가 있는 행사에서 점검 전환을 막고 명함 마감 설정을 유지한다", async () => {
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(container.querySelector<HTMLInputElement>('input[value="GENERAL"]')?.checked).toBe(true);
  expect(container.querySelector<HTMLInputElement>('input[value="PROFILE_REVIEW"]')?.disabled).toBe(true);
  expect(container.querySelector("#event-business-card-closes-at")).not.toBeNull();
});

it("점검 방식은 저장한 뒤에만 공개할 수 있고 명함 메뉴를 노출하지 않는다", async () => {
  const draft = { ...event, status: "PENDING" as const, registrationCount: 0, registrationStatus: "DISABLED" as const };
  vi.mocked(fetchAdminEvent).mockResolvedValue(draft);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  const option = container.querySelector<HTMLInputElement>('input[value="PROFILE_REVIEW"]')!;
  await act(async () => option.click());
  expect(container.querySelector("#event-business-card-closes-at")).toBeNull();
  expect(container.querySelector("#event-apply-url")).toBeNull();
  expect(container.textContent).not.toContain("공개하기");
  expect(container.querySelector("#event-registration-capacity")).not.toBeNull();
  vi.mocked(updateEvent).mockResolvedValue(review);
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(updateEvent).toHaveBeenCalledWith(6, expect.objectContaining({ registrationType: "PROFILE_REVIEW" }));
  expect(button("공개하기")).toBeDefined();
  expect(button("모집 마감")).toBeUndefined();
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).not.toContain("행사 6 참가자");
  expect(container.textContent).toContain("25MB");
  expect(router.replace).toHaveBeenCalledWith("/admin/events/6?tab=settings");
});

it("점검 초안은 목록에서 설정으로 열고 편집 취소 시 목록으로 돌아간다", async () => {
  vi.mocked(fetchAdminEvents).mockResolvedValue([review]);
  vi.mocked(fetchAdminEvent).mockResolvedValue(review);
  await act(async () => root.render(<AdminEvents />));
  expect(container.querySelectorAll('article a[href="/admin/events/6?tab=settings"]')).toHaveLength(2);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await act(async () => [...container.querySelectorAll("button")].find((button) => button.textContent === "취소")!.click());
  expect(router.push).toHaveBeenCalledWith("/admin/events");
});

it("점검 초안의 기존 관리 주소로 들어가 일반 신청으로 저장해도 설정과 완료 안내가 남는다", async () => {
  const draft = { ...event, status: "PENDING" as const, registrationCount: 0, registrationStatus: "DISABLED" as const };
  vi.mocked(fetchAdminEvent).mockResolvedValue(review);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="history" />));
  expect(router.replace).toHaveBeenCalledWith("/admin/events/6?tab=settings");
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await act(async () => container.querySelector<HTMLInputElement>('input[value="GENERAL"]')!.click());
  vi.mocked(updateEvent).mockResolvedValue(draft);
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(updateEvent).toHaveBeenCalledWith(6, expect.objectContaining({ registrationType: "GENERAL" }));
  expect(container.textContent).toContain("이벤트 설정을 저장했습니다.");
  expect(container.querySelector("#event-business-card-closes-at")).not.toBeNull();
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
});

function button(text: string) {
  return [...container.querySelectorAll("button")].find((item) => item.textContent === text);
}

async function editCapacity(value: string) {
  const field = container.querySelector<HTMLInputElement>("#event-registration-capacity")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("저장 전 점검 정원으로 공개하지 않고 실패 후 다시 저장한 설정으로 공개한다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCapacity: null });
  vi.mocked(updateEvent).mockRejectedValueOnce(new Error("저장 실패")).mockResolvedValueOnce({
    ...review, registrationCapacity: 10,
  });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await editCapacity("10");
  expect(button("공개하기")).toBeUndefined();
  expect(container.textContent).toContain("변경 사항을 먼저 저장");
  await act(async () => button("변경 사항 저장")!.click());
  expect(button("공개하기")).toBeUndefined();
  expect(changeEventStatus).not.toHaveBeenCalled();
  await act(async () => button("변경 사항 저장")!.click());
  expect(updateEvent).toHaveBeenCalledWith(6, expect.objectContaining({ registrationCapacity: 10 }));
  expect(button("공개하기")).toBeDefined();
});

it("편집 중인 점검 글은 저장 없이 숨길 수 있고 같은 입력으로 바로 재공개하지 않는다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, status: "PUBLISHED" });
  vi.mocked(changeEventStatus).mockResolvedValueOnce({ ...review, status: "HIDDEN" });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await editCapacity("8");
  await act(async () => button("숨기기")!.click());
  expect(changeEventStatus).toHaveBeenCalledWith(6, "HIDDEN", review.updatedAt);
  expect(container.querySelector<HTMLInputElement>("#event-registration-capacity")?.value).toBe("8");
  expect(button("공개하기")).toBeUndefined();
});

it("접수 조건이 부족한 점검 글은 관리자에게 종료일과 이전 안내 확인을 요청한다", async () => {
  await openSettings({ ...review, status: "PUBLISHED", registrationStatus: "DISABLED" });
  expect(container.textContent).toContain("국외 이전 국가·보유 기간");
  expect(button("모집 마감")).toBeDefined();
});

it("점검 이벤트를 공개하고 모집만 마감·재개한 뒤 숨기고 재공개할 수 있다", async () => {
  const published = { ...review, status: "PUBLISHED" as const, registrationStatus: "OPEN" as const };
  vi.mocked(fetchAdminEvent).mockResolvedValue(review);
  vi.mocked(changeEventStatus).mockResolvedValueOnce(published)
    .mockResolvedValueOnce({ ...review, status: "HIDDEN" }).mockResolvedValueOnce(published);
  vi.mocked(changeEventRegistrationClosed).mockResolvedValueOnce({
    ...published, registrationClosed: true, registrationStatus: "CLOSED",
  }).mockResolvedValueOnce(published);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await act(async () => button("공개하기")!.click());
  expect(changeEventStatus).toHaveBeenCalledWith(6, "PUBLISHED", review.updatedAt);
  expect(container.textContent).toContain("공개 화면");
  expect(container.querySelector<HTMLInputElement>('input[value="GENERAL"]')?.disabled).toBe(true);
  expect(button("변경 사항 저장")).toBeDefined();
  await act(async () => button("모집 마감")!.click());
  expect(changeEventRegistrationClosed).toHaveBeenCalledWith(6, true);
  await act(async () => button("모집 다시 열기")!.click());
  expect(changeEventRegistrationClosed).toHaveBeenCalledWith(6, false);
  await act(async () => button("숨기기")!.click());
  expect(changeEventStatus).toHaveBeenCalledWith(6, "HIDDEN", review.updatedAt);
  expect(container.textContent).not.toContain("공개 화면");
  await act(async () => button("공개하기")!.click());
  expect(button("숨기기")).toBeDefined();
});

it("점검 신청이 있어도 재공개와 정원 수정이 가능하고 다른 유형으로 전환할 수 없다", async () => {
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [], averageSizeBytes: null });
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, status: "HIDDEN", registrationCount: 1 });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(router.replace).not.toHaveBeenCalled();
  expect(container.textContent).toContain("행사 6 참가자");
  expect(container.querySelector('a[href="/admin/events/6?tab=history"]')).toBeNull();
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(container.querySelector('nav a[href="/admin/events/6"]')).not.toBeNull();
  expect(button("변경 사항 저장")).toBeDefined();
  expect(button("공개하기")).toBeDefined();
  expect(container.querySelector<HTMLInputElement>("#event-registration-capacity")?.disabled).toBe(false);
  expect(container.querySelector<HTMLInputElement>('input[value="GENERAL"]')?.disabled).toBe(true);
  expect(container.querySelector<HTMLInputElement>('input[value="EXTERNAL"]')?.disabled).toBe(true);
  expect(button("이벤트 삭제")).toBeUndefined();
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, status: "HIDDEN" });
  await act(async () => button("새로고침")!.click());
  expect(button("변경 사항 저장")).toBeDefined();
  expect(container.querySelector('nav a[href="/admin/events/6"]')).toBeNull();
});

it("유형이 빠진 응답은 참가자 조회만 유지하고 설정 저장과 공개를 막는다", async () => {
  const legacy = { ...event, status: "PENDING" as const };
  Reflect.deleteProperty(legacy, "registrationType");
  vi.mocked(fetchAdminEvent).mockResolvedValue(legacy);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).toContain("행사 6 참가자");
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(container.textContent).toContain("신청 방식을 확인할 수 없");
  expect(button("공개하기")).toBeUndefined();
  expect(button("변경 사항 저장")).toBeUndefined();
});

it("방식을 바꿔 저장하는 동안 입력과 중복 전송을 막고 실패하면 편집과 재시도가 가능하다", async () => {
  const pending = Promise.withResolvers<AdminEvent>();
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...event, status: "PENDING", registrationCount: 0 });
  vi.mocked(updateEvent).mockReturnValueOnce(pending.promise).mockResolvedValue(review);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await act(async () => container.querySelector<HTMLInputElement>('input[value="PROFILE_REVIEW"]')!.click());
  await act(async () => submit());
  expect(container.querySelector("#event-title:disabled")).not.toBeNull();
  expect(container.querySelector("#event-body:disabled")).not.toBeNull();
  expect(container.querySelector('input[value="GENERAL"]:disabled')).not.toBeNull();
  await act(async () => submit());
  expect(updateEvent).toHaveBeenCalledTimes(1);
  await act(async () => pending.reject(new Error("저장 실패")));
  expect(container.textContent).toContain("저장 실패");
  expect(container.querySelector("#event-title:disabled")).toBeNull();
  expect(container.querySelector<HTMLInputElement>('input[value="PROFILE_REVIEW"]')?.checked).toBe(true);
  await act(async () => submit());
  expect(updateEvent).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("이벤트 설정을 저장했습니다.");
  expect(container.querySelector("#event-title:disabled")).toBeNull();
});

const publishedReview: AdminEvent = { ...review, status: "PUBLISHED", registrationStatus: "OPEN" };
const updatedAt = "2026-10-28T06:01:00Z";

async function openSettings(current: AdminEvent) {
  vi.mocked(fetchAdminEvent).mockResolvedValue(current);
  await act(async () => root.render(<AdminEventManagement eventId={current.id} tab="settings" />));
}

function capacity() {
  return container.querySelector<HTMLInputElement>("#event-registration-capacity")!.value;
}

it("정원 저장 중 마감·재개와 새로고침을 막고 저장한 설정에서 다시 연다", async () => {
  const closed: AdminEvent = { ...publishedReview, registrationClosed: true, registrationStatus: "CLOSED" };
  const saving = Promise.withResolvers<AdminEvent>();
  vi.mocked(updateEvent).mockReturnValueOnce(saving.promise);
  vi.mocked(changeEventRegistrationClosed).mockResolvedValueOnce({ ...publishedReview, registrationCapacity: 10 });
  await openSettings(closed);
  await editCapacity("10");
  const reopen = button("모집 다시 열기")!;
  await act(async () => button("변경 사항 저장")!.click());
  await act(async () => { reopen.click(); button("새로고침")!.click(); });
  expect(changeEventRegistrationClosed).not.toHaveBeenCalled();
  expect(fetchAdminEvent).toHaveBeenCalledTimes(1);
  await act(async () => saving.resolve({ ...closed, registrationCapacity: 10, updatedAt }));
  await act(async () => button("모집 다시 열기")!.click());
  expect(button("모집 마감")).toBeDefined();
  expect(container.textContent).toContain("총 10명");
});

it("마감 중에는 설정 저장·삭제를 차단하고 실패 시 편집과 재시도를 유지한다", async () => {
  const closing = Promise.withResolvers<AdminEvent>();
  vi.mocked(changeEventRegistrationClosed).mockReturnValueOnce(closing.promise)
    .mockResolvedValueOnce({ ...event, registrationClosed: true, registrationStatus: "CLOSED", updatedAt });
  await openSettings(event);
  await editCapacity("7");
  await act(async () => button("모집 마감")!.click());
  expect(button("변경 사항 저장")?.disabled).toBe(true);
  expect(button("이벤트 삭제")?.disabled).toBe(true);
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(updateEvent).not.toHaveBeenCalled();
  await act(async () => closing.reject(new Error("마감 실패")));
  expect(container.textContent).toContain("마감 실패");
  expect(button("변경 사항 저장")?.disabled).toBe(false);
  await act(async () => button("모집 마감")!.click());
  expect(button("모집 다시 열기")).toBeDefined();
  expect(capacity()).toBe("7");
});

it("변경 전에 시작한 조회가 늦게 끝나도 모집 상태와 다음 요청의 수정 시각을 되돌리지 않는다", async () => {
  const reload = Promise.withResolvers<AdminEvent>();
  await openSettings(publishedReview);
  vi.mocked(fetchAdminEvent).mockReturnValueOnce(reload.promise);
  await act(async () => button("새로고침")!.click());
  vi.mocked(changeEventRegistrationClosed).mockResolvedValueOnce({
    ...publishedReview, registrationClosed: true, registrationStatus: "CLOSED", updatedAt,
  });
  await act(async () => button("모집 마감")!.click());
  await act(async () => reload.resolve(publishedReview));
  expect(button("모집 다시 열기")).toBeDefined();
  vi.mocked(changeEventStatus).mockResolvedValueOnce({ ...review, status: "HIDDEN" });
  await act(async () => button("숨기기")!.click());
  expect(changeEventStatus).toHaveBeenCalledWith(6, "HIDDEN", updatedAt);
});

it("공개 충돌 후 재조회한 최신 설정과 수정 시각으로만 다시 공개한다", async () => {
  await openSettings(review);
  vi.mocked(changeEventStatus).mockRejectedValueOnce(new AdminApiError(409, "변경됨"));
  await act(async () => button("공개하기")!.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("새로고침");
  await act(async () => button("공개하기")?.click());
  expect(changeEventStatus).toHaveBeenCalledTimes(1);
  vi.mocked(fetchAdminEvent).mockResolvedValueOnce({ ...review, registrationCapacity: 20, updatedAt });
  await act(async () => button("새로고침")!.click());
  expect(capacity()).toBe("20");
  vi.mocked(changeEventStatus).mockResolvedValueOnce({ ...publishedReview, registrationCapacity: 20 });
  await act(async () => button("공개하기")!.click());
  expect(changeEventStatus).toHaveBeenLastCalledWith(6, "PUBLISHED", updatedAt);
});

it("숨김 충돌 후 재조회 실패에도 입력을 보존하고 최신 설정과 다르면 공개를 막는다", async () => {
  await openSettings(publishedReview);
  await editCapacity("8");
  vi.mocked(changeEventStatus).mockRejectedValueOnce(new AdminApiError(409, "변경됨"));
  await act(async () => button("숨기기")!.click());
  vi.mocked(fetchAdminEvent).mockRejectedValueOnce(new Error("조회 실패"))
    .mockResolvedValueOnce({ ...review, title: "수정된 제목", status: "HIDDEN", updatedAt });
  await act(async () => button("새로고침")!.click());
  expect(capacity()).toBe("8");
  expect(button("변경 사항 저장")?.disabled).toBe(true);
  await act(async () => button("새로고침")!.click());
  expect(capacity()).toBe("8");
  expect(container.querySelector<HTMLInputElement>("#event-title")?.value).toBe("수정된 제목");
  expect(button("공개하기")).toBeUndefined();
  expect(button("변경 사항 저장")?.disabled).toBe(false);
});

it("늦은 저장 응답이 다른 행사로 이동한 뒤의 화면을 덮지 않는다", async () => {
  const saving = Promise.withResolvers<AdminEvent>();
  vi.mocked(updateEvent).mockReturnValueOnce(saving.promise);
  await openSettings(review);
  await act(async () => button("변경 사항 저장")!.click());
  await openSettings({ ...event, id: 7, title: "다음 행사" });
  expect(button("변경 사항 저장")?.disabled).toBe(false);
  await act(async () => saving.resolve(review));
  expect(container.textContent).toContain("다음 행사");
  expect(container.textContent).not.toContain("이벤트 설정을 저장했습니다.");
});

function dialogButton(text: string) {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(item => item.textContent === text);
}

it("삭제 충돌은 확인 창을 닫고 최신 신청이 확인되면 삭제할 수 없다", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.mocked(deleteEvent).mockRejectedValueOnce(new AdminApiError(409, "변경됨"));
  await openSettings(review);
  await act(async () => button("이벤트 삭제")!.click());
  await act(async () => dialogButton("이벤트 삭제")!.click());
  expect(deleteEvent).toHaveBeenCalledExactlyOnceWith(6, review.updatedAt);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(router.replace).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("새로고침");
  vi.mocked(fetchAdminEvent).mockResolvedValueOnce({ ...review, registrationCount: 1, updatedAt });
  await act(async () => button("새로고침")!.click());
  expect(button("이벤트 삭제")).toBeUndefined();
});

it("확인 중에 새로운 버전이 조회되면 삭제하려는 행사를 다시 확인한다", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const reload = Promise.withResolvers<AdminEvent>();
  await openSettings(review);
  vi.mocked(fetchAdminEvent).mockReturnValueOnce(reload.promise);
  await act(async () => button("새로고침")!.click());
  await act(async () => button("이벤트 삭제")!.click());
  await act(async () => reload.resolve({ ...review, title: "새 제목", updatedAt }));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(deleteEvent).not.toHaveBeenCalled();
  await act(async () => button("이벤트 삭제")!.click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("새 제목");
  await act(async () => dialogButton("이벤트 삭제")!.click());
  expect(deleteEvent).toHaveBeenCalledExactlyOnceWith(6, updatedAt);
  expect(router.replace).toHaveBeenCalledWith("/admin/events");
});

it("삭제 취소와 행사 이동 시 확인 창과 늦은 삭제 응답이 다른 행사에 남지 않는다", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const deleting = Promise.withResolvers<void>();
  vi.mocked(deleteEvent).mockReturnValueOnce(deleting.promise);
  await openSettings(review);
  await act(async () => button("이벤트 삭제")!.click());
  await act(async () => dialogButton("닫기")!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(deleteEvent).not.toHaveBeenCalled();
  await act(async () => button("이벤트 삭제")!.click());
  await act(async () => dialogButton("이벤트 삭제")!.click());
  await openSettings({ ...event, id: 7 });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => deleting.resolve());
  expect(router.replace).not.toHaveBeenCalled();
});

const applicant = {
  id: 11, name: "홍길동", email: "actor@example.test", phone: "01012345678", createdAt: event.createdAt,
  privacyAgreedAt: event.createdAt, aiReviewAgreedAt: event.createdAt, overseasTransferAgreedAt: "2026-10-28T06:02:00Z",
  agreedTransfer: { countries: "미국 (가상)", retentionPeriod: "확인용 10일" }, transferCurrent: true,
  improvementAgreedAt: "2026-10-28T06:03:00Z", noticeVersion: "profile-review-v2", sizeBytes: 1048576,
  retentionExpiresAt: "2026-12-09T15:00:00Z", improvementExpiresAt: "2027-11-09T15:00:00Z",
};

it("기존 접수에 국외 이전 동의 시각이 없으면 목록을 펼치기 전에도 기록 없음을 알린다", async () => {
  const legacy = {
    ...applicant, noticeVersion: "profile-review-v1", overseasTransferAgreedAt: null, improvementAgreedAt: null,
    agreedTransfer: null, transferCurrent: false,
    retentionExpiresAt: null, improvementExpiresAt: null,
  };
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [legacy], averageSizeBytes: legacy.sizeBytes });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  const consent = container.querySelector("details")!;
  expect(consent.open).toBe(false);
  expect(consent.querySelector("summary")?.textContent).toContain("국외 이전 보류");
  expect(consent.querySelector("summary")?.textContent).toContain("국외 이전 동의 기록 없음");
  expect(consent.querySelector("summary")?.textContent).toContain("품질 개선용 사용 불가");
  await act(async () => consent.querySelector("summary")!.click());
  expect(consent.textContent).toContain("개인정보 국외 이전 동의기록 없음");
  expect(consent.textContent).toContain("기본 자료 파기 기준기록 없음");
  expect(consent.textContent).not.toContain("품질 개선용 PDF 파기 기준");
  expect(consent.textContent).toContain(legacy.noticeVersion);
  expect(container.querySelector('[aria-label="접수 11 PDF 내려받기"]')).not.toBeNull();
});

it("필수 동의를 모두 했어도 선택 동의가 없으면 품질 개선에 쓸 수 없다고 안내한다", async () => {
  const requiredOnly = { ...applicant, improvementAgreedAt: null, improvementExpiresAt: null };
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [requiredOnly], averageSizeBytes: requiredOnly.sizeBytes });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  const summary = container.querySelector("details summary");
  expect(summary?.textContent).toContain("개인정보·AI 점검·국외 이전 동의");
  expect(summary?.textContent).toContain("품질 개선용 사용 불가");
});

const original = { registrations: [applicant], averageSizeBytes: applicant.sizeBytes };
const retainedEvent: AdminEvent = { ...review, status: "HIDDEN", hasRetainedImprovements: true };
const improvement = {
  registrationId: 55, noticeVersion: "profile-review-v2", improvementAgreedAt: "2026-10-28T06:03:00Z",
  improvementExpiresAt: "2030-11-09T15:00:00Z", usable: true,
};
const retained = { registrations: [], averageSizeBytes: null, improvements: [improvement] };
const withdrawn = { ...applicant, improvementAgreedAt: null, improvementExpiresAt: null };
const updated = { ...original, registrations: [withdrawn] };

async function openReviewList(summary: AdminProfileReviewSummary = original) {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: summary.registrations.length });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue(summary);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
}

async function openRetained(summary: AdminProfileReviewSummary = retained) {
  vi.setSystemTime(new Date("2029-01-01T00:00:00Z"));
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...retainedEvent, registrationCount: summary.registrations.length });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue(summary);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
}

it("접수 0명이어도 개선 자료가 남은 숨김 행사를 참가자 관리로 연결하고 삭제와 유형 전환을 막는다", async () => {
  vi.mocked(fetchAdminEvents).mockResolvedValue([retainedEvent]);
  await act(async () => root.render(<AdminEvents />));
  expect(container.querySelector('a[href="/admin/events/6"]')).not.toBeNull();
  expect(container.textContent).toContain("개선용 PDF 보관 중");
  await openRetained();
  expect(router.replace).not.toHaveBeenCalled();
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(container.textContent).toContain("개선용 PDF를 보관하는 동안");
  expect(button("이벤트 삭제")).toBeUndefined();
  expect(container.querySelector<HTMLInputElement>('input[value="GENERAL"]')?.disabled).toBe(true);
  expect(container.querySelector<HTMLInputElement>('input[value="EXTERNAL"]')?.disabled).toBe(true);
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...retainedEvent, hasRetainedImprovements: false });
  await act(async () => button("새로고침")!.click());
  expect(button("이벤트 삭제")).toBeDefined();
  expect(container.querySelector<HTMLInputElement>('input[value="GENERAL"]')?.disabled).toBe(false);
});

it("분리한 자료는 접수 번호와 동의 정보만 표시하고 명단과 내려받기를 복구하지 않는다", async () => {
  await openRetained();
  const panel = container.querySelector('[aria-label="품질 개선 동의 확인"]')!;
  expect(panel.textContent).toContain("행사 번호 6");
  expect(panel.textContent).toContain("접수 #55");
  expect(panel.textContent).toContain("품질 개선용 사용 가능");
  expect(panel.textContent).toContain(improvement.noticeVersion);
  expect(panel.textContent).toContain(formatDateTime(improvement.improvementAgreedAt));
  expect(panel.textContent).toContain(formatDateTime(improvement.improvementExpiresAt));
  expect(container.querySelector('[aria-label="프로필 점검 신청자"]')).toBeNull();
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.textContent).not.toContain("내려받기");
  expect(container.textContent).not.toContain("PDF 평균");
});

it("점검 명단과 분리된 동의가 함께 있어도 철회·불완전·기한 경과 자료는 사용 불가로 표시한다", async () => {
  const improvements = [
    { ...improvement, usable: false },
    { ...improvement, registrationId: 56, improvementAgreedAt: null },
    { ...improvement, registrationId: 57, improvementExpiresAt: "invalid" },
    { ...improvement, registrationId: 58, noticeVersion: null },
    { ...improvement, registrationId: 59, improvementExpiresAt: "2029-01-01T00:00:00Z" },
  ];
  await openRetained({ ...original, improvements });
  const panel = container.querySelector('[aria-label="품질 개선 동의 확인"]')!;
  expect(panel.textContent).not.toContain("품질 개선용 사용 가능");
  expect(panel.textContent?.match(/품질 개선용 사용 불가/g)).toHaveLength(5);
  expect(panel.textContent).not.toContain(applicant.email);
  expect(container.textContent).toContain("PDF 평균 1.00 MB");
  expect(container.querySelectorAll('button[aria-label*="PDF 내려받기"]')).toHaveLength(1);
});

it("개선용 자료만 남아도 재조회 동안 사용을 보류하고 철회와 실패 및 세션 종료를 반영한다", async () => {
  await openRetained();
  const pending = Promise.withResolvers<AdminProfileReviewSummary>();
  vi.mocked(fetchAdminProfileReviews).mockReturnValueOnce(pending.promise);
  await act(async () => button("동의 새로고침")!.click());
  expect(container.textContent).not.toContain("품질 개선용 사용 가능");
  expect(container.textContent).toContain("동의 확인 중");
  await act(async () => pending.resolve({ ...retained, improvements: [{ ...improvement, usable: false }] }));
  expect(container.textContent).toContain("품질 개선용 사용 불가");
  vi.mocked(fetchAdminProfileReviews).mockRejectedValueOnce(new Error("network"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(container.textContent).toContain("품질 개선용 사용을 보류");
  expect(container.textContent).not.toContain("접수 #55");
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  vi.mocked(fetchAdminProfileReviews).mockRejectedValueOnce(new AdminApiError(403, "권한 없음"));
  await act(async () => button("다시 시도")!.click());
  expect(container.textContent).toContain("관리자 세션 종료");
});

it("관리 화면을 열어 둔 채 개선 기한이 지나면 사용 가능 표시를 내린다", async () => {
  vi.useFakeTimers();
  await openRetained({ ...retained, improvements: [{ ...improvement, improvementExpiresAt: "2029-01-01T00:00:01Z" }] });
  expect(container.textContent).toContain("품질 개선용 사용 가능");
  await act(async () => vi.advanceTimersByTime(1000));
  expect(container.textContent).toContain("품질 개선용 사용 불가");
});

it("개선용 동의 기록이 없는 응답을 받으면 이전 사용 가능 표시를 지우고 재조회할 수 있다", async () => {
  await openRetained();
  vi.mocked(fetchAdminProfileReviews).mockResolvedValueOnce({ registrations: [], averageSizeBytes: null });
  await act(async () => button("동의 새로고침")!.click());
  expect(container.textContent).not.toContain("품질 개선용 사용 가능");
  expect(container.textContent).toContain("확인할 수 있는 개선 동의 기록이 없습니다.");
  await act(async () => button("동의 새로고침")!.click());
  expect(container.textContent).toContain("품질 개선용 사용 가능");
});

it("신청 당시 국가와 기간을 표시하고 현재 조건이 다르거나 누락되면 이전을 보류한다", async () => {
  const changed = { ...applicant, transferCurrent: false };
  const missing = { ...applicant, id: 12, agreedTransfer: null };
  await openReviewList({ ...original, registrations: [changed, missing] });
  const [first, second] = container.querySelectorAll("details");
  for (const panel of [first, second]) {
    expect(panel.querySelector("summary")?.textContent).toContain("국외 이전 보류");
    expect(panel.querySelector("summary")?.textContent).not.toContain("개인정보·AI 점검·국외 이전 동의");
  }
  expect(first.textContent).toContain(applicant.agreedTransfer.countries);
  expect(first.textContent).toContain(applicant.agreedTransfer.retentionPeriod);
  expect(second.textContent).toContain("신청 당시 이전 국가기록 없음");
});

it.each([null, "invalid"])("개선 동의 시각만 있고 파기 기준(%s)을 확인할 수 없으면 사용 불가로 표시한다", async improvementExpiresAt => {
  await openReviewList({ ...original, registrations: [{ ...applicant, improvementExpiresAt }] });
  const panel = container.querySelector("details")!;
  expect(panel.querySelector("summary")?.textContent).toContain("품질 개선용 사용 불가");
  expect(panel.querySelector("summary")?.textContent).not.toContain("PDF 인식·점검 품질 개선 동의");
  expect(panel.textContent).toContain("품질 개선용 PDF 파기 기준기록 없음");
});

it.each(["PDF", "ZIP"])("개선 동의 철회 후 %s 내려받기 전에 최신 동의를 확인하고 점검용 다운로드를 유지한다", async kind => {
  await openReviewList();
  const pending = Promise.withResolvers<AdminProfileReviewSummary>();
  vi.mocked(fetchAdminProfileReviews).mockReturnValueOnce(pending.promise);
  const pdf = container.querySelector<HTMLButtonElement>('[aria-label="접수 11 PDF 내려받기"]')!;
  const zip = button("전체 PDF 내려받기 (ZIP)")!;
  await act(async () => {
    if (kind === "PDF") return pdf.click();
    zip.click();
  });
  expect(container.textContent).toContain("동의 확인 중");
  expect(container.textContent).not.toContain("PDF 인식·점검 품질 개선 동의");
  expect(downloadProfileReviewPdf).not.toHaveBeenCalled();
  expect(downloadProfileReviewArchive).not.toHaveBeenCalled();
  await act(async () => pending.resolve(updated));
  if (kind === "PDF") expect(downloadProfileReviewPdf).toHaveBeenCalledWith(6, withdrawn, expect.any(AbortSignal));
  if (kind === "ZIP") expect(downloadProfileReviewArchive).toHaveBeenCalledWith(6, expect.any(AbortSignal));
  expect(container.querySelector("details summary")?.textContent).toContain("품질 개선용 사용 불가");
});

it("명단 갱신에 실패하면 기존 동의와 연락처를 숨기고 파일 요청을 중단한다", async () => {
  await openReviewList();
  vi.mocked(fetchAdminProfileReviews).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(async () => button("전체 PDF 내려받기 (ZIP)")!.click());
  expect(container.textContent).toContain("품질 개선용 사용을 보류");
  expect(container.textContent).not.toContain("PDF 인식·점검 품질 개선 동의");
  expect(container.textContent).not.toContain(applicant.email);
  expect(downloadProfileReviewArchive).not.toHaveBeenCalled();
  vi.mocked(fetchAdminProfileReviews).mockResolvedValueOnce(updated);
  await act(async () => button("다시 시도")!.click());
  expect(container.textContent).toContain("품질 개선용 사용 불가");
});

it("명단에서 사라진 신청자의 PDF는 요청하지 않는다", async () => {
  await openReviewList();
  vi.mocked(fetchAdminProfileReviews).mockResolvedValueOnce({ ...updated, registrations: [{ ...applicant, id: 23 }] });
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="접수 11 PDF 내려받기"]')!.click());
  expect(container.textContent).toContain("기한이 지났거나 삭제된 신청");
  expect(downloadProfileReviewPdf).not.toHaveBeenCalled();
});

it("수동 갱신 중 다시 활성화하면 늦은 응답이 철회 상태를 덮지 못하고 권한 만료 시 명단을 닫는다", async () => {
  await openReviewList();
  const delayed = Promise.withResolvers<AdminProfileReviewSummary>();
  vi.mocked(fetchAdminProfileReviews).mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(updated);
  await act(async () => button("동의 새로고침")!.click());
  const stale = vi.mocked(fetchAdminProfileReviews).mock.calls[1][1];
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(stale.aborted).toBe(true);
  await act(async () => delayed.resolve(original));
  expect(container.querySelector("details summary")?.textContent).toContain("품질 개선용 사용 불가");
  vi.mocked(fetchAdminProfileReviews).mockRejectedValueOnce(new AdminApiError(401, "만료"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(container.textContent).toContain("관리자 세션 종료");
  expect(container.textContent).not.toContain(applicant.email);
});

it("AbortSignal의 정적 메서드가 없어도 점검 명단과 기존 일반 명단이 함께 열린다", async () => {
  vi.stubGlobal("AbortSignal", class {});
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 2 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [applicant], averageSizeBytes: applicant.sizeBytes });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).toContain(applicant.email);
  expect(container.textContent).toContain("행사 6 참가자");
});

async function pendingReviewList() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pending = Promise.withResolvers<AdminProfileReviewSummary>();
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 2 });
  vi.mocked(fetchAdminProfileReviews).mockReturnValueOnce(pending.promise);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  return { pending, signal: vi.mocked(fetchAdminProfileReviews).mock.calls[0][1] };
}

it("점검 명단 조회가 15초를 넘기면 기존 명단을 열고 늦은 응답은 무시한 뒤 재시도한다", async () => {
  const { pending, signal } = await pendingReviewList();
  await act(async () => { vi.advanceTimersByTime(14_999); });
  expect(signal.aborted).toBe(false);
  await act(async () => { vi.advanceTimersByTime(1); });
  expect(signal.aborted).toBe(true);
  expect(container.textContent).toContain("조회 시간이 초과됐어요.");
  expect(container.textContent).toContain("행사 6 참가자");
  expect(button("다시 시도")).toBeDefined();
  const summary = { registrations: [applicant], averageSizeBytes: applicant.sizeBytes };
  await act(async () => pending.resolve(summary));
  expect(container.textContent).not.toContain(applicant.email);
  vi.mocked(fetchAdminProfileReviews).mockResolvedValueOnce(summary);
  await act(async () => button("다시 시도")!.click());
  expect(container.textContent).toContain(applicant.email);
  expect(button("다시 시도")).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  expect(reportError).not.toHaveBeenCalled();
});

it("점검 명단 조회 중 설정 탭을 열면 요청과 타이머를 취소하고 이전 요청의 오류를 무시한다", async () => {
  const { pending, signal } = await pendingReviewList();
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(signal.aborted).toBe(true);
  await act(async () => { vi.advanceTimersByTime(14_999); });
  expect(vi.getTimerCount()).toBe(0);
  await act(async () => pending.reject(new AdminApiError(401, "만료")));
  expect(container.textContent).not.toContain("관리자 세션 종료");
  expect(button("다시 시도")).toBeUndefined();
});

it("점검 신청은 전용 목록에서 동의 내역과 평균을 확인하고 개별 PDF 및 전체 ZIP을 받는다", async () => {
  const active = { ...review, registrationCount: 1 };
  vi.mocked(fetchAdminEvents).mockResolvedValue([active]);
  vi.mocked(fetchAdminEvent).mockResolvedValue(active);
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [applicant], averageSizeBytes: applicant.sizeBytes });
  await act(async () => root.render(<AdminEvents />));
  expect(container.querySelector('a[href="/admin/events/6"]')).not.toBeNull();
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.querySelector('[aria-label="참가 신청자"]')).toBeNull();
  expect(container.textContent).toContain("PDF 평균 1.00 MB");
  expect(container.textContent).toContain("품질 개선에는 별도로 동의한 신청자의 PDF만 사용해 주세요.");
  expect(container.textContent).toContain(applicant.email);
  expect(container.textContent).toContain(applicant.phone);
  expect(container.querySelector("details")?.textContent).toContain(applicant.noticeVersion);
  expect(container.querySelector("details")?.textContent).toContain("AI 프로필 점검 동의");
  const consent = container.querySelector("details")!;
  expect(consent.querySelector("summary")?.classList.contains("min-h-11")).toBe(true);
  expect(consent.querySelector("summary")?.textContent).toContain("PDF 인식·점검 품질 개선 동의");
  await act(async () => consent.querySelector("summary")!.click());
  expect(consent.open).toBe(true);
  expect(consent.textContent).toContain("개인정보 국외 이전 동의" + formatDateTime(applicant.overseasTransferAgreedAt));
  expect(consent.textContent).toContain("신청 당시 이전 국가" + applicant.agreedTransfer.countries);
  expect(consent.textContent).toContain("신청 당시 보유·이용 기간" + applicant.agreedTransfer.retentionPeriod);
  expect(consent.textContent).toContain("PDF 인식·점검 품질 개선 동의(선택)" + formatDateTime(applicant.improvementAgreedAt));
  expect(consent.textContent).toContain("기본 자료 파기 기준" + formatDateTime(applicant.retentionExpiresAt));
  expect(consent.textContent).toContain("품질 개선용 PDF 파기 기준" + formatDateTime(applicant.improvementExpiresAt));
  expect(consent.textContent).not.toContain("기록 없음");
  const download = container.querySelector<HTMLButtonElement>('[aria-label="접수 11 PDF 내려받기"]')!;
  vi.mocked(downloadProfileReviewPdf).mockRejectedValueOnce(new Error());
  await act(async () => download.click());
  expect(downloadProfileReviewPdf).toHaveBeenCalledWith(6, applicant, expect.any(AbortSignal));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("다시 시도");
  vi.mocked(downloadProfileReviewArchive).mockReturnValueOnce(new Promise(() => {}));
  await act(async () => button("전체 PDF 내려받기 (ZIP)")!.click());
  expect(download.disabled).toBe(true);
  expect(downloadProfileReviewArchive).toHaveBeenCalledWith(6, expect.any(AbortSignal));
  const signal = vi.mocked(downloadProfileReviewArchive).mock.calls[0][1];
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  expect(signal.aborted).toBe(true);
  expect(container.textContent).not.toContain(applicant.email);
  expect(reportError).not.toHaveBeenCalled();
});

it("잘못된 점검 명단 JSON은 응답 원문과 원인 예외 없이 한 번만 기록한다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  const failure = new SyntaxError(applicant.email, { cause: new Error(applicant.phone) });
  vi.mocked(fetchAdminProfileReviews).mockRejectedValueOnce(failure);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).toContain("점검 신청자를 불러오지 못했어요.");
  expect(reportError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "Admin profile review list JSON parsing failed" }),
    { feature: "admin", operation: "parse_profile_review_list" },
  );
  expect(vi.mocked(reportError).mock.calls[0][0]).not.toHaveProperty("cause");
});

it.each([
  ["PDF", "application/pdf"],
  ["ZIP", "application/zip"],
  ["ZIP", "text/html"],
])("점검 %s 전송 검증 실패(%s)는 원문 없이 한 번만 기록한다", async (kind, contentType) => {
  const api = await vi.importActual<typeof import("@/features/admin/api")>("@/features/admin/api");
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [applicant], averageSizeBytes: applicant.sizeBytes });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(applicant.email, { headers: { "Content-Type": contentType } })));
  if (kind === "PDF") {
    vi.mocked(downloadProfileReviewPdf).mockImplementationOnce(api.downloadProfileReviewPdf);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="접수 11 PDF 내려받기"]')!.click());
  }
  if (kind === "ZIP") {
    vi.mocked(downloadProfileReviewArchive).mockImplementationOnce(api.downloadProfileReviewArchive);
    await act(async () => button("전체 PDF 내려받기 (ZIP)")!.click());
  }
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("다시 시도");
  expect(reportError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "Admin profile review download validation failed" }),
    { feature: "admin", operation: "validate_profile_review_download" },
  );
  expect(vi.mocked(reportError).mock.calls[0][0]).not.toHaveProperty("cause");
});

it("점검 자료 다운로드 성공·네트워크·HTTP 오류와 취소 후 늦은 검증 실패는 별도 기록하지 않는다", async () => {
  const { ProfileReviewDownloadValidationError } = await vi.importActual<typeof import("@/features/admin/api")>("@/features/admin/api");
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [applicant], averageSizeBytes: applicant.sizeBytes });
  const pending = Promise.withResolvers<void>();
  vi.mocked(downloadProfileReviewArchive).mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new AdminApiError(404, "신청 없음"))
    .mockRejectedValueOnce(new AdminApiError(502, "전송 실패"))
    .mockReturnValueOnce(pending.promise);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  for (let attempt = 0; attempt < 5; attempt++) {
    await act(async () => button("전체 PDF 내려받기 (ZIP)")!.click());
  }
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  await act(async () => pending.reject(new ProfileReviewDownloadValidationError(applicant.email)));
  expect(reportError).not.toHaveBeenCalled();
});

it("점검 명단 재조회 후 혼재한 일반 신청은 따로 표시하고 검색해도 전체 평균이 유지된다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 22 });
  const registrations = Array.from({ length: 21 }, (_, index) => ({ ...applicant, id: index + 1, name: "배우" + index }));
  vi.mocked(fetchAdminProfileReviews)
    .mockRejectedValueOnce(new AdminApiError(502, "조회 실패"))
    .mockResolvedValue({ registrations, averageSizeBytes: 512 });
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).toContain("점검 신청자를 불러오지 못했어요.");
  expect(container.textContent).toContain("행사 6 참가자");
  await act(async () => button("다시 시도")!.click());
  expect(container.textContent).toContain("행사 6 참가자");
  expect(container.textContent).not.toContain("배우20");
  await act(async () => button("다음")!.click());
  expect(container.textContent).toContain("배우20");
  await act(async () => button("동의 새로고침")!.click());
  expect(container.textContent).toContain("배우20");
  const query = container.querySelector<HTMLInputElement>('[aria-label="점검 신청자 검색"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(query, "배우0");
    query.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(query.value).toBe("배우0");
  expect(container.textContent).toContain("배우0");
  expect(container.textContent).not.toContain("배우20");
  expect(container.textContent).toContain("PDF 평균 512 B");
});

it("다운로드 중 관리자 권한이 만료되면 신청자 연락처를 지운다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews).mockResolvedValue({ registrations: [applicant], averageSizeBytes: applicant.sizeBytes });
  vi.mocked(downloadProfileReviewArchive).mockRejectedValueOnce(new AdminApiError(403, "권한 없음"));
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  await act(async () => button("전체 PDF 내려받기 (ZIP)")!.click());
  expect(container.textContent).toContain("관리자 세션 종료");
  expect(container.textContent).not.toContain(applicant.email);
});

it("점검 API가 없는 서버에서도 기존 명단을 보존하고 재시도 중 인증이 만료되면 감춘다", async () => {
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...review, registrationCount: 1 });
  vi.mocked(fetchAdminProfileReviews)
    .mockRejectedValueOnce(new AdminApiError(404, "이전 서버"))
    .mockRejectedValueOnce(new AdminApiError(401, "세션 만료"));
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).toContain("행사 6 참가자");
  await act(async () => button("다시 시도")!.click());
  expect(container.textContent).toContain("관리자 세션 종료");
  expect(container.textContent).not.toContain("행사 6 참가자");
  expect(reportError).not.toHaveBeenCalled();
});
