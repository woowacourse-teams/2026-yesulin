// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trackPdfStep } from "@/features/analytics/pdf-analytics";
import { ApplicantRequestError } from "@/features/applicants/request";
import { getProfileImportOverview, type ProfileImport as ImportResult } from "@/features/applicants/profile-import";
import { ProfileImport } from "./profile-import";

vi.mock("@/features/analytics/pdf-analytics", () => ({ trackPdfStep: vi.fn(), markPdfApplied: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));

vi.mock("@/features/applicants/profile-import", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/applicants/profile-import")>(),
  getProfileImportOverview: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;
const apply = vi.fn();
const result: ImportResult = {
  jobId: "profile-job", status: "COMPLETED", originalFilename: "profile.pdf",
  createdAt: "2026-10-29T00:00:00Z", deletesAt: "2026-10-30T00:00:00Z",
  analysisStatus: "COMPLETED", analysisReason: null,
  proposals: {
    name: { value: "김하린", evidence: "이름 김하린" }, birthDate: null, age: null, height: null,
    education: null, careers: [], photos: [],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

async function render(values = {}) {
  await act(async () => root.render(<ProfileImport values={values} photoCount={0} onApply={apply} onPhotoAdded={async () => {}} />));
}

function button(label: string) {
  return [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === label)!;
}

it("이름 있는 파일 입력을 키보드 이동에서 빼고 모달의 첫 포커스와 순환은 PDF 선택 버튼을 쓴다", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.mocked(getProfileImportOverview).mockResolvedValue({ usedToday: false, current: null });
  await render();
  await act(async () => button("PDF로 채우기").click());
  await act(async () => frames.forEach((frame) => frame(0)));

  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input.getAttribute("aria-label")).toBe("PDF 파일 선택");
  expect(input.tabIndex).toBe(-1);
  expect(document.activeElement).toBe(button("PDF 선택"));

  document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] input').forEach((element) => {
    element.getClientRects = () => ({ length: 1 } as DOMRectList);
  });
  button("창 닫기").focus();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(button("PDF 선택"));
});

it("결과를 여는 것만으로 입력란을 바꾸지 않고, 배우가 적용을 눌러야 고른 값만 전달한다", async () => {
  vi.mocked(getProfileImportOverview).mockResolvedValue({ usedToday: true, current: result });
  await render();
  await act(async () => button("PDF로 채우기").click());
  expect(document.body.textContent).toContain("이름 김하린");
  expect(apply).not.toHaveBeenCalled();

  await act(async () => button("고른 값 입력란에 넣기").click());

  expect(apply).toHaveBeenCalledExactlyOnceWith({ NAME: "김하린" }, false);
});

it("기존 값이 있으면 바꿀 항목을 자동으로 선택하지 않는다", async () => {
  vi.mocked(getProfileImportOverview).mockResolvedValue({ usedToday: true, current: result });
  await render({ NAME: "기존 배우" });
  await act(async () => button("PDF로 채우기").click());
  const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(false);
  expect(button("고른 값 입력란에 넣기").disabled).toBe(true);

  await act(async () => checkbox.click());
  await act(async () => button("고른 값 입력란에 넣기").click());
  expect(apply).toHaveBeenCalledExactlyOnceWith({ NAME: "김하린" }, false);
});

it("오늘 횟수를 썼으면 새 업로드를 막고, 기능이 꺼져 있으면 진입 버튼을 숨긴다", async () => {
  vi.mocked(getProfileImportOverview).mockResolvedValue({ usedToday: true, current: null });
  await render();
  await act(async () => button("PDF로 채우기").click());
  expect(document.body.textContent).toContain("내일 다시 쓸 수 있어요");
  expect(document.querySelector('input[type="file"]')).toBeNull();

  await act(async () => root.render(null));
  vi.mocked(getProfileImportOverview).mockResolvedValue(null);
  await render();
  expect(container.textContent).toBe("");
});

it("점검 접수증에서 넘어오면 기존 값을 자동 선택하지 않고 결과 창만 연다", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  window.history.replaceState({}, "", "/applicants/profile#pdf-import");
  vi.mocked(getProfileImportOverview).mockResolvedValue({ usedToday: true, current: result });
  await render({ NAME: "기존 배우" });
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("김하린");
  expect(window.location.hash).toBe("");
  expect(trackPdfStep).toHaveBeenCalledExactlyOnceWith({
    workflow: "actor_pdf", operation_id: "profile-job", step: "extract", outcome: "success",
    extraction_status: "COMPLETED", duration_ms: expect.any(Number), missing_field_count: 3,
  }, true);
  expect(button("고른 값 입력란에 넣기").disabled).toBe(true);
  expect(apply).not.toHaveBeenCalled();
});

it("접수 후 일시적인 현황 오류는 같은 회원의 조회만 다시 시도하고 결과를 연다", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  window.history.replaceState({}, "", "/applicants/profile#pdf-import");
  vi.mocked(getProfileImportOverview)
    .mockRejectedValueOnce(new Error("일시 장애"))
    .mockResolvedValueOnce({ usedToday: true, current: result });
  await act(async () => root.render(
    <ProfileImport expectedMemberId={23} values={{}} photoCount={0} onApply={apply} onPhotoAdded={async () => {}} />,
  ));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("불러오지 못했어요");
  expect(window.location.hash).toBe("#pdf-import");
  await act(async () => button("PDF 현황 다시 확인하기").click());
  expect(getProfileImportOverview).toHaveBeenCalledTimes(2);
  expect(getProfileImportOverview).toHaveBeenLastCalledWith(23, expect.any(AbortSignal));
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("김하린");
  expect(window.location.hash).toBe("");
  expect(apply).not.toHaveBeenCalled();
});

it("현황 조회의 회원 불일치는 이전 편집기를 비우도록 알린다", async () => {
  const changed = vi.fn();
  vi.mocked(getProfileImportOverview).mockRejectedValueOnce(new ApplicantRequestError("계정 변경", 409, "AUTH_MEMBER_CHANGED", {}, ""));
  await act(async () => root.render(
    <ProfileImport onAccountChanged={changed} expectedMemberId={23} values={{}} photoCount={0} onApply={apply} onPhotoAdded={async () => {}} />,
  ));
  expect(changed).toHaveBeenCalledOnce();
  expect(container.textContent).toBe("");
});
