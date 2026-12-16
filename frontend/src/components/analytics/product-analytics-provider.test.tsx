// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ANALYTICS_READY_EVENT } from "@/features/analytics/consent";
import { ProductAnalyticsProvider } from "./product-analytics-provider";

const analytics = vi.hoisted(() => ({
  captureSiteVisit: vi.fn<() => boolean>(),
  startProductAnalytics: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => ({ session: null, sessionReady: true }) }));
vi.mock("@/features/analytics/product-analytics", async importOriginal => ({
  ...await importOriginal<typeof import("@/features/analytics/product-analytics")>(),
  ...analytics,
}));

let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  analytics.captureSiteVisit.mockReset().mockReturnValue(true);
  analytics.startProductAnalytics.mockReset().mockResolvedValue(true);
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function navigate(pathname: string) {
  window.history.replaceState(null, "", pathname);
  await act(async () => root.render(<StrictMode><ProductAnalyticsProvider /></StrictMode>));
}

it("공개 경로 진입은 한 번 기록하고 관리자 및 내부 테스트 설정 화면을 건너뛴다", async () => {
  await navigate("/");
  await navigate("/?src=instagram");
  await navigate("/admin");
  await navigate("/admin/posts");
  await navigate("/analytics/internal");
  expect(analytics.captureSiteVisit).toHaveBeenCalledTimes(1);

  await navigate("/community");
  await navigate("/");
  expect(analytics.captureSiteVisit).toHaveBeenCalledTimes(3);
});

it("준비 전 관리자 페이지로 이동하면 이전 진입을 재시도하지 않고 다음 공개 경로를 기록한다", async () => {
  const startup = Promise.withResolvers<boolean>();
  analytics.startProductAnalytics.mockReturnValue(startup.promise);
  analytics.captureSiteVisit.mockReturnValue(false);
  await navigate("/");
  expect(analytics.captureSiteVisit).toHaveBeenCalled();
  analytics.captureSiteVisit.mockClear().mockReturnValue(true);
  await navigate("/admin/posts");
  await act(async () => startup.resolve(true));
  expect(analytics.captureSiteVisit).not.toHaveBeenCalled();

  await navigate("/shows");
  window.dispatchEvent(new Event(ANALYTICS_READY_EVENT));
  expect(analytics.captureSiteVisit).toHaveBeenCalledTimes(1);
});

it("현재 페이지에서 분석이 다시 준비되면 한 번만 기록한다", async () => {
  analytics.startProductAnalytics.mockResolvedValue(false);
  analytics.captureSiteVisit.mockReturnValue(false);
  await navigate("/community");
  analytics.captureSiteVisit.mockClear().mockReturnValue(true);

  window.dispatchEvent(new Event(ANALYTICS_READY_EVENT));
  window.dispatchEvent(new Event(ANALYTICS_READY_EVENT));
  expect(analytics.captureSiteVisit).toHaveBeenCalledTimes(1);
});
