import { notFound } from "next/navigation";
import { CommunityDetail } from "@/components/community/community-detail";
import { OPENCHAT_SOURCE } from "@/features/audition-posts/openchat-reminder-tag";
import { communityPostExists } from "@/features/community/server";

export const dynamic = "force-dynamic";

type Props = {
  readonly params: Promise<{ postId: string }>;
  readonly searchParams: Promise<{ src?: string | string[] }>;
};

export default async function CommunityPostPage({ params, searchParams }: Props) {
  const { postId } = await params;
  const id = Number(postId);
  if (!/^\d+$/.test(postId) || !Number.isSafeInteger(id) || id < 1) notFound();
  if (await communityPostExists(id) === false) notFound();
  const { src } = await searchParams;
  return <CommunityDetail key={id} id={id} fromOpenchat={src === OPENCHAT_SOURCE} />;
}
