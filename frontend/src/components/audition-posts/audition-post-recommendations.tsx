"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useId, useRef, useState, type MouseEvent } from "react";
import { ANALYTICS_READY_EVENT } from "@/features/analytics/consent";
import type { RecommendationPlacement, RecommendationSection } from "@/features/analytics/posthog-contract";
import { trackRecommendationClick, trackRecommendationImpression } from "@/features/analytics/product-analytics";
import { deadlineBadge } from "@/features/audition-posts/format";
import { auditionPostRoutes, type AuditionPost, type AuditionRecommendationCard } from "@/features/audition-posts/types";
import { SiteIcon } from "@/components/ui/site-icon";

type RecommendationOrigin = {
  readonly source: Pick<AuditionPost, "id" | "closed" | "category">;
  readonly getViewId: () => string;
  readonly today: string;
};

type PanelProps = RecommendationOrigin & {
  readonly posts: readonly AuditionRecommendationCard[];
  readonly placement: RecommendationPlacement;
};

const FOLDED_COUNT = 3;

export function ClosedPostNotice({ href, category, className }: { readonly href: string; readonly category: string; readonly className: string }) {
  return <div className={className}>
    <strong>찾으신 공고는 마감됐어요</strong>
    <Link href={href}>{openPostLabel(href, category)} <SiteIcon name="next" size={15} /></Link>
  </div>;
}

export function PopularPostPanel({ categoryHref, loading = false, ...props }: PanelProps & {
  readonly categoryHref: string;
  readonly loading?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const top = props.placement === "mobile_top";
  const collapsible = top && props.posts.length > FOLDED_COUNT;
  const headingId = `${listId}-heading`;
  if (!top && !props.posts.length) return null;
  return <section className="post-recommendation-panel" aria-labelledby={headingId}>
    {top && <div className="post-recommendation-notice">
      <strong id={(!props.posts.length && headingId) || undefined}>찾으신 공고는 마감됐어요</strong>
      <a href="#original-post" onClick={focusOriginalPost}>원래 공고 보기 <SiteIcon name="down" size={15} /></a>
    </div>}
    {loading && <div aria-hidden="true" className="post-recommendation-loading animate-pulse motion-reduce:animate-none">
      {Array.from({ length: FOLDED_COUNT }, (_, index) => <div key={index} />)}
    </div>}
    {!!props.posts.length && <>
      <div className="post-recommendation-heading">
        <h2 id={headingId}><SiteIcon name="fire" size={20} />인기 공고</h2>
        {collapsible && <button type="button" aria-controls={listId} aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}>
          {(expanded && "접기") || `${props.posts.length}개 모두 보기`}
        </button>}
      </div>
      <ol id={listId} className="post-recommendation-list">
        {props.posts.map((post, index) => <RecommendationRow key={post.id} {...props} post={post} rank={index + 1}
          section="popular" hidden={collapsible && !expanded && index >= FOLDED_COUNT} />)}
      </ol>
    </>}
    <Link href={(props.source.closed && categoryHref) || auditionPostRoutes.list()} className="post-recommendation-more">
      {labelForPopularLink(props, categoryHref)} <SiteIcon name="next" size={15} />
    </Link>
  </section>;
}

function labelForPopularLink(props: PanelProps, href: string) {
  if (!props.source.closed) return "전체 공고 보기";
  return openPostLabel(href, props.source.category);
}

function openPostLabel(href: string, category: string) {
  if (href === auditionPostRoutes.list()) return "모집 중 공고 보기";
  return `모집 중인 ${category} 공고 보기`;
}

export function DeadlinePostPanel({ hasMore, ...props }: Omit<PanelProps, "placement"> & { readonly hasMore: boolean }) {
  const headingId = useId();
  if (!props.posts.length) return null;
  return <section className="post-recommendation-panel post-recommendation-deadline" aria-labelledby={headingId}>
    <div className="post-recommendation-heading">
      <h2 id={headingId}><SiteIcon name="clock" size={20} />마감 임박 공고</h2>
      {hasMore && <Link className="post-deadline-more" href={auditionPostRoutes.list({ sort: "deadline" })}
        aria-label="마감 임박 공고 더보기" prefetch={false}>
        더보기 <SiteIcon name="next" size={14} />
      </Link>}
    </div>
    <ol className="post-recommendation-list">
      {props.posts.map((post, index) => <RecommendationRow key={post.id} {...props} post={post} rank={index + 1}
        placement="desktop_sidebar" section="deadline" />)}
    </ol>
  </section>;
}

type RowProps = Omit<PanelProps, "posts"> & {
  readonly post: AuditionRecommendationCard;
  readonly rank: number;
  readonly section: RecommendationSection;
  readonly hidden?: boolean;
};

function RecommendationRow(props: RowProps) {
  const row = useRef<HTMLLIElement>(null);
  const { post, rank, section, today, hidden } = props;
  const recordImpression = useEffectEvent(() => { void trackRecommendationImpression(impressionOf(props)); });
  useEffect(() => {
    if (!row.current || hidden) return;
    return observeRecommendation(row.current, () => recordImpression());
  }, [hidden]);
  return <li ref={row} hidden={hidden}>
    <Link href={`${auditionPostRoutes.detail(post.id)}?recommendation=${section}`} prefetch={false}
      onClick={event => trackRecommendationClick(impressionOf(props), opensInSameTab(event))}
      onAuxClick={event => {
        if (event.button === 1 && !event.defaultPrevented) trackRecommendationClick(impressionOf(props), false);
      }}>
      <RecommendationDetails post={post} rank={rank} section={section} today={today} />
    </Link>
  </li>;
}

function RecommendationDetails({ post, rank, section, today }: Pick<RowProps, "post" | "rank" | "section" | "today">) {
  return <>
    {section === "popular" && <span className="post-recommendation-rank num" aria-hidden="true">{rank}</span>}
    {section === "deadline" && <DeadlineLabel post={post} today={today} />}
    <span className="post-recommendation-title">{post.title}</span>
    {section === "popular" && <span className="post-recommendation-meta">
      {post.category} <DeadlineLabel post={post} today={today} />
    </span>}
  </>;
}

function DeadlineLabel({ post, today }: Pick<RowProps, "post" | "today">) {
  const badge = deadlineBadge({ ...post, closed: false }, today);
  return <span className="post-recommendation-date num" data-kind={badge.kind}>{badge.label}</span>;
}

function impressionOf({ source, section, post, rank, placement, getViewId }: RowProps) {
  const postStatus = source.closed && "closed";
  return {
    post_id: String(source.id), post_status: postStatus || "open", recommended_post_id: String(post.id),
    recommendation_section: section, recommendation_placement: placement,
    recommendation_view_id: getViewId(), recommendation_rank: rank,
  } as const;
}

function observeRecommendation(element: HTMLElement, record: () => void) {
  if (typeof IntersectionObserver === "undefined") return;
  let visible = false;
  const onVisible = () => { if (visible && document.visibilityState === "visible") record(); };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
    onVisible();
  }, { threshold: 0.5 });
  observer.observe(element);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener(ANALYTICS_READY_EVENT, onVisible);
  return () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener(ANALYTICS_READY_EVENT, onVisible);
  };
}

function opensInSameTab(event: MouseEvent<HTMLAnchorElement>) {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function focusOriginalPost(event: MouseEvent<HTMLAnchorElement>) {
  if (!opensInSameTab(event)) return;
  const original = document.getElementById("original-post");
  if (!original) return;
  event.preventDefault();
  original.focus({ preventScroll: true });
  original.scrollIntoView({ block: "start" });
}
