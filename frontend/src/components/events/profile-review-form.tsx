import { useEffect, useState, type FormEvent } from "react";
import { FiFileText, FiUploadCloud, FiX } from "react-icons/fi";
import type { FrontendAuthSession } from "@/components/auth/auth-session";
import { FieldInput, PrimaryButton } from "@/components/ui/controls";
import { profileReviewPdfError } from "@/features/events/profile-review";
import { contactError, getReviewContact, type ReviewContact } from "@/features/events/profile-review-contact";
import { withReviewDeadline } from "@/features/events/profile-review-deadline";
import type { PublicEvent } from "@/features/events/types";
import { RegistrationField, RequiredMark } from "./event-registration-field";
import { reviewBlock, submitLabel, useProfileReviewSubmission, type ReviewOutcome } from "./use-profile-review-submission";

type Props = {
  readonly event: PublicEvent;
  readonly expectedMemberId: number;
  readonly role: FrontendAuthSession["role"];
  readonly finish: (result: ReviewOutcome) => void;
};
type AgreementKey = "privacy" | "ai";
type Field = keyof ReviewContact | "file" | AgreementKey;
type Issues = Partial<Record<Field, string>>;
const consentErrors = {
  privacy: "개인정보 수집·이용에 동의해 주세요.",
  ai: "AI 프로필 점검에 동의해 주세요.",
};

function useContact(role: Props["role"], expectedMemberId: number, finish: Props["finish"]) {
  const [prefill, setPrefill] = useState<ReviewContact>({ name: "", phone: "", email: "" });
  const [edited, setEdited] = useState<Partial<ReviewContact>>({});
  const [hint, setHint] = useState("회원 정보를 불러오고 있어요.");
  useEffect(() => {
    const controller = new AbortController();
    const loading = withReviewDeadline(controller.signal, "contact", (signal) => getReviewContact(role, expectedMemberId, signal));
    loading.then((contact) => {
      if (controller.signal.aborted) return;
      setPrefill(contact);
      setHint("결과를 받을 연락처를 확인해 주세요. 수정한 내용은 이번 신청에만 사용해요.");
    }).catch((error) => {
      if (controller.signal.aborted) return;
      const block = reviewBlock(error);
      if (block === "changed" || block === "expired" || block === "forbidden") return finish(block);
      setHint("회원 정보를 불러오지 못했어요. 연락처를 직접 입력해 주세요.");
    });
    return () => controller.abort();
  }, [role, expectedMemberId, finish]);
  function edit(field: keyof ReviewContact, value: string) {
    setEdited((previous) => ({ ...previous, [field]: value }));
  }
  return { contact: { ...prefill, ...edited }, edit, hint, prefill, edited };
}

const fields = [
  { key: "name", label: "이름", type: "text", autoComplete: "name", max: 50 },
  { key: "phone", label: "휴대폰 번호", type: "tel", autoComplete: "tel", max: 20 },
  { key: "email", label: "이메일", type: "email", autoComplete: "email", max: 254 },
] as const;

function errorAttributes(field: Field, message?: string) {
  if (!message) return {};
  return { "aria-invalid": true, "aria-errormessage": "review-error-" + field };
}

function FieldIssue({ field, message }: { readonly field: Field; readonly message?: string }) {
  if (!message) return null;
  return <span id={"review-error-" + field} role="alert" className="mt-1 block text-sm text-fail">{message}</span>;
}

function ContactFields({ contact, edit, hint, issues, check }: ReturnType<typeof useContact> & {
  readonly issues: Issues;
  readonly check: (field: keyof ReviewContact) => void;
}) {
  return <section className="space-y-4">
    <div>
      <h2 className="text-lg font-bold">신청자 정보</h2>
      <p role="status" className="mt-1 text-sm leading-6 text-muted-strong">{hint}</p>
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map(({ key, label, type, autoComplete, max }) => (
        <div key={key} className="min-w-0 last:sm:col-span-2">
          <RegistrationField id={"review-" + key} label={label} required>
            <FieldInput id={"review-" + key} name={key} type={type} autoComplete={autoComplete}
              {...errorAttributes(key, issues[key])} onBlur={() => check(key)}
              maxLength={max} required value={contact[key]} onChange={(e) => edit(key, e.target.value)} />
            <FieldIssue field={key} message={issues[key]} />
          </RegistrationField>
        </div>
      ))}
    </div>
  </section>;
}

function ProfileFile({ file, choose, issue }: {
  readonly file: File | null;
  readonly choose: (file: File | null) => void;
  readonly issue?: string;
}) {
  return <section className="border-t border-border-soft pt-6">
    <h2 className="text-lg font-bold">프로필 PDF<RequiredMark /></h2>
    <p id="review-file-hint" className="mt-1 text-sm leading-6 text-muted-strong">25MB 이하 PDF 한 개를 선택해 주세요. 신청할 때 전송돼요.</p>
    <div className="mt-4 flex items-center gap-2">
      <label className="flex min-h-24 min-w-0 flex-1 cursor-pointer items-center justify-center gap-3 rounded-control border border-dashed border-brand/50 bg-brand-soft p-4 text-sm font-semibold text-brand focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand">
        <input id="review-file" aria-label="프로필 PDF 선택" aria-describedby="review-file-hint" type="file"
          accept=".pdf,application/pdf" className="sr-only" aria-required="true"
          {...errorAttributes("file", issue)} onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = "";
            if (selected) choose(selected);
          }} />
        {!file && <><FiUploadCloud aria-hidden className="size-6" />PDF 선택하기</>}
        {file && <>
          <FiFileText aria-hidden className="size-6 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 wrap-anywhere text-foreground">{file.name}</span>
            <span className="mt-1 block text-xs font-normal text-muted-strong">PDF · {Math.ceil(file.size / 1024).toLocaleString("ko-KR")} KB</span>
          </span>
          <span className="shrink-0">변경</span>
        </>}
      </label>
      {file && <button type="button" aria-label="PDF 삭제" className="grid size-11 shrink-0 place-items-center rounded-control hover:bg-surface"
        onClick={() => choose(null)}><FiX aria-hidden className="size-5" /></button>}
    </div>
    <FieldIssue field="file" message={issue} />
  </section>;
}

function Agreement({ id, title, children, issue, checked, update }: {
  readonly id: AgreementKey;
  readonly title: string;
  readonly children: string;
  readonly issue?: string;
  readonly checked: boolean;
  readonly update: (checked: boolean) => void;
}) {
  return <label className="flex cursor-pointer gap-3 py-2">
    <input type="checkbox" checked={checked} required id={"review-" + id} name={id} {...errorAttributes(id, issue)}
      onChange={(e) => update(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
    <span className="text-sm leading-6">
      <span className="block font-semibold">{title}<RequiredMark /></span>
      <span className="mt-0.5 block text-muted-strong">{children}</span>
      <FieldIssue field={id} message={issue} />
    </span>
  </label>;
}

function validate(contact: ReviewContact, file: File | null, privacy: boolean, ai: boolean): Issues {
  const issues: Issues = {};
  for (const { key } of fields) {
    const message = contactError(key, contact[key]);
    if (message) issues[key] = message;
  }
  if (!file) issues.file = "점검받을 프로필 PDF를 선택해 주세요.";
  if (!privacy) issues.privacy = consentErrors.privacy;
  if (!ai) issues.ai = consentErrors.ai;
  return issues;
}

export function ProfileReviewForm({ event, role, expectedMemberId, finish }: Props) {
  const applicant = useContact(role, expectedMemberId, finish);
  const submission = useProfileReviewSubmission({ eventId: event.id, expectedMemberId }, finish);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [checked, setChecked] = useState<Partial<ReviewContact>>();
  const [privacy, setPrivacy] = useState(false);
  const [ai, setAi] = useState(false);
  const issues: Issues = {};
  if (checked) Object.assign(issues, validate({ ...applicant.prefill, ...checked }, file, privacy, ai));
  if (fileError) issues.file = fileError;

  function check(field: keyof ReviewContact) {
    if (!checked || !(field in applicant.edited)) return;
    setChecked({ ...checked, [field]: applicant.edited[field] });
  }

  function choose(selected: File | null) {
    submission.changeFile();
    const error = selected && profileReviewPdfError(selected);
    setFileError(error ?? undefined);
    if (error) return setFile(null);
    setFile(selected);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submission.busy) return;
    if (submission.stage === "unconfirmed") return void submission.run();
    const { name, phone, email } = applicant.contact;
    const contact = { name: name.trim(), phone: phone.trim(), email: email.trim() };
    const first = Object.keys(validate(contact, file, privacy, ai))[0];
    setChecked(applicant.edited);
    if (first || !file) {
      document.getElementById("review-" + first)?.focus();
      return;
    }
    void submission.run({ ...contact, file, privacyAgreed: privacy, aiReviewAgreed: ai });
  }

  return <article className="mx-auto mt-3 max-w-[680px] rounded-card border border-border bg-card">
    <header className="border-b border-border-soft px-5 py-6 sm:px-8 sm:py-8">
      <p className="text-sm font-semibold text-brand">무료 점검 신청</p>
      <h1 className="mt-2 wrap-anywhere text-[clamp(22px,3.2vw,30px)] font-bold leading-snug tracking-[-0.03em]">{event.title}</h1>
      {event.registrationNotice && <p className="mt-4 whitespace-pre-line wrap-anywhere rounded-control bg-brand-soft p-4 text-sm leading-6">{event.registrationNotice}</p>}
    </header>
    <form noValidate onSubmit={submit} className="px-5 py-6 sm:p-8">
      <fieldset disabled={submission.stage !== "idle"} className="min-w-0 space-y-6">
        <ContactFields {...applicant} issues={issues} check={check} />
        <ProfileFile file={file} choose={choose} issue={issues.file} />
        <section className="border-t border-border-soft pt-6">
          <h2 className="mb-2 text-lg font-bold">신청 동의</h2>
          <Agreement id="privacy" checked={privacy} issue={issues.privacy} update={setPrivacy} title="개인정보 수집·이용 동의">이름, 휴대폰 번호, 이메일과 프로필 PDF를 신청 확인과 리포트 작성·안내에 사용합니다.</Agreement>
          <Agreement id="ai" checked={ai} issue={issues.ai} update={setAi} title="AI 프로필 점검 동의">프로필 PDF의 사진과 내용을 AI로 분석해 점검 리포트를 작성합니다.</Agreement>
        </section>
      </fieldset>
      {!Object.keys(issues).length && submission.message && <p role="alert" className="mt-4 rounded-control bg-fail-bg p-3 text-sm leading-6 text-fail">{submission.message}</p>}
      <PrimaryButton type="submit" disabled={submission.busy} aria-live="polite" className="mt-6 min-h-12 w-full">{submitLabel[submission.stage]}</PrimaryButton>
    </form>
  </article>;
}
