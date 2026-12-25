"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuditionPostStatusBadge } from "@/components/audition-posts/audition-post-status-badge";
import { ConfirmDialog } from "@/components/shows/manage/confirm-dialog";
import { AdminApiError, changeEventRegistrationClosed, changeEventStatus, deleteEvent, fetchAdminEvent, updateEvent } from "@/features/admin/api";
import { adminEventRoutes } from "@/features/admin/event-routes";
import type { AdminEvent } from "@/features/admin/types";
import { logout } from "@/features/auth/session-api";
import { draftOfEvent } from "@/features/events/draft";
import { EVENT_REGISTRATION_STATUS_LABELS, eventRoutes, formatEventPeriod } from "@/features/events/types";
import { AdminEventForm } from "./admin-event-form";
import { AdminEventBusinessCardStats } from "./admin-event-business-card-stats";
import { AdminProfileReviews } from "./admin-profile-reviews";
import { AdminEventRegistrations } from "./admin-event-registrations";
import { AdminSessionEnded } from "./admin-session-ended";
import { AdminActionButton, AdminActionLink, AdminShell } from "./admin-shell";

type Props = { readonly eventId: number; readonly tab: "participants" | "settings" | "history" };
type Phase = "loading" | "ready" | "unauthorized" | "failed" | "missing";

function tabProps(active: boolean) {
  const base = "flex min-h-11 items-center border-b-2 px-1 text-sm font-semibold";
  if (active) return { "aria-current": "page" as const, className: `${base} border-foreground text-foreground` };
  return { className: `${base} border-transparent text-muted hover:text-foreground` };
}

function nextStatus(event: AdminEvent) {
  if (event.status === "PUBLISHED") return "HIDDEN";
  return "PUBLISHED";
}

function reviewRestriction(event: AdminEvent) {
  if (event.registrationType === "PROFILE_REVIEW") {
    if (event.hasRetainedImprovements) return "개선용 PDF를 보관하는 동안 이벤트를 삭제하거나 신청 방식을 변경할 수 없어요.";
    if (event.registrationCount > 0) return "신청 내역이 있는 점검 이벤트는 다른 신청 방식으로 변경할 수 없어요.";
    if (event.status === "PUBLISHED") return "다른 신청 방식으로 변경하려면 먼저 이벤트를 숨겨 주세요.";
    return;
  }
  if (event.registrationCount > 0) return "기존 신청자가 있어 AI 프로필 점검으로 변경할 수 없어요.";
  if (event.status === "PUBLISHED") return "AI 프로필 점검으로 변경하려면 먼저 이벤트를 숨겨 주세요.";
}

/** 한 행사의 참가자와 설정, 접속 기록을 독립된 주소에서 관리한다. */
export function AdminEventManagement(props: Props) {
  return <ManagedEvent key={props.eventId} {...props} />;
}

function ManagedEvent({ eventId, tab }: Props) {
  const router = useRouter();
  const [loadedEvent, setEvent] = useState<AdminEvent | null>(null);
  const event = loadedEvent?.id === eventId ? loadedEvent : null;
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const latestRequest = useRef<symbol | null>(null);
  const mutating = useRef(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState<AdminEvent | null>(null);
  const [saved, setSaved] = useState(false);
  const locked = busy || conflict;
  const unauthorized = useCallback(() => {
    latestRequest.current = null;
    setPhase("unauthorized");
  }, []);
  const load = useCallback(() => {
    const request = Symbol();
    latestRequest.current = request;
    fetchAdminEvent(eventId).then(next => {
      if (request !== latestRequest.current) return;
      setEvent(next);
      setDeleting(null);
      setConflict(false);
      setSaved(false);
      setError(null);
      setPhase("ready");
    }).catch((cause: unknown) => {
      if (request !== latestRequest.current) return;
      if (cause instanceof AdminApiError && (cause.status === 401 || cause.status === 403)) return unauthorized();
      if (cause instanceof AdminApiError && cause.status === 404) return setPhase("missing");
      setPhase(current => {
        if (current === "ready") return current;
        return "failed";
      });
      if (cause instanceof Error) return setError(cause.message);
      setError("이벤트를 불러오지 못했습니다.");
    });
  }, [eventId, unauthorized]);
  useEffect(() => {
    load();
    return () => { latestRequest.current = null; };
  }, [load]);
  const refresh = useCallback(() => {
    if (mutating.current) return;
    setReloadToken(value => value + 1);
    load();
  }, [load]);

  const review = event?.registrationType === "PROFILE_REVIEW";
  const reviewWithRecords = review && (event.registrationCount > 0 || event.hasRetainedImprovements === true);
  const showParticipants = !review || reviewWithRecords;
  const settings = tab === "settings" || (review && (tab === "history" || !showParticipants));
  const canEdit = Boolean(event?.registrationType);
  const canDelete = canEdit && !reviewWithRecords && !(review && event.status === "PUBLISHED");
  const noticeMissing = review && event.status === "PUBLISHED" && event.registrationStatus === "DISABLED";
  const canClose = event?.registrationType === "GENERAL" || (review && event.status === "PUBLISHED");
  useEffect(() => {
    if (settings && tab !== "settings") router.replace(adminEventRoutes.settings(eventId));
  }, [settings, eventId, router, tab]);

  const change = async (operation: () => Promise<AdminEvent | void>, action: "save" | "status" | "delete" = "status") => {
    if (mutating.current || conflict) return;
    mutating.current = true;
    const request = Symbol();
    latestRequest.current = request;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await operation();
      if (request !== latestRequest.current) return;
      if (action === "delete") {
        setDeleting(null);
        router.replace(adminEventRoutes.list);
        return;
      }
      if (!updated) return;
      setEvent(updated);
      setSaved(action === "save");
      return true;
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setDeleting(null);
      if (cause instanceof AdminApiError && (cause.status === 401 || cause.status === 403)) return unauthorized();
      if (cause instanceof AdminApiError && cause.status === 409) {
        setConflict(true);
        setError("이벤트가 변경됐어요. 새로고침 후 최신 설정과 신청 현황을 확인해 주세요.");
        return;
      }
      if (action === "save") throw cause;
      if (cause instanceof Error) return setError(cause.message);
      setError("변경 사항을 저장하지 못했습니다.");
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  };
  if (phase === "unauthorized") return <AdminSessionEnded />;
  const cancelSettings = () => {
    setDeleting(null);
    if (review) return router.push(adminEventRoutes.list);
    router.push(adminEventRoutes.detail(eventId));
  };
  return <AdminShell current="events" title="이벤트 관리" actions={<>
    <AdminActionButton disabled={busy} onClick={refresh}>새로고침</AdminActionButton>
    <AdminActionButton tone="quiet" onClick={() => void logout().catch(() => null).then(unauthorized)}>로그아웃</AdminActionButton>
  </>}>
    <Link href={adminEventRoutes.list} className="flex min-h-11 w-fit items-center rounded-control text-sm font-semibold text-muted-strong hover:underline">이벤트 목록</Link>
    {phase === "loading" || (phase === "ready" && !event) ? <p role="status">이벤트를 불러오는 중이에요.</p> : null}
    {phase === "missing" ? <p role="alert">이벤트를 찾을 수 없습니다. 목록에서 다른 이벤트를 선택해 주세요.</p> : error ? <p role="alert" className="text-sm text-fail">{error} {phase === "failed" ? <button type="button" onClick={refresh} className="underline">다시 시도</button> : null}</p> : null}
    {event && phase === "ready" ? <>
      <header className="flex min-w-0 flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <AuditionPostStatusBadge status={event.status} />
            <span className="font-semibold text-muted-strong">{EVENT_REGISTRATION_STATUS_LABELS[event.registrationStatus]}</span>
            {event.banner.enabled ? <span className="text-muted">{event.bannerVisible ? "배너 노출 중" : "배너 노출 대기·종료"}</span> : null}
          </div>
          <h2 className="break-words text-2xl font-bold leading-tight">{event.title}</h2>
          <p className="mt-2 text-sm text-muted">{formatEventPeriod(event.startsOn, event.endsOn) ?? "기간 미지정"}</p>
          <p className="num mt-4 text-sm text-muted-strong"><strong className="text-foreground">{event.registrationCount}명 접수</strong> / {event.registrationCapacity === null ? "정원 제한 없음" : `총 ${event.registrationCapacity}명`}</p>
          {event.registrationCapacity !== null && event.registrationCount > event.registrationCapacity ? <p className="mt-1 text-xs text-warn">정원을 낮춰도 기존 신청은 유지됩니다.</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {event.status === "PUBLISHED" && <AdminActionLink href={eventRoutes.detail(event.id)} target="_blank" rel="noopener noreferrer">공개 화면</AdminActionLink>}
          {canClose && <AdminActionButton disabled={locked} onClick={() => void change(() => changeEventRegistrationClosed(event.id, !event.registrationClosed))} title="기존 신청과 안내를 유지합니다. 정원이 차 있으면 다시 열어도 접수되지 않습니다.">
            {busy && "변경 중…"}
            {!busy && event.registrationClosed && "모집 다시 열기"}
            {!busy && !event.registrationClosed && "모집 마감"}
          </AdminActionButton>}
        </div>
      </header>
      {noticeMissing && <p role="status" className="mt-3 rounded-control bg-surface p-3 text-sm leading-6">
        글은 공개됐지만 신청을 받고 있지 않아요. 이벤트 종료일과 서버에 설정한 국외 이전 국가·보유 기간을 확인해 주세요.
      </p>}
      <nav aria-label="이벤트 관리 메뉴" className="flex flex-wrap gap-x-6 border-b border-border">
        {showParticipants && <Link href={adminEventRoutes.detail(eventId)} {...tabProps(tab === "participants")}>참가자 관리</Link>}
        <Link href={adminEventRoutes.settings(eventId)} {...tabProps(settings)}>이벤트 설정</Link>
        {!review && <Link href={adminEventRoutes.history(eventId)} {...tabProps(tab === "history")}>기록</Link>}
      </nav>
      {reviewWithRecords && tab === "participants" && <AdminProfileReviews key={eventId + "-" + reloadToken}
        hasRetainedImprovements={event.hasRetainedImprovements}
        eventId={eventId} total={event.registrationCount} onUnauthorized={unauthorized} onRefresh={refresh} />}
      {!review && tab === "participants" && <AdminEventRegistrations key={eventId} eventId={eventId} onUnauthorized={unauthorized} onChanged={refresh} />}
      {!review && tab === "history" && <AdminEventBusinessCardStats key={eventId} eventId={eventId} onUnauthorized={unauthorized} />}
      {settings && <section aria-label="이벤트 설정" className="flex max-w-4xl flex-col gap-5">
        {!event.registrationType && <p role="alert">신청 방식을 확인할 수 없어 설정 변경과 공개를 중지했어요. 잠시 후 새로고침해 주세요.</p>}
        {canEdit && saved && <p role="status" className="text-sm text-pass">이벤트 설정을 저장했습니다.</p>}
        {canEdit && <AdminEventForm key={eventId + "-" + event.registrationType} initial={draftOfEvent(event)} disabled={locked}
          reviewRestriction={reviewRestriction(event)} published={event.status === "PUBLISHED"} submitLabel="변경 사항 저장"
          publishAction={<AdminActionButton type="button" disabled={locked} onClick={() => void change(() => changeEventStatus(event.id, nextStatus(event), event.updatedAt))}>
            {event.status === "PUBLISHED" && "숨기기"}
            {event.status !== "PUBLISHED" && "공개하기"}
          </AdminActionButton>}
          onCancel={cancelSettings} onUnauthorized={unauthorized} onSave={write => change(() => updateEvent(event.id, write), "save")}
        />}
        {canDelete && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-sm text-muted-strong">이벤트를 삭제하면 받은 신청과 첨부 파일도 함께 지워집니다.</p>
          <AdminActionButton tone="destructive" disabled={locked} onClick={() => setDeleting(event)}>이벤트 삭제</AdminActionButton>
        </div>}
      </section>}
    </> : null}
    {settings && canDelete && event && deleting === event && <ConfirmDialog title="이벤트를 지울까요?" destructive confirmLabel="이벤트 삭제"
      busy={busy} onClose={() => setDeleting(null)} onConfirm={() => void change(() => deleteEvent(event.id, event.updatedAt), "delete")}
      description={<><strong>{event.title}</strong> 글과 이미지, 받은 참가 신청과 첨부 파일을 지웁니다. 되돌릴 수 없습니다. 잠시 내리려면 숨기기를 사용해 주세요.</>} />}
  </AdminShell>;
}
