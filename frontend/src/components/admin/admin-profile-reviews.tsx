"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FiCheckCircle, FiDownload, FiFileText, FiRefreshCw } from "react-icons/fi";
import { FieldInput } from "@/components/ui/controls";
import {
  AdminApiError, downloadProfileReviewArchive, downloadProfileReviewPdf, fetchAdminProfileReviews,
  ProfileReviewDownloadValidationError,
} from "@/features/admin/api";
import type { AdminProfileReview, AdminProfileReviewImprovement, AdminProfileReviewSummary } from "@/features/admin/types";
import { withReviewDeadline } from "@/features/events/profile-review-deadline";
import { reportError } from "@/features/monitoring/report-error";
import { AdminEventRegistrations } from "./admin-event-registrations";
import { formatDateTime } from "./admin-format";
import { AdminActionButton, AdminEmptyState } from "./admin-shell";

type Props = {
  readonly eventId: number;
  readonly total: number;
  readonly hasRetainedImprovements?: boolean;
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

type Refresh = () => Promise<AdminProfileReviewSummary | undefined>;

function useDownloads({ eventId, onUnauthorized }: Props, refresh: Refresh) {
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
      const latest = await refresh();
      if (controller.signal.aborted) return;
      if (!latest) return setError("동의를 다시 확인한 뒤 내려받아 주세요.");
      if (!latest.registrations.length) return;
      if (row) {
        const current = latest.registrations.find((entry) => entry.id === row.id);
        if (!current) return setError("기한이 지났거나 삭제된 신청입니다.");
        return await downloadProfileReviewPdf(eventId, current, controller.signal);
      }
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

type ReviewState = {
  summary?: AdminProfileReviewSummary;
  checking: boolean;
  error?: string;
};

function listError(cause: unknown) {
  if (cause instanceof DOMException && cause.name === "TimeoutError") return "점검 신청자 조회 시간이 초과됐어요.";
  if (cause instanceof SyntaxError) {
    reportError(new Error("Admin profile review list JSON parsing failed"), {
      feature: "admin", operation: "parse_profile_review_list",
    });
  }
  return "점검 신청자를 불러오지 못했어요.";
}

function useReviewSummary({ eventId, onUnauthorized }: Props) {
  const [state, setState] = useState<ReviewState>({ checking: true });
  const active = useRef<AbortController | null>(null);
  const load = useCallback(() => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const result = withReviewDeadline(controller.signal, "lookup", signal => fetchAdminProfileReviews(eventId, signal));
    return result.then(summary => {
      if (controller.signal.aborted) return;
      setState({ summary, checking: false });
      return summary;
    }).catch((cause: unknown): undefined => {
      if (controller.signal.aborted) return;
      if (unauthorized(cause)) {
        onUnauthorized();
        return;
      }
      setState({ checking: false, error: listError(cause) });
    });
  }, [eventId, onUnauthorized]);

  const refresh = useCallback(() => {
    setState(previous => ({ summary: previous.summary, checking: true }));
    return load();
  }, [load]);

  useEffect(() => {
    void load();
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      active.current?.abort();
    };
  }, [load, refresh]);
  return { ...state, refresh };
}

export function AdminProfileReviews(props: Props) {
  const { eventId, onUnauthorized, onRefresh, total } = props;
  const { summary: result, error, checking, refresh } = useReviewSummary(props);
  if (!result && !error) return <p role="status">점검 신청자를 확인하고 있어요.</p>;
  const showLegacy = total > 0 && (!result || total > result.registrations.length);
  const improvements = retainedRecords(result?.improvements);
  const showImprovements = props.hasRetainedImprovements || improvements.length > 0;
  return <>
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-fail">
      {error} 동의를 확인할 때까지 국외 이전과 품질 개선용 사용을 보류해 주세요.
      <AdminActionButton onClick={onRefresh}>다시 시도</AdminActionButton>
    </div>}
    {result && <ReviewList {...props} summary={result} refresh={refresh} checking={checking} />}
    {result && showImprovements && <ImprovementConsents eventId={eventId} records={improvements} checking={checking} />}
    {showLegacy && <section aria-label="기존 일반 신청" className="border-t border-border pt-6">
      <h3 className="mb-4 text-lg font-bold">기존 일반 신청</h3>
      <AdminEventRegistrations eventId={eventId} onUnauthorized={onUnauthorized} onChanged={onRefresh} />
    </section>}
  </>;
}

function retainedRecords(records: AdminProfileReviewSummary["improvements"]): readonly AdminProfileReviewImprovement[] {
  if (!Array.isArray(records)) return [];
  return records.filter(row => Number.isSafeInteger(row?.registrationId) && row.registrationId > 0);
}

function ConsentRefresh({ busy, refresh }: { readonly busy: boolean; readonly refresh: Refresh }) {
  return <AdminActionButton className="gap-2" disabled={busy} onClick={() => void refresh()}>
    <FiRefreshCw aria-hidden />동의 새로고침
  </AdminActionButton>;
}

function ImprovementConsents({ eventId, records, checking }: {
  readonly eventId: number;
  readonly records: readonly AdminProfileReviewImprovement[];
  readonly checking: boolean;
}) {
  return <section aria-label="품질 개선 동의 확인" className="flex min-w-0 flex-col gap-3">
    <h3 className="text-lg font-bold">품질 개선 동의 확인 <span className="num text-sm font-normal text-muted-strong">행사 번호 {eventId}</span></h3>
    <p className="text-sm leading-6 text-muted-strong">
      기본 보관 기간이 끝난 자료예요. 사용 직전에 동의를 새로고침하고 행사 번호와 접수 번호를 대조해 주세요.
      목록에 없거나 동의를 확인할 수 없는 자료는 사용하지 마세요. 시각은 한국 시간 기준이에요.
    </p>
    {checking && <p role="status">동의 확인 중…</p>}
    {!checking && !records.length && <AdminEmptyState title="확인할 수 있는 개선 동의 기록이 없습니다." />}
    {!checking && records.length > 0 && <ImprovementRecords records={records} />}
  </section>;
}

function ImprovementRecords({ records }: { readonly records: readonly AdminProfileReviewImprovement[] }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let next = Infinity;
    for (const row of records) {
      const expiry = Date.parse(row.improvementExpiresAt ?? "");
      if (row.usable && expiry > now && expiry < next) next = expiry;
    }
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 86_400_000));
    return () => window.clearTimeout(timer);
  }, [now, records]);
  return <ul className="divide-y divide-border rounded-card border border-border bg-card">
    {records.map(row => <ImprovementRecord key={row.registrationId} row={row} now={now} />)}
  </ul>;
}

function ImprovementRecord({ row, now }: { readonly row: AdminProfileReviewImprovement; readonly now: number }) {
  const agreed = consentTime(row.improvementAgreedAt);
  const expiry = consentTime(row.improvementExpiresAt);
  const version = typeof row.noticeVersion === "string" && row.noticeVersion.trim();
  const usable = row.usable === true && version && agreed && expiry && Date.parse(row.improvementAgreedAt ?? "") <= now
    && now < Date.parse(row.improvementExpiresAt ?? "");
  return <li className="grid min-w-0 gap-2 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
    <strong className="num wrap-anywhere">접수 #{row.registrationId}</strong>
    <div className="wrap-anywhere">
      {usable && <strong className="text-pass">품질 개선용 사용 가능</strong>}
      {!usable && <strong className="text-warn">품질 개선용 사용 불가</strong>}
      <p className="text-xs text-muted-strong">고지 버전 {version || "기록 없음"}</p>
    </div>
    <p>동의 시각 <span className="num block">{agreed ?? "기록 없음"}</span></p>
    <p>파기 기준 <span className="num block">{expiry ?? "기록 없음"}</span></p>
  </li>;
}

function ReviewList(props: Props & { readonly summary: AdminProfileReviewSummary; readonly refresh: Refresh; readonly checking: boolean }) {
  const { registrations, averageSizeBytes } = props.summary;
  const downloads = useDownloads(props, props.refresh);
  const busy = props.checking || downloads.busy !== null;
  const [query, setQuery] = useState("");
  const [requestedPage, setPage] = useState(1);
  const filtered = registrations.filter((row) => matches(row, query));
  const pageCount = Math.ceil(filtered.length / pageSize);
  const page = Math.min(requestedPage, Math.max(1, pageCount));
  const start = (page - 1) * pageSize;
  const refreshButton = <ConsentRefresh busy={busy} refresh={props.refresh} />;
  if (!registrations.length) return <>
    <div className="flex justify-end">{refreshButton}</div>
    {!props.hasRetainedImprovements && !props.summary.improvements?.length && <AdminEmptyState title="현재 조회 가능한 프로필 점검 신청이 없습니다." />}
  </>;
  return <section aria-label="프로필 점검 신청자" className="flex min-w-0 flex-col gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-lg font-bold">프로필 점검 신청자 <span className="num text-brand">{registrations.length}명</span></h3>
        <p className="num mt-1 text-sm text-muted-strong">PDF 평균 {fileSize(averageSizeBytes)} · 전체 {fileSize(registrations.reduce((n, row) => n + row.sizeBytes, 0))}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {refreshButton}
        <AdminActionButton tone="primary" className="gap-2" disabled={busy} onClick={() => void downloads.download()}>
          <FiDownload aria-hidden />{downloads.busy === "archive" && "ZIP 준비 중…"}
          {downloads.busy !== "archive" && "전체 PDF 내려받기 (ZIP)"}
        </AdminActionButton>
      </div>
    </div>
    <p className="text-sm leading-6 text-muted-strong">
      국외 이전과 품질 개선용 분류 직전에 동의를 새로고침해 주세요. 전체 ZIP에는 선택 동의와 관계없이 모든 신청자의 PDF가 포함돼요.
      품질 개선에는 별도로 동의한 신청자의 PDF만 사용해 주세요.
    </p>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <FieldInput type="search" aria-label="점검 신청자 검색" className="sm:max-w-sm" value={query}
        placeholder="접수 번호, 이름, 전화번호, 이메일 검색" onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
      <span className="text-xs text-muted-strong" role="status">검색 결과 {filtered.length}명 · 한국 시간 기준</span>
    </div>
    {downloads.error && <p role="alert" className="text-sm text-fail">{downloads.error}</p>}
    {!filtered.length && <AdminEmptyState title="검색 결과가 없습니다." />}
    {filtered.length > 0 && <ul className="divide-y divide-border rounded-card border border-border bg-card">
      {filtered.slice(start, start + pageSize).map((row) => <ReviewRow key={row.id} row={row} downloads={downloads} checking={props.checking} />)}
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

function ReviewConsents({ row, checking }: { readonly row: AdminProfileReview; readonly checking: boolean }) {
  if (checking) return <details><summary className="min-h-11 py-3 text-muted-strong">동의 확인 중…</summary></details>;
  const transfer = consentTime(row.overseasTransferAgreedAt);
  const terms = row.agreedTransfer;
  const current = transfer && terms?.countries?.trim() && terms.retentionPeriod?.trim() && row.transferCurrent === true;
  const improvement = consentTime(row.improvementAgreedAt);
  const improvementExpiry = consentTime(row.improvementExpiresAt);
  const canImprove = improvement && improvementExpiry;
  return <details className="min-w-0">
    <summary className="min-h-11 cursor-pointer rounded-control py-3 font-semibold leading-5">
      {current && <><FiCheckCircle aria-hidden className="mr-1 inline text-pass" />개인정보·AI 점검·국외 이전 동의</>}
      {!current && <span className="text-warn">
        국외 이전 보류 · {!transfer && "국외 이전 동의 기록 없음"}
        {transfer && "신청 당시와 현재 조건이 다르거나 확인되지 않아요."}
      </span>}
      {canImprove && <span className="mt-1 block text-xs text-pass">PDF 인식·점검 품질 개선 동의</span>}
      {!canImprove && <span className="mt-1 block text-xs text-warn">품질 개선용 사용 불가</span>}
    </summary>
    <dl className="mt-2 grid gap-1 text-xs leading-5 text-muted-strong">
      <div><dt>개인정보 수집·이용 동의</dt><dd>{formatDateTime(row.privacyAgreedAt)}</dd></div>
      <div><dt>AI 프로필 점검 동의</dt><dd>{formatDateTime(row.aiReviewAgreedAt)}</dd></div>
      <div><dt>개인정보 국외 이전 동의</dt><dd>{transfer ?? "기록 없음"}</dd></div>
      <div><dt>신청 당시 이전 국가</dt><dd className="wrap-anywhere whitespace-pre-wrap">{terms?.countries || "기록 없음"}</dd></div>
      <div><dt>신청 당시 보유·이용 기간</dt><dd className="wrap-anywhere whitespace-pre-wrap">{terms?.retentionPeriod || "기록 없음"}</dd></div>
      <div><dt>PDF 인식·점검 품질 개선 동의(선택)</dt><dd>{improvement ?? "기록 없음"}</dd></div>
      <div><dt>기본 자료 파기 기준</dt><dd>{consentTime(row.retentionExpiresAt) ?? "기록 없음"}</dd></div>
      {improvement && <div><dt>품질 개선용 PDF 파기 기준</dt><dd>{improvementExpiry ?? "기록 없음"}</dd></div>}
      <div><dt>고지 버전</dt><dd className="wrap-anywhere">{row.noticeVersion}</dd></div>
    </dl>
  </details>;
}

function ReviewRow({ row, downloads, checking }: {
  readonly checking: boolean;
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
    <ReviewConsents row={row} checking={checking} />
    <AdminActionButton className="gap-2" disabled={checking || downloads.busy !== null} onClick={() => void downloads.download(row)}
      aria-label={`접수 ${row.id} PDF 내려받기`}>
      <FiFileText aria-hidden />{downloads.busy === row.id && "받는 중…"}
      {downloads.busy !== row.id && <>PDF <span className="num text-xs text-muted-strong">{fileSize(row.sizeBytes)}</span></>}
    </AdminActionButton>
  </li>;
}
