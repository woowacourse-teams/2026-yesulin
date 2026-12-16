// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminPostCopyButtons } from "./admin-post-copy-buttons";

const post = { id: 427, status: "PUBLISHED", sourceUrl: null, category: "뮤지컬", title: "A & B", pay: "협의", deadlineText: "2026-12-08" } as const;
const writeText = vi.fn();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
  writeText.mockReset();
});

async function render(value: Parameters<typeof AdminPostCopyButtons>[0]["post"]) {
  await act(async () => root.render(<AdminPostCopyButtons post={value} />));
  return [...container.querySelectorAll("button")];
}

it("저장된 내용과 채팅 링크를 한 번에 복사하고 일반 링크에는 유입 표시를 붙이지 않는다", async () => {
  const [alert, link] = await render(post);
  const url = `${window.location.origin}/posts/427`;
  await act(async () => alert.click());
  expect(writeText).toHaveBeenLastCalledWith(`🔔 예술in 오디션 공고 알림 · 1건\n\n[뮤지컬] A & B\n페이: 협의 | 마감: 2026-12-08\n자세히 보기\n${url}?src=kakao_openchat`);
  await act(async () => link.click());
  expect(writeText).toHaveBeenLastCalledWith(url);
  expect(link.textContent).toContain("복사됨");
});

it.each(["PENDING", "HIDDEN"] as const)("비공개 %s 공고는 원문이 있는 경우에만 공유한다", async status => {
  expect(await render({ ...post, status })).toHaveLength(0);
  const [alert] = await render({ ...post, status, sourceUrl: "https://otr.co.kr/", pay: "", deadlineText: "" });
  await act(async () => alert.click());
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("페이: 미기재 | 마감: 미기재"));
});

it("클립보드 쓰기를 거절하면 실패를 표시하고 같은 버튼으로 재시도한다", async () => {
  const [, link] = await render(post);
  writeText.mockRejectedValueOnce(new Error("denied"));
  await act(async () => link.click());
  expect(link.textContent).toContain("복사 실패");
  await act(async () => link.click());
  expect(link.textContent).toContain("복사됨");
});

it("목록에서 링크를 복사하면 버튼 이름을 유지하고 결과를 알린다", async () => {
  await act(async () => root.render(<AdminPostCopyButtons post={post} compact />));
  const [, link] = container.querySelectorAll("button");
  await act(async () => link.click());
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/posts/427`);
  expect(link.textContent).toBe("링크 복사");
  expect(link.nextElementSibling?.getAttribute("role")).toBe("status");
  expect(link.nextElementSibling?.textContent).toBe("복사됨");
});

it("연속 복사하면 마지막 복사가 끝난 시점부터 2초 동안 결과를 표시한다", async () => {
  vi.useFakeTimers();
  const [, link] = await render(post);
  await act(async () => link.click());
  await act(async () => vi.advanceTimersByTime(1950));
  await act(async () => link.click());
  await act(async () => vi.advanceTimersByTime(1999));
  expect(link.textContent).toContain("복사됨");
  await act(async () => vi.advanceTimersByTime(1));
  expect(link.textContent).toBe("링크 복사");
});
