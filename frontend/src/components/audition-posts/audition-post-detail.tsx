"use client";

import { AuditionRequestError } from "@/features/auditions/api-client";
import { ScreenError } from "@/components/auditions/screen-status";
import { Suspense, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ANALYTICS_READY_EVENT } from "@/features/analytics/consent";
import { rememberOpenchatEntry, takeRecommendationArrival, trackAttachment, trackPostView, trackRecommendationArrival, type RecommendationArrival } from "@/features/analytics/product-analytics";
import { getAuditionPost, getPostRecommendations, recordAuditionPostView } from "@/features/audition-posts/api";
import { deadlineBadge, formatDeadline, formatPostedDate, kstToday } from "@/features/audition-posts/format";
import { cleanOpenChatSource, openChatPostKey } from "@/features/audition-posts/openchat-visit";
import type { ReminderCampaign } from "@/features/audition-posts/openchat-reminder-tag";
import { AUDITION_POST_CATEGORIES, auditionPostRoutes, type AuditionPost, type PostRecommendations } from "@/features/audition-posts/types";
import { publicViewCount, viewCountClock } from "@/features/audition-posts/view-count";
import { CompanyPendingCard, CompanySummaryCard } from "@/components/companies/company-summary-card";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { SiteIcon } from "@/components/ui/site-icon";
import { ClosedPostNotice, DeadlinePostPanel, PopularPostPanel } from "./audition-post-recommendations";
import { AuditionPostContent } from "./audition-post-content";
import { useOriginalImages } from "./use-original-images";
import { DeadlineChip } from "./audition-post-badges";
import { AuditionPostScreen, MissingAuditionPost } from "./audition-post-screen";

type DetailState =
  | { readonly status: "loading" }
  | { readonly status: "missing" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly post: AuditionPost };

/** 상세는 서버가 미리 읽은 공고를 쓰고, 목 환경·서버 API 미설정 시 브라우저에서 읽는다. */
export function AuditionPostRoute({ postId, initialPost, serverRecommendations, recommendationsEnabled = false, fromOpenChat = false, reminderCampaign }: {
  readonly postId: string;
  readonly initialPost: AuditionPost | null;
  readonly serverRecommendations?: Promise<PostRecommendations | null> | null;
  readonly recommendationsEnabled?: boolean;
  readonly fromOpenChat?: boolean;
  readonly reminderCampaign?: ReminderCampaign;
}) {
  const [state, setState] = useState<DetailState>(
    initialPost ? { status: "ready", post: initialPost } : { status: "loading" },
  );

  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (initialPost && reloadToken === 0) return;
    let active = true;
    getAuditionPost(postId)
      .then((post) => { if (active) setState({ status: "ready", post }); })
      .catch((cause) => {
        console.error("[공고 상세 조회 실패]", cause);
        if (active) setState({ status: cause instanceof AuditionRequestError && cause.status === 404 ? "missing" : "error" });
      });
    return () => { active = false; };
  }, [postId, initialPost, reloadToken]);

  return (
    <AuditionPostScreen>
      {state.status === "loading" ? <DetailSkeleton /> : null}
      {state.status === "missing" ? <MissingAuditionPost /> : null}
      {state.status === "error" ? <ScreenError message="공고를 불러오지 못했어요." onRetry={() => { setState({ status: "loading" }); setReloadToken((value) => value + 1); }} /> : null}
      {state.status === "ready" && <AuditionPostDetail post={state.post} serverRecommendations={serverRecommendations} recommendationsEnabled={recommendationsEnabled} loadInBrowser={!initialPost} fromOpenChat={fromOpenChat} reminderCampaign={reminderCampaign} />}
    </AuditionPostScreen>
  );
}

function usePostRecommendations(postId: number, loadInBrowser: boolean) {
  const [recommendations, setRecommendations] = useState<PostRecommendations | null>(null);
  useEffect(() => {
    if (!loadInBrowser) return;
    let active = true;
    void getPostRecommendations(postId).then(result => {
      if (active) setRecommendations(result);
    }).catch(() => {});
    return () => { active = false; };
  }, [postId, loadInBrowser]);
  return recommendations;
}

function RecommendationSlot({ pending, current, children }: {
  readonly pending?: Promise<PostRecommendations | null> | null;
  readonly current: PostRecommendations | null;
  readonly children: (result: PostRecommendations | null) => ReactNode;
}) {
  if (pending) return children(use(pending));
  return children(current);
}

function recommendationCategoryHref(category?: string | null) {
  return auditionPostRoutes.list({ category: AUDITION_POST_CATEGORIES.find(item => item === category) });
}

function useRecommendationArrival(post: AuditionPost) {
  const arrival = useRef<RecommendationArrival | undefined>(undefined);
  useEffect(() => {
    arrival.current ??= takeRecommendationArrival(post.id);
    const record = () => { if (arrival.current) void trackRecommendationArrival(arrival.current, post.attachments.length); };
    record();
    window.addEventListener(ANALYTICS_READY_EVENT, record);
    return () => window.removeEventListener(ANALYTICS_READY_EVENT, record);
  }, [post.id, post.attachments.length]);
  return (index: number) => { void trackAttachment(post.id, index, arrival.current); };
}

function AuditionPostDetail({ post, serverRecommendations, recommendationsEnabled, loadInBrowser, fromOpenChat, reminderCampaign }: {
  readonly serverRecommendations?: Promise<PostRecommendations | null> | null;
  readonly recommendationsEnabled: boolean;
  readonly loadInBrowser: boolean;
  readonly fromOpenChat: boolean;
  readonly post: AuditionPost;
  readonly reminderCampaign?: ReminderCampaign;
}) {
  const analyticsViewKey = useRef<string | null>(null);
  const getViewId = useCallback(() => { analyticsViewKey.current ??= crypto.randomUUID(); return analyticsViewKey.current; }, []);
  const onAttachmentClick = useRecommendationArrival(post);
  const recommendations = usePostRecommendations(post.id, recommendationsEnabled && loadInBrowser);
  useEffect(() => {
    if (fromOpenChat) rememberOpenchatEntry("post", String(post.id));
    const key = `${post.id}:${getViewId()}`;
    const status = (post.closed && "closed") || "open";
    const record = () => { void trackPostView(post.id, key, post.sourceUrl, reminderCampaign, status); };
    record();
    window.addEventListener(ANALYTICS_READY_EVENT, record);
    return () => window.removeEventListener(ANALYTICS_READY_EVENT, record);
  }, [post.id, post.sourceUrl, post.closed, reminderCampaign, fromOpenChat, getViewId]);
  const [today] = useState(() => kstToday());
  const [now] = useState(() => viewCountClock());
  const [viewCount, setViewCount] = useState(post.viewCount);

  useEffect(() => {
    let active = true;
    const id = String(post.id);
    const key = fromOpenChat && openChatPostKey(id, post.sourceUrl);
    recordAuditionPostView(post.id, key || undefined)
      .then((counted) => { if (active && counted) setViewCount((count) => count + 1); })
      .catch((cause) => console.error("[공고 조회수 기록 실패]", cause));
    if (fromOpenChat) cleanOpenChatSource(id);
    return () => { active = false; };
  }, [post.id, post.sourceUrl, fromOpenChat]);
  const postedDate = formatPostedDate(post.postedAt);
  const original = useOriginalImages(post.bodyHtml);

  const recommendationProps = { source: post, today, getViewId };
  const slot = { pending: serverRecommendations, current: recommendations };
  const closedNotice = (category?: string | null) => <ClosedPostNotice href={recommendationCategoryHref(category)}
    category={post.category} className="post-recommendation-notice post-detail-closed-banner" />;
  const mobilePanel = (result: PostRecommendations | null, loading = false) => <PopularPostPanel {...recommendationProps}
    posts={result?.popular ?? []} categoryHref={recommendationCategoryHref(result?.category)}
    placement="mobile_top" loading={loading} />;

  return (
    <div className="post-detail-layout" data-recommendations={recommendationsEnabled}>
      <div className="post-detail-main">
        {recommendationsEnabled && post.closed && <div className="post-detail-mobile-recommendations">
          <Suspense fallback={mobilePanel(null, true)}>
            <RecommendationSlot {...slot}>{result => mobilePanel(result)}</RecommendationSlot>
          </Suspense>
        </div>}
        <article id="original-post" tabIndex={-1} onClick={(event) => original.openClicked(event.target)} className="notebook-post-detail mt-3 overflow-hidden rounded-card border border-border bg-card">
          <header className="border-b border-border-soft px-5 py-6 sm:px-8 sm:py-8">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {post.category ? <span className="font-semibold text-brand">{post.category}</span> : null}
              <DeadlineChip badge={deadlineBadge(post, today)} />
            </p>
            <h1 className="mt-3 text-[clamp(22px,3vw,30px)] font-bold leading-snug tracking-[-0.03em]">{post.title}</h1>
            <dl className="mt-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <MetaRow label="작성">{post.authorName || "미기재"}</MetaRow>
              <MetaRow label="페이">{post.pay || "미기재"}</MetaRow>
              <MetaRow label="마감">{formatDeadline(post)}</MetaRow>
              {postedDate ? <MetaRow label="게시일"><span className="num">{postedDate}</span></MetaRow> : null}
              <MetaRow label="조회"><span className="num" suppressHydrationWarning>{publicViewCount({ ...post, viewCount }, now).toLocaleString("ko-KR")}</span></MetaRow>
              {post.sourceUrl ? (
                <MetaRow label="출처">
                  <a
                    href={post.sourceUrl}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    aria-label={`${post.source} 원문 공고 새 창으로 보기`}
                    className="text-muted-strong underline-offset-2 hover:text-brand hover:underline"
                  >
                    {post.source}
                  </a>
                </MetaRow>
              ) : null}
            </dl>
            {original.images.length > 0 && <OriginalViewButton count={original.images.length} onOpen={() => original.open(0)} />}
            {recommendationsEnabled && post.closed && <Suspense fallback={closedNotice(post.category)}>
              <RecommendationSlot {...slot}>{result => closedNotice(result?.category)}</RecommendationSlot>
            </Suspense>}
          </header>

          <AuditionPostContent post={post} onAttachmentClick={onAttachmentClick} />
        </article>
        {original.index !== null && (
          <ImageLightbox title={post.title} imageUrls={original.images} index={original.index} onSelect={original.open} onClose={original.close} />
        )}
        {recommendationsEnabled && !post.closed && <Suspense>
          <RecommendationSlot {...slot}>{result => Boolean(result?.popular.length) && <div className="post-detail-mobile-recommendations">
            <PopularPostPanel {...recommendationProps} posts={result?.popular ?? []}
              categoryHref={auditionPostRoutes.list()} placement="mobile_bottom" />
          </div>}</RecommendationSlot>
        </Suspense>}
        {post.company ? <CompanySummaryCard company={post.company} /> : <CompanyPendingCard authorName={post.authorName} />}
      </div>
      {recommendationsEnabled && <Suspense fallback={<aside className="post-detail-sidebar" aria-hidden="true" />}>
        <RecommendationSlot {...slot}>{result => result && result.popular.length + result.deadline.length > 0
          && <aside className="post-detail-sidebar" aria-label="추천 공고">
            <PopularPostPanel {...recommendationProps} posts={result.popular}
              categoryHref={recommendationCategoryHref(result.category)} placement="desktop_sidebar" />
            <DeadlinePostPanel {...recommendationProps} posts={result.deadline} hasMore={result.hasMoreDeadlinePosts} />
          </aside>}</RecommendationSlot>
      </Suspense>}
    </div>
  );
}

function OriginalViewButton({ count, onOpen }: { readonly count: number; readonly onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-control border border-border bg-surface px-4 text-sm font-semibold hover:border-brand-line hover:bg-brand-soft"
    >
      <SiteIcon name="image" size={18} className="text-muted" />
      원문 크게 보기
      {count > 1 && <span className="num text-muted">{count}장</span>}
    </button>
  );
}

function MetaRow({ label, children }: { readonly label: string; readonly children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3">
      <dt className="w-12 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" aria-label="공고 불러오는 중" className="mt-3 animate-pulse space-y-4 rounded-card border border-border bg-card px-5 py-8 sm:px-8">
      <div className="h-4 w-1/5 rounded bg-border-soft" />
      <div className="h-7 w-4/5 rounded bg-border-soft" />
      <div className="h-4 w-2/3 rounded bg-border-soft" />
      <div className="h-40 rounded bg-border-soft" />
      <p className="sr-only">공고를 불러오고 있습니다.</p>
    </div>
  );
}
