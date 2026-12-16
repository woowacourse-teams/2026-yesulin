import { PosterImage } from "@/components/ui/poster-image";
import { posterHeadline } from "@/features/audition-posts/poster-headline";
import type { AuditionPostSummary } from "@/features/audition-posts/types";
import { PosterArt } from "./poster-motif";

type ArtworkPost = Pick<AuditionPostSummary, "thumbnailUrl" | "category" | "title">
  & Partial<Pick<AuditionPostSummary, "authorName">>;

export function AuditionPostArtwork({ post, showMark = false, sizes }: {
  readonly post: ArtworkPost; readonly showMark?: boolean; readonly sizes: string;
}) {
  const fallback = <DefaultPoster post={post} showMark={showMark} />;
  if (!post.thumbnailUrl) return fallback;
  return <PosterImage key={post.thumbnailUrl} src={post.thumbnailUrl} alt="" sizes={sizes} fallback={fallback} />;
}

/** 이미지가 없는 공고는 분야 그라데이션·실루엣 위에 작품명을 크게 쓴 포스터로 대신한다. */
function DefaultPoster({ post, showMark }: { readonly post: ArtworkPost; readonly showMark: boolean }) {
  return <span className="notebook-poster-default" data-category={post.category || undefined} aria-hidden="true">
    <span className="notebook-poster-kind">{[post.category, "오디션"].filter(Boolean).join(" ")}</span>
    <span className="notebook-poster-headline">{posterHeadline(post.title)}</span>
    {showMark && <span className="notebook-poster-mark">{post.authorName || "예술in"}</span>}
    <PosterArt category={post.category} />
  </span>;
}
