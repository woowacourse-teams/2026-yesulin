// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditionPost, PostRecommendations } from "@/features/audition-posts/types";
import { AuditionPostRoute } from "./audition-post-detail";
import { trackRecommendationClick } from "@/features/analytics/product-analytics";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/features/audition-posts/api", () => ({
  getAuditionPost: vi.fn(),
  recordAuditionPostView: vi.fn(() => Promise.resolve(false)),
}));
vi.mock("@/features/analytics/product-analytics", () => ({ trackPostView: vi.fn(), trackAttachment: vi.fn(), takeRecommendationArrival: vi.fn(), trackRecommendationClick: vi.fn() }));
vi.mock("@/components/landing/landing-header", () => ({ LandingHeader: () => null, LandingFooter: () => null }));
vi.mock("@/components/ui/image-lightbox", () => ({
  ImageLightbox: ({ imageUrls, index, onClose }: { imageUrls: readonly string[]; index: number; onClose: () => void }) => (
    <div role="dialog" data-image={imageUrls[index]} data-count={imageUrls.length}>
      <button type="button" onClick={onClose}>닫기</button>
    </div>
  ),
}));

let root: Root;
let container: HTMLDivElement;

const post = (bodyHtml: string): AuditionPost => ({
  id: 7, category: "연극", title: "합성 공고", authorName: "합성 극단", pay: "협의", deadlineText: "상시", deadline: null,
  closed: false, viewCount: 0, postedAt: null, alertChatMembers: 0, bodyHtml, tags: [], attachments: [],
  source: "OTR", sourceUrl: null, updatedAt: "2026-11-05T00:00:00Z", company: null,
});

async function render(bodyHtml: string) {
  await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={post(bodyHtml)} />));
}

const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
const openButton = () => [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("원문 크게 보기"));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("공고 원문 크게 보기", () => {
  it("버튼은 첫 원문 사진부터 전체 화면 보기를 열고 사진 수를 알려 준다", async () => {
    await render('<p><img src="https://cdn.test/a.jpg"></p><img src="https://cdn.test/b.jpg">');
    expect(openButton()?.textContent).toContain("2장");
    await act(async () => openButton()?.click());
    expect(dialog()?.dataset.image).toBe("https://cdn.test/a.jpg");
    expect(dialog()?.dataset.count).toBe("2");
  });

  it("본문 사진을 누르면 그 사진부터 열고 닫으면 사라진다", async () => {
    await render('<img src="https://cdn.test/a.jpg"><img src="https://cdn.test/b.jpg">');
    await act(async () => container.querySelectorAll<HTMLImageElement>(".post-body img")[1].click());
    expect(dialog()?.dataset.image).toBe("https://cdn.test/b.jpg");
    await act(async () => dialog()?.querySelector("button")?.click());
    expect(dialog()).toBeNull();
  });

  it("링크로 감싼 사진은 뷰어를 열지 않고 원래 링크 동작을 남긴다", async () => {
    await render('<a href="https://forms.test/apply"><img src="https://cdn.test/a.jpg"></a>');
    const image = container.querySelector<HTMLImageElement>(".post-body img");
    image?.closest("a")?.addEventListener("click", (event) => event.preventDefault());
    await act(async () => image?.click());
    expect(dialog()).toBeNull();
  });

  it("사진이 없는 글 공고에는 버튼을 두지 않는다", async () => {
    await render("<p>모집 안내</p>");
    expect(openButton()).toBeUndefined();
  });

  it("저장된 빈 문단을 공개 본문에 남긴다", async () => {
    const html = "<p>모집 안내</p><p></p><p>연습 장소</p>";
    await render(html);
    expect(container.querySelector(".post-body")?.innerHTML).toBe(html);
  });
});


describe("공고 상세 추천", () => {
  const card = (id: number) => ({
    id, category: "연극", title: `추천 공고 ${id}`, deadline: null, deadlineText: "상시", thumbnailUrl: null,
  });
  const result = { popular: [11, 12, 13, 14, 15].map(card), deadline: [card(16)], category: "연극", hasMoreDeadlinePosts: false };

  it("추천 응답이 들어오기 전에도 원문 제목과 본문을 렌더링한다", async () => {
    let resolve!: (recommendations: PostRecommendations) => void;
    const pending = new Promise<PostRecommendations>(done => { resolve = done; });
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={post("<p>원문 본문</p>")}
      serverRecommendations={pending} recommendationsEnabled />));
    expect(container.querySelector("#original-post h1")?.textContent).toBe("합성 공고");
    expect(container.querySelector("#original-post .post-body")?.textContent).toBe("원문 본문");
    expect(container.querySelector('[aria-label="추천 공고"]')).toBeNull();
    await act(async () => resolve(result));
    expect(container.querySelector('[aria-label="추천 공고"]')?.textContent).toContain("마감 임박 공고");
  });

  it.each([false, true])("네 번째 후보가 있을 때만 마감 임박순 목록으로 연결한다 (추가 후보 %s)", async hasMoreDeadlinePosts => {
    const recommendations = { ...result, deadline: [16, 17, 18].map(card), hasMoreDeadlinePosts };
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={post("본문")}
      serverRecommendations={Promise.resolve(recommendations)} recommendationsEnabled />));
    const panel = container.querySelector(".post-recommendation-deadline");
    expect(panel?.querySelectorAll('li a[href$="?recommendation=deadline"]')).toHaveLength(3);
    const more = panel?.querySelector('a[aria-label="마감 임박 공고 더보기"]');
    expect(Boolean(more)).toBe(hasMoreDeadlinePosts);
    if (hasMoreDeadlinePosts) expect(more?.getAttribute("href")).toBe("/auditions?sort=deadline");
  });

  it("PC와 모바일 인기 공고는 사진 유무와 관계없이 순위와 공고 정보만 표시한다", async () => {
    const popular = [{ ...card(11), thumbnailUrl: "/poster.jpg" }, card(12)];
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={post("본문")}
      serverRecommendations={Promise.resolve({ ...result, popular })} recommendationsEnabled />));
    const links = container.querySelectorAll('a[href$="?recommendation=popular"]');
    expect(links).toHaveLength(4);
    for (const link of links) {
      expect(link.querySelector("img, .notebook-poster")).toBeNull();
      expect(link.textContent).toMatch(/^[12]추천 공고 1[12]연극\s*상시$/);
    }
  });

  it("추천을 사용할 수 없어도 원문과 본문 사진 보기를 유지한다", async () => {
    const original = post('<p>원문 본문</p><img src="https://cdn.test/a.jpg">');
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={original}
      serverRecommendations={Promise.resolve(null)} recommendationsEnabled />));
    expect(container.querySelector("#original-post .post-body")?.textContent).toBe("원문 본문");
    expect(openButton()).toBeDefined();
    expect(container.querySelector('[aria-label="추천 공고"]')).toBeNull();
  });

  it("모바일 기본 스타일에서는 마감 안내를 상단 카드에만 표시한다", async () => {
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={{ ...post("본문"), closed: true }}
      serverRecommendations={Promise.resolve(result)} recommendationsEnabled />));
    const style = document.createElement("style");
    style.textContent = readFileSync("src/app/notebook.css", "utf8");
    container.append(style);
    const notices = container.querySelectorAll(".post-recommendation-notice");
    expect([...notices].map(notice => getComputedStyle(notice).display)).toEqual(["flex", "none"]);
  });

  it("마감 공고의 상단 카드에서 세 개를 먼저 보고 추가 두 개를 펼친다", async () => {
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={{ ...post("본문"), closed: true }}
      serverRecommendations={Promise.resolve(result)} recommendationsEnabled />));
    const article = container.querySelector("#original-post");
    const panel = article?.previousElementSibling;
    expect(panel?.textContent).toContain("찾으신 공고는 마감됐어요");
    expect(panel?.querySelectorAll("li:not([hidden])")).toHaveLength(3);
    expect(panel?.querySelector('a[href="#original-post"]')).toBeTruthy();
    expect(panel?.querySelector('a[href="/auditions/theater"]')).toBeTruthy();
    await act(async () => panel?.querySelector("button")?.click());
    expect(panel?.querySelectorAll("li:not([hidden])")).toHaveLength(5);
  });

  it("가운데 클릭은 한 번 기록하고 우클릭은 건너뛰며 새 탭 기본 동작을 유지한다", async () => {
    vi.mocked(trackRecommendationClick).mockClear();
    await act(async () => root.render(<AuditionPostRoute postId="7" initialPost={post("본문")}
      serverRecommendations={Promise.resolve(result)} recommendationsEnabled />));
    const link = container.querySelector('[aria-label="추천 공고"] a[href="/posts/11?recommendation=popular"]');
    const middle = new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true });
    const right = new MouseEvent("auxclick", { button: 2, bubbles: true, cancelable: true });
    await act(async () => { link?.dispatchEvent(right); link?.dispatchEvent(middle); });
    expect(trackRecommendationClick).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ post_id: "7", recommended_post_id: "11", recommendation_section: "popular", recommendation_rank: 1 }),
      false,
    );
    expect(middle.defaultPrevented).toBe(false);
  });
});
