"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { FiCheckCircle } from "react-icons/fi";
import { useAuthSession, type FrontendAuthSession } from "@/components/auth/auth-session";
import { ProducerEmailVerification } from "@/components/producers/producer-email-verification";
import { ContentSkeleton, ContentState } from "@/components/ui/content-state";
import { PrimaryLink, SecondaryButton, SecondaryLink } from "@/components/ui/controls";
import { eventAuthLink } from "@/features/auth/return-to";
import { AUTH_UNAUTHORIZED_EVENT } from "@/features/auth/unauthorized";
import { toKoreaLocalInput } from "@/features/events/korea-time";
import { getMyProfileReviewRegistration, type ProfileReviewReceipt } from "@/features/events/profile-review";
import { withReviewDeadline } from "@/features/events/profile-review-deadline";
import { eventRoutes, profileReviewOpen, registrationClosedMessage, type PublicEvent } from "@/features/events/types";
import { ReviewProfileImport } from "./review-profile-import";
import { WithdrawalContact } from "./profile-review-consents";
import { ProfileReviewForm } from "./profile-review-form";
import { reviewBlock, type ReviewOutcome } from "./use-profile-review-submission";

type EventProps = { readonly event: PublicEvent };
type MemberProps = EventProps & { readonly role: FrontendAuthSession["role"]; readonly expectedMemberId: number };
type State = "loading" | "ready" | "error" | ReviewOutcome;

export function ProfileReviewRegistration({ event }: EventProps) {
  const { sessionReady, session } = useAuthSession();
  if (!sessionReady) return <Loading />;
  if (!session) return <SignIn event={event} />;
  if (session.role === "PRODUCER" && session.producerStatus === "PENDING") return <PendingVerification key={session.credential} />;
  const memberId = session.memberId;
  if (!memberId || !Number.isSafeInteger(memberId) || memberId < 1) return <SignIn event={event} />;
  return <ActiveRegistration event={event} role={session.role} expectedMemberId={memberId} />;
}

function ActiveRegistration(props: MemberProps) {
  const { expectedMemberId } = props;
  const [account, setAccount] = useState({ memberId: expectedMemberId, changed: false });
  if (account.memberId !== expectedMemberId) setAccount({ memberId: expectedMemberId, changed: true });
  return <Fragment key={expectedMemberId}>
    {account.changed && (
      <p role="status" className="mt-3 text-sm text-muted-strong">로그인 계정이 변경되어 이전 입력 내용을 초기화했어요.</p>
    )}
    <MemberRegistration {...props} />
  </Fragment>;
}

function PendingVerification() {
  const { setSession } = useAuthSession();
  useEffect(() => {
    const expire = () => setSession(null);
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, expire);
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, expire);
  }, [setSession]);
  return <ProducerEmailVerification />;
}

function SignIn({ event }: EventProps) {
  const { session, setSession } = useAuthSession();
  const router = useRouter();
  const href = eventAuthLink("/login", eventRoutes.register(event.id));
  useEffect(() => {
    if (session) {
      setSession(null);
      return;
    }
    router.replace(href);
  }, [router, href, session, setSession]);
  return <ContentState headingLevel={1} title="회원 로그인 후 신청할 수 있어요"
    description="로그인 후 이 신청서로 돌아옵니다." action={<PrimaryLink href={href}>회원가입·로그인</PrimaryLink>} />;
}

function Loading() {
  return <ContentSkeleton label="신청 내역 확인 중" className="mt-3 rounded-card border border-border bg-card p-6">
    <div className="h-8 w-2/3 rounded bg-border-soft" />
    <div className="mt-6 h-48 rounded bg-border-soft" />
  </ContentSkeleton>;
}

function MemberRegistration({ event, role, expectedMemberId }: MemberProps) {
  const [state, setState] = useState<State>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const review = { eventId: event.id, expectedMemberId };
    const lookup = withReviewDeadline(controller.signal, "lookup", (signal) => getMyProfileReviewRegistration(review, signal));
    lookup.then((result) => {
      if (controller.signal.aborted) return;
      if (result.id !== null) return setState(result);
      setState("ready");
    }).catch((error) => {
      if (!controller.signal.aborted) setState(reviewBlock(error) ?? "error");
    });
    return () => controller.abort();
  }, [event.id, expectedMemberId, attempt]);

  if (state === "loading") return <Loading />;
  if (state === "expired") return <SignIn event={event} />;
  if (state === "changed") return <ContentState headingLevel={1} title="로그인 계정이 변경됐어요"
    description="이전 신청서의 입력 내용을 초기화했어요. 현재 계정을 확인한 뒤 다시 시작해 주세요."
    action={<SecondaryButton onClick={() => window.location.reload()}>현재 계정으로 다시 확인하기</SecondaryButton>} />;
  if (state === "error") return <ContentState headingLevel={1} title="신청 내역을 불러오지 못했어요"
    description="중복 신청을 방지하기 위해 먼저 접수 내역을 확인합니다."
    action={<SecondaryButton onClick={() => { setState("loading"); setAttempt(attempt + 1); }}>다시 확인하기</SecondaryButton>} />;
  if (typeof state === "object") return <Receipt event={event} receipt={state} role={role} expectedMemberId={expectedMemberId} />;
  if (state === "ready" && profileReviewOpen(event)) {
    const { countries, retentionPeriod } = event.profileReviewTransfer;
    const noticeKey = JSON.stringify([event.id, event.endsOn, countries, retentionPeriod]);
    return <ProfileReviewForm key={noticeKey} event={event} role={role} expectedMemberId={expectedMemberId} finish={setState} />;
  }
  return <Unavailable event={event} reason={state} />;
}

function Unavailable({ event, reason }: EventProps & { readonly reason: string }) {
  let title = registrationClosedMessage(event.registrationStatus);
  if (reason === "closed") title = registrationClosedMessage("CLOSED");
  if (reason === "noticeChanged") title = "행사 안내가 바뀌었어요. 이벤트 글에서 새 안내를 확인한 뒤 다시 신청해 주세요.";
  if (reason === "missing") title = "현재 신청할 수 없는 이벤트예요";
  if (reason === "forbidden") title = "이 계정으로는 신청할 수 없어요";
  return <ContentState headingLevel={1} className="mt-3" title={title} description={event.title}
    action={<div className="max-w-xl">
      <SecondaryLink href={eventRoutes.detail(event.id)}>이벤트 글 보기</SecondaryLink>
      <WithdrawalContact eventId={event.id} />
    </div>} />;
}

function Receipt({ event, receipt, role, expectedMemberId }: MemberProps & { readonly receipt: ProfileReviewReceipt }) {
  return <section role="status" className="mx-auto mt-3 max-w-[680px] rounded-card border border-border bg-card px-5 py-12 text-center">
    <FiCheckCircle aria-hidden className="mx-auto size-10 text-brand" />
    <p className="mt-5 wrap-anywhere text-sm font-semibold text-brand">{event.title}</p>
    <h1 className="mt-2 text-2xl font-bold">무료 점검 신청이 접수됐어요</h1>
    <p className="mt-3 text-sm text-muted-strong">접수 번호 {receipt.id} · <time dateTime={receipt.createdAt}>{toKoreaLocalInput(receipt.createdAt).replace("T", " ")}</time></p>
    <p className="mt-5 text-sm leading-6 text-muted-strong">운영자가 직접 검토한 리포트를 신청서에 적은 이메일로 보내드릴게요.</p>
    <p className="mt-2 text-sm leading-6 text-muted-strong">신청 내역이 삭제된 뒤에도 문의할 수 있도록 행사 번호와 접수 번호를 보관해 주세요.</p>
    <WithdrawalContact eventId={event.id} />
    {role === "APPLICANT" && <ReviewProfileImport eventId={event.id} expectedMemberId={expectedMemberId} />}
    <SecondaryLink href={eventRoutes.detail(event.id)} className="mt-7">이벤트 글로 돌아가기</SecondaryLink>
  </section>;
}
