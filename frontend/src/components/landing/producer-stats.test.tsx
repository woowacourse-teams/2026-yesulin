// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProducerStats } from "./producer-stats";
import styles from "./producer-stats.module.css";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

function renderStats() {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<ProducerStats />));
  const replay = container.querySelector("button")!;
  const numbers = Array.from(container.querySelectorAll<HTMLElement>("." + styles.number));
  return { container, replay, numbers };
}

function mockVisibility() {
  let notify: IntersectionObserverCallback;
  const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal("IntersectionObserver", class {
    constructor(onIntersection: IntersectionObserverCallback) { notify = onIntersection; }
    observe = observer.observe;
    unobserve = observer.unobserve;
    disconnect = observer.disconnect;
  });
  function intersect(target: HTMLElement, ratio: number) {
    const entry = {
      target, isIntersecting: ratio > 0, intersectionRatio: ratio, time: 0, rootBounds: null,
      boundingClientRect: new DOMRect(), intersectionRect: new DOMRect(),
    };
    act(() => notify([entry], observer as unknown as IntersectionObserver));
  }
  return { ...observer, intersect };
}

function setup(reducedMotion = false) {
  const observer = mockVisibility();
  const media = Object.assign(new EventTarget(), { matches: reducedMotion });
  vi.stubGlobal("matchMedia", () => media);
  function changeMotion(matches: boolean) {
    media.matches = matches;
    act(() => { media.dispatchEvent(new Event("change")); });
  }
  const animations: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null; delay: number }[] = [];
  function animate(_: Keyframe[], options: KeyframeAnimationOptions) {
    const animation = { cancel: vi.fn(), onfinish: null, delay: Number(options.delay) };
    animations.push(animation);
    return animation;
  }
  Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });
  return { ...renderStats(), observer, animations, changeMotion };
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.unstubAllGlobals();
});

describe("공연사 소개 통계", () => {
  it("서버 HTML에 지표·단위·집계 기간을 제공하고 모션은 실행하지 않는다", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(<ProducerStats />);
    expect(Array.from(container.querySelectorAll("dd .sr-only"), item => item.textContent))
      .toEqual(["3,000명 이상", "13,000회 이상", "1,000명 이상", "330건 이상"]);
    expect(Array.from(container.querySelectorAll("time"), item => item.dateTime))
      .toEqual(["2026-12-27", "2026-11-27", "2026-12-26"]);
    expect(container.querySelector("[data-pending]")).toBeNull();
    expect(container.querySelector("button")?.hidden).toBe(true);
  });

  it("관찰 또는 애니메이션 API가 없으면 즉시 최종값을 보여 준다", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { numbers, replay } = renderStats();
    expect(numbers.map(item => item.textContent)).toEqual(["3,000+", "13,000+", "1,000+", "330+"]);
    expect(replay.hidden).toBe(true);
  });

  it("각 숫자가 58% 이상 보일 때 한 번 실행하고 읽기용 값은 유지한다", () => {
    const { numbers, observer, animations, container } = setup();
    expect(observer.observe).toHaveBeenCalledTimes(4);
    observer.intersect(numbers[1], 0.57);
    expect(animations).toHaveLength(0);
    observer.intersect(numbers[1], 0.58);
    expect(animations).toHaveLength(6);
    expect(animations[0].delay).toBe(150);
    expect(numbers[1].querySelector("." + styles.strip)?.textContent).toContain("\n");
    expect(container.querySelectorAll("dd .sr-only")[1].textContent).toBe("13,000회 이상");
    act(() => animations.at(-1)?.onfinish?.());
    expect(numbers[1].textContent).toBe("13,000+");
    observer.intersect(numbers[1], 1);
    expect(animations).toHaveLength(6);
  });

  it("다시 보기에서 네 지표를 순차 실행하고 연속 재생과 이탈 시 이전 모션을 해제한다", () => {
    const { animations, replay, observer } = setup();
    act(() => replay.click());
    expect([...new Set(animations.map(a => a.delay))]).toEqual([0, 150, 300, 450]);
    const first = animations.slice();
    act(() => replay.click());
    expect(first.every(a => a.cancel.mock.calls.length === 1 && !a.onfinish)).toBe(true);
    act(() => root?.unmount());
    root = undefined;
    expect(animations.every(a => a.cancel.mock.calls.length === 1)).toBe(true);
    expect(observer.disconnect).toHaveBeenCalled();
  });

  it("동작 줄이기 전환은 즉시 최종값을 표시하고 재생 버튼의 포커스를 제목으로 돌린다", () => {
    const { numbers, animations, observer, replay, changeMotion } = setup(true);
    expect(observer.observe).not.toHaveBeenCalled();
    expect(replay.hidden).toBe(true);
    changeMotion(false);
    replay.focus();
    act(() => replay.click());
    expect(animations.length).toBeGreaterThan(0);
    changeMotion(true);
    expect(replay.hidden).toBe(true);
    expect(document.activeElement?.id).toBe("producer-stats");
    expect(numbers.map(item => item.textContent)).toEqual(["3,000+", "13,000+", "1,000+", "330+"]);
    expect(animations.every(a => a.cancel.mock.calls.length === 1)).toBe(true);
  });
});
