const deadlineMs = { lookup: 15_000, contact: 10_000, upload: 180_000, submit: 60_000, profileImport: 60_000 };

function abortReason(signal: AbortSignal) {
  return signal.reason ?? new DOMException("신청 요청 중단", "AbortError");
}

function reviewController() {
  const controller = new AbortController();
  const { signal } = controller;
  if (typeof signal.throwIfAborted !== "function") {
    signal.throwIfAborted = () => {
      if (signal.aborted) throw abortReason(signal);
    };
  }
  return controller;
}

export async function withReviewDeadline<T>(
  parent: AbortSignal, stage: keyof typeof deadlineMs, run: (signal: AbortSignal) => Promise<T>,
) {
  if (parent.aborted) throw abortReason(parent);
  const controller = reviewController();
  let stop!: (reason: unknown) => void;
  const interrupted = new Promise<never>((_, reject) => {
    stop = (reason) => {
      reject(reason);
      controller.abort(reason);
    };
  });
  const cancel = () => stop(abortReason(parent));
  parent.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop(new DOMException("신청 응답 시간 초과", "TimeoutError")), deadlineMs[stage]);
  try {
    const result = await Promise.race([run(controller.signal), interrupted]);
    controller.signal.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
  }
}
