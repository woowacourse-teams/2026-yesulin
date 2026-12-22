import { useEffect, useRef } from "react";
import { PrimaryButton, TextButton } from "@/components/ui/controls";
import type { RegistrationRecovery } from "@/features/events/use-registration-submission";
import { EventRegistrationContact } from "./event-registration-help";

type RecoveryProps = {
  readonly recovery: RegistrationRecovery;
  readonly submitting: boolean;
  readonly registrationOpen: boolean;
  readonly cardClosed: boolean;
  readonly onRetry: () => void;
  readonly onEdit: () => void;
};

function titleFor({ uncertain, canRetry }: RegistrationRecovery) {
  if (!canRetry) return "이전 신청의 접수 여부를 확인할 수 없어요";
  if (uncertain) return "신청 결과를 받지 못했어요";
  return "이번 신청이 저장되지 않았어요";
}

function editLabel(cardClosed: boolean) {
  if (cardClosed) return "명함 없이 신청서 수정하기";
  return "신청서 수정하기";
}

export function EventRegistrationRecovery({
  recovery, submitting, registrationOpen, cardClosed, onRetry, onEdit,
}: RecoveryProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.closest("section")?.scrollIntoView?.({ block: "center" });
  }, [recovery]);

  return (
    <section aria-labelledby="registration-recovery" className="rounded-control border border-brand-line bg-brand-soft p-5">
      <h2 id="registration-recovery" tabIndex={-1} ref={title} className="text-lg font-bold tracking-tight">
        {titleFor(recovery)}
      </h2>
      <div role="alert" className="mt-2 space-y-2 break-keep text-sm leading-6 text-muted-strong">
        {recovery.message && <p>{recovery.message}</p>}
        {recovery.uncertain && recovery.canRetry && (
          <p>이미 접수됐다면 기존 신청은 그대로 유지돼요. 아직 접수되지 않았다면 지금 남은 자리에 신청해요.</p>
        )}
        {!recovery.canRetry && <p>처음 보낸 신청은 접수됐을 수 있어요. 카카오톡으로 문의해 주세요.</p>}
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {recovery.canRetry && (
          <PrimaryButton disabled={submitting} onClick={onRetry}>
            {submitting && "보내는 중…"}
            {!submitting && "같은 내용으로 다시 신청"}
          </PrimaryButton>
        )}
        <EventRegistrationContact />
      </div>
      {registrationOpen && (
        <div className="mt-4 border-t border-brand-line pt-3 text-sm leading-6 text-muted-strong">
          {recovery.uncertain && <p>수정을 시작하면 이 화면에서 이전 신청을 다시 확인할 수 없어요. 이미 접수된 내용은 바뀌지 않아요.</p>}
          {cardClosed && <p>명함 제작이 마감돼 수정 후에는 명함 없이 신청할 수 있어요.</p>}
          <TextButton className="-ml-4" disabled={submitting} onClick={onEdit}>{editLabel(cardClosed)}</TextButton>
        </div>
      )}
    </section>
  );
}
