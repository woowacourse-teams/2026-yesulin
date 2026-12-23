// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { registerForEvent, uploadEventRegistrationPhoto } from "@/features/events/api";
import { shrinkPhoto } from "@/features/companies/photo-image";
import type { PublicEvent } from "@/features/events/types";
import { EventRegistrationRoute } from "./event-registration";
import { EventRegistrationForm } from "./event-registration-form";
import { EVENT_PHOTO_TIMEOUT_MS, EVENT_PHOTO_SLOW_MS } from "@/features/events/photo-upload-task";

vi.mock("./event-screen", () => ({ EventScreen: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@sentry/nextjs", () => ({ captureEvent: vi.fn() }));
vi.mock("@/features/events/api", () => ({ registerForEvent: vi.fn(), uploadEventRegistrationPhoto: vi.fn() }));
vi.mock("@/features/companies/photo-image", async (importOriginal) => ({ ...await importOriginal<typeof import("@/features/companies/photo-image")>(), shrinkPhoto: vi.fn() }));

let root: Root;
let container: HTMLDivElement;
const done = vi.fn();
const NativeURL = URL;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.clearAllMocks();
  vi.stubGlobal("URL", class extends NativeURL {
    static createObjectURL = vi.fn(() => "blob:profile-photo");
    static revokeObjectURL = vi.fn();
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(registerForEvent).mockResolvedValue({ id: 1 });
  vi.mocked(shrinkPhoto).mockResolvedValue(new Blob(["photo"], { type: "image/jpeg" }));
  vi.mocked(uploadEventRegistrationPhoto).mockResolvedValue("photo-upload-key");
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function open(popup = true) {
  await act(async () => root.render(<EventRegistrationForm eventId={2} businessCardOpen businessCardClosesAt={null}
    registrationConfirmationEnabled={popup} registrationConfirmationMessage={popup ? "보증금 안내\n입금 후 현장에서 반환합니다." : null} onDone={done} />));
}
async function input(selector: string, value: string) {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function ready() {
  await act(async () => document.querySelectorAll<HTMLInputElement>('[type="radio"]')[1].click());
  await input("#registration-name", "테스트 참가자");
  await input("#registration-phone", "01012345678");
  await input("#registration-affiliation", "극단");
  await input("#registration-current-work", "제작 담당");
  await act(async () => document.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());
}
async function submit() {
  await act(async () => document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}
function button(text: string) {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent === text)!;
}
async function clickRetry() {
  await act(async () => button("같은 내용으로 다시 신청").click());
}
function expectSameSubmission() {
  const calls = vi.mocked(registerForEvent).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][1].requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(calls[0][1]).toBe(calls[1][1]);
  expect(calls[0][2]).not.toBe(calls[1][2]);
}
function preview() { return document.querySelector('figure[aria-label="입력한 명함 미리보기"]')!; }
async function actorCard() {
  await open();
  await act(async () => document.querySelector<HTMLInputElement>('[type="radio"]')!.click());
  await act(async () => button("무료 명함 만들기").click());
}

async function choosePhoto() {
  const field = document.querySelector<HTMLInputElement>('[type="file"]')!;
  await act(async () => {
    Object.defineProperty(field, "files", { configurable: true, value: [new File(["photo"], "profile.jpg", { type: "image/jpeg" })] });
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("명함 사진 처리 복구", () => {
  it.each(["PREPARING", "UPLOADING"] as const)("%s 지연 안내 후 시간 초과 시 닫기·재선택을 복구한다", async (stage) => {
    if (stage === "PREPARING") vi.mocked(shrinkPhoto).mockReturnValueOnce(new Promise(() => {}));
    else vi.mocked(uploadEventRegistrationPhoto).mockReturnValueOnce(new Promise(() => {}));
    await actorCard();
    vi.useFakeTimers();
    await choosePhoto();
    expect(button("사진 업로드 취소").disabled).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(EVENT_PHOTO_SLOW_MS); });
    expect(document.body.textContent).toContain("평소보다 오래 걸리고 있어요");
    await act(async () => { await vi.advanceTimersByTimeAsync(EVENT_PHOTO_TIMEOUT_MS[stage]); });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("시간이 초과됐어요");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("오류 ID");
    expect(button("사진 선택해서 올리기").disabled).toBe(false);
    expect(button("닫기").disabled).toBe(false);
  });

  it("취소한 업로드가 나중에 끝나도 새 사진을 덮어쓰지 않는다", async () => {
    let finishOld!: (key: string) => void;
    vi.mocked(uploadEventRegistrationPhoto).mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve; }));
    await actorCard();
    await choosePhoto();
    const oldSignal = vi.mocked(uploadEventRegistrationPhoto).mock.calls[0][2]!.signal!;
    await act(async () => button("사진 업로드 취소").click());
    expect(oldSignal.aborted).toBe(true);
    expect(button("닫기").disabled).toBe(false);
    await choosePhoto();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    await act(async () => finishOld("obsolete-key"));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("사진 등록 완료 · 1장");
  });

  it("사진 교체가 실패해도 기존 사진과 입력값을 유지한다", async () => {
    await actorCard();
    await input("#registration-card-name", "김예술");
    await choosePhoto();
    vi.mocked(shrinkPhoto).mockRejectedValueOnce(new Error("decoder failed"));
    await choosePhoto();
    expect(preview().querySelector("img")?.getAttribute("src")).toBe("blob:profile-photo");
    expect(document.querySelector<HTMLInputElement>("#registration-card-name")!.value).toBe("김예술");
    expect(button("다른 사진으로 변경").disabled).toBe(false);
    expect(document.body.textContent).toContain("기존에 등록한 사진이 유지돼요");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("준비 시간 초과 후 다시 선택한 사진을 늦은 이전 변환이 덮어쓰지 않는다", async () => {
    let finishOld!: (photo: Blob) => void;
    vi.mocked(shrinkPhoto).mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve; }));
    await actorCard();
    vi.useFakeTimers();
    await choosePhoto();
    await act(async () => { await vi.advanceTimersByTimeAsync(EVENT_PHOTO_TIMEOUT_MS.PREPARING); });
    await choosePhoto();
    await act(async () => finishOld(new Blob(["old-photo"], { type: "image/jpeg" })));
    expect(uploadEventRegistrationPhoto).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("사진 등록 완료 · 1장");
  });

  it("화면 이탈 시 준비를 취소하고 늦은 변환 뒤에 업로드하지 않는다", async () => {
    let finish!: (photo: Blob) => void;
    vi.mocked(shrinkPhoto).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await actorCard();
    await choosePhoto();
    const signal = vi.mocked(shrinkPhoto).mock.calls[0][1]!;
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true);
    await act(async () => finish(new Blob(["old-photo"], { type: "image/jpeg" })));
    expect(uploadEventRegistrationPhoto).not.toHaveBeenCalled();
  });
});

describe("참가 신청 전 안내", () => {
  it("입력 오류가 있으면 팝업과 접수 전에 오류를 보여 준다", async () => {
    await open();
    await act(async () => document.querySelector<HTMLInputElement>('[type="radio"]')!.click());
    await submit();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(registerForEvent).not.toHaveBeenCalled();
  });

  it("팝업을 닫으면 입력과 동의를 유지하며, 최종 확인해야 접수한다", async () => {
    await open();
    await ready();
    expect(document.querySelector("details")?.open).toBe(false);
    await submit();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("보증금 안내");
    expect(registerForEvent).not.toHaveBeenCalled();
    await act(async () => button("돌아가기").click());
    expect(document.querySelector<HTMLInputElement>("#registration-name")?.value).toBe("테스트 참가자");
    expect(document.querySelector<HTMLInputElement>('[type="checkbox"]')?.checked).toBe(true);
    await submit();
    await act(async () => button("확인하고 신청하기").click());
    expect(registerForEvent).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it.each([
    new TypeError("network"),
    new DOMException("timeout", "TimeoutError"),
    new SyntaxError("truncated"),
    new AuditionRequestError("시간 초과", 408, "trace"),
    new AuditionRequestError("요청 제한", 429, "trace"),
    new AuditionRequestError("서버 오류", 500, "trace"),
    new AuditionRequestError("응답 없음", 502, "trace"),
  ])("직접 신청 후 미확인 상태를 유지하고 사용자가 선택할 때만 재전송한다 (%s)", async (failure) => {
    vi.mocked(registerForEvent).mockRejectedValueOnce(failure);
    await open(false);
    await ready();
    await submit();
    expect(document.activeElement?.id).toBe("registration-recovery");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("지금 남은 자리");
    expect(document.querySelector("#registration-name")?.matches(":disabled")).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(done).not.toHaveBeenCalled();
    await submit();
    expect(registerForEvent).toHaveBeenCalledOnce();
    await clickRetry();
    expectSameSubmission();
    expect(done).toHaveBeenCalledOnce();
  });

  it("결과 미확인 뒤 실패가 확인된 재시도만으로 이전 신청까지 실패했다고 보지 않는다", async () => {
    vi.mocked(registerForEvent).mockRejectedValueOnce(new Error())
      .mockRejectedValueOnce(new AuditionRequestError("이번 저장 실패", 500, "trace", "EVENT_REGISTRATION_SAVE_FAILED"))
      .mockRejectedValueOnce(new AuditionRequestError("모집 마감", 409, "trace", "EVENT_REGISTRATION_CLOSED"));
    await open(false);
    await ready();
    await submit();
    await clickRetry();
    expect(container.textContent).toContain("이번 저장 실패");
    expect(container.textContent).toContain("이미 접수됐다면");
    await clickRetry();
    expect(container.textContent).toContain("모집 마감");
    expect(container.textContent).toContain("처음 보낸 신청은 접수됐을 수 있어요");
    expect(container.querySelector('a[href*="kakao.com"]')).not.toBeNull();
    expect(button("같은 내용으로 다시 신청")).toBeUndefined();
    expect(registerForEvent).toHaveBeenCalledTimes(3);
    expect(done).not.toHaveBeenCalled();
  });

  it("전송 중 연타와 편집을 막고 행사 변경 뒤 늦은 성공을 무시한다", async () => {
    const deferred = Promise.withResolvers<{ id: number }>();
    vi.mocked(registerForEvent).mockReturnValueOnce(deferred.promise);
    await open(false);
    await ready();
    await submit();
    await submit();
    expect(registerForEvent).toHaveBeenCalledOnce();
    expect(container.querySelector("#registration-phone")?.matches(":disabled")).toBe(true);
    expect(container.querySelector('[type="radio"]')?.matches(":disabled")).toBe(true);
    const signal = vi.mocked(registerForEvent).mock.calls[0][2]!;
    await act(async () => root.render(<EventRegistrationForm eventId={3} businessCardOpen businessCardClosesAt={null}
      registrationConfirmationEnabled={false} registrationConfirmationMessage={null} onDone={done} />));
    expect(signal.aborted).toBe(true);
    await act(async () => deferred.resolve({ id: 9 }));
    expect(done).not.toHaveBeenCalled();
    expect(container.querySelector("#registration-name")).toBeNull();
  });

  it.each(["EVENT_REGISTRATION_CLOSED", "EVENT_REGISTRATION_REQUEST_MISMATCH", "EVENT_REGISTRATION_DUPLICATE"])(
    "첫 전송의 명시적 거부는 성공이나 응답 유실로 표시하지 않는다 (%s)", async (code) => {
      vi.mocked(registerForEvent).mockRejectedValueOnce(new AuditionRequestError("거절", 409, "trace", code));
      await open(false);
      await ready();
      await submit();
      expect(container.querySelector('[role="alert"]')?.textContent).toBe("거절");
      expect(button("같은 내용으로 다시 신청")).toBeUndefined();
      expect(done).not.toHaveBeenCalled();
      expect(registerForEvent).toHaveBeenCalledOnce();
    },
  );

  it("고정 제작 예시는 모달을 열고 닫아도 유지하고 실제 입력은 모달에서만 받는다", async () => {
    await open();
    await act(async () => document.querySelector<HTMLInputElement>('[type="radio"]')!.click());
    const example = container.querySelector('img[alt^="프로필 명함 앞·뒷면 제작 예시"]');
    expect(example).not.toBeNull();
    expect(document.querySelector("#registration-email")).toBeNull();
    expect(container.querySelectorAll('[type="checkbox"]').length).toBe(1);
    await act(async () => button("무료 명함 만들기").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("명함 정보 입력");
    expect(document.querySelector("#registration-email")).not.toBeNull();
    expect(button("프로필 등록하고 명함 만들기")).toBeUndefined();
    expect(container.contains(example)).toBe(true);
    await input("#registration-email", "saved@example.test");
    await act(async () => button("닫기").click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.contains(example)).toBe(true);
    await act(async () => button("명함 정보 수정").click());
    expect(document.querySelector<HTMLInputElement>("#registration-email")?.value).toBe("saved@example.test");
    expect(registerForEvent).not.toHaveBeenCalled();
  });

  it("이름과 이메일·SNS를 입력하거나 지우면 명함도 즉시 바뀌고 휴대폰은 제외한다", async () => {
    await actorCard();
    await input("#registration-card-name", "김예술");
    await input("#registration-email", "actor@example.test");
    await input("#registration-sns", "@actor");
    await input("#registration-phone", "01012345678");
    expect(preview().textContent).toContain("김예술");
    expect(preview().textContent).toContain("actor@example.test");
    expect(preview().textContent).toContain("@actor");
    expect(preview().textContent).not.toContain("010-1234-5678");
    await input("#registration-card-name", "");
    expect(preview().textContent).not.toContain("김예술");
    expect(preview().textContent).toContain("이름");
  });

  it("모바일 보기 전환에도 입력과 생년월일 선택을 유지하고 SNS 유형을 미리보기에 표시한다", async () => {
    await actorCard();
    await input("#registration-email", "actor@example.test");
    const snsType = document.querySelector<HTMLSelectElement>('[aria-label="SNS 유형"]')!;
    const year = document.querySelector<HTMLSelectElement>('[aria-label="태어난 연도"]')!;
    await act(async () => {
      snsType.value = "YOUTUBE"; snsType.dispatchEvent(new Event("change", { bubbles: true }));
      year.value = "1998"; year.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await input("#registration-sns", "@yesulin_actor");
    expect(document.querySelector<HTMLInputElement>("#registration-sns")?.maxLength).toBe(20);
    await input("#registration-sns", "가".repeat(21));
    expect(document.querySelector<HTMLInputElement>("#registration-sns")?.value).toBe("가".repeat(20));
    await input("#registration-sns", "@yesulin_actor");
    await act(async () => document.querySelector<HTMLButtonElement>("#event-card-tab-preview")!.click());
    expect(document.querySelector("#event-card-tab-preview")?.getAttribute("aria-selected")).toBe("true");
    expect(preview().textContent).toContain("@yesulin_actor");
    expect(preview().textContent).not.toContain("유튜브");
    expect(preview().querySelector(".event-card-example-sns-logo")).not.toBeNull();
    await act(async () => document.querySelector<HTMLButtonElement>("#event-card-tab-input")!.click());
    expect(document.querySelector<HTMLInputElement>("#registration-email")?.value).toBe("actor@example.test");
    expect(year.value).toBe("1998");
    await act(async () => { snsType.value = ""; snsType.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(document.querySelector<HTMLInputElement>("#registration-sns")?.value).toBe("");
    expect(registerForEvent).not.toHaveBeenCalled();
  });

  it("보이는 화면 높이가 바뀌면 모달에 반영하고 닫은 뒤에는 리스너를 해제한다", async () => {
    const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    vi.stubGlobal("visualViewport", viewport);
    await actorCard();
    const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(panel.style.getPropertyValue("--event-editor-height")).toBe("844px");
    viewport.height = 420; viewport.offsetTop = 20;
    await act(async () => viewport.dispatchEvent(new Event("resize")));
    expect(panel.style.getPropertyValue("--event-editor-height")).toBe("420px");
    expect(panel.style.getPropertyValue("--event-editor-top")).toBe("20px");
    await act(async () => button("닫기").click());
    viewport.height = 900; viewport.dispatchEvent(new Event("resize"));
    expect(panel.style.getPropertyValue("--event-editor-height")).toBe("420px");
  });

  it("분야·경력에 포커스하면 뒷면에서 입력을 확인하고 경력 없음도 바로 반영한다", async () => {
    await actorCard();
    const theater = [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent === "연극")!.querySelector("input")!;
    await act(async () => { theater.focus(); theater.click(); });
    expect(preview().querySelector('[aria-label="명함 뒷면"]')).not.toBeNull();
    expect(preview().textContent).toContain("연극");
    await input('[aria-label="경력 1 작품명"]', "달빛 정거장");
    await input('[aria-label="경력 1 역할"]', "민수 역");
    expect(preview().textContent).toContain("달빛 정거장 · 민수 역");
    const noCareer = [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent?.includes("경력 없음 (신입)"))!.querySelector("input")!;
    await act(async () => noCareer.click());
    expect(preview().textContent).toContain("신입");
    expect(preview().textContent).not.toContain("경력 없음");
    expect(preview().textContent).not.toContain("달빛 정거장");
    await act(async () => document.querySelector<HTMLInputElement>("#registration-email")!.focus());
    expect(preview().querySelector('[aria-label="명함 앞면"]')).not.toBeNull();
  });

  it("업로드한 사진을 명함에도 표시하고 제작 선택을 끄면 미리보기 주소를 해제한다", async () => {
    await actorCard();
    const photoInput = document.querySelector<HTMLInputElement>('[type="file"]')!;
    await act(async () => {
      Object.defineProperty(photoInput, "files", { value: [new File(["photo"], "profile.jpg", { type: "image/jpeg" })] });
      photoInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(uploadEventRegistrationPhoto).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="group"][aria-labelledby="registration-photo-title"]')?.textContent).toContain("사진 등록 완료 · 1장");
    expect(button("다른 사진으로 변경").disabled).toBe(false);
    expect(preview().querySelector("img")?.getAttribute("src")).toBe("blob:profile-photo");
    await act(async () => button("닫기").click());
    await act(async () => button("명함 제작 취소").click());
    expect(preview()).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:profile-photo");
  });

  it("업로드 중에는 닫기를 막고 완료 후 모달을 닫아도 사진을 유지한다", async () => {
    let finish!: (key: string) => void;
    vi.mocked(uploadEventRegistrationPhoto).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    await actorCard();
    const photoInput = document.querySelector<HTMLInputElement>('[type="file"]')!;
    await act(async () => {
      Object.defineProperty(photoInput, "files", { value: [new File(["photo"], "profile.jpg", { type: "image/jpeg" })] });
      photoInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(button("닫기").disabled).toBe(true);
    expect(button("사진 업로드 중…").disabled).toBe(true);
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => finish("upload-key"));
    await act(async () => button("닫기").click());
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await act(async () => button("명함 정보 수정").click());
    expect(preview().querySelector("img")?.getAttribute("src")).toBe("blob:profile-photo");
  });

  it("모달 완료 전에 명함 필수 정보를 검증하고 행사 신청은 보내지 않는다", async () => {
    await actorCard();
    await act(async () => button("명함 정보 완료").click());
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain("이름");
    expect(registerForEvent).not.toHaveBeenCalled();
  });

  async function prepareCardSubmission() {
    await actorCard();
    await input("#registration-card-name", "김예술");
    await input("#registration-email", "actor@example.test");
    for (const [label, value] of [["태어난 연도", "1998"], ["태어난 월", "03"], ["태어난 일", "15"]]) {
      const select = document.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
      await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
    }
    const photoInput = document.querySelector<HTMLInputElement>('[type="file"]')!;
    await act(async () => {
      Object.defineProperty(photoInput, "files", { value: [new File(["photo"], "profile.jpg", { type: "image/jpeg" })] });
      photoInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const field = [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent === "연극")!.querySelector("input")!;
    const noCareer = [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent?.includes("경력 없음 (신입)"))!.querySelector("input")!;
    await act(async () => { field.click(); noCareer.click(); });
    await act(async () => button("명함 정보 완료").click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("명함 정보 입력 완료");
    expect(registerForEvent).not.toHaveBeenCalled();
    await input("#registration-phone", "01012345678");
    await act(async () => container.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());
  }

  async function confirmRegistration() {
    await submit();
    await act(async () => button("확인하고 신청하기").click());
  }

  it.each([
    [502, "EVENT_PHOTO_UNAVAILABLE", "일시적으로 사진을 확인하지 못했습니다. 잠시 후 같은 사진으로 다시 신청해 주세요."],
    [500, "EVENT_REGISTRATION_SAVE_FAILED", "신청을 저장하지 못했습니다. 잠시 후 다시 신청해 주세요."],
  ] as const)("%s 뒤 입력과 사진을 보존하고 직접 다시 신청할 때만 전송한다", async (status, code, message) => {
    vi.mocked(registerForEvent).mockRejectedValueOnce(new AuditionRequestError(message, status, "trace", code));
    await prepareCardSubmission();
    await confirmRegistration();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(container.textContent).toContain("이번 신청이 저장되지 않았어요");
    expect(registerForEvent).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    await clickRetry();
    expectSameSubmission();
    expect(uploadEventRegistrationPhoto).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it.each([false, true])("명함 편집 중 기한이 지나면 일반 신청을 막지 않는다 (업로드 중 %s)", async (uploading) => {
    await actorCard();
    await input("#registration-card-name", "김예술");
    if (uploading) {
      vi.mocked(uploadEventRegistrationPhoto).mockReturnValueOnce(new Promise(() => {}));
      await choosePhoto();
    }
    await act(async () => root.render(<EventRegistrationForm eventId={2} businessCardOpen={false} businessCardClosesAt={null}
      registrationConfirmationEnabled={false} registrationConfirmationMessage={null} onDone={done} />));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    if (uploading) expect(vi.mocked(uploadEventRegistrationPhoto).mock.calls[0][2]?.signal?.aborted).toBe(true);
    await input("#registration-phone", "01012345678");
    await act(async () => container.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());
    await act(async () => button("신청하기").click());
    expect(registerForEvent).toHaveBeenCalledOnce();
    expect(vi.mocked(registerForEvent).mock.calls[0][1]).toMatchObject({
      name: "김예술", businessCardRequested: false, photoUploadKey: null, email: null,
    });
    expect(done).toHaveBeenCalledOnce();
  });

  it("명함 신청 응답 유실 뒤 명함 마감으로 갱신되어도 기존 사진과 신청을 그대로 다시 보낸다", async () => {
    vi.mocked(registerForEvent).mockRejectedValueOnce(new Error());
    await prepareCardSubmission();
    await confirmRegistration();
    await act(async () => root.render(<EventRegistrationForm eventId={2} businessCardOpen={false} businessCardClosesAt={null}
      registrationConfirmationEnabled registrationConfirmationMessage="변경된 안내" onDone={done} />));
    expect(container.textContent).toContain("명함 없이");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await clickRetry();
    expectSameSubmission();
    expect(vi.mocked(registerForEvent).mock.calls[1][1].photoUploadKey).toBe("photo-upload-key");
    expect(uploadEventRegistrationPhoto).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it("미확인 신청을 명시적으로 편집하면 이전 사진을 유지하고 사진 교체 후 새 번호로 보낸다", async () => {
    vi.mocked(registerForEvent).mockRejectedValueOnce(new Error());
    await prepareCardSubmission();
    await confirmRegistration();
    expect(container.textContent).toContain("이미 접수된 내용은 바뀌지 않아요");
    await act(async () => button("신청서 수정하기").click());
    expect(container.querySelector<HTMLInputElement>("#registration-name")?.value).toBe("김예술");
    await act(async () => button("명함 정보 수정").click());
    expect(document.querySelector<HTMLInputElement>("#registration-email")?.value).toBe("actor@example.test");
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.mocked(uploadEventRegistrationPhoto).mockResolvedValueOnce("replacement");
    await choosePhoto();
    await act(async () => button("명함 정보 완료").click());
    await confirmRegistration();
    const [first, next] = vi.mocked(registerForEvent).mock.calls;
    expect(first[1].requestId).not.toBe(next[1].requestId);
    expect(first[1].photoUploadKey).toBe("photo-upload-key");
    expect(next[1].photoUploadKey).toBe("replacement");
    expect(uploadEventRegistrationPhoto).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenCalledOnce();
  });

  it("명함 정보를 완료한 뒤 행사 신청을 최종 확인해야 함께 접수한다", async () => {
    await prepareCardSubmission();
    await confirmRegistration();
    expect(registerForEvent).toHaveBeenCalledWith(2, expect.objectContaining({
      businessCardRequested: true, name: "김예술", email: "actor@example.test", birthDate: "1998-03-15",
      photoUploadKey: "photo-upload-key", activityFields: ["THEATER"], noCareer: true,
    }), expect.any(AbortSignal));
    expect(done).toHaveBeenCalledTimes(1);
  });
});


it("일반 참가자도 두 구분 중 배우를 선택하고 명함 없이 신청한다", async () => {
  await open(false);
  await act(async () => document.querySelector<HTMLInputElement>('[value="ACTOR"]')!.click());
  expect(document.querySelectorAll('[type="radio"]')).toHaveLength(2);
  expect(document.querySelector('[value="GENERAL"]')).toBeNull();
  expect(document.querySelector('#registration-participant-guide')?.textContent).toContain('일반 참가자도 ‘배우’를 선택');
  expect(document.querySelector('#registration-affiliation')).toBeNull();
  expect(button('무료 명함 만들기')).toBeDefined();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await input("#registration-name", "일반 참가자");
  await input("#registration-phone", "01012345678");
  await act(async () => document.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());
  await submit();
  expect(registerForEvent).toHaveBeenCalledWith(2, expect.objectContaining({ participantType: "ACTOR", affiliation: null, businessCardRequested: false }), expect.any(AbortSignal));
});

const available: PublicEvent = {
  id: 2, title: "교류회", summary: null, startsOn: null, endsOn: null, phase: "ONGOING", coverImageUrl: null,
  registrationStatus: "OPEN", body: "", detailBody: null, detailImageUrls: [], applyUrl: null, applyLabel: null,
  registrationType: "GENERAL", registrationEnabled: true, registrationOpen: true, registrationCapacity: 1, registrationCount: 0,
  registrationClosed: false, registrationNotice: null, registrationConfirmationEnabled: false,
  registrationConfirmationMessage: null, businessCardOpen: true, businessCardClosesAt: null,
};

async function route(patch: Partial<PublicEvent> = {}) {
  const event = { ...available, ...patch };
  await act(async () => root.render(<EventRegistrationRoute eventId={String(event.id)} initial={event} />));
}

it("마지막 자리 신청 중 마감 갱신은 전송·미확인·완료를 지우지 않고 새 방문에만 마감을 보여 준다", async () => {
  const closed = { registrationOpen: false, registrationStatus: "FULL", registrationCount: 1 } as const;
  const response = Promise.withResolvers<{ id: number }>();
  vi.mocked(registerForEvent).mockReturnValueOnce(response.promise);
  await route();
  await ready();
  await submit();
  await route(closed);
  expect(container.textContent).toContain("보내는 중");
  await act(async () => response.reject(new TypeError()));
  expect(container.textContent).toContain("같은 내용으로 다시 신청");
  expect(button("신청서 수정하기")).toBeUndefined();
  await clickRetry();
  expectSameSubmission();
  await route({ ...closed, registrationClosed: true });
  expect(container.textContent).toContain("신청이 접수되었습니다");
  expect(window.scrollTo).toHaveBeenCalledOnce();
  await route({ ...closed, id: 3 });
  expect(container.textContent).toContain("선착순 모집 정원이 마감되었습니다");
  expect(container.textContent).not.toContain("신청이 접수되었습니다");
});

it("재전송 중 연타는 한 번만 접수하고 행사 이동 시 요청과 입력을 폐기한다", async () => {
  const response = Promise.withResolvers<{ id: number }>();
  vi.mocked(registerForEvent).mockRejectedValueOnce(new Error()).mockReturnValueOnce(response.promise);
  await route();
  await ready();
  await submit();
  const retry = button("같은 내용으로 다시 신청");
  await act(async () => { retry.click(); retry.click(); });
  expectSameSubmission();
  await route({ id: 4 });
  expect(vi.mocked(registerForEvent).mock.calls[1][2]?.aborted).toBe(true);
  await act(async () => response.resolve({ id: 7 }));
  expect(container.querySelector("#registration-name")).toBeNull();
  expect(container.textContent).not.toContain("신청이 접수되었습니다");
  expect(container.textContent).not.toContain("다시 신청");
  expect(window.scrollTo).not.toHaveBeenCalled();
});
