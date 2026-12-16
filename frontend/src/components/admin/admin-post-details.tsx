import { PiArrowSquareOut, PiBuildings, PiEye, PiImageSquare, PiPaperclip } from "react-icons/pi";
import { AuditionPostStatusBadge } from "@/components/audition-posts/audition-post-status-badge";
import { adminAuditionPostRoutes } from "@/features/admin/audition-posts";
import type { AdminAuditionPost, AdminCompany } from "@/features/admin/types";
import { formatDateTime } from "./admin-format";
import { formatCount } from "./admin-stat";

type Props = {
  readonly post: AdminAuditionPost;
  readonly companies: readonly AdminCompany[] | null;
};

function PostOrigin({ post }: Pick<Props, "post">) {
  if (post.externalId) {
    return (
      <span className="num text-muted">
        {post.createdVia === "AUTO_IMPORT" && "자동 수집 · "}{post.source} {post.externalId}
      </span>
    );
  }
  if (post.createdVia === "PRODUCER_WRITE") {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-brand-strong">
        <PiBuildings size={15} aria-hidden />공연사 직접 등록
      </span>
    );
  }
  return <span className="text-muted">관리자 직접 작성</span>;
}

export function AdminPostDetails({ post, companies }: Props) {
  const owner = post.ownerId !== null && (post.ownerName ?? `회원 ${post.ownerId}`);
  const company = post.companyId !== null && (companies?.find((item) => item.id === post.companyId)?.name ?? post.companyId);
  const details = [
    owner && `기획사 ${owner}`,
    post.authorName !== owner && post.authorName,
    company && `공연사 ${company}`,
    post.pay,
  ];

  return (
    <div className="min-w-0 wrap-anywhere break-keep">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs max-md:pr-9">
        <AuditionPostStatusBadge status={post.status} />
        <span className="font-semibold text-muted-strong">{post.category}</span>
        <PostOrigin post={post} />
        {post.closed && <span className="font-semibold text-muted-strong">마감</span>}
        {post.editedAt && <span className="font-semibold text-warn">수정됨</span>}
      </header>
      <h3 className="mt-1.5 text-base leading-snug font-bold tracking-[-0.02em] sm:text-[17px]">
        <a href={adminAuditionPostRoutes.preview(post.id)} target="_blank" rel="noopener noreferrer"
          aria-label={`${post.title} · 미리보기 (새 창)`} className="transition-colors hover:text-brand-strong">
          {post.title}<PiArrowSquareOut aria-hidden className="ml-1.5 inline-block align-baseline text-muted" size={15} />
        </a>
      </h3>
      <p className="mt-1 text-dense text-muted-strong sm:text-sm">
        {details.filter(Boolean).join(" · ")}
        {post.deadlineText && (
          <>
            {details.some(Boolean) && " · "}
            <span className="inline-block max-w-full">마감 {post.deadlineText}</span>
          </>
        )}
      </p>
      <div className="num mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1" title="조회">
          <PiEye aria-hidden size={16} /><span className="sr-only">조회</span>{formatCount(post.viewCount)}
        </span>
        <span className="inline-flex items-center gap-1" title="사진">
          <PiImageSquare aria-hidden size={15} /><span className="sr-only">사진</span>{post.imageCount}
        </span>
        <span className="inline-flex items-center gap-1" title="첨부">
          <PiPaperclip aria-hidden size={15} /><span className="sr-only">첨부</span>{post.attachmentCount}
        </span>
        {(post.sourceUrl || post.redirectCount > 0) && <span>OTR 이동 {formatCount(post.redirectCount)}</span>}
        <time dateTime={post.updatedAt}>{formatDateTime(post.updatedAt)} 갱신</time>
      </div>
    </div>
  );
}
