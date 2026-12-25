import type { ReactNode } from "react";
import { profileReviewExpiry, lastProfileReviewDay } from "@/features/events/korea-time";
import type { ProfileReviewTransfer } from "@/features/events/types";
import { RequiredMark } from "./event-registration-field";

export type ReviewNotice = {
  readonly id: number;
  readonly endsOn: string;
  readonly profileReviewTransfer: ProfileReviewTransfer;
};

export const initialChoices = { privacy: false, ai: false, transfer: false, improvement: false };
export type Choices = typeof initialChoices;

const contact = "minjun@yesulin.art";

export function WithdrawalContact({ eventId }: { readonly eventId: string | number }) {
  return <p className="mt-3 wrap-anywhere text-sm leading-6 text-muted-strong">
    신청 취소, 동의 철회, 자료 삭제를 원하시면 <strong>행사 번호 {eventId}</strong>와 접수 번호를{" "}
    <a href={"mailto:" + contact} className="font-medium text-brand underline underline-offset-2">{contact}</a>로
    보내 주세요. 접수 번호를 모르면 신청할 때 사용한 이메일로 행사 번호와 요청 내용을 보내 주세요.
    운영자가 본인 확인 후 처리합니다.
  </p>;
}

type Props = {
  readonly notice: ReviewNotice;
  readonly choices: Choices;
  readonly issues: Partial<Record<keyof Choices, string>>;
  readonly update: (key: keyof Choices, checked: boolean) => void;
};

function Agreement({ name, title, children, choices, issues, update }: Omit<Props, "notice"> & {
  readonly name: keyof Choices;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const id = "review-" + name;
  const required = name !== "improvement";
  const error = issues[name];
  return <div className="relative py-2">
    <label className="mr-20 flex min-h-11 cursor-pointer items-start gap-2.5 py-2.5 text-sm font-semibold leading-6">
      <input id={id} type="checkbox" name={name} required={required} checked={choices[name]}
        aria-invalid={Boolean(error)} aria-errormessage={error && "review-error-" + name}
        onChange={(event) => update(name, event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
      <span>{title}{required && <RequiredMark />}{!required && <span className="ml-1 text-xs font-medium text-brand">선택</span>}</span>
    </label>
    {error && <p id={"review-error-" + name} role="alert" className="mb-1 ml-8 text-sm text-fail">{error}</p>}
    <details className="text-sm leading-6 text-muted-strong">
      <summary className="absolute top-2 right-0 min-h-11 cursor-pointer rounded-control py-2.5 text-xs font-medium text-brand">
        <span className="sr-only">{title} </span>상세보기
      </summary>
      <div className="mt-1 space-y-2 wrap-anywhere rounded-control bg-surface p-4">{children}</div>
    </details>
  </div>;
}

export function ProfileReviewConsents({ notice, ...props }: Props) {
  const { countries, retentionPeriod } = notice.profileReviewTransfer;
  const { retentionExpiresAt, improvementExpiresAt } = profileReviewExpiry(notice.endsOn);
  return <section aria-labelledby="review-consent-heading" className="border-t border-border-soft pt-6">
    <h2 id="review-consent-heading" className="text-lg font-bold">신청 동의</h2>
    <p className="mt-1 text-sm leading-6 text-muted-strong">
      필수 항목에 동의해야 신청할 수 있어요. 행사 종료 후 자료는 30일간 보관해요.
      품질 개선을 선택하면 PDF와 해당 동의 기록은 행사 종료 후 1년간 보관해요. 선택하지 않아도 같은 리포트를 받아요.
    </p>
    <div className="mt-2 divide-y divide-border-soft">
      <Agreement {...props} name="privacy" title="개인정보 수집·이용 동의">
        <p>예술in은 본인과 중복 신청을 확인하고 점검 리포트를 작성·발송하기 위해 회원 식별정보, 이름, 휴대폰 번호, 이메일, 프로필 PDF와 동의 내역을 수집합니다.</p>
        <p>신청 당시 행사 종료일({notice.endsOn})부터 30일 후인 <strong>{lastProfileReviewDay(retentionExpiresAt)}까지</strong> 리포트와 함께 보관하고 파기합니다. 아래 품질 개선에 별도로 동의한 PDF와 그 동의 확인에 필요한 최소 기록은 예외입니다.</p>
      </Agreement>
      <Agreement {...props} name="ai" title="AI 프로필 점검 동의">
        <p>운영자가 연락처를 가린 PDF 사본의 내용과 사진을 OpenAI의 AI로 분석합니다. 문서 구성과 사진 구도에 관한 의견을 검토한 뒤 신청한 이메일로 리포트를 보냅니다.</p>
        <p>신청만으로 배우 프로필이 공개되거나 캐스팅 제안에 사용되지 않습니다.</p>
      </Agreement>
      <Agreement {...props} name="transfer" title="개인정보 국외 이전 동의">
        <p>리포트 작성 시 운영자가 프로필의 이름·활동명, 얼굴 사진, 경력, 남아 있는 QR 등 문서 이미지와 텍스트를 인터넷을 통해 전송합니다.</p>
        <p>받는 곳은 OpenAI OpCo, LLC이며 이전 국가는 <strong>{countries}</strong>입니다.</p>
        <p>OpenAI에 개인정보 열람·삭제 등 권리 행사를 요청하려면 dsar@openai.com으로, 국내대리인에게 문의하려면 privacykorea@openai.com으로 연락해 주세요.</p>
        <p>이용 목적은 AI 프로필 점검과 리포트 작성입니다. OpenAI의 보유·이용 기간은 다음과 같습니다.</p>
        <p><strong>{retentionPeriod}</strong></p>
        <p>이 항목을 선택하지 않으면 국외 이전을 거부할 수 있습니다. 이 경우 점검을 신청할 수 없습니다.</p>
      </Agreement>
      <Agreement {...props} name="improvement" title="PDF 인식·점검 품질 개선 동의">
        <p>예술in이 리포트 발송 후에도 제출한 PDF를 보관해 글자·사진 인식 오류를 확인하고 점검 품질을 개선하는 데 이용하도록 허용합니다.</p>
        <p>행사 종료 후 1년인 <strong>{lastProfileReviewDay(improvementExpiresAt)}까지</strong> PDF와 접수 번호, 고지 버전, 동의 시각을 보관하고 파기합니다. 신청서 연락처의 보관 기간은 늘어나지 않습니다.</p>
        <p>이 동의에는 외부 AI 모델 학습이나 캐스팅을 위한 활용이 포함되지 않습니다.</p>
      </Agreement>
    </div>
    <WithdrawalContact eventId={notice.id} />
  </section>;
}
