// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoProvider, ScreeningPreview } from "./producer-landing-parts";
import { ProducerPerks } from "./producer-perks";
import { ProducerFlowTabs } from "./producer-flow-tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;

function renderTabs() {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<DemoProvider><ScreeningPreview /><ProducerFlowTabs /><ProducerPerks /></DemoProvider>));
  return container;
}

function selectedTab(container: HTMLElement) {
  return container.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
}

describe("공연사 랜딩 진행 단계 탭", () => {
  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("단계를 누르면 해당 화면으로 바뀐다", () => {
    const container = renderTabs();
    expect(container.querySelector('[role="tabpanel"]')?.textContent).toContain("새 오디션 공고");
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    act(() => tabs[2].click());
    expect(selectedTab(container)).toContain("심사하기");
    expect(container.querySelector('[role="tabpanel"]')?.getAttribute("aria-labelledby")).toBe("producer-step-2");
  });

  it("화면을 고정하지 않는 환경에서 다음 단계로 이동하면 선택한 탭을 시야 안으로 가져온다", () => {
    const container = renderTabs();
    const nextTab = container.querySelector<HTMLButtonElement>("#producer-step-1")!;
    nextTab.scrollIntoView = vi.fn();
    act(() => container.querySelector<HTMLButtonElement>('[role="tabpanel"] button')!.click());
    expect(document.activeElement).toBe(nextTab);
    expect(nextTab.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("방향키로 단계를 순환하고 선택된 탭만 tab 순서에 남긴다", () => {
    const container = renderTabs();
    const tablist = container.querySelector('[role="tablist"]')!;
    act(() => { tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); });
    expect(selectedTab(container)).toContain("심사하기");
    expect(document.activeElement?.id).toBe("producer-step-2");
    const focusable = container.querySelectorAll('[role="tab"][tabindex="0"]');
    expect(focusable).toHaveLength(1);
  });

  it("세로 탭 목록이고 탭 패널에 키보드로 들어갈 수 있다", () => {
    const container = renderTabs();
    expect(container.querySelector('[role="tablist"]')?.getAttribute("aria-orientation")).toBe("vertical");
    expect(container.querySelector('[role="tabpanel"]')?.getAttribute("tabindex")).toBe("0");
  });

  it("첫 판정과 중간 심사를 연결하고 중복 클릭을 막으며 합계·초기 상태를 복구한다", () => {
    const container = renderTabs();
    let time = 0;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    const click = (selector: string) => act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
    const panel = () => container.querySelector('[role="tabpanel"]')!;
    click('[data-vote="hold"]');
    click('[data-vote="pass"]');
    expect(container.querySelector('[role="status"]')?.textContent).toContain("심사 1 / 3");
    click('#producer-step-1');
    expect(panel().textContent).toContain("보류");
    click('#producer-step-2');
    expect(panel().textContent).toContain("박도윤");
    time += 500;
    click('[role="tabpanel"] [data-vote="pass"]');
    time += 500;
    click('[role="tabpanel"] [data-vote="fail"]');
    expect(document.activeElement?.textContent).toBe("다시 체험하기");
    for (const label of ["불합격", "보류", "합격"]) expect(panel().textContent).toContain(label + " 1");
    act(() => panel().querySelectorAll("button")[1].click());
    expect(panel().textContent).toContain("이서연");
    click('[role="tabpanel"] [data-vote="hold"]');
    expect(panel().textContent).toContain("보류 2");
    click('[role="tabpanel"] [data-restart]');
    expect(document.activeElement?.textContent).toBe("보류");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("심사 0 / 3");
    expect(panel().textContent).toContain("김하린");
  });

  it("기능 선택과 키보드 포커스에 맞춰 예시를 전환한다", () => {
    const container = renderTabs();
    const list = container.querySelectorAll<HTMLButtonElement>('[aria-controls="producer-preview"]');
    const preview = container.querySelector("#producer-preview")!;
    expect(preview.textContent).toContain("김하린_지원서.pdf");
    act(() => list[1].click());
    expect(preview.textContent).toContain("오픈채팅 공유 예시");
    act(() => list[2].focus());
    expect(preview.textContent).toContain("시간 배정 예시");
    expect([...list].map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
  });
});
