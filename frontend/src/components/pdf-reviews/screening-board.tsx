"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reportReviewError } from "@/features/pdf-reviews/report-review-error";
import { trackReviewAction } from "@/features/analytics/review-actions";
import type { SubmissionId, ReviewStatus } from "@/features/auditions/types";
import { assignPdfReviewRoles, isUnauthorized, updatePdfReviewEntry } from "@/features/pdf-reviews/api";
import { PrimaryButton } from "@/components/ui/controls";
import { appendReadyEntries } from "@/features/pdf-reviews/preview-readiness";
import { screeningApplicant } from "@/features/pdf-reviews/screening-adapter";
import { matchesDecision, sameKey, type DecisionFilter, type ReviewDetail, type ReviewEntry } from "@/features/pdf-reviews/types";
import { ReviewOriginalDocument } from "./review-original-document";
import { BoardProvider } from "./screening-ui/board-context";
import { ApplicantFocusReview } from "./screening-ui/applicant-focus-review";
import { EmptyListUndo } from "./screening-ui/empty-list-undo";
import { ApplicantCards } from "./screening-ui/applicant-cards";
import { ReviewRoleSelect } from "./review-role-select";
import type { LastDecision } from "./screening-ui/fullscreen-dock";

type Props = { review: ReviewDetail; entries: readonly ReviewEntry[]; decision: DecisionFilter;
  focusedId: string | null; onFocusChange: (id: string) => void;
  refreshKey: number; onSaved: (entry: ReviewEntry) => void; onUnauthorized: () => void;
  onDirtyChange: (dirty: boolean) => void; registerNavigationSave?: (flush: () => Promise<boolean>) => () => void; onApplicantOpened?: () => void; navigate: (action: () => void) => void;
  lastDecision: LastDecision | null; onLastDecisionChange: (last: LastDecision | null) => void; pagerSlot?: HTMLElement | null };

export function ScreeningBoard({ review, entries, decision, focusedId, onFocusChange, refreshKey, onSaved, onUnauthorized, onDirtyChange, onApplicantOpened, navigate, registerNavigationSave, lastDecision, onLastDecisionChange, pagerSlot }: Props) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [selected, setSelected] = useState<Set<SubmissionId>>(new Set());
  const [savedMessage, setSavedMessage] = useState("");
  const latest = useRef({ review, entries, onUnauthorized });
  useEffect(() => { latest.current = { review, entries, onUnauthorized }; });
  const rows = useMemo(() => entries.map(entry => screeningApplicant(review, entry)), [review, entries]);
  const [previousReady, setPreviousReady] = useState<readonly string[]>([]);
  const readyOrder = appendReadyEntries(previousReady, entries);
  if (readyOrder !== previousReady) setPreviousReady(readyOrder);
  const byId = new Map(rows.map(row => [String(row.id), row]));
  const readyRows = readyOrder.map(id => byId.get(id)!);
  const focused = rows.find(row => row.id === focusedId);
  let navigationRows = readyRows;
  if (focused && !readyOrder.includes(focused.id)) navigationRows = [focused, ...readyRows];
  const entryFor = (id: string) => latest.current.review.entries.find(entry => sameKey(entry.id, id));
  const save = async (id: SubmissionId, status: ReviewStatus, note?: string, saveKind: "decision" | "memo" = "decision") => {
    if (savingRef.current) return null;
    const entry = entryFor(id); if (!entry) return null;
    savingRef.current = true; setSaving(true); setError(""); setSavedMessage("");
    try {
      const updated = await updatePdfReviewEntry(review.id, entry.id, { decision: status === "ETC" ? "HOLD" : status, memo: note ?? entry.memo ?? "" }, saveKind);
      onSaved(updated); onDirtyChange(false); setSavedMessage("저장했습니다.");
      const next = latest.current.entries.map(item => sameKey(item.id, updated.id) ? updated : item)
        .filter(item => matchesDecision(item, decision));
      const nextById = new Map(next.map(item => [String(item.id), item]));
      return { applicants: appendReadyEntries(readyOrder, next).map(id => screeningApplicant(review, nextById.get(id)!)) };
    } catch (cause) {
      reportReviewError(cause, "review_save");
      if (isUnauthorized(cause)) onUnauthorized();
      setError(cause instanceof Error ? cause.message : "저장하지 못했습니다. 다시 시도해 주세요."); return null;
    } finally { savingRef.current = false; setSaving(false); }
  };
  const noteDirty = useCallback((dirty: boolean) => onDirtyChange(dirty), [onDirtyChange]);
  const assignRole = async (ids: readonly SubmissionId[], roleId: string | null) => {
    if (savingRef.current || !ids.length) return;
    savingRef.current = true; setSaving(true); setError(""); setSavedMessage("");
    try {
      const changed = await assignPdfReviewRoles(review.id, ids, roleId);
      changed.forEach(onSaved); setSelected(new Set()); setSavedMessage("배역을 저장했습니다.");
    } catch (cause) {
      reportReviewError(cause, "review_save");
      if (isUnauthorized(cause)) onUnauthorized();
      setError(cause instanceof Error ? cause.message : "배역을 저장하지 못했습니다. 다시 선택해 주세요.");
    } finally { savingRef.current = false; setSaving(false); }
  };
  const publishField = (id: SubmissionId, patch: Partial<ReviewEntry>) => {
    const entry = entryFor(id); if (!entry) return;
    const updated = { ...entry, ...patch };
    const replace = (item: ReviewEntry) => { if (sameKey(item.id, id)) return updated; return item; };
    latest.current = { ...latest.current, entries: latest.current.entries.map(replace),
      review: { ...latest.current.review, entries: latest.current.review.entries.map(replace) } };
    onSaved(updated);
  };
  const saveMemo = async (id: SubmissionId, memo: string) => {
    const entry = entryFor(id); if (!entry) return null;
    try {
      const updated = await updatePdfReviewEntry(review.id, id, { memo, decision: entry.decision }, "memo");
      publishField(id, { memo: updated.memo ?? "" }); return updated.memo ?? "";
    } catch (cause) { reportReviewError(cause, "autosave"); if (isUnauthorized(cause)) onUnauthorized(); return null; }
  };
  const reviewId = String(review.id);
  function openApplicant(id: SubmissionId) {
    trackReviewAction(reviewId, id, "open");
    navigate(() => onFocusChange(id));
  }
  return <BoardProvider value={{ reviewId, selected, saving, saveError: error, reviewLocked: false,
    toggleSelected: id => setSelected(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }),
    openApplicant, roleOptions: review.roles,
    currentRole: id => review.entries.find(entry => sameKey(entry.id, id))?.roleId ?? null,
    changeRole: (id, roleId) => void assignRole([id], roleId), saveMemo, registerNavigationSave, requestNavigation: navigate, onNoteDirty: noteDirty,
    onBasicAction: (id, action, input) => trackReviewAction(reviewId, id, action, input),
    onApplicantOpened, lastDecision, onLastDecisionChange, pagerSlot,
    reviewFocused: (id, status, _memo, note) => save(id, status, note),
    renderDocument: (applicant, frame, downloadSlot) => { const entry = entries.find(item => sameKey(item.id, applicant.id)); if (!entry) return null; return <ReviewOriginalDocument key={`${entry.jobId}:${refreshKey}`} reviewId={reviewId} jobId={entry.jobId} filename={entry.originalFilename} previewStatus={entry.previewStatus} onUnauthorized={onUnauthorized} frame={frame} downloadSlot={downloadSlot} />; },
  }}>
    {error && <p role="alert" className="mb-3 rounded-control bg-fail-bg p-3 text-sm text-fail">{error}</p>}
    <p role="status" className="sr-only">{saving ? "저장 중…" : savedMessage}</p>
    {focused && <ApplicantFocusReview rows={navigationRows} applicant={focused} onMove={onFocusChange} />}
    {!focused && <>
      {!readyRows.length && lastDecision && <EmptyListUndo review={review} last={lastDecision} onSaved={onSaved} onDone={() => onLastDecisionChange(null)} onUnauthorized={onUnauthorized} />}
      <div className="mb-4 flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-border bg-surface px-4 py-2 text-sm">
        <PrimaryButton disabled={!readyRows.length || saving} onClick={() => { if (readyRows.length) openApplicant(readyRows[0].id); }}>심사 시작</PrimaryButton>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 font-medium"><input className="h-5 w-5 accent-brand" type="checkbox" checked={rows.length > 0 && rows.every(row => selected.has(row.id))} onChange={event => setSelected(new Set(event.target.checked ? rows.map(row => row.id) : []))} />전체 선택</label>
        <span className="num whitespace-nowrap text-muted-strong">{selected.size}명 선택</span>{review.roles.length > 0 && <div className="ml-auto"><ReviewRoleSelect label="선택한 지원자 배역" inline allowReselect roles={review.roles} value={null} disabled={!selected.size || selected.size > 300 || saving} onChange={roleId => void assignRole([...selected], roleId)} /></div>}
        {selected.size > 300 && <p role="alert" className="text-fail">배역은 한 번에 300명까지 설정해 주세요.</p>}
      </div>
      <ApplicantCards rows={rows} />
    </>}
  </BoardProvider>;
}
