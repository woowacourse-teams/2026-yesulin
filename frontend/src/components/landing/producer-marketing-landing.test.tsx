import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProducerMarketingLanding } from "./producer-marketing-landing";
import { producerStats } from "./producer-landing-content";

vi.mock("./notebook-site-layout", () => ({ NotebookHeader: () => null, NotebookFooter: () => null }));

describe("공연사 서비스 랜딩", () => {
  const html = renderToStaticMarkup(<ProducerMarketingLanding />);

  it("공고 없이 메일로 받은 PDF를 직접 올리는 흐름을 안내한다", () => {
    expect(html).toContain("메일로 받은 PDF 파일을 직접 올리면");
    expect(html).toContain("각 배우에게는 담당자가 직접 안내해 주세요");
    expect(html).not.toContain("메일로 온 지원서까지 자동으로 정리돼요");
  });

  it("가입·로그인·문의로 이어진다", () => {
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/producer-service/login"');
    expect(html).toContain("pf.kakao.com/_pbTBX/chat");
  });

  it("무료 공연과 영구 무료 약속을 말하지 않는다", () => {
    expect(html).not.toContain("무료 공연");
    expect(html).not.toContain("영원히");
    expect(html).toContain("베타 기간");
  });

  it("오픈채팅 공유를 자동 발송처럼 말하지 않는다", () => {
    expect(html).not.toContain("알림 보내기");
    expect(html).not.toContain("알림 발송");
    expect(html).toContain("운영팀이 배우 오픈채팅에 공유");
  });

  it("예시 지원자 세 명 모두 얼굴 사진을 쓴다", () => {
    expect(html).toContain("kim-harin-profile.png");
    expect(html).toContain("park-doyun-profile.jpg");
    expect(html).toContain("lee-seoyeon-profile.jpg");
  });

  it("포스터 자동 이동을 멈출 수 있다", () => {
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("포스터 움직임 멈추기");
  });

  it("활성 사용자를 첫 지표로 두고 집계 기간과 최종 수를 제공한다", () => {
    for (const day of ["2026-11-27", "2026-12-26", "2026-12-27"]) {
      expect(html).toContain('dateTime="' + day + '"');
    }
    for (const { label, value } of producerStats) {
      expect(html).toContain(label);
      expect(html).toContain(value.toLocaleString("ko-KR") + "+");
    }
    expect(html.indexOf("3,000+")).toBeLessThan(html.indexOf("13,000+"));
    expect(html).toContain("마감 포함");
  });

  it("체험용 심사와 새 제목, 기획사 전용 FAQ를 포함한다", () => {
    expect(html).toContain("체험 결과는 저장되거나 전송되지 않아요.");
    expect(html).toContain("배우 모집과 서류 심사,");
    expect(html).toContain("이렇게 진행해요");
    expect(html).toContain('id="faq"');
    expect(html.match(/<details /g)).toHaveLength(4);
  });
});
