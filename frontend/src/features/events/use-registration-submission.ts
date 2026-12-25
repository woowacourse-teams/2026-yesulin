import { useEffect, useRef, useState } from "react";
import { AuditionRequestError } from "@/features/auditions/api-client";
import { registerForEvent } from "./api";
import type { EventRegistrationWrite } from "./types";

type Submission = EventRegistrationWrite & { readonly requestId: string };

export type RegistrationRecovery = {
  readonly submission: Submission;
  readonly uncertain: boolean;
  readonly message: string | null;
  readonly canRetry: boolean;
};

function failureKind(cause: unknown) {
  if (!(cause instanceof AuditionRequestError)) return "unknown";
  if (cause.status === 502 && cause.code === "EVENT_PHOTO_UNAVAILABLE") return "rolledBack";
  if (cause.status === 500 && cause.code === "EVENT_REGISTRATION_SAVE_FAILED") return "rolledBack";
  if (cause.status === 408 || cause.status === 429 || cause.status >= 500) return "unknown";
  return "rejected";
}

function submissionOf(write: EventRegistrationWrite): Submission {
  return {
    ...write,
    activityFields: [...write.activityFields],
    careers: write.careers.map((career) => ({ ...career })),
    requestId: crypto.randomUUID(),
  };
}

export function useRegistrationSubmission(
  eventId: number,
  onDone: () => void,
  onHoldChange?: (hold: boolean) => void,
) {
  const active = useRef<AbortController | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recovery, setRecovery] = useState<RegistrationRecovery | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function handleFailure(cause: unknown, submission: Submission) {
    const kind = failureKind(cause);
    const uncertain = kind === "unknown" || recovery?.uncertain === true;
    let message = null;
    if (kind !== "unknown" && cause instanceof AuditionRequestError) message = cause.message;
    if (kind === "rejected" && !uncertain) {
      setRecovery(null);
      setError(message);
      onHoldChange?.(false);
      return;
    }
    setRecovery({ submission, uncertain, message, canRetry: kind !== "rejected" });
  }

  async function send(submission: Submission) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    onHoldChange?.(true);
    setSubmitting(true);
    setError(null);
    try {
      await registerForEvent(eventId, submission, controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) handleFailure(cause, submission);
      return;
    } finally {
      if (active.current === controller) {
        active.current = null;
        setSubmitting(false);
      }
    }
    if (controller.signal.aborted) return;
    setRecovery(null);
    onDone();
  }

  function start(write: EventRegistrationWrite) {
    if (active.current || recovery) return;
    if (typeof globalThis.crypto?.randomUUID !== "function") {
      setError("신청 번호를 만들 수 없어요. 최신 브라우저에서 신청해 주세요.");
      return;
    }
    void send(submissionOf(write));
  }

  function retry() {
    if (recovery?.canRetry) void send(recovery.submission);
  }

  function edit() {
    if (active.current) return;
    setRecovery(null);
    onHoldChange?.(false);
  }

  return { submitting, recovery, error, setError, start, retry, edit };
}
