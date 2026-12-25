"use client";

import { useEffect, useRef, useState } from "react";
import { FiCheckCircle, FiDownload, FiFileText } from "react-icons/fi";
import { FieldInput } from "@/components/ui/controls";
import {
  AdminApiError, downloadProfileReviewArchive, downloadProfileReviewPdf, fetchAdminProfileReviews,
  ProfileReviewDownloadValidationError,
} from "@/features/admin/api";
import type { AdminProfileReview, AdminProfileReviewSummary } from "@/features/admin/types";
import { reportError } from "@/features/monitoring/report-error";
import { AdminEventRegistrations } from "./admin-event-registrations";
import { formatDateTime } from "./admin-format";
import { AdminActionButton, AdminEmptyState } from "./admin-shell";

type Props = {
  readonly eventId: number;
  readonly total: number;
  readonly onUnauthorized: () => void;
  readonly onRefresh: () => void;
};

const pageSize = 20;

function fileSize(bytes: number | null) {
  if (bytes === null) return "—";
  if (bytes < 1024) return Math.round(bytes) + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 ** 2).toFixed(2) + " MB";
}

function unauthorized(error: unknown) {
  return error instanceof AdminApiError && (error.status === 401 || error.status === 403);
}

function useDownloads({ eventId, onUnauthorized }: Props) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<number | "archive" | null>(null);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  async function download(row?: AdminProfileReview) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(row?.id ?? "archive");
    setError("");
    try {
      if (row) return await downloadProfileReviewPdf(eventId, row, controller.signal);
      await downloadProfileReviewArchive(eventId, controller.signal);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (unauthorized(cause)) return onUnauthorized();
      if (cause instanceof AdminApiError) return setError(cause.message);
      if (cause instanceof ProfileReviewDownloadValidationError) {
        reportError(new Error("Admin profile review download validation failed"), {
          feature: "admin", operation: "validate_profile_review_download",
        });
      }
      setError("다운로드를 완료하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  return { busy, error, download };
}

export function AdminProfileReviews(props: Props) {
  const { eventId, onUnauthorized, onRefresh, total } = props;
  const [result, setResult] = useState<AdminProfileReviewSummary>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setError("점검 신청자 조회 시간이 초과됐어요.");
    }, 15_000);
    fetchAdminProfileReviews(eventId, controller.signal).then((summary) => {
      if (!controller.signal.aborted) setResult(summary);
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      if (unauthorized(cause)) return onUnauthorized();
      if (cause instanceof SyntaxError) {
        reportError(new Error("Admin profile review list JSON parsing failed"), {
          feature: "admin", operation: "parse_profile_review_list",
        });
      }
      setError("점검 신청자를 불러오지 못했어요.");
    }).finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [eventId, onUnauthorized]);

  if (!result && !error) return <p role="status">점검 신청자를 확인하고 있어요.</p>;
  const showLegacy = !result || total > result.registrations.length;
  return <>
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-fail">
      {error}<AdminActionButton onClick={onRefresh}>다시 시도</AdminActionButton>
    </div>}
    {result && <ReviewList {...props} summary={result} />}
    {showLegacy && <section aria-label="기존 일반 신청" className="border-t border-border pt-6">
      <h3 className="mb-4 text-lg font-bold">기존 일반 신청</h3>
      <AdminEventRegistrations eventId={eventId} onUnauthorized={onUnauthorized} onChanged={onRefresh} />
    </section>}
  </>;
}

function ReviewList(props: Props & { readonly summary: AdminProfileReviewSummary }) {
  const { registrations, averageSizeBytes } = props.summary;
  const downloads = useDownloads(props);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const filtered = registrations.filter((row) => matches(row, query));
  const pageCount = Math.ceil(filtered.length / pageSize);
  const start = (page - 1) * pageSize;
  if (!registrations.length) return <AdminEmptyState title="아직 접수된 프로필 점검 신청이 없습니다." />;
  return <section aria-label="프로필 점검 신청자" className="flex min-w-0 flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-lg font-bold">프로필 점검 신청자 <span className="num text-brand">{registrations.length}명</span></h3>
        <p className="num mt-1 text-sm text-muted-strong">PDF 평균 {fileSize(averageSizeBytes)} · 전체 {fileSize(registrations.reduce((n, row) => n + row.sizeBytes, 0))}</p>
      </div>
      <AdminActionButton tone="primary" className="gap-2" disabled={downloads.busy !== null} onClick={() => void downloads.download()}>
        <FiDownload aria-hidden />{downloads.busy === "archive" && "ZIP 준비 중…"}
        {downloads.busy !== "archive" && "전체 PDF 내려받기 (ZIP)"}
      </AdminActionButton>
    </div>
    <p className="text-sm leading-6 text-muted-strong">전체 ZIP에는 선택 동의와 관계없이 모든 신청자의 PDF가 포함돼요. 품질 개선에는 별도로 동의한 신청자의 PDF만 사용해 주세요.</p>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <FieldInput type="search" aria-label="점검 신청자 검색" className="sm:max-w-sm" value={query}
        placeholder="접수 번호, 이름, 전화번호, 이메일 검색" onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
      <span className="text-xs text-muted-strong" role="status">검색 결과 {filtered.length}명 · 한국 시간 기준</span>
    </div>
    {downloads.error && <p role="alert" className="text-sm text-fail">{downloads.error}</p>}
    {!filtered.length && <AdminEmptyState title="검색 결과가 없습니다." />}
    {filtered.length > 0 && <ul className="divide-y divide-border rounded-card border border-border bg-card">
      {filtered.slice(start, start + pageSize).map((row) => <ReviewRow key={row.id} row={row} downloads={downloads} />)}
    </ul>}
    {pageCount > 1 && <nav aria-label="점검 신청자 페이지" className="flex items-center justify-center gap-4">
      <AdminActionButton disabled={page === 1} onClick={() => setPage(page - 1)}>이전</AdminActionButton>
      <span className="num text-sm" aria-live="polite">{page} / {pageCount} 페이지</span>
      <AdminActionButton disabled={page === pageCount} onClick={() => setPage(page + 1)}>다음</AdminActionButton>
    </nav>}
  </section>;
}

function matches(row: AdminProfileReview, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  if (/^[0-9 -]+$/.test(term) && /\d/.test(term)) {
    if (row.phone.replace(/\D/g, "").includes(term.replace(/\D/g, ""))) return true;
  }
  return [row.name, row.phone, row.email, "#" + row.id]
    .some((value) => value.toLowerCase().includes(term));
}

function consentTime(value: string | null) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return null;
  return formatDateTime(value);
}

function ReviewConsents({ row }: { readonly row: AdminProfileReview }) {
  const transfer = consentTime(row.overseasTransferAgreedAt);
  const improvement = consentTime(row.improvementAgreedAt);
  return <details className="min-w-0">
    <summary className="min-h-11 cursor-pointer rounded-control py-3 font-semibold leading-5">
      {transfer && <><FiCheckCircle aria-hidden className="mr-1 inline text-pass" />개인정보·AI 점검·국외 이전 동의</>}
      {!transfer && <span className="text-warn">국외 이전 동의 기록 없음</span>}
      {improvement && <span className="mt-1 block text-xs text-pass">PDF 인식·점검 품질 개선 동의</span>}
      {!improvement && <span className="mt-1 block text-xs text-warn">품질 개선용 사용 불가</span>}
    </summary>
    <dl className="mt-2 grid gap-1 text-xs leading-5 text-muted-strong">
      <div><dt>개인정보 수집·이용 동의</dt><dd>{formatDateTime(row.privacyAgreedAt)}</dd></div>
      <div><dt>AI 프로필 점검 동의</dt><dd>{formatDateTime(row.aiReviewAgreedAt)}</dd></div>
      <div><dt>개인정보 국외 이전 동의</dt><dd>{transfer ?? "기록 없음"}</dd></div>
      <div><dt>PDF 인식·점검 품질 개선 동의(선택)</dt><dd>{improvement ?? "기록 없음"}</dd></div>
      <div><dt>기본 자료 파기 기준</dt><dd>{consentTime(row.retentionExpiresAt) ?? "기록 없음"}</dd></div>
      {improvement && <div><dt>품질 개선용 PDF 파기 기준</dt><dd>{consentTime(row.improvementExpiresAt) ?? "기록 없음"}</dd></div>}
      <div><dt>고지 버전</dt><dd className="wrap-anywhere">{row.noticeVersion}</dd></div>
    </dl>
  </details>;
}

function ReviewRow({ row, downloads }: {
  readonly row: AdminProfileReview;
  readonly downloads: ReturnType<typeof useDownloads>;
}) {
  return <li className="grid min-w-0 gap-4 p-4 text-sm lg:grid-cols-[1fr_1.45fr_1.25fr_auto] lg:items-start lg:p-5">
    <div className="min-w-0">
      <p className="wrap-anywhere font-bold"><span className="num mr-2 font-medium text-muted">#{row.id}</span>{row.name}</p>
      <time className="num mt-1 block text-xs text-muted-strong" dateTime={row.createdAt}>{formatDateTime(row.createdAt)} 접수</time>
    </div>
    <div className="min-w-0 wrap-anywhere">
      <p className="num">{row.phone}</p><p className="mt-1 text-muted-strong">{row.email}</p>
    </div>
    <ReviewConsents row={row} />
    <AdminActionButton className="gap-2" disabled={downloads.busy !== null} onClick={() => void downloads.download(row)}
      aria-label={`접수 ${row.id} PDF 내려받기`}>
      <FiFileText aria-hidden />{downloads.busy === row.id && "받는 중…"}
      {downloads.busy !== row.id && <>PDF <span className="num text-xs text-muted-strong">{fileSize(row.sizeBytes)}</span></>}
    </AdminActionButton>
  </li>;
}
