// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import PrivacyPolicy from "@/app/privacy/page";
import PreviousPolicy, { metadata } from "@/app/privacy/v1.3/page";
import Terms from "@/app/terms/page";

vi.mock("@/components/landing/notebook-site-layout", () => ({
  NotebookHeader: () => null, NotebookFooter: () => null,
}));

function page(content: React.ReactNode) {
  return new DOMParser().parseFromString(renderToStaticMarkup(content), "text/html");
}

function contact(doc: Document) {
  const rows = [...doc.querySelectorAll("#operator tbody tr")];
  return rows.find(row => row.firstElementChild?.textContent === "개인정보 보호 담당자")?.lastElementChild?.textContent;
}

it("현재 담당자와 변경 내용을 안내하고 1.3 공고본으로 연결한다", () => {
  const doc = page(<PrivacyPolicy />);
  expect(doc.querySelector("article header")?.textContent).toContain("1.4");
  expect(doc.querySelector("article header")?.textContent).toContain("담당자 변경 안내 게시일");
  expect(contact(doc)).toBe("강민준");
  expect(doc.querySelector("#changes")?.textContent).toContain("이동건 → 강민준");
  expect(doc.querySelector('#changes a[href="/privacy/v1.3"]')?.closest("tr")?.textContent).toContain("2026-11-06");
});

it("이전 처리방침은 최초 공고일과 당시 담당자를 유지하고 검색 색인에서 제외한다", () => {
  const doc = page(<PreviousPolicy />);
  const header = doc.querySelector("article header")?.textContent;
  expect(header).toContain("1.3");
  expect(header).toContain("공고일2026-11-06");
  expect(header).toContain("시행일2026-11-06");
  expect(contact(doc)).toBe("이동건");
  expect(metadata.robots).toEqual({ index: false });
});

it("약관 1.1의 제14조는 유지하고 현재 문의처는 본문과 구분한다", () => {
  const doc = page(<Terms />);
  expect(doc.querySelector("article header")?.textContent).toContain("1.1");
  expect(doc.querySelector("#article-14")?.textContent).toContain("개인정보 보호 담당자: 이동건");
  expect(doc.querySelector('a[href="/privacy#operator"]')?.parentElement?.textContent).toContain("현재 개인정보 보호 담당자는 강민준입니다");
});
