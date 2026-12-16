"use client";

import Link from "next/link";
import { deadlineBadge, formatPostedDate } from "@/features/audition-posts/format";
import { AuditionPostArtwork } from "./audition-post-artwork";
import { auditionPostRoutes, type AuditionPostSummary } from "@/features/audition-posts/types";
import { publicViewCount } from "@/features/audition-posts/view-count";

const POSTER_SIZES = "(min-width: 1100px) 180px, (min-width: 761px) 25vw, 50vw";

/** 공개 목록의 포스터형 공고 카드. 마감 상태는 포스터 위 배지 글자로 보여 준다. */
export function NotebookPostCard({ post, today, now, rank, actualViews = false }: { readonly post: AuditionPostSummary; readonly today: string; readonly now: number; readonly rank?: number; readonly actualViews?: boolean }) {
  const badge = deadlineBadge(post, today);
  return <li className="min-w-0">
    <Link href={auditionPostRoutes.detail(post.id)} prefetch={false} className="notebook-poster-card" data-ended={post.closed || undefined}>
      <div className="notebook-poster">
        <span className="notebook-poster-badge num" data-kind={badge.kind}>{badge.label}</span>
        <AuditionPostArtwork post={post} showMark={rank === undefined} sizes={POSTER_SIZES} />
        {rank !== undefined && <span className="notebook-poster-rank num" aria-label={`${rank}위`}>{rank}</span>}
      </div>
      <h2 className="notebook-poster-title">{post.title}</h2>
      <PostByline post={post} />
      <PostMeta post={post} views={viewCountForCard(post, now, actualViews)} />
    </Link>
  </li>;
}

function PostByline({ post }: { readonly post: AuditionPostSummary }) {
  const byline = [post.category, post.authorName].filter(Boolean).join(" · ");
  if (!byline) return null;
  return <p className="notebook-poster-byline">{byline}</p>;
}

function viewCountForCard(post: AuditionPostSummary, now: number, actualViews: boolean) {
  if (actualViews) return post.viewCount;
  return publicViewCount(post, now);
}

function PostMeta({ post, views }: { readonly post: AuditionPostSummary; readonly views: number }) {
  const postedDate = formatPostedDate(post.postedAt);
  return <dl className="notebook-poster-meta">
    <div><dt>페이</dt><dd>{post.pay || "미기재"}</dd></div>
    {Boolean(postedDate) && <div><dt className="sr-only">게시일</dt><dd className="num">{postedDate}</dd></div>}
    <div><dt className="sr-only">조회수</dt><dd>조회 <span className="num" suppressHydrationWarning>{views.toLocaleString("ko-KR")}</span></dd></div>
    {post.attachmentCount > 0 && <div><dt className="sr-only">첨부파일</dt><dd>첨부 <span className="num">{post.attachmentCount}</span></dd></div>}
  </dl>;
}
