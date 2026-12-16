import type { Metadata } from "next";
import { AuditionPostList } from "@/components/audition-posts/audition-post-list";
import { MswProvider } from "@/components/mocks/msw-provider";
import { auditionPostListForPage, auditionRecommendationsEnabled } from "@/features/audition-posts/server";
import { parseAuditionPostQuery } from "@/features/audition-posts/types";
import { auditionListMetadata } from "@/features/seo/audition-metadata";

type Props = {
  readonly searchParams: Promise<{ page?: string | string[]; closed?: string | string[]; sort?: string | string[] }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const requested = parseAuditionPostQuery(await searchParams, auditionRecommendationsEnabled());
  if (requested.sort !== "popular") return auditionListMetadata(requested);
  return auditionListMetadata((await auditionPostListForPage(requested)).query);
}

export default async function AuditionsPage({ searchParams }: Props) {
  const requested = parseAuditionPostQuery(await searchParams, auditionRecommendationsEnabled());
  const { query, initialPage, popularEnabled } = await auditionPostListForPage(requested);
  return <MswProvider><AuditionPostList key={`${query.page}-${query.includeClosed}-${query.sort ?? "latest"}`} query={query} initialPage={initialPage} popularEnabled={popularEnabled} /></MswProvider>;
}
