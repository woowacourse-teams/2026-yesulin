import { AUDITION_ALERT_CHAT_URL } from "@/features/audition-posts/types";
import { eventRoutes, type EventBanner } from "@/features/events/types";

type BannerImage = { readonly src: string; readonly width: number; readonly height: number };

export type HomeBanner = {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly external: boolean;
  /** 저장소에서 내려온 이미지는 Next 이미지 최적화를 거치지 않는다. */
  readonly remote: boolean;
  readonly linkLabel: string;
  readonly alt: string;
  readonly desktop: BannerImage;
  readonly mobile: BannerImage;
};

export const UNSEEN_END = Date.parse("2027-01-04T00:00:00+09:00");

export function isUnseenOpen() {
  return Date.now() < UNSEEN_END;
}

const UNSEEN_BANNER: HomeBanner = {
  id: "actlas-unseen-551", title: "UNSEEN 신인 배우 발굴 프로젝트",
  href: "https://yesulin.art/posts/551", external: false, remote: false,
  linkLabel: "UNSEEN 〈그곳에 우리가 살았다〉 남자 배우 추가 모집 공고 보기",
  alt: "액틀라스 UNSEEN 신인 배우 발굴 프로젝트 · 〈그곳에 우리가 살았다〉 남자 배우 추가 모집 · 제작 협력 예술in",
  desktop: { src: "/images/banners/unseen-551-desktop.webp", width: 2160, height: 675 },
  mobile: { src: "/images/banners/unseen-551-mobile.webp", width: 1440, height: 1080 },
};

export const AUDITION_ALERT_BANNER: HomeBanner = {
  id: "audition-alert", title: "오디션 알림",
  href: AUDITION_ALERT_CHAT_URL, external: true, remote: false,
  linkLabel: "예술in 오픈채팅에서 오디션 알림 받기",
  alt: "예술in · 새 오디션 소식 · 카카오톡 오픈채팅으로 받으세요 · 오픈채팅방 참여하기",
  desktop: { src: "/images/banners/audition-openchat-desktop.webp", width: 2160, height: 675 },
  mobile: { src: "/images/banners/audition-openchat-mobile.webp", width: 1440, height: 1080 },
};

const PRODUCER_PARTNERSHIP_BANNER: HomeBanner = {
  id: "producer-partnership", title: "공연 제작팀 모집",
  href: "https://open.kakao.com/o/sKRpDXOi", external: true, remote: false,
  linkLabel: "카카오톡으로 공연 제작팀 협업 문의하기",
  alt: "예술in과 함께 성장할 공연 제작팀을 찾습니다. 카카오톡 문의",
  desktop: { src: "/images/banners/producer-partnership-bubble-desktop.webp", width: 2160, height: 675 },
  mobile: { src: "/images/banners/producer-partnership-bubble-mobile.webp", width: 1440, height: 1080 },
};

/** 이벤트 배너는 크기를 모르므로 칸 비율(PC 3.2:1, 모바일 4:3)의 기준 크기로 자리를 잡는다. */
const EVENT_DESKTOP_SIZE = { width: 2160, height: 675 } as const;
const EVENT_MOBILE_SIZE = { width: 1440, height: 1080 } as const;

export function homeBanners(events: readonly EventBanner[], showUnseen: boolean): readonly HomeBanner[] {
  const banners = [...events.map(eventHomeBanner), AUDITION_ALERT_BANNER, PRODUCER_PARTNERSHIP_BANNER];
  if (showUnseen) banners.unshift(UNSEEN_BANNER);
  return banners;
}

function eventHomeBanner(event: EventBanner): HomeBanner {
  return {
    id: `event-${event.eventId}`,
    title: event.title,
    href: eventRoutes.detail(event.eventId),
    external: false,
    remote: true,
    linkLabel: `${event.title} 이벤트 보기`,
    alt: event.alt,
    desktop: { src: event.desktopImageUrl, ...EVENT_DESKTOP_SIZE },
    mobile: { src: event.mobileImageUrl, ...EVENT_MOBILE_SIZE },
  };
}

export type BannerSlideState = {
  readonly active: number;
  readonly previous: number | null;
  readonly direction: "next" | "previous";
};

type BannerSlideAction =
  | { readonly type: "move"; readonly delta: number; readonly count: number; readonly reducedMotion: boolean }
  | { readonly type: "finish" };

export const INITIAL_BANNER_SLIDE: BannerSlideState = { active: 0, previous: null, direction: "next" };

/** 세로 스크롤·짧은 흔들림을 제외하고, 가로로 충분히 민 방향만 이동으로 판단한다. */
export function bannerSwipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) <= 48 || Math.abs(dx) <= Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

/** 끝에서도 같은 방향으로 전환하며, 진행 중인 애니메이션에 중복 이동을 쌓지 않는다. */
export function bannerSlideReducer(state: BannerSlideState, action: BannerSlideAction): BannerSlideState {
  if (action.type === "finish") return state.previous === null ? state : { ...state, previous: null };
  if (state.previous !== null || action.count < 2 || action.delta === 0) return state;
  const active = ((state.active + action.delta) % action.count + action.count) % action.count;
  if (active === state.active) return state;
  return { active, previous: action.reducedMotion ? null : state.active, direction: action.delta > 0 ? "next" : "previous" };
}
