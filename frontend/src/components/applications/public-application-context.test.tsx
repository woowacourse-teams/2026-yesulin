// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { defaultApplicationFields } from "@/features/auditions/creation-types";
import { postingId } from "@/features/auditions/types";
import { PublicApplicationProvider, usePublicApplication } from "./public-application-context";

const { account, submit } = vi.hoisted(() => ({ account: { memberId: 101 }, submit: vi.fn() }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => ({ session: account }) }));
vi.mock("@/features/applications/submission-api", () => ({ createApplicationSubmission: submit }));
vi.mock("@/features/applications/public-application-draft-store", () => ({
  readPublicApplicationDraft: async () => undefined,
  deletePublicApplicationDraft: async () => undefined,
  savePublicApplicationDraft: async () => Date.now(),
}));
vi.mock("@/features/analytics/events", () => ({ trackAnalyticsEvent: vi.fn() }));
vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
vi.mock("./use-public-application-route", () => ({ usePublicApplicationRoute: () => vi.fn() }));

function Review() {
  const { state, actions } = usePublicApplication();
  return <>
    <button onClick={() => {
      actions.updateField("NAME", "배우");
      actions.updateConsent(true);
      actions.updateSaveToProfile(true);
    }}>전체 동의</button>
    <input type="checkbox" checked={state.saveToProfile} readOnly />
    <button onClick={() => actions.updateConsent(true)}>필수 동의</button>
    <button disabled={!state.consent} onClick={() => actions.submit("SUCCESS")}>제출</button>
  </>;
}

afterEach(() => vi.unstubAllGlobals());

it.each(["STANDARD", "OTR"] as const)("%s 지원서에서 이전 회원의 프로필 저장 선택을 제출하지 않는다", async (applicationType) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  submit.mockReset().mockResolvedValue({ submissionId: "1", submittedAt: "2026-12-24T12:00:00Z" });
  const container = document.createElement("div");
  const root = createRoot(container);
  const fields = defaultApplicationFields().filter((field) => field.key === "NAME");
  const render = async (memberId: number) => {
    account.memberId = memberId;
    await act(async () => root.render(
      <PublicApplicationProvider applicationType={applicationType} postingId={postingId("1")} postingSnapshotVersion="1"
        fields={fields} performanceTitle="작품" postingTitle="공고" companyName="제작사" roleIds={["1"]} roleName="주연"
        authenticated authChecking={false} initialRoute="review" onBack={vi.fn()}>
        <Review />
      </PublicApplicationProvider>,
    ));
  };
  try {
    await render(101);
    const [agree, required, send] = container.querySelectorAll("button");
    await act(async () => agree!.click());
    await render(101);
    expect(container.querySelector("input")?.checked).toBe(true);
    await render(202);
    expect(send!.disabled).toBe(true);
    expect(container.querySelector("input")?.checked).toBe(false);
    await render(101);
    expect(container.querySelector("input")?.checked).toBe(false);
    await render(202);
    await act(async () => required!.click());
    await act(async () => send!.click());
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ expectedMemberId: 202, saveToProfile: false }));
  } finally {
    act(() => root.unmount());
  }
});
