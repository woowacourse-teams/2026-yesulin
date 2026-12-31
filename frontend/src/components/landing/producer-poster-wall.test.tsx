// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProducerPosterWall } from "./producer-poster-wall";

let root: Root;
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const viewer = () => document.querySelector('[role="dialog"]');
const tick = (ms = 80) => act(() => { vi.advanceTimersByTime(ms); });
const click = (label: string) => act(() => button(label).click());
const position = () => document.querySelector("li")!.style.transform;

function key(key: string) {
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
}

function pointer(target: Element, type: string, clientX: number) {
  const event = new PointerEvent(type, { bubbles: true, clientX, pointerId: 1, isPrimary: true, pointerType: "mouse" });
  act(() => { target.dispatchEvent(event); });
}

function renderWall(reduced = false) {
  const media = Object.assign(new EventTarget(), { matches: reduced });
  vi.stubGlobal("matchMedia", () => media);
  act(() => root.render(<ProducerPosterWall />));
  return media;
}

function setReducedMotion(media: ReturnType<typeof renderWall>, reduced: boolean) {
  media.matches = reduced;
  act(() => { media.dispatchEvent(new Event("change")); });
}

function moves() {
  const before = position();
  tick();
  return before !== position();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  document.body.style.overflow = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("공연 포스터", () => {
  it("12개 포스터를 중복 없이 표시하고 방향키로 양 끝을 순환한다", () => {
    renderWall();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("#posters li button"));
    expect(buttons).toHaveLength(12);
    expect(new Set(buttons.map(item => item.ariaLabel)).size).toBe(12);
    act(() => buttons[0].focus());
    key("ArrowLeft");
    expect(document.activeElement).toBe(buttons.at(-1));
    key("ArrowRight");
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("화면에 들어오면 재생하고 호버·일시정지·모션 감소·화면 이탈 때 멈춘다", () => {
    let visible: (state: boolean) => void;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(update: (entries: { isIntersecting: boolean }[]) => void) {
        visible = state => act(() => update([{ isIntersecting: state }]));
      }
      observe() {}
      disconnect() {}
    });
    const media = renderWall();
    expect(moves()).toBe(false);
    visible!(true);
    expect(moves()).toBe(true);
    pointer(document.querySelector("ul")!, "pointerover", 0);
    expect(moves()).toBe(false);
    pointer(document.querySelector("ul")!, "pointerout", 0);
    expect(moves()).toBe(true);
    click("포스터 자동 재생 일시정지");
    expect(moves()).toBe(false);
    click("포스터 자동 재생");
    expect(moves()).toBe(true);
    setReducedMotion(media, true);
    expect(moves()).toBe(false);
    expect(button("포스터 자동 재생").disabled).toBe(true);
    click("포스터 자동 재생");
    expect(moves()).toBe(false);
    setReducedMotion(media, false);
    expect(moves()).toBe(true);
    visible!(false);
    expect(moves()).toBe(false);
  });

  it("사용자가 직접 멈춘 포스터는 모션 감소를 켰다 꺼도 재생을 누를 때까지 멈춰 있다", () => {
    const media = renderWall();
    click("포스터 자동 재생 일시정지");
    setReducedMotion(media, true);
    setReducedMotion(media, false);
    expect(moves()).toBe(false);
    expect(button("포스터 자동 재생").disabled).toBe(false);
    click("포스터 자동 재생");
    expect(moves()).toBe(true);
  });

  it("모션을 줄인 환경에서는 자동 재생 없이 이전·다음 버튼으로 즉시 이동한다", () => {
    renderWall(true);
    const start = position();
    tick();
    expect(position()).toBe(start);
    click("다음 포스터로 이동");
    expect(position()).not.toBe(start);
    click("이전 포스터로 이동");
    expect(position()).toBe(start);
  });

  it("드래그는 클릭과 구분하고 확대창에서는 스와이프로 다음 포스터를 연다", () => {
    renderWall(true);
    const first = button("한 사람 포스터 크게 보기");
    const start = position();
    pointer(first, "pointerdown", 220);
    pointer(first, "pointermove", 140);
    pointer(first, "pointerup", 140);
    act(() => { first.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); });
    expect(position()).not.toBe(start);
    expect(viewer()).toBeNull();
    pointer(first, "pointerdown", 120);
    pointer(first, "pointerup", 119);
    act(() => first.click());
    const poster = viewer()!.querySelector("img")!;
    pointer(poster, "pointerdown", 220);
    pointer(poster, "pointerup", 120);
    expect(viewer()?.textContent).toContain("오늘도, 온에어");
    click("포스터 닫기");
    expect(viewer()).toBeNull();
  });

  it("공고 링크와 현재 순서를 바꾸고 Escape로 닫으면 포커스와 스크롤을 복원한다", () => {
    renderWall();
    document.body.style.overflow = "auto";
    const first = "한 사람 포스터 크게 보기";
    click(first);
    tick();
    const link = () => viewer()?.querySelector("a")?.getAttribute("href");
    expect(link()).toBe("/posts/138");
    expect(document.body.style.overflow).toBe("hidden");
    expect(viewer()?.contains(document.activeElement)).toBe(true);
    key("ArrowLeft");
    expect(link()).toBe("/posts/97");
    expect(viewer()?.textContent).toContain("12 / 12");
    click("다음 포스터");
    expect(link()).toBe("/posts/138");
    key("Escape");
    expect(viewer()).toBeNull();
    expect(document.activeElement).toBe(button(first));
    expect(document.body.style.overflow).toBe("auto");
  });

  it("이미지 실패 시 대체 표시 후 다음 포스터를 시도하고 페이지 이탈 시 잠금을 해제한다", () => {
    renderWall();
    const first = button("한 사람 포스터 크게 보기");
    act(() => { first.querySelector("img")!.dispatchEvent(new Event("error")); });
    expect(first.textContent).toContain("이미지 준비 중");
    act(() => first.click());
    act(() => { viewer()!.querySelector("img")!.dispatchEvent(new Event("error")); });
    expect(viewer()?.textContent).toContain("이미지 준비 중");
    click("다음 포스터");
    expect(viewer()?.querySelector("img")).toBeTruthy();
    act(() => root.render(null));
    expect(document.body.style.overflow).toBe("");
    expect(vi.getTimerCount()).toBe(0);
  });
});
