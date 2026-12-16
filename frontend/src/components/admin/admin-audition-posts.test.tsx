// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { changeAuditionPostStatus, fetchAuditionPosts, fetchCompanies, importOtrAuditionPost } from "@/features/admin/api";
import type { AdminAuditionPost, AdminAuditionPostImport } from "@/features/admin/types";
import { AdminAuditionPosts } from "./admin-audition-posts";

vi.mock("@/features/monitoring/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/features/admin/api", async (original) => ({
  ...await original<typeof import("@/features/admin/api")>(),
  changeAuditionPostStatus: vi.fn(), fetchAuditionPosts: vi.fn(), fetchCompanies: vi.fn(), importOtrAuditionPost: vi.fn(),
}));

function post(id: number, status: AdminAuditionPost["status"]): AdminAuditionPost {
  return {
    id, status, title: `모집 공고 ${id}`, source: "YESULIN", sourceUrl: null, externalId: null,
    category: "연극", authorName: "테스트 극단", pay: "협의", deadlineText: "", closed: false,
    createdVia: "ADMIN_WRITE", viewCount: 0, redirectCount: 0, imageCount: 0, attachmentCount: 0,
    createdAt: "2026-12-08T00:00:00Z", updatedAt: "2026-12-08T00:00:00Z", editedAt: null,
    ownerId: null, ownerName: null, companyId: null,
  };
}

let container: HTMLDivElement;
let root: Root;
let saved: AdminAuditionPost[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  saved = [post(1, "PENDING"), post(2, "PUBLISHED"), post(3, "HIDDEN")];
  vi.mocked(fetchCompanies).mockResolvedValue([]);
  vi.mocked(fetchAuditionPosts).mockImplementation(async () => [...saved]);
  vi.mocked(changeAuditionPostStatus).mockImplementation(async (id, status) => {
    const updated = post(id, status);
    saved = saved.map((item) => {
      if (item.id === id) return updated;
      return item;
    });
    return updated;
  });
});

afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

function button(label: string, scope: ParentNode = container) {
  const match = [...scope.querySelectorAll("button")].find(item =>
    item.textContent === label || item.querySelector("span")?.textContent === label,
  );
  if (!match) throw new Error(`버튼 없음: ${label}`);
  return match;
}

async function click(label: string) { await act(async () => button(label).click()); }
async function render() { await act(async () => root.render(<AdminAuditionPosts />)); }
function titles() { return [...container.querySelectorAll("article h3")].map(item => item.textContent); }

async function enterText(selector: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("공연사 직접 등록을 서버에서 조회하고 검색어와 공개 상태를 함께 적용한다", async () => {
  const older = { ...post(11, "PUBLISHED"), createdVia: "PRODUCER_WRITE" as const };
  const hidden = { ...post(12, "HIDDEN"), createdVia: "PRODUCER_WRITE" as const };
  vi.mocked(fetchAuditionPosts).mockResolvedValueOnce(saved).mockResolvedValueOnce([older, hidden]);

  await render();
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
  expect(button("공연사 직접 등록").textContent).toBe("공연사 직접 등록");
  await click("공연사 직접 등록");
  expect(fetchAuditionPosts).toHaveBeenLastCalledWith(undefined, "PRODUCER_WRITE");
  expect(button("공연사 직접 등록").getAttribute("aria-pressed")).toBe("true");
  expect(button("공연사 직접 등록").textContent).toBe("공연사 직접 등록2");
  expect(titles()).toEqual(["모집 공고 11"]);

  await enterText("#post-search", "12");
  expect(titles()).toEqual([]);
  await click("숨김");
  expect(titles()).toEqual(["모집 공고 12"]);
  await click("전체 등록 경로");
  expect(titles()).toEqual([]);
  await click("검색·필터 초기화");
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
});

it("공연사 등록 공고가 비어도 필터를 해제할 수 있고 늦은 조회를 무시한다", async () => {
  const late = Promise.withResolvers<AdminAuditionPost[]>();
  await render();
  vi.mocked(fetchAuditionPosts).mockResolvedValueOnce([]).mockReturnValueOnce(late.promise);

  await click("공연사 직접 등록");
  expect(container.textContent).toContain("공연사가 직접 등록한 공고가 없어요");
  await click("새로고침");
  await click("전체 등록 경로");
  await act(async () => late.resolve([]));
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
});

it("등록 경로와 분류를 함께 고르면 상태별 건수를 유지하고 초기화로 기본 목록을 복원한다", async () => {
  saved[1] = { ...saved[1], category: "뮤지컬", createdVia: "PRODUCER_WRITE" };
  saved[2] = { ...saved[2], createdVia: "PRODUCER_WRITE" };
  await render();
  expect(button("초기화").disabled).toBe(true);
  await click("공연사 직접 등록");
  expect(button("공개 중").textContent).toBe("공개 중1");
  expect(button("숨김").textContent).toBe("숨김1");

  const category = container.querySelector<HTMLSelectElement>('select[aria-label="공고 분류"]')!;
  expect(category.textContent).toContain("뮤지컬 (1)");
  await act(async () => {
    category.value = "연극";
    category.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(titles()).toEqual([]);
  await click("숨김");
  expect(titles()).toEqual(["모집 공고 3"]);
  await click("초기화");
  expect(category.value).toBe("ALL");
  expect(button("전체 등록 경로").getAttribute("aria-pressed")).toBe("true");
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
});

it("가져오기 전 전체 공고 응답이 늦게 도착해도 가져온 공고가 남는다", async () => {
  const newPost = { ...post(13, "PENDING"), source: "OTR", externalId: "22391", createdVia: "ADMIN_IMPORT" as const };
  const importing = Promise.withResolvers<AdminAuditionPostImport>();
  const stale = Promise.withResolvers<AdminAuditionPost[]>();
  const previousPosts = [...saved];
  vi.mocked(importOtrAuditionPost).mockReturnValueOnce(importing.promise);
  vi.mocked(fetchAuditionPosts).mockResolvedValueOnce(saved).mockResolvedValueOnce([]).mockReturnValueOnce(stale.promise);
  await render();
  await click("공연사 직접 등록");
  await click("OTR에서 가져오기");
  await enterText("#otr-id", "22391");
  await click("가져오기");
  await click("전체 등록 경로");

  saved = [newPost, ...saved];
  await act(async () => importing.resolve({ post: newPost, created: true, skippedAttachments: [] }));
  await act(async () => stale.resolve(previousPosts));

  expect(titles()).toEqual(["모집 공고 13", "모집 공고 1", "모집 공고 2"]);
});

it("기본 목록에서 검토 전만 제외하고, 새로고침 후 숨김에서 다시 공개한다", async () => {
  await render();
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
  expect([...container.querySelector("article")!.querySelectorAll("button")].slice(0, 2).map(b => b.textContent)).toEqual(["공개하기", "게시 제외"]);
  expect(container.querySelectorAll("article")[1].textContent).not.toContain("게시 제외");
  button("게시 제외").focus();
  await click("게시 제외");
  expect(changeAuditionPostStatus).toHaveBeenCalledWith(1, "HIDDEN");
  expect(titles()).toEqual(["모집 공고 2"]);
  expect(document.activeElement).toBe(container.querySelector("article h3 a"));
  await click("새로고침");
  expect(titles()).toEqual(["모집 공고 2"]);
  await click("숨김");
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 3"]);
  await click("다시 공개");
  expect(changeAuditionPostStatus).toHaveBeenLastCalledWith(1, "PUBLISHED");
  expect(titles()).toEqual(["모집 공고 3"]);
  await click("공개 중");
  expect(titles()).toEqual(["모집 공고 1", "모집 공고 2"]);
});

it("처리 중 중복 클릭을 막고 실패하면 검토 전 카드에서 재시도한다", async () => {
  saved = [post(1, "PENDING")];
  const request = Promise.withResolvers<AdminAuditionPost>();
  vi.mocked(changeAuditionPostStatus).mockReturnValueOnce(request.promise);
  await render();
  await click("검토 전");
  await click("게시 제외");
  expect(button("공개하기").disabled).toBe(true);
  await click("게시 제외");
  expect(changeAuditionPostStatus).toHaveBeenCalledTimes(1);
  await act(async () => request.reject(new Error("저장 실패")));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("저장 실패");
  expect(titles()).toEqual(["모집 공고 1"]);
  await click("게시 제외");
  expect(titles()).toEqual([]);
  await click("숨김 공고 보기");
  expect(titles()).toEqual(["모집 공고 1"]);
});

it("제외 전에 시작한 새로고침이 늦게 도착해도 카드가 되살아나지 않는다", async () => {
  await render();
  const staleList = [...saved];
  const request = Promise.withResolvers<AdminAuditionPost[]>();
  vi.mocked(fetchAuditionPosts).mockReturnValueOnce(request.promise);
  await click("새로고침");
  await click("게시 제외");
  await act(async () => request.resolve(staleList));
  expect(titles()).toEqual(["모집 공고 2"]);
  expect(fetchAuditionPosts).toHaveBeenCalledTimes(3);
});

it("마지막 페이지의 한 건을 제외하면 이전 페이지로 돌아가고 분류 건수를 갱신한다", async () => {
  saved = Array.from({ length: 21 }, (_, index) => post(index + 1, "PENDING"));
  await render();
  const heading = container.querySelector<HTMLElement>("#post-list-heading")!;
  heading.scrollIntoView = vi.fn();
  await click("다음");
  expect(titles()).toEqual(["모집 공고 21"]);
  button("게시 제외").focus();
  await click("게시 제외");
  expect(document.activeElement).toBe(heading);
  expect(titles()).toHaveLength(20);
  expect(container.querySelector('[aria-label="공고 목록 페이지"]')).toBeNull();
  expect(container.querySelector('[aria-label="공고 분류"]')?.textContent).toContain("전체 분류 (20)");
});

it("같은 공고는 원문을 가져오는 동안 제외할 수 없고 상태를 저장하는 동안 다시 가져올 수 없다", async () => {
  saved[0] = { ...saved[0], source: "OTR", externalId: "22391", sourceUrl: "https://otr.co.kr/audition/?vid=22391" };
  const imported = Promise.withResolvers<AdminAuditionPostImport>();
  vi.mocked(importOtrAuditionPost).mockReturnValueOnce(imported.promise);
  await render();
  const menu = container.querySelector<HTMLButtonElement>('button[aria-label="모집 공고 1 더보기"]')!;
  await act(async () => menu.click());
  await click("원문으로 다시 가져오기");
  expect(button("게시 제외").disabled).toBe(true);
  await click("게시 제외");
  expect(changeAuditionPostStatus).not.toHaveBeenCalled();
  await act(async () => imported.resolve({ post: saved[0], created: false, skippedAttachments: [] }));
  const changed = Promise.withResolvers<AdminAuditionPost>();
  vi.mocked(changeAuditionPostStatus).mockReturnValueOnce(changed.promise);
  await click("게시 제외");
  await act(async () => menu.click());
  expect(button("원문으로 다시 가져오기").disabled).toBe(true);
  await act(async () => changed.resolve({ ...saved[0], status: "HIDDEN" }));
  expect(titles()).toEqual(["모집 공고 2"]);
});
