// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchMyAuditionPosts, type ProducerAuditionPost } from "@/features/audition-posts/producer-api";
import { publicViewCount, viewCountClock } from "@/features/audition-posts/view-count";
import { ProducerAuditionPostList } from "./producer-audition-post-list";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/features/audition-posts/producer-api", async (original) => ({
  ...await original<typeof import("@/features/audition-posts/producer-api")>(),
  fetchMyAuditionPosts: vi.fn(),
}));

const post: ProducerAuditionPost = {
  id: 1, category: "연극", title: "직접 올린 공고", deadlineText: "11월 30일", closed: false,
  status: "PUBLISHED", viewCount: 3, postedAt: "2026-10-01T00:00:00Z", alertChatMembers: 300,
  createdAt: "2026-10-29T00:00:00Z", updatedAt: "2026-10-29T00:00:00Z",
};
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-29T00:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const linkRequest = () => Array.from(container.querySelectorAll("a")).find((link) => link.textContent === "회원 연결 문의");

it("연결한 공고도 원문 게시 시각을 기준으로 공개 화면과 같은 추정 조회수를 보여 준다", async () => {
  vi.mocked(fetchMyAuditionPosts).mockResolvedValue([post]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  const views = publicViewCount(post, viewCountClock());
  expect(views).toBeGreaterThan(post.viewCount);
  expect(container.querySelector("dl")?.textContent).toContain(`조회 (추정)${views}회`);
  expect(container.querySelector('a[target="_blank"][href="/posts/1"]')).not.toBeNull();
});

it("인원 이력을 읽지 못한 공개 공고는 추정 표시 없이 실측값을 보여 준다", async () => {
  vi.mocked(fetchMyAuditionPosts).mockResolvedValue([{ ...post, alertChatMembers: 0 }]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  expect(container.querySelector("dl")?.textContent).toContain("조회3회");
  expect(container.textContent).toContain("공고 보기");
});

it.each(["PENDING", "HIDDEN"] as const)("%s 공고는 실측값을 유지하고 공개 상세 링크를 숨긴다", async (status) => {
  vi.mocked(fetchMyAuditionPosts).mockResolvedValue([{ ...post, status }]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  expect(container.querySelector("dl")?.textContent).toContain("조회3회");
  expect(container.textContent).not.toContain("공고 보기");
});

it("조회 실패 후 다시 불러온 공고의 실측값이 더 크면 그대로 표시한다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(fetchMyAuditionPosts).mockRejectedValueOnce(new Error("조회 실패"))
    .mockResolvedValueOnce([{ ...post, viewCount: 1234 }]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  const retry = container.querySelector<HTMLButtonElement>('[role="alert"] button');
  await act(async () => retry?.click());
  expect(container.querySelector("dl")?.textContent).toContain("조회1,234회");
  expect(fetchMyAuditionPosts).toHaveBeenCalledTimes(2);
});

it("직접 올린 공고가 있어도 OTR 공고 회원 연결 문의를 보여 준다", async () => {
  vi.mocked(fetchMyAuditionPosts).mockResolvedValue([post]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  expect(container.textContent).toContain("직접 올린 공고");
  expect(linkRequest()?.getAttribute("href")).toBe("http://pf.kakao.com/_pbTBX/chat");
});

it("공고가 없으면 빈 목록 안내와 함께 회원 연결 문의를 보여 준다", async () => {
  vi.mocked(fetchMyAuditionPosts).mockResolvedValue([]);
  await act(async () => root.render(<ProducerAuditionPostList />));
  expect(container.textContent).toContain("아직 연결되거나 직접 올린 공고가 없어요");
  expect(linkRequest()).toBeDefined();
});
