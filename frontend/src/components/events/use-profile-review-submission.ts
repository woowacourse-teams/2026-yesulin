import { useEffect, useRef, useState } from "react";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { SafeUploadError } from "@/features/files/safe-upload";
import {
  getMyProfileReviewRegistration, PROFILE_REVIEW_NOTICE_VERSION, registerForProfileReview,
  uploadProfileReviewPdf, type ProfileReviewContext, type ProfileReviewReceipt,
} from "@/features/events/profile-review";
import { ReviewAccountChanged, type ReviewContact } from "@/features/events/profile-review-contact";

export type ReviewOutcome = ProfileReviewReceipt | "expired" | "forbidden" | "missing" | "closed" | "changed";

export function reviewBlock(error: unknown) {
  if (error instanceof ReviewAccountChanged) return "changed";
  if (!(error instanceof AuditionRequestError)) return;
  if (error.status === 401) return "expired";
  if (error.status === 403) return "forbidden";
  if (error.status === 404) return "missing";
  if (error.code === "EVENT_MEMBER_CHANGED" || error.code === "AUTH_MEMBER_CHANGED") return "changed";
  if (error.code === "EVENT_REGISTRATION_CLOSED") return "closed";
}

type Submission = ReviewContact & { file: File; privacyAgreed: boolean; aiReviewAgreed: boolean };
type Stage = "idle" | "uploading" | "submitting" | "checking" | "unconfirmed";
export const submitLabel: Record<Stage, string> = {
  idle: "무료 점검 신청하기", uploading: "PDF 올리는 중…", submitting: "신청 접수 중…",
  checking: "접수 확인 중…", unconfirmed: "접수 내역 다시 확인하기",
};

async function uploadWithDeadline(review: ProfileReviewContext, file: File, parent: AbortSignal) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(180_000)]);
  signal.throwIfAborted();
  let cancel!: () => void;
  const cancellation = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
  });
  try {
    const key = await Promise.race([uploadProfileReviewPdf(review, file, signal), cancellation]);
    signal.throwIfAborted();
    return key;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export function useProfileReviewSubmission(review: ProfileReviewContext, finish: (result: ReviewOutcome) => void) {
  const [stage, setStage] = useState<Stage>("idle");
  const [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);
  const uploaded = useRef<{ file: File; key: string } | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function changeFile() {
    uploaded.current = null;
    setMessage("");
  }

  async function confirm(signal: AbortSignal) {
    setStage("checking");
    try {
      const receipt = await getMyProfileReviewRegistration(review, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
      if (signal.aborted) return;
      if (receipt.id !== null) return finish(receipt);
      setMessage("접수 내역이 없어요. 입력 내용을 확인하고 다시 신청해 주세요.");
      setStage("idle");
    } catch (error) {
      if (signal.aborted) return;
      const block = reviewBlock(error);
      if (block) return finish(block);
      setMessage("접수 여부를 확인하지 못했어요. 다시 보내기 전에 신청 내역을 확인해 주세요.");
      setStage("unconfirmed");
    }
  }

  async function handleFailure(error: unknown, submitted: boolean, signal: AbortSignal) {
    if (signal.aborted) return;
    let cause = error;
    if (error instanceof SafeUploadError && error.stage === "UPLOAD_REQUEST") cause = error.cause;
    const block = reviewBlock(cause);
    if (block) return finish(block);
    if (cause instanceof AuditionRequestError) {
      if (cause.code === "EVENT_REGISTRATION_DUPLICATE") return confirm(signal);
      if (cause.code === "EVENT_PDF_UNAVAILABLE") {
        setMessage("PDF 점검 서버에 연결하지 못했어요. 잠시 후 같은 파일로 다시 신청해 주세요.");
        return;
      }
      if (cause.status === 400) {
        uploaded.current = null;
        setMessage("입력 내용과 PDF를 확인해 주세요. 파일이 손상됐거나 업로드 기한이 지났을 수 있어요.");
        return;
      }
    }
    if (submitted) return confirm(signal);
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return setMessage("PDF를 읽거나 올리는 시간이 초과됐어요. 다시 시도하거나 파일을 교체해 주세요.");
    }
    if (error instanceof SafeUploadError) return setMessage(error.message);
    setMessage("PDF를 올리지 못했어요. 잠시 후 다시 신청해 주세요.");
  }

  async function send({ file, ...fields }: Submission, signal: AbortSignal) {
    let submitted = false;
    try {
      if (uploaded.current?.file !== file) {
        setStage("uploading");
        const key = await uploadWithDeadline(review, file, signal);
        if (signal.aborted) return;
        uploaded.current = { file, key };
      }
      setStage("submitting");
      submitted = true;
      const receipt = await registerForProfileReview(review, {
        ...fields, uploadKey: uploaded.current.key, noticeVersion: PROFILE_REVIEW_NOTICE_VERSION,
      }, AbortSignal.any([signal, AbortSignal.timeout(60000)]));
      if (!signal.aborted) finish(receipt);
    } catch (error) {
      if (!signal.aborted) setStage("idle");
      await handleFailure(error, submitted, signal);
    }
  }

  async function run(input?: Submission) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setMessage("");
    try {
      if (stage === "unconfirmed") return await confirm(controller.signal);
      if (input) await send(input, controller.signal);
    } finally {
      pending.current = null;
    }
  }

  const busy = stage !== "idle" && stage !== "unconfirmed";
  return { busy, stage, message, changeFile, run };
}
