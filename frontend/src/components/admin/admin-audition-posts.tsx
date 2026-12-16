"use client";

import Link from "next/link";
import {
  PiArrowClockwise, PiArrowCounterClockwise, PiArrowLineDown, PiBuildings, PiCaretDown,
  PiMagnifyingGlass, PiPlus, PiSignOut, PiStackSimple,
} from "react-icons/pi";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { FieldInput, FieldSelect } from "@/components/ui/controls";
import {
  AdminApiError,
  AUDITION_POST_EDITED,
  changeAuditionPostStatus,
  fetchAuditionPosts,
  fetchCompanies,
  importOtrAuditionPost,
} from "@/features/admin/api";
import { adminAuditionPostRoutes, extractOtrId } from "@/features/admin/audition-posts";
import type {
  AdminAuditionPost,
  AdminAuditionPostCreation,
  AdminAuditionPostImport,
  AdminAuditionPostStatus,
  AdminCompany,
} from "@/features/admin/types";
import { AUDITION_POST_STATUS_LABELS } from "@/features/audition-posts/editing";
import { AUDITION_POST_CATEGORIES, auditionPostRoutes } from "@/features/audition-posts/types";
import { logout } from "@/features/auth/session-api";
import { AdminAuditionPostTabs } from "./admin-audition-post-tabs";
import { AdminPostDetails } from "./admin-post-details";
import { AdminPostCopyButtons } from "./admin-post-copy-buttons";
import { AdminPostActions } from "./admin-post-actions";
import { AdminPostCompanyEditor } from "./admin-post-company-editor";
import { AdminSessionEnded } from "./admin-session-ended";
import { AdminActionButton, AdminActionLink, AdminEmptyState, AdminShell } from "./admin-shell";
import { formatCount } from "./admin-stat";

const PAGE_SIZE = 20;

type Phase = "loading" | "ready" | "unauthorized" | "failed";
type StatusFilter = AdminAuditionPostStatus | "NOT_HIDDEN";
type StatusAction = { label: string; status: "PUBLISHED" | "HIDDEN"; tone?: "quiet" };

const STATUS_FILTERS = [
  { value: "NOT_HIDDEN", label: "숨김 제외" },
  ...(["PENDING", "PUBLISHED", "HIDDEN"] as const).map((value) => ({ value, label: AUDITION_POST_STATUS_LABELS[value] })),
] as const;

const STATUS_MARKS: Record<AdminAuditionPostStatus, string> = {
  PENDING: "bg-warn",
  PUBLISHED: "bg-pass",
  HIDDEN: "bg-muted-soft",
};

const SOURCE_BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-2 text-dense font-semibold text-muted-strong transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-brand-strong aria-pressed:shadow-[var(--shadow-1)] sm:px-3 sm:text-sm";

const STATUS_ACTIONS: Record<AdminAuditionPostStatus, readonly StatusAction[]> = {
  PENDING: [{ label: "공개하기", status: "PUBLISHED" }, { label: "게시 제외", status: "HIDDEN", tone: "quiet" }],
  PUBLISHED: [{ label: "숨기기", status: "HIDDEN" }],
  HIDDEN: [{ label: "다시 공개", status: "PUBLISHED" }],
};

function matchesStatus(status: AdminAuditionPostStatus, filter: StatusFilter) {
  if (filter === "NOT_HIDDEN") return status !== "HIDDEN";
  return status === filter;
}

function focusAfterRemoval(button: HTMLButtonElement) {
  if (!button.isConnected) return;
  if (document.activeElement !== button && document.activeElement !== document.body) return;
  const nextCard = button.closest("article")?.nextElementSibling;
  const nextTitle = nextCard?.querySelector<HTMLElement>("h3 a");
  (nextTitle ?? document.getElementById("post-list-heading"))?.focus();
}

/**
 * 운영 서버는 새 OTR 공고를 알림과 함께 검토 전으로 가져온다. 자동으로 가져오지 못했거나 개발 환경에서는 여기서 번호로
 * 직접 가져온다. 내용을 확인한 뒤 공개하고, 제작사가 내려 달라고 하면 숨긴다. 공개하지 않은 공고 링크는 원문으로 연결된다.
 * 같은 번호를 다시 가져오면 공개 상태는 그대로 두고 원문 내용으로 교체된다. 운영자가 고친 공고는 한 번 더 확인받는다.
 */
export function AdminAuditionPosts({ ownerId }: {
  /** 이 기획사에 연결된 공고만 본다. 업체별 보기의 "공고 보기"에서 들어온다. */
  readonly ownerId?: number;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [posts, setPosts] = useState<readonly AdminAuditionPost[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [result, setResult] = useState<AdminAuditionPostImport | null>(null);
  const [changing, setChanging] = useState<ReadonlySet<number>>(new Set());
  const listRevision = useRef(0);
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [createdVia, setCreatedVia] = useState<AdminAuditionPostCreation>();
  const [category, setCategory] = useState("ALL");
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("NOT_HIDDEN");
  /** 고친 공고를 원문으로 덮어쓸지 확인받는 중인 OTR 번호. */
  const [overwriteTarget, setOverwriteTarget] = useState<string | null>(null);
  /** 공연사 이름 표시와 공고별 연결 바꾸기 후보. 불러오지 못하면 연결 바꾸기를 숨긴다. */
  const [companies, setCompanies] = useState<readonly AdminCompany[] | null>(null);
  /** 공연사 정보를 쓰고 있는 공고. */
  const [editingCompany, setEditingCompany] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetchCompanies()
      .then((next) => { if (active) setCompanies(next); })
      .catch((cause: unknown) => {
        console.error("[공연사 목록 불러오기 실패]", cause);
        if (active) setCompanies(null);
      });
    return () => { active = false; };
  }, [reloadToken]);

  useEffect(() => {
    let active = true;
    const revision = listRevision.current;
    fetchAuditionPosts(ownerId, createdVia)
      .then((next) => {
        if (!active) return;
        if (revision !== listRevision.current) {
          setReloadToken((value) => value + 1);
          return;
        }
        setPosts(next);
        setError(null);
        setPhase("ready");
      })
      .catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof AdminApiError && (cause.status === 401 || cause.status === 403)) {
          setPhase("unauthorized");
          return;
        }
        setError(cause instanceof Error ? cause.message : "공고 목록을 불러오지 못했습니다.");
        setPhase("failed");
      });
    return () => { active = false; };
  }, [ownerId, createdVia, reloadToken]);

  const refresh = useCallback(() => setReloadToken((value) => value + 1), []);
  const endSession = useCallback(() => setPhase("unauthorized"), []);

  const handleFailure = (cause: unknown, fallback: string) => {
    if (cause instanceof AdminApiError && (cause.status === 401 || cause.status === 403)) {
      setPhase("unauthorized");
      return;
    }
    setError(cause instanceof Error ? cause.message : fallback);
  };

  const runImport = async (otrId: string, overwriteEdited = false) => {
    if (posts.some((post) => post.externalId === otrId && changing.has(post.id))) {
      setInputError("공고 상태 변경이 끝난 뒤 다시 가져와 주세요.");
      return;
    }
    setImporting(otrId);
    setError(null);
    setResult(null);
    setOverwriteTarget(null);
    try {
      const imported = await importOtrAuditionPost(otrId, overwriteEdited);
      listRevision.current += 1;
      setResult(imported);
      setPosts((current) => [
        ...(ownerId === undefined || imported.post.ownerId === ownerId ? [imported.post] : []),
        ...current.filter((post) => post.id !== imported.post.id),
      ]);
      setInput("");
    } catch (cause) {
      if (cause instanceof AdminApiError && cause.code === AUDITION_POST_EDITED) {
        setOverwriteTarget(otrId);
        return;
      }
      handleFailure(cause, "OTR 공고를 가져오지 못했습니다.");
    } finally {
      setImporting(null);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const otrId = extractOtrId(input);
    if (!otrId) {
      setInputError("OTR 공고 번호(숫자)나 공고 주소를 넣어 주세요.");
      return;
    }
    setInputError(null);
    void runImport(otrId);
  };

  const updateStatus = async (postId: number, status: StatusAction["status"], button: HTMLButtonElement) => {
    if (changing.has(postId)) return;
    const wasFocused = document.activeElement === button;
    setChanging((ids) => new Set(ids).add(postId));
    setError(null);
    try {
      const updated = await changeAuditionPostStatus(postId, status);
      listRevision.current += 1;
      if (wasFocused && !matchesStatus(updated.status, statusFilter)) focusAfterRemoval(button);
      setPosts((current) => current.map((item) => item.id === updated.id ? updated : item));
      setResult((lastImport) => {
        if (lastImport?.post.id === updated.id) return null;
        return lastImport;
      });
    } catch (cause) {
      handleFailure(cause, "공개 상태를 바꾸지 못했습니다.");
    } finally {
      setChanging((ids) => {
        const pending = new Set(ids);
        pending.delete(postId);
        return pending;
      });
    }
  };

  async function signOut() {
    await logout().catch(() => null);
    setPosts([]);
    setPhase("unauthorized");
  }

  if (phase === "unauthorized") {
    return <AdminSessionEnded />;
  }

  const matchingPosts = posts.filter((post) => createdVia === undefined || post.createdVia === createdVia);
  const search = query.trim().toLocaleLowerCase("ko-KR");
  const statusPosts = matchingPosts.filter((post) => matchesStatus(post.status, statusFilter));
  const visiblePosts = statusPosts.filter((post) =>
    (category === "ALL" || post.category === category)
    && (!search || [post.title, post.authorName, post.externalId, post.ownerName].some((value) => value?.toLocaleLowerCase("ko-KR").includes(search))),
  );

  const pageCount = Math.max(1, Math.ceil(visiblePosts.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagePosts = visiblePosts.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const onlyHiddenPosts = matchingPosts.length > 0 && matchingPosts.every((post) => post.status === "HIDDEN");
  const filtersActive = Boolean(createdVia || search || category !== "ALL" || statusFilter !== "NOT_HIDDEN");

  function selectCreation(next?: AdminAuditionPostCreation) {
    if (createdVia === next) return;
    setCreatedVia(next);
    setPage(0);
    setError(null);
    setPhase("loading");
  }

  function resetFilters(status: StatusFilter) {
    setQuery("");
    setCategory("ALL");
    setStatusFilter(status);
    setPage(0);
  }

  function clearFilters() {
    resetFilters("NOT_HIDDEN");
    selectCreation();
  }

  const goToPage = (next: number) => {
    setPage(next);
    document.getElementById("post-list-heading")?.focus();
    document.getElementById("post-list-heading")?.scrollIntoView({ block: "start" });
  };

  return (
    <AdminShell
      current="posts"
      title="공고 관리"
      actions={(
        <>
          <AdminActionButton tone="quiet" onClick={refresh} className="gap-2 max-sm:w-11 px-2!" title="새로고침">
            <PiArrowClockwise aria-hidden size={19} /><span className="max-sm:sr-only">새로고침</span>
          </AdminActionButton>
          <span aria-hidden className="h-4 border-l border-border" />
          <AdminActionButton tone="quiet" onClick={() => void signOut()} className="gap-2 max-sm:w-11 px-2!" title="로그아웃">
            <PiSignOut aria-hidden size={19} /><span className="max-sm:sr-only">로그아웃</span>
          </AdminActionButton>
        </>
      )}
    >
      <div className="-mt-5 flex flex-col gap-4 lg:-mt-4 lg:gap-5">
        <AdminAuditionPostTabs current="posts" />
        {ownerId !== undefined ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border border-brand-line bg-brand-soft px-4 py-3 text-sm">
            <span>
              <strong className="font-semibold">{posts.find((post) => post.ownerName)?.ownerName ?? `기획사 회원 ${ownerId}`}</strong>에 연결된 공고만 보고 있어요.
            </span>
            <Link href={adminAuditionPostRoutes.list} className="font-semibold text-brand underline underline-offset-2">전체 공고 보기</Link>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="post-list-heading" tabIndex={-1} className="flex scroll-mt-32 items-baseline gap-2 text-base font-bold tracking-tight sm:text-xl">
              공고 목록
              <span aria-live="polite" className="num text-sm font-semibold text-brand-strong sm:text-base">
                {phase === "ready" && `${formatCount(visiblePosts.length)}건`}
              </span>
            </h2>
            <p className="mt-0.5 text-xs text-muted"><span className="max-sm:sr-only">등록 경로별 </span>최근 200건 기준</p>
          </div>
          <div className="flex gap-2">
            <AdminActionButton aria-expanded={importOpen} aria-controls="otr-import" onClick={() => setImportOpen((open) => !open)}
              className="gap-1.5 aria-expanded:border-brand-line aria-expanded:bg-brand-soft aria-expanded:text-brand-strong max-sm:px-2.5! max-sm:text-dense!">
              <PiArrowLineDown aria-hidden size={18} className="max-[374px]:hidden" />
              <span>OTR<span className="max-sm:sr-only">에서</span> 가져오기</span>
            </AdminActionButton>
            <AdminActionLink tone="primary" href={adminAuditionPostRoutes.create} className="gap-1.5 max-sm:px-2.5! max-sm:text-dense!">
              <PiPlus aria-hidden size={18} className="max-[374px]:hidden" />공고 작성
            </AdminActionLink>
          </div>
        </div>
      </div>
      {importOpen ? <form id="otr-import" onSubmit={submit} noValidate className="rounded-card border border-border bg-card p-4 sm:p-5">
        <label htmlFor="otr-id" className="text-sm font-bold">OTR 공고 번호 또는 주소</label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <FieldInput
            id="otr-id"
            value={input}
            onChange={(event) => { setInput(event.target.value); setInputError(null); }}
            placeholder="22397 또는 https://otr.co.kr/audition/?vid=22397"
            inputMode="url"
            autoComplete="off"
            aria-invalid={inputError ? true : undefined}
            aria-describedby={inputError ? "otr-id-error" : "otr-id-hint"}
            className="min-w-0 flex-1"
          />
          <AdminActionButton
            type="submit"
            tone="primary"
            disabled={importing !== null}
            className="shrink-0"
          >
            {importing ? "가져오는 중…" : "가져오기"}
          </AdminActionButton>
        </div>
        {inputError ? (
          <p id="otr-id-error" role="alert" className="mt-2 text-sm text-fail">{inputError}</p>
        ) : (
          <p id="otr-id-hint" className="mt-2 text-sm text-muted">검토 전으로 가져와요. 사진·첨부가 많으면 수십 초 걸릴 수 있어요.</p>
        )}
      </form> : null}

      {overwriteTarget ? (
        <OverwriteConfirm
          otrId={overwriteTarget}
          title={posts.find((post) => post.externalId === overwriteTarget)?.title}
          onConfirm={() => void runImport(overwriteTarget, true)}
          onCancel={() => setOverwriteTarget(null)}
        />
      ) : null}

      {result ? <ImportResult result={result} /> : null}

      {error ? (
        <p role="alert" className="rounded-control border border-fail/30 bg-fail-bg px-4 py-3 text-sm text-fail">
          {error} {phase === "failed" ? <button type="button" onClick={refresh} className="font-semibold underline">다시 시도</button> : null}
        </p>
      ) : null}
      <section aria-label="공고 검색 및 필터" className="-mb-2 rounded-card border border-border bg-card p-3 sm:p-5">
        <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:gap-5">
          <div role="group" aria-label="공고 등록 경로" className="grid grid-cols-[auto_auto] rounded-control bg-border-soft p-1 md:shrink-0">
            <button type="button" aria-pressed={createdVia === undefined} onClick={() => selectCreation()} className={SOURCE_BUTTON}>
              <PiStackSimple aria-hidden size={18} className="max-[360px]:hidden" />
              <span>전체 등록 경로</span>
              {phase === "ready" && createdVia === undefined && <span className="num text-xs">{matchingPosts.length}</span>}
            </button>
            <button type="button" aria-pressed={createdVia === "PRODUCER_WRITE"} onClick={() => selectCreation("PRODUCER_WRITE")} className={SOURCE_BUTTON}>
              <PiBuildings aria-hidden size={18} className="max-[360px]:hidden" />
              <span>공연사 직접 등록</span>
              {phase === "ready" && createdVia === "PRODUCER_WRITE" && <span className="num text-xs">{matchingPosts.length}</span>}
            </button>
          </div>
          <div className="flex min-w-0 flex-1 gap-2">
            <div className="@container relative min-w-0 flex-1">
              <label htmlFor="post-search" className="sr-only">공고 검색</label>
              <PiMagnifyingGlass aria-hidden size={20} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
              <FieldInput id="post-search" name="post-search" type="search" autoComplete="off"
                value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }}
                placeholder="공고 검색" aria-describedby="post-search-help" className="peer pl-10! placeholder:text-muted! @min-[17rem]:placeholder:text-transparent!" />
              <span id="post-search-help" className="pointer-events-none absolute inset-y-0 left-10 hidden items-center text-sm text-muted @min-[17rem]:peer-placeholder-shown:flex">
                제목, 작성자, 기획사, OTR 번호 검색
              </span>
            </div>
            <label className="relative shrink-0">
              <FieldSelect aria-label="공고 분류" value={category}
                onChange={(event) => { setCategory(event.target.value); setPage(0); }}
                className="appearance-none pr-8! text-dense! font-semibold! sm:pr-10! sm:text-sm!">
                <option value="ALL">전체 분류 {phase === "ready" && `(${statusPosts.length})`}</option>
                {AUDITION_POST_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {value} {phase === "ready" && `(${statusPosts.filter((post) => post.category === value).length})`}
                  </option>
                ))}
              </FieldSelect>
              <PiCaretDown aria-hidden size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-strong" />
            </label>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-x-1 border-t border-border-soft pt-2 sm:mt-4 sm:pt-3">
          <div role="group" aria-label="공고 공개 상태" className="grid flex-1 grid-cols-4 sm:flex sm:gap-1">
            {STATUS_FILTERS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={statusFilter === value}
                onClick={() => { setStatusFilter(value); setPage(0); }}
                className="flex min-h-11 flex-col items-center justify-center rounded-[10px] py-1.5 text-dense font-semibold text-muted-strong transition-colors hover:bg-surface aria-pressed:bg-brand-soft aria-pressed:text-brand-strong sm:flex-row sm:gap-2 sm:px-3 sm:text-sm">
                <span className="flex items-center gap-1.5">
                  {value !== "NOT_HIDDEN" && <span aria-hidden className={`hidden size-1.5 rounded-full sm:block ${STATUS_MARKS[value]}`} />}
                  {label}
                </span>
                <span className="num text-xs sm:text-dense">
                  {phase === "ready" && matchingPosts.filter((post) => matchesStatus(post.status, value)).length}
                </span>
              </button>
            ))}
          </div>
          <button type="button" onClick={clearFilters} disabled={!filtersActive} title="검색·필터 초기화"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-control px-2 text-dense font-medium text-muted-strong enabled:hover:bg-surface enabled:hover:text-brand-strong disabled:text-muted-soft">
            <PiArrowCounterClockwise aria-hidden size={17} /><span className="max-sm:sr-only">초기화</span>
          </button>
        </div>
      </section>

      {phase === "loading" && (
        <div role="status" className="rounded-card border border-border bg-card p-5">
          <span className="sr-only">공고 목록을 불러오는 중이에요.</span>
          <div aria-hidden className="space-y-3 motion-safe:animate-pulse">
            <div className="h-4 w-24 rounded bg-border-soft" />
            <div className="h-5 w-2/3 rounded bg-border-soft" />
            <div className="h-4 w-1/3 rounded bg-border-soft" />
          </div>
        </div>
      )}

      {phase === "ready" ? (
        <section aria-label="공고 목록" className="flex flex-col gap-4">
          {matchingPosts.length === 0 && createdVia === undefined ? (
            <AdminEmptyState title="첫 공고를 등록해 보세요" description="업체에서 전달받은 내용을 직접 작성하거나, OTR 공고 번호·주소로 가져올 수 있어요." />
          ) : null}
          {matchingPosts.length === 0 && createdVia === "PRODUCER_WRITE" && (
            <AdminEmptyState title="공연사가 직접 등록한 공고가 없어요" />
          )}
          {matchingPosts.length > 0 && visiblePosts.length === 0 ? <AdminEmptyState title="조건에 맞는 공고가 없어요" description="검색어나 필터를 바꿔 주세요.">
            {onlyHiddenPosts && <AdminActionButton onClick={() => resetFilters("HIDDEN")}>숨김 공고 보기</AdminActionButton>}
            {!onlyHiddenPosts && <AdminActionButton onClick={clearFilters}>검색·필터 초기화</AdminActionButton>}
          </AdminEmptyState> : null}
          {pagePosts.length > 0 && <div className="divide-y divide-border rounded-card border border-border bg-card">
            {pagePosts.map((post) => (
              <article key={post.id} className="relative grid items-center gap-x-2 gap-y-2 px-4 py-4 transition-colors first:rounded-t-card last:rounded-b-card hover:bg-surface/60 max-md:pb-2 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_auto] xl:gap-x-4 xl:py-5">
                <AdminPostDetails post={post} companies={companies} />
                <div aria-busy={changing.has(post.id)} className="flex flex-wrap items-center gap-x-1 max-md:justify-between max-md:border-t max-md:border-border-soft max-md:pt-1 md:max-xl:flex-col md:max-xl:items-end">
                  <AdminPostCopyButtons post={post} compact />
                  <div className="ml-auto flex items-center gap-1 xl:ml-3">
                    {STATUS_ACTIONS[post.status].map((action) => (
                      <AdminActionButton key={action.status} tone={action.tone}
                        className="px-2! text-dense! data-[publish=true]:border-brand-line data-[publish=true]:bg-brand-soft data-[publish=true]:text-brand-strong data-[publish=true]:hover:bg-brand-soft-strong sm:px-3!"
                        data-publish={action.status === "PUBLISHED"}
                        disabled={changing.has(post.id) || (importing !== null && importing === post.externalId)}
                        onClick={(event) => void updateStatus(post.id, action.status, event.currentTarget)}>
                        {action.label}
                      </AdminActionButton>
                    ))}
                  </div>
                </div>
                <div className="max-md:absolute max-md:top-1 max-md:right-2 max-md:[&_button[aria-haspopup]]:border-transparent">
                  <AdminPostActions post={post} importing={importing} changing={changing.has(post.id)} onCompany={() => setEditingCompany((current) => current === post.id ? null : post.id)} onImport={(otrId) => void runImport(otrId)} />
                </div>
                {editingCompany === post.id ? (
                  <div className="col-span-full">
                    <AdminPostCompanyEditor
                      postId={post.id}
                      companies={companies}
                      onCancel={() => setEditingCompany(null)}
                      onUnauthorized={endSession}
                      onSaved={() => { setEditingCompany(null); refresh(); }}
                      onLinkChanged={() => { setEditingCompany(null); refresh(); }}
                    />
                  </div>
                ) : null}
              </article>
            ))}
          </div>}

          {pageCount > 1 ? (
            <nav aria-label="공고 목록 페이지" className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="num text-sm text-muted">{currentPage * PAGE_SIZE + 1}–{Math.min((currentPage + 1) * PAGE_SIZE, visiblePosts.length)} / {visiblePosts.length}건</p>
              <div className="flex items-center gap-3">
                <AdminActionButton disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)}>이전</AdminActionButton>
                <span className="num text-sm" aria-live="polite">{currentPage + 1} / {pageCount}</span>
                <AdminActionButton disabled={currentPage === pageCount - 1} onClick={() => goToPage(currentPage + 1)}>다음</AdminActionButton>
              </div>
            </nav>
          ) : null}
        </section>
      ) : null}
    </AdminShell>
  );
}

/** 고친 공고를 원문으로 덮어쓰기 전에 한 번 더 묻는다. 확인하면 같은 번호를 덮어쓰기로 다시 요청한다. */
function OverwriteConfirm({ otrId, title, onConfirm, onCancel }: {
  readonly otrId: string;
  readonly title?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <section role="alert" className="rounded-card border border-warn/30 bg-warn-bg px-4 py-4 text-sm sm:px-5">
      <p className="font-bold text-warn">고친 공고예요. 원문으로 다시 가져올까요?</p>
      <p className="mt-1 font-semibold text-foreground">
        <span className="num">OTR {otrId}</span>{title ? ` · ${title}` : ""}
      </p>
      <p className="mt-1 text-foreground">원문으로 다시 가져오면 운영자가 고친 제목·마감·본문 등이 모두 원문 내용으로 돌아가요.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <AdminActionButton
          tone="destructive"
          onClick={onConfirm}
        >
          원문으로 덮어쓰기
        </AdminActionButton>
        <AdminActionButton onClick={onCancel}>그대로 두기</AdminActionButton>
      </div>
    </section>
  );
}

function ImportResult({ result }: { readonly result: AdminAuditionPostImport }) {
  return (
    <section role="status" className="rounded-card border border-pass/30 bg-pass-bg px-4 py-4 text-sm sm:px-5">
      <p className="font-bold text-pass">
        {result.created ? "검토 전으로 가져왔어요. 내용을 확인한 뒤 '공개하기'를 눌러 주세요." : "원문 내용으로 다시 가져왔어요."}
      </p>
      <p className="mt-1 text-foreground">
        {result.post.title} · 사진 <span className="num">{result.post.imageCount}</span> · 첨부 <span className="num">{result.post.attachmentCount}</span>
      </p>
      {result.skippedAttachments.length ? (
        <div className="mt-2 text-warn">
          <p className="font-semibold">옮기지 못한 첨부파일이 있어요. 필요하면 원문에서 받도록 안내해 주세요.</p>
          <ul className="mt-1 list-disc pl-5">
            {result.skippedAttachments.map((file) => <li key={file.filename}>{file.filename} ({file.reason})</li>)}
          </ul>
        </div>
      ) : null}
      {result.post.status === "PUBLISHED" ? (
        <Link href={auditionPostRoutes.detail(result.post.id)} target="_blank" className="mt-2 inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-2">
          공개 화면 보기
        </Link>
      ) : null}
    </section>
  );
}
