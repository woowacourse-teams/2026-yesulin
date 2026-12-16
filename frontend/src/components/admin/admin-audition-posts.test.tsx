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
  const match = [...scope.querySelectorAll("button")].find(item => item.textContent === label);
  if (!match) throw new Error(`버튼 없음: ${label}`);
  return match;
}

async function click(label: string) { await act(async () => button(label).click()); }
async function render() { await act(async () => root.render(<AdminAuditionPosts />)); }
function titles() { return [...container.querySelectorAll("article h3")].map(item => item.textContent); }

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
  expect(container.querySelector('[aria-label="공고 분류"]')?.textContent).toContain("전체 분류20");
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
