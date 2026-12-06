// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProducerStats } from "./producer-stats";
import styles from "./producer-landing.module.css";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

function mockIntersectionObserver() {
  let callback: IntersectionObserverCallback;
  const observer = { observe: vi.fn(), disconnect: vi.fn() };
  vi.stubGlobal("IntersectionObserver", class {
    constructor(onIntersection: IntersectionObserverCallback) { callback = onIntersection; }
    observe = observer.observe;
    disconnect = observer.disconnect;
  });
  return {
    ...observer,
    intersect: (isIntersecting: boolean) => act(() => callback(
      [{ isIntersecting } as IntersectionObserverEntry], observer as unknown as IntersectionObserver,
    )),
  };
}

function renderStats({ reducedMotion = false, top = window.innerHeight + 100 } = {}) {
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.spyOn(HTMLDListElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, top, 400, 150));
  const container = document.createElement("div");
  root = createRoot(container);
  act(() => root?.render(<ProducerStats />));
  return container;
}

function animatedValue(container: HTMLElement) {
  return container.querySelector("." + styles.statAnimatedValue)?.textContent;
}

function finalValue(container: HTMLElement) {
  return container.querySelector("." + styles.statFinalValue)?.textContent;
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("공연사 소개 카운트업", () => {
  it("처음 들어올 때 한 번만 숫자가 올라가고 읽기용 숫자는 바뀌지 않는다", () => {
    vi.useFakeTimers();
    const observer = mockIntersectionObserver();
    const container = renderStats();

    expect(container.querySelector("dl")?.dataset.countUp).toBe("ready");
    observer.intersect(false);
    expect(animatedValue(container)).toBe("0+회");
    expect(finalValue(container)).toBe("8,000+회");

    observer.intersect(true);
    expect(animatedValue(container)).toBe("0+회");
    expect(container.querySelector("dd .sr-only")?.textContent).toBe("8,000+회");

    act(() => vi.advanceTimersByTime(300));
    expect(animatedValue(container)).not.toBe("0+회");
    expect(animatedValue(container)).not.toBe("8,000+회");

    act(() => vi.advanceTimersByTime(800));
    expect(animatedValue(container)).toBe("8,000+회");
    observer.intersect(true);
    expect(animatedValue(container)).toBe("8,000+회");
  });

  it("움직임 감소 설정에서는 숫자가 즉시 표시된다", () => {
    const observer = mockIntersectionObserver();
    const container = renderStats({ reducedMotion: true });

    expect(observer.observe).not.toHaveBeenCalled();
    expect(container.querySelector("dl")?.dataset.countUp).toBeUndefined();
    expect(finalValue(container)).toBe("8,000+회");
    expect(container.textContent).toContain("260+건");
  });

  it("처음부터 보이는 숫자는 최종값에서 0으로 돌아가지 않는다", () => {
    const observer = mockIntersectionObserver();
    const container = renderStats({ top: 0 });

    expect(observer.observe).not.toHaveBeenCalled();
    expect(container.querySelector("dl")?.dataset.countUp).toBeUndefined();
    expect(finalValue(container)).toBe("8,000+회");
  });

  it("관찰 API가 없으면 정적인 최종값을 표시한다", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const container = renderStats();

    expect(container.querySelector("dl")?.dataset.countUp).toBeUndefined();
    expect(finalValue(container)).toBe("8,000+회");
  });

  it("화면을 벗어나 컴포넌트가 사라지면 남은 프레임 요청이 제거된다", () => {
    vi.useFakeTimers();
    const observer = mockIntersectionObserver();
    const container = renderStats();
    const list = container.querySelector("dl");
    observer.intersect(true);

    act(() => root?.unmount());
    root = undefined;

    expect(observer.disconnect).toHaveBeenCalled();
    expect(list?.dataset.countUp).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
