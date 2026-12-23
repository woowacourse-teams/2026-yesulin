// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { changeEventRegistrationClosed, fetchAdminEvent, fetchAdminEvents, updateEvent } from "@/features/admin/api";
import type { AdminEvent } from "@/features/admin/types";
import { emptyEventDraft, writeOfEvent } from "@/features/events/draft";
import { AdminEventManagement } from "./admin-event-management";
import { AdminEvents } from "./admin-events";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/features/admin/api", () => ({
  AdminApiError: class extends Error { constructor(message: string, readonly status = 500) { super(message); } },
  fetchAdminEvent: vi.fn(), fetchAdminEvents: vi.fn(), createEvent: vi.fn(), updateEvent: vi.fn(),
  changeEventStatus: vi.fn(), changeEventRegistrationClosed: vi.fn(), deleteEvent: vi.fn(), uploadEventImage: vi.fn(),
}));
vi.mock("@/features/auth/session-api", () => ({ logout: vi.fn() }));
vi.mock("./admin-event-registrations", () => ({ AdminEventRegistrations: ({ eventId }: { eventId: number }) => <section aria-label="참가 신청자">행사 {eventId} 참가자</section> }));
vi.mock("./admin-event-business-card-stats", () => ({ AdminEventBusinessCardStats: ({ eventId }: { eventId: number }) => <section aria-label="명함 접속 기록">행사 {eventId} 접속 통계</section> }));
vi.mock("./admin-shell", async () => {
  const { SecondaryButton, SecondaryLink } = await import("@/components/ui/controls");
  return {
    AdminShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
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
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.clearAllMocks();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  vi.mocked(fetchAdminEvents).mockResolvedValue([event]); vi.mocked(fetchAdminEvent).mockResolvedValue(event);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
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
  const field = container.querySelector<HTMLInputElement>("#event-registration-capacity")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "5");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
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

it("점검 초안은 공개·명함 메뉴 없이 저장하고 설정으로 다시 연다", async () => {
  const draft = { ...event, status: "PENDING" as const, registrationCount: 0, registrationStatus: "DISABLED" as const };
  vi.mocked(fetchAdminEvent).mockResolvedValue(draft);
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="settings" />));
  const option = container.querySelector<HTMLInputElement>('input[value="PROFILE_REVIEW"]')!;
  await act(async () => option.click());
  expect(container.querySelector("#event-business-card-closes-at")).toBeNull();
  expect(container.querySelector("#event-apply-url")).toBeNull();
  expect(container.textContent).not.toContain("공개하기");
  expect(container.querySelector("#event-registration-capacity")).not.toBeNull();
  vi.mocked(updateEvent).mockResolvedValue({ ...draft, registrationType: "PROFILE_REVIEW" });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(updateEvent).toHaveBeenCalledWith(6, expect.objectContaining({ registrationType: "PROFILE_REVIEW" }));
  expect(container.textContent).not.toContain("공개하기");
  expect(container.textContent).not.toContain("모집 마감");
  await act(async () => root.render(<AdminEventManagement eventId={6} tab="participants" />));
  expect(container.textContent).not.toContain("행사 6 참가자");
  expect(container.textContent).toContain("공개 준비 중");
  expect(router.replace).toHaveBeenCalledWith("/admin/events/6?tab=settings");
});

it("점검 초안은 목록에서 설정으로 열고 편집 취소 시 목록으로 돌아간다", async () => {
  const review = { ...event, status: "PENDING" as const, registrationCount: 0, registrationType: "PROFILE_REVIEW" as const };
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
  vi.mocked(fetchAdminEvent).mockResolvedValue({ ...draft, registrationType: "PROFILE_REVIEW" });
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
