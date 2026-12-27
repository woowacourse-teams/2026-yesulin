import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrontendAuthSession } from "@/components/auth/auth-session";
import { NotebookFooter, NotebookHeader } from "./notebook-site-layout";
import { ProducerEnding } from "./producer-ending";

const auth = vi.hoisted(() => ({ session: null as FrontendAuthSession | null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/auditions", useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/components/auth/auth-session", () => ({ useAuthSession: () => auth }));
vi.mock("@/components/analytics/analytics-settings-button", () => ({
  AnalyticsSettingsButton: () => <button type="button">분석 설정</button>,
}));
beforeEach(() => { auth.session = null; });

describe("공개 헤더의 계정 이동", () => {
  it("방문자는 기존 로그인 경로를 이용한다", () => {
    const html = renderToStaticMarkup(<NotebookHeader />);
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/producer-service"');
    expect(html).not.toContain("로그아웃");
  });

  it("기획사 서비스 방문자는 이메일 로그인과 예술in 홈으로 이동할 수 있다", () => {
    const html = renderToStaticMarkup(<NotebookHeader service="producer" />);
    expect(html).toContain('href="/producer-service/login"');
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>예술in 홈<\/a>/);
    expect(html).not.toContain('href="/login"');
    expect(html).not.toContain('href="/producer-service"');
  });

  it("배우는 공개 화면에서 마이페이지로 돌아갈 수 있다", () => {
    auth.session = { credential: "fixture", role: "APPLICANT", displayName: "배우" };
    const html = renderToStaticMarkup(<NotebookHeader />);
    expect(html).toContain('href="/applicants"');
    expect(html).toContain("마이페이지");
    expect(html).not.toContain('href="/applicants/submissions"');
    expect(html).not.toContain('href="/login"');
    expect(html).toContain("로그아웃");
    expect(html).not.toContain('href="/producer-service"');
  });

  it("기획사·제작사 세션은 공연사 대시보드로 연결한다", () => {
    auth.session = { credential: "fixture", role: "PRODUCER", displayName: "공연사" };
    const html = renderToStaticMarkup(<NotebookHeader />);
    expect(html).toContain('href="/producers"');
    expect(html).toContain("공연사 대시보드");
    expect(html).not.toContain('href="/applicants/submissions"');
    expect(html).toContain("로그아웃");
    expect(html).not.toContain('href="/producer-service"');
  });

  it("기획사 세션으로 서비스 소개를 볼 때 대시보드와 예술in 홈을 함께 제공한다", () => {
    auth.session = { credential: "fixture", role: "PRODUCER", displayName: "공연사" };
    const html = renderToStaticMarkup(<NotebookHeader service="producer" />);
    expect(html).toContain('href="/producers"');
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>예술in 홈<\/a>/);
  });
});

describe("공개 푸터", () => {
  it("일반 화면은 홈 FAQ로 연결하고 서비스 소개 화면에서는 맨 위로 돌아간다", () => {
    const html = renderToStaticMarkup(<NotebookFooter />);
    expect(html).toContain('href="/#faq"');
    expect(html).toContain('href="/about"');
    expect(html).not.toContain('href="/privacy/consents"');
    const about = renderToStaticMarkup(<NotebookFooter service="about" />);
    expect(about).toContain('href="#landing-top"');
    expect(about).toContain('href="/#faq"');
  });

  it("공고 지원과 작성·검토 화면의 동의문 전문을 유지한다", () => {
    const html = renderToStaticMarkup(<NotebookFooter includeConsent />);
    expect(html).toContain('href="/privacy/consents"');
    expect(html).toContain('href="/privacy/analytics"');
    expect(html.match(/의견 보내기/g)).toHaveLength(1);
  });

  it("미저장 지원서의 내부 링크는 현재 화면을 유지하며 새 창을 안내한다", () => {
    const html = renderToStaticMarkup(<NotebookFooter includeConsent keepPageOpen />);
    const links = html.match(/<a [^>]*href="\/[^>]*>/g) ?? [];
    expect(links).toHaveLength(7);
    for (const link of links) {
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer"');
      expect(link).toContain('aria-description="새 창에서 열림"');
    }
  });

  it("기획사·제작사 페이지는 현재 페이지의 FAQ와 이메일 작성으로 연결한다", () => {
    const html = renderToStaticMarkup(<>
      <ProducerEnding>{null}</ProducerEnding>
      <NotebookFooter service="producer" />
    </>);
    expect(html).toContain('href="#faq"');
    expect(html).toContain('id="faq"');
    expect(html).toContain('id="producer-faq"');
    expect(html).not.toContain('href="/#faq"');
  });

  it.each(["applicant", "producer", "about"] as const)("%s에서 정책·분석 설정과 의견 보내기를 유지한다", service => {
    const html = renderToStaticMarkup(<NotebookFooter service={service} />);
    expect(html).toContain("<h2>서비스 안내</h2>");
    expect(html).toContain("<h2>고객 지원</h2>");
    expect(html).toContain('<h2>협업 문의</h2><a href="mailto:contact@yesulin.art">contact@yesulin.art</a>');
    expect(html).toContain('href="/privacy/analytics"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("분석 설정");
    expect(html).toContain(">카카오톡 문의</a>");
    expect(html).toContain(">공고 알림</a>");
    expect(html.match(/의견 보내기/g)).toHaveLength(1);
    expect(html.lastIndexOf("</nav>")).toBeLessThan(html.indexOf('class="feedback-launcher"'));
  });
});
