"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PrimaryButton, PrimaryLink } from "@/components/ui/controls";
import { startReviewProfileImport } from "@/features/applicants/profile-import";
import { ApplicantRequestError } from "@/features/applicants/request";
import { applicantRoutes } from "@/features/applicants/routes";
import { withReviewDeadline } from "@/features/events/profile-review-deadline";
import type { ProfileReviewContext } from "@/features/events/profile-review";

type Guidance = { message: string; action?: "current" | "manual" | "reload" };

function guidance(error: unknown): Guidance {
  if (error instanceof ApplicantRequestError) {
    if (error.code === "EVENT_MEMBER_CHANGED" || error.status === 401 || error.status === 403) {
      return { message: "로그인 계정을 다시 확인해 주세요.", action: "reload" };
    }
    if (error.status === 409) return { message: error.message, action: "current" };
    if (error.status === 404) return { message: "지금은 이 PDF를 가져올 수 없어요. 프로필을 직접 작성할 수 있어요.", action: "manual" };
  }
  return { message: "PDF를 가져오지 못했어요. 점검 신청은 유지돼요. 잠시 후 다시 시도해 주세요." };
}

export function ReviewProfileImport({ eventId, expectedMemberId }: ProfileReviewContext) {
  const router = useRouter();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Guidance>();
  useEffect(() => () => active.current?.abort(), []);

  async function start() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice(undefined);
    try {
      await withReviewDeadline(controller.signal, "profileImport",
        signal => startReviewProfileImport(eventId, expectedMemberId, signal));
      if (controller.signal.aborted) return;
      setNotice({ message: "내 프로필에서 진행 상황과 결과를 확인할 수 있어요.", action: "current" });
      router.push(applicantRoutes.profileImport);
    } catch (error) {
      if (controller.signal.aborted) return;
      active.current = null;
      setBusy(false);
      setNotice(guidance(error));
    }
  }

  return <section className="mx-auto mt-7 max-w-md border-t border-border-soft pt-6" aria-labelledby="review-import-title">
    <h2 id="review-import-title" className="text-lg font-bold">배우 프로필을 등록하고 캐스팅 제안을 받아보세요</h2>
    <p className="mt-2 text-sm leading-6 text-muted-strong">
      제출한 PDF의 사본을 읽어 프로필에 넣을 항목을 제안해요. 직접 고른 뒤 저장하고, 배우 페이지 공개 여부도 따로 정할 수 있어요.
    </p>
    <p className="mt-2 text-xs leading-5 text-muted">선택 사항 · 기존 ‘PDF로 채우기’와 합쳐 하루 1회</p>
    {notice && <p role="alert" className="mt-3 text-sm text-muted-strong">{notice.message}</p>}
    <div className="mt-4">
      {!notice?.action && <PrimaryButton disabled={busy} onClick={() => void start()}>
        {busy && "PDF 가져오는 중…"}
        {!busy && "제출한 PDF로 프로필 채우기"}
      </PrimaryButton>}
      {notice?.action === "current" && <PrimaryLink href={applicantRoutes.profileImport}>PDF로 채우기 현황 보기</PrimaryLink>}
      {notice?.action === "manual" && <PrimaryLink href={applicantRoutes.profile}>내 프로필 작성하기</PrimaryLink>}
      {notice?.action === "reload" && <PrimaryButton onClick={() => window.location.reload()}>계정 다시 확인하기</PrimaryButton>}
    </div>
  </section>;
}
