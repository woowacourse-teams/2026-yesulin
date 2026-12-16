"use client";

import { ContentState } from "@/components/ui/content-state";
import { SecondaryButton, SecondaryLink } from "@/components/ui/controls";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ScreenError } from "@/components/auditions/screen-status";
import { NotebookListHeading } from "@/components/landing/notebook-page-main";
import { getAuditionPosts } from "@/features/audition-posts/api";
import { kstToday } from "@/features/audition-posts/format";
import { markCategorySeen } from "@/features/audition-posts/category-seen";
import { AUDITION_LANDING_CATEGORIES, AUDITION_POST_SORT_LABELS, type AuditionPostSort, auditionPostRoutes, type AuditionPostPage, type AuditionPostQuery } from "@/features/audition-posts/types";
import { viewCountClock } from "@/features/audition-posts/view-count";
import { NotebookPostCard } from "./notebook-post-card";
import { AuditionPostPagination } from "./audition-post-pagination";
import { SiteIcon } from "@/components/ui/site-icon";

type ListState = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly page: AuditionPostPage };

/** 공고 조회·필터·빈 상태를 공유하고 메인에서는 첫 페이지 공고만 보여 준다. */
export function AuditionPostListSection({ query, initialPage, preview = false, popularEnabled = false }: {
  readonly query: AuditionPostQuery;
  readonly initialPage: AuditionPostPage | null;
  readonly preview?: boolean;
  readonly popularEnabled?: boolean;
}) {
  const [state, setState] = useState<ListState>(initialPage ? { status: "ready", page: initialPage } : { status: "loading" });
  const [today] = useState(() => kstToday());
  const [now] = useState(() => viewCountClock());
  const [search, setSearch] = useState("");
  const { page, includeClosed, category, sort } = query;
  const load = useCallback(() => {
    let active = true;
    getAuditionPosts({ page, includeClosed, category, sort }).then((next) => {
      if (active) setState({ status: "ready", page: next });
    }).catch((cause) => {
      console.error("[공고 목록 조회 실패]", cause);
      if (active) setState({ status: "error" });
    });
    return () => { active = false; };
  }, [page, includeClosed, category, sort]);
  useEffect(() => { if (!initialPage) return load(); }, [initialPage, load]);
  useEffect(() => { if (category) markCategorySeen(category); }, [category]);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matching = state.status === "ready" ? state.page.posts.filter((post) => !normalizedSearch || `${post.title} ${post.authorName}`.toLocaleLowerCase().includes(normalizedSearch)) : [];

  return <section id="auditions" className={preview ? "notebook-section" : "notebook-audition-results"}>
    {preview ? <div className="notebook-section-heading">
      <div className="notebook-section-title"><h1>{category ? `${category} 오디션 공고` : "오디션 공고"}</h1></div>
    </div> : <NotebookListHeading title={category ? `${category} 오디션 공고` : "오디션 공고"} />}
    <div className={preview ? "notebook-toolbar is-preview" : "notebook-category-row"}>
      <nav aria-label="오디션 분야" className="notebook-category-tabs">
        <FilterLink href={auditionPostRoutes.list({ includeClosed, sort })} current={!category} label="전체 분야" categoryTab />
        {Object.values(AUDITION_LANDING_CATEGORIES).map((item) => <FilterLink key={item} href={auditionPostRoutes.list({ category: item, includeClosed, sort })} current={category === item} label={item} categoryTab />)}
      </nav>
      {preview ? <Link href={auditionPostRoutes.list({ sort })} className="notebook-text-link">전체 보기</Link> : <RecruitmentFilters query={query} data={state.status === "ready" ? state.page : undefined} />}
    </div>
    {!preview ? <div className="notebook-toolbar">
      <SortFilters query={query} popularEnabled={popularEnabled} />
      <label className="notebook-search"><SiteIcon name="search" /><span className="sr-only">이 페이지 공고 검색</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="이 페이지 공고명·작성자 검색" /></label>
    </div> : null}
    {state.status === "loading" ? <div role="status" aria-label="공고 목록 불러오는 중" className="notebook-post-grid animate-pulse motion-reduce:animate-none">{Array.from({ length: 12 }, (_, item) => <div key={item} className="notebook-poster-skeleton" />)}</div> : null}
    {state.status === "error" ? <ScreenError message="공고 목록을 불러오지 못했어요." onRetry={() => { setState({ status: "loading" }); load(); }} /> : null}
    {state.status === "ready" ? <PostList data={state.page} matching={matching} query={query} today={today} now={now} search={normalizedSearch} preview={preview} onResetSearch={() => setSearch("")} /> : null}
  </section>;
}

function PostList({ data, matching, query, today, now, search, preview, onResetSearch }: {
  readonly data: AuditionPostPage;
  readonly matching: AuditionPostPage["posts"];
  readonly query: AuditionPostQuery;
  readonly today: string;
  readonly now: number;
  readonly search: string;
  readonly preview: boolean;
  readonly onResetSearch: () => void;
}) {
  const { includeClosed, category, sort } = query;
  return <>
    {matching.length ? <ul className="notebook-post-grid" id="audition-post-list">{matching.map((post) => <NotebookPostCard key={post.id} post={post} today={today} now={now} actualViews={sort === "popular"} />)}</ul> : search ? <ContentState title="검색어와 일치하는 공고가 없어요" description="이 페이지의 공고명·작성자를 검색해요. 검색어를 바꾸거나 초기화해 주세요." action={<SecondaryButton onClick={onResetSearch}>검색 초기화</SecondaryButton>} /> : <EmptyPosts data={data} query={query} />}
    {!preview ? <AuditionPostPagination page={data.page} totalPages={data.totalPages} includeClosed={includeClosed} category={category} sort={sort} /> : null}
  </>;
}

function RecruitmentFilters({ query, data }: { readonly query: AuditionPostQuery; readonly data?: AuditionPostPage }) {
  return <nav aria-label="모집 상태" className="notebook-filters notebook-recruitment-filters">
    <FilterLink href={auditionPostRoutes.list({ category: query.category, sort: query.sort })} current={!query.includeClosed} label="모집 중" count={data?.openCount} />
    <FilterLink href={auditionPostRoutes.list({ includeClosed: true, category: query.category, sort: query.sort })} current={query.includeClosed} label="마감 포함" count={data?.allCount} />
  </nav>;
}

function SortFilters({ query, popularEnabled }: { readonly query: AuditionPostQuery; readonly popularEnabled: boolean }) {
  const selected = query.sort ?? "latest";
  return <nav aria-label="공고 정렬" className="notebook-sort-options">
    {(Object.keys(AUDITION_POST_SORT_LABELS) as AuditionPostSort[]).filter(sort => popularEnabled || sort !== "popular").map((sort) => <Link key={sort}
      href={auditionPostRoutes.list({ ...query, page: 0, sort })}
      aria-current={selected === sort ? "true" : undefined}
    >{AUDITION_POST_SORT_LABELS[sort]}</Link>)}
  </nav>;
}

function FilterLink({ href, current, label, count, categoryTab = false }: { readonly href: string; readonly current: boolean; readonly label: string; readonly count?: number; readonly categoryTab?: boolean }) {
  return <Link href={href} aria-current={current ? "true" : undefined} className={categoryTab ? "notebook-category-tab" : "notebook-filter"}>{label}{count !== undefined ? <span className="num">{count.toLocaleString("ko-KR")}</span> : null}</Link>;
}

function EmptyPosts({ data, query }: { readonly data: AuditionPostPage; readonly query: AuditionPostQuery }) {
  const { includeClosed, category, sort } = query;
  const outOfRange = data.totalElements > 0;
  const showClosedLink = !outOfRange && !includeClosed && data.allCount > 0;
  return <ContentState title={outOfRange ? "이 페이지에는 공고가 없어요" : includeClosed ? "아직 올라온 공고가 없어요" : "지금 모집 중인 공고가 없어요"} description="새 공고가 올라오면 이곳과 카카오톡 오픈채팅에서 안내할게요." action={outOfRange || showClosedLink ? <SecondaryLink href={auditionPostRoutes.list({ includeClosed: includeClosed || showClosedLink, category, sort })}>{outOfRange ? "첫 페이지로" : "마감된 공고 보기"}</SecondaryLink> : undefined} />;
}
