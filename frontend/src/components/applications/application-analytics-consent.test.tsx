// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnalyticsConsentManager } from "@/components/analytics/analytics-consent-manager";
import { ANALYTICS_CONSENT_STORAGE_KEY, ANALYTICS_RELOAD_REQUEST, canSendAnalytics, writeAnalyticsConsent } from "@/features/analytics/consent";
import { analyticsSettingsOpener } from "@/features/analytics/settings-entry";
import { defaultApplicationFields } from "@/features/auditions/creation-types";
import { postingId } from "@/features/auditions/types";
import { PublicApplicationProvider, usePublicApplication } from "./public-application-context";

const { save, reset, clearLogin } = vi.hoisted(() => ({ save: vi.fn(), reset: vi.fn(), clearLogin: vi.fn() }));
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/features/applications/submission-api", () => ({ createApplicationSubmission: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/applications" }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => ({ session: { memberId: 101 } }) }));
vi.mock("@/features/applications/public-application-draft-store", () => ({
  readPublicApplicationDraft: async () => undefined,
  deletePublicApplicationDraft: async () => undefined,
  savePublicApplicationDraft: save,
}));
vi.mock("@/features/analytics/events", () => ({
  trackAnalyticsEvent: vi.fn(), clearLoginAnalyticsState: clearLogin, trackLoginReturnIfPending: vi.fn(),
}));
vi.mock("@/features/analytics/product-analytics", () => ({ resetProductAnalytics: reset, startProductAnalytics: async () => false }));
vi.mock("./use-public-application-route", () => ({ usePublicApplicationRoute: () => vi.fn() }));

function Draft() {
  const { state, actions } = usePublicApplication();
  return <>
    <button onClick={() => actions.updateField("NAME", "배우")}>입력</button>
    <button onClick={actions.retryDraftSave}>다시 저장</button>
    <output>{state.values.NAME} {state.draftSaveStatus}</output>
  </>;
}

function Application() {
  const fields = defaultApplicationFields().filter(field => field.key === "NAME");
  return <PublicApplicationProvider applicationType="STANDARD" postingId={postingId("1")} postingSnapshotVersion="1"
    fields={fields} performanceTitle="작품" postingTitle="공고" companyName="제작사" roleIds={["1"]} roleName="주연"
    authenticated authChecking={false} initialRoute="review" onBack={vi.fn()}>
    <Draft />
  </PublicApplicationProvider>;
}

async function click(label: string) {
  const button = [...document.querySelectorAll("button")].find(element => element.textContent === label);
  if (!button) throw new Error(label);
  await act(async () => button.click());
}

function revokeInOtherTab() {
  window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, "denied");
  window.dispatchEvent(new StorageEvent("storage", { key: ANALYTICS_CONSENT_STORAGE_KEY, newValue: "denied" }));
}

function canReload() {
  return window.dispatchEvent(new Event(ANALYTICS_RELOAD_REQUEST, { cancelable: true }));
}

const reload = vi.fn((event: Event) => event.defaultPrevented);
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("NEXT_PUBLIC_GTM_ID", "GTM-TEST");
  save.mockResolvedValue(Date.now());
  writeAnalyticsConsent("granted");
  document.cookie = "_ga=test; Path=/";
  window.dataLayer = [];
  root = createRoot(document.body.appendChild(container));
  await act(async () => root.render(<><AnalyticsConsentManager /><Application /></>));
  await act(async () => vi.advanceTimersByTimeAsync(24));
  await click("입력");
  window.addEventListener(ANALYTICS_RELOAD_REQUEST, reload);
});

afterEach(() => {
  window.removeEventListener(ANALYTICS_RELOAD_REQUEST, reload);
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  document.cookie = "_ga=; Max-Age=0; Path=/";
  window.dataLayer = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(["다른 탭", "현재 탭"])("%s에서 분석을 꺼도 저장 대기 중인 입력을 보존한다", async (source) => {
  expect(canSendAnalytics()).toBe(true);
  if (source === "다른 탭") await act(async () => revokeInOtherTab());
  if (source === "현재 탭") {
    await act(async () => analyticsSettingsOpener()?.());
    await click("분석 끄기");
  }
  expect(reload).toHaveReturnedWith(true);
  expect(canSendAnalytics()).toBe(false);
  expect(reset).toHaveBeenCalledOnce();
  expect(clearLogin).toHaveBeenCalledOnce();
  expect(document.cookie).not.toContain("_ga=");
  expect(Array.from(window.dataLayer!.at(-1) as IArguments)).toEqual(["consent", "update", { analytics_storage: "denied" }]);
  expect(container.querySelector("output")?.textContent).toBe("배우 SAVING");
  expect(save).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(600));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ values: expect.objectContaining({ NAME: "배우" }) }));
  expect(container.querySelector("output")?.textContent).toBe("배우 SAVED");
  expect(canReload()).toBe(true);
});

it("임시 저장 실패 시에도 분석을 즉시 끄고 다시 저장할 때까지 새로고침을 막는다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  save.mockRejectedValueOnce(new Error("저장 실패"));
  await act(async () => vi.advanceTimersByTimeAsync(600));
  await act(async () => revokeInOtherTab());
  expect(container.querySelector("output")?.textContent).toBe("배우 ERROR");
  expect(reload).toHaveReturnedWith(true);
  expect(canSendAnalytics()).toBe(false);
  await click("다시 저장");
  expect(canReload()).toBe(false);
  await act(async () => vi.advanceTimersByTimeAsync(600));
  expect(container.querySelector("output")?.textContent).toBe("배우 SAVED");
  expect(canReload()).toBe(true);
});
