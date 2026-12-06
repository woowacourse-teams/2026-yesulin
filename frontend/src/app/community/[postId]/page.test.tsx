// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ANALYTICS_READY_EVENT } from "@/features/analytics/consent";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { getPost } from "@/features/community/api";
import type { CommunityEntry } from "@/features/community/types";
import CommunityPostPage from "./page";

const auth = vi.hoisted(() => ({ session: null as { credential: string } | null, sessionReady: true }));
const capture = vi.hoisted(() => vi.fn<(event: string) => Promise<boolean>>());

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => auth }));
vi.mock("@/features/analytics/product-analytics", () => ({ trackProductEvent: capture }));
vi.mock("@/features/community/server", () => ({ communityPostExists: async () => true }));
vi.mock("@/features/community/api", () => ({ getPost: vi.fn() }));
vi.mock("@/components/community/community-comments", () => ({ CommunityComments: () => null }));
vi.mock("@/components/community/post-editor", () => ({ PostEditor: () => <div>글 수정 화면</div> }));

const post: CommunityEntry = {
  id: 7, title: "글 제목", body: "글 본문", author: "익명1", createdAt: "2026-12-04T00:00:00Z",
  updatedAt: "2026-12-04T00:00:00Z", commentCount: 0, editable: true, likeCount: 0, liked: false,
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/community/7");
  auth.session = null;
  auth.sessionReady = true;
  capture.mockReset().mockResolvedValue(true);
  vi.mocked(getPost).mockReset().mockResolvedValue(post);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function render(src?: string | string[]) {
  const page = await CommunityPostPage({ params: Promise.resolve({ postId: "7" }), searchParams: Promise.resolve({ src }) });
  await act(async () => root.render(page));
}

function landingCalls() {
  return capture.mock.calls.filter(([event]) => event === "community_openchat_landed");
}

it("표시된 링크로 글을 연 뒤 인증이 바뀌어도 직접 유입을 한 번만 기록한다", async () => {
  auth.sessionReady = false;
  await render("kakao_openchat");
  expect(host.querySelector("h1")?.textContent).toBe(post.title);
  expect(landingCalls()).toEqual([]);

  auth.sessionReady = true;
  auth.session = { credential: "signed-in" };
  await render("kakao_openchat");
  auth.session = null;
  await render("kakao_openchat");
  expect(landingCalls()).toEqual([["community_openchat_landed"]]);
});

function signalAnalyticsReady() {
  window.dispatchEvent(new Event(ANALYTICS_READY_EVENT));
}

it("처음에 기록하지 못한 유입은 분석이 준비되면 다시 시도한다", async () => {
  let ready = false;
  capture.mockImplementation(async event => event !== "community_openchat_landed" || ready);
  await render("kakao_openchat");
  expect(landingCalls()).toHaveLength(1);

  ready = true;
  await act(async () => signalAnalyticsReady());
  expect(landingCalls()).toHaveLength(2);
  await act(async () => signalAnalyticsReady());
  expect(landingCalls()).toHaveLength(2);
});

it("첫 시도가 끝나기 전에 여러 준비 신호를 받아도 실패한 뒤 한 번만 재시도한다", async () => {
  const first = Promise.withResolvers<boolean>();
  capture.mockImplementation(async event => {
    if (event === "community_openchat_landed" && landingCalls().length === 1) return first.promise;
    return true;
  });
  await render("kakao_openchat");
  await act(async () => {
    signalAnalyticsReady();
    signalAnalyticsReady();
  });
  expect(landingCalls()).toHaveLength(1);
  await act(async () => first.resolve(false));
  expect(landingCalls()).toHaveLength(2);
});

it("공유 링크 화면을 떠나면 대기 중이던 재시도를 보내지 않는다", async () => {
  const first = Promise.withResolvers<boolean>();
  capture.mockImplementation(async event => {
    if (event === "community_openchat_landed") return first.promise;
    return true;
  });
  await render("kakao_openchat");
  await act(async () => signalAnalyticsReady());
  await render();
  await act(async () => first.resolve(false));
  await act(async () => signalAnalyticsReady());
  expect(landingCalls()).toHaveLength(1);
});

it.each([{ src: undefined }, { src: "another_source" }, { src: ["kakao_openchat", "another_source"] }])(
  "카톡 공유용 표시가 아닌 $src로 열면 기존 글 조회만 기록한다",
  async ({ src }) => {
    await render(src);
    expect(capture.mock.calls).toEqual([["community_post_viewed"]]);
  },
);

it("상세 요청 실패 뒤 재시도에 성공하면 그때 직접 유입을 기록한다", async () => {
  vi.mocked(getPost).mockRejectedValueOnce(new Error("조회 실패"));
  await render("kakao_openchat");
  expect(landingCalls()).toEqual([]);
  const retry = host.querySelector<HTMLButtonElement>(".community-error-retry")!;
  await act(async () => retry.click());
  expect(host.querySelector("h1")?.textContent).toBe(post.title);
  expect(landingCalls()).toEqual([["community_openchat_landed"]]);
});

it("삭제된 글과 편집 화면에서는 직접 유입을 기록하지 않는다", async () => {
  vi.mocked(getPost).mockRejectedValueOnce(new AuditionRequestError("찾을 수 없음", 404, "test"));
  await render("kakao_openchat");
  expect(host.querySelector("h1")?.textContent).toBe("글을 찾을 수 없어요");
  expect(landingCalls()).toEqual([]);

  window.history.replaceState(null, "", "/community/7?edit=1&src=kakao_openchat");
  auth.session = { credential: "signed-in" };
  await render("kakao_openchat");
  expect(host.textContent).toContain("글 수정 화면");
  expect(landingCalls()).toEqual([]);
});
