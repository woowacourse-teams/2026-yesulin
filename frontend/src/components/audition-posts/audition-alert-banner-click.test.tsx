// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trackAnalyticsEvent } from "@/features/analytics/events";
import { trackProductEvent } from "@/features/analytics/product-analytics";
import { getEventBanners } from "@/features/events/api";
import { AuditionAlertBanner } from "./audition-alert-banner";

vi.mock("@/features/analytics/events", () => ({ trackAnalyticsEvent: vi.fn() }));
vi.mock("@/features/analytics/product-analytics", () => ({ trackProductEvent: vi.fn() }));
vi.mock("@/features/events/api", () => ({ getEventBanners: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

function clickBanner(container: HTMLElement, eventType: "click" | "auxclick" = "click", button = 0) {
  const link = container.querySelector<HTMLAnchorElement>(".notebook-banner-slide a");
  if (!link) throw new Error("홈 배너 링크가 없습니다.");
  link.addEventListener(eventType, (event) => event.preventDefault(), { once: true });
  act(() => link.dispatchEvent(new MouseEvent(eventType, { bubbles: true, cancelable: true, button })));
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-27T23:59:59.900+09:00");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("이벤트 조회가 실패해도 UNSEEN을 열 수 있고 자정에 기존 첫 장으로 돌아간다", async () => {
  vi.mocked(getEventBanners).mockRejectedValueOnce(new Error("조회 실패"));
  await act(async () => root.render(<AuditionAlertBanner initialUnseenVisible />));
  const currentLink = () => container.querySelector(".notebook-banner-slide a")?.getAttribute("href");
  expect(currentLink()).toBe("https://yesulin.art/posts/482");
  act(() => { vi.advanceTimersByTime(100); });
  expect(container.innerHTML).not.toContain("UNSEEN");
  expect(currentLink()).toContain("open.kakao.com");
});

it("늦게 읽은 이벤트는 UNSEEN 뒤에 두고 마지막 장 전환 중 마감해도 탐색을 유지한다", async () => {
  vi.setSystemTime("2026-12-27T23:59:59.350+09:00");
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.mocked(getEventBanners).mockResolvedValueOnce([
    { eventId: 7, title: "서포터즈", alt: "서포터즈 모집", desktopImageUrl: "/d.webp", mobileImageUrl: "/m.webp" },
  ]);
  await act(async () => root.render(<AuditionAlertBanner initialUnseenVisible />));
  const link = () => container.querySelector(".notebook-banner-slide:not(.is-outgoing) a")?.getAttribute("href");
  expect(link()).toBe("https://yesulin.art/posts/482");
  const previous = () => container.querySelector<HTMLButtonElement>('button[aria-label="이전 배너"]')?.click();
  act(previous);
  act(() => { vi.advanceTimersByTime(550); });
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="다음 배너"]')?.click());
  expect(container.querySelector(".is-outgoing")).not.toBeNull();
  act(() => { vi.advanceTimersByTime(100); });
  expect(container.querySelector(".is-outgoing")).toBeNull();
  expect(link()).toBe("/events/7");
  act(previous);
  expect(link()).toBe("https://open.kakao.com/o/sKRpDXOi");
});

it("UNSEEN과 전환은 기록하지 않고 오픈채팅 링크 클릭만 배너별로 기록한다", () => {
  act(() => root.render(<AuditionAlertBanner initialUnseenVisible initialEventBanners={[]} />));
  clickBanner(container);
  expect(trackAnalyticsEvent).not.toHaveBeenCalled();
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="오디션 알림 배너 보기"]')?.click());
  expect(trackProductEvent).not.toHaveBeenCalled();
  clickBanner(container);
  expect(trackProductEvent).toHaveBeenCalledExactlyOnceWith("home_banner_clicked", { banner_id: "audition-alert" });
  expect(trackAnalyticsEvent).toHaveBeenCalledExactlyOnceWith("kakao_openchat_click", { entry_point: "home_alert_banner" });
  clickBanner(container, "auxclick", 1);
  expect(trackProductEvent).toHaveBeenCalledTimes(2);
  expect(trackProductEvent).toHaveBeenLastCalledWith("home_banner_clicked", { banner_id: "audition-alert" });
  clickBanner(container, "auxclick", 2);
  expect(trackProductEvent).toHaveBeenCalledTimes(2);

  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="공연 제작팀 모집 배너 보기"]')?.click());
  expect(trackProductEvent).toHaveBeenCalledTimes(2);
  clickBanner(container);
  clickBanner(container);
  expect(trackProductEvent).toHaveBeenCalledTimes(4);
  expect(trackProductEvent).toHaveBeenLastCalledWith("home_banner_clicked", { banner_id: "producer-partnership" });
  expect(trackAnalyticsEvent).toHaveBeenCalledTimes(1);
});
