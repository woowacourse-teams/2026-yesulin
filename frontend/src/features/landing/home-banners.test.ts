import { describe, expect, it } from "vitest";
import { bannerSlideReducer, bannerSwipeDirection, homeBanners, INITIAL_BANNER_SLIDE } from "./home-banners";

const move = (delta: number, reducedMotion = false) => ({ type: "move" as const, delta, count: 3, reducedMotion });

describe("배너 드래그·스와이프 방향", () => {
  it("왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전 배너다", () => {
    expect(bannerSwipeDirection(-100, 10)).toBe(1);
    expect(bannerSwipeDirection(100, -10)).toBe(-1);
  });

  it("클릭할 때의 흔들림과 짧은 이동은 넘김으로 처리하지 않는다", () => {
    expect(bannerSwipeDirection(0, 0)).toBe(0);
    expect(bannerSwipeDirection(8, 2)).toBe(0);
    expect(bannerSwipeDirection(-48, 0)).toBe(0);
  });

  it("세로 스크롤과 세로에 가까운 대각선 이동은 배너를 넘기지 않는다", () => {
    expect(bannerSwipeDirection(20, -120)).toBe(0);
    expect(bannerSwipeDirection(-60, 80)).toBe(0);
    expect(bannerSwipeDirection(60, 40)).toBe(0);
  });
});

describe("배너 방향 전환과 입력 잠금", () => {
  it("마지막 다음과 첫 번째 이전을 순환하면서 이동 방향을 유지한다", () => {
    expect(bannerSlideReducer({ ...INITIAL_BANNER_SLIDE, active: 2 }, move(1)))
      .toEqual({ active: 0, previous: 2, direction: "next" });
    expect(bannerSlideReducer(INITIAL_BANNER_SLIDE, move(-1)))
      .toEqual({ active: 2, previous: 0, direction: "previous" });
  });

  it("빠른 중복 입력은 무시하고 전환이 끝난 후 다음 입력을 받는다", () => {
    const transitioning = bannerSlideReducer(INITIAL_BANNER_SLIDE, move(1));
    expect(bannerSlideReducer(transitioning, move(1))).toBe(transitioning);
    const ready = bannerSlideReducer(transitioning, { type: "finish" });
    expect(bannerSlideReducer(ready, move(1))).toEqual({ active: 2, previous: 1, direction: "next" });
  });

  it("동작 감소에서는 애니메이션 잠금 없이 즉시 이동한다", () => {
    const state = bannerSlideReducer(INITIAL_BANNER_SLIDE, move(1, true));
    expect(state.previous).toBeNull();
    expect(bannerSlideReducer(state, move(1, true)).active).toBe(2);
  });

  it("단일 배너나 이동 없는 요청에는 전환하지 않는다", () => {
    expect(bannerSlideReducer(INITIAL_BANNER_SLIDE, { ...move(1), count: 1 })).toBe(INITIAL_BANNER_SLIDE);
    expect(bannerSlideReducer(INITIAL_BANNER_SLIDE, move(0))).toBe(INITIAL_BANNER_SLIDE);
  });
});

describe("홈 배너 노출 순서", () => {
  const events = [
    { eventId: 7, title: "2기 서포터즈", alt: "2기 서포터즈 모집", desktopImageUrl: "https://cdn.test/d.webp", mobileImageUrl: "https://cdn.test/m.webp" },
    { eventId: 3, title: "여름 이벤트", alt: "여름 이벤트", desktopImageUrl: "https://cdn.test/d2.webp", mobileImageUrl: "https://cdn.test/m2.webp" },
  ];

  it("UNSEEN은 이벤트와 기존 고정 배너보다 앞에 한 번만 나온다", () => {
    const banners = homeBanners(events, true);
    expect(banners.map((banner) => banner.id)).toEqual(["actlas-unseen-551", "event-7", "event-3", "audition-alert", "producer-partnership"]);
    expect(banners[0]).toMatchObject({ href: "https://yesulin.art/posts/551", external: false, remote: false });
    expect(homeBanners([], true).map((banner) => banner.id)).toEqual(["actlas-unseen-551", "audition-alert", "producer-partnership"]);
  });

  it("마감 후에는 이벤트 상세로 가는 배너가 서버 순서대로 먼저 보인다", () => {
    const banners = homeBanners(events, false);
    expect(banners.map((banner) => banner.id)).toEqual(["event-7", "event-3", "audition-alert", "producer-partnership"]);
    expect(banners[0]).toMatchObject({ href: "/events/7", external: false, remote: true, alt: "2기 서포터즈 모집" });
  });

  it("이벤트가 없으면 오디션 알림 다음에 공연 제작팀 모집 배너가 보인다", () => {
    const banners = homeBanners([], false);
    expect(banners.map((banner) => banner.id)).toEqual(["audition-alert", "producer-partnership"]);
    expect(banners[1]).toMatchObject({
      href: "https://open.kakao.com/o/sKRpDXOi", external: true, remote: false,
      desktop: { width: 2160, height: 675 },
      mobile: { width: 1440, height: 1080 },
    });
  });
});
