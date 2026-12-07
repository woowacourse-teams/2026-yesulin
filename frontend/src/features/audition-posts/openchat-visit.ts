import { isAnalyticsEnabled, readAnalyticsConsent } from "@/features/analytics/consent";
import { request } from "@/features/auditions/api-client";
import { isOpenChatSource, isReminderCampaign, REMINDER_CAMPAIGN_PARAM } from "./openchat-reminder-tag";

export const OPENCHAT_COUNTED_PREFIX = "yesulin:openchat-counted:v1:";
const pendingVisits = new Map<string, Promise<void>>();

export type OpenChatVisitTarget = {
  readonly kind: "post" | "otr";
  readonly id: string;
  readonly dedupKey?: string;
};

/** OTR 경유 링크와 가져온 공고 링크가 같은 브라우저 표시를 사용한다. */
export function openChatPostKey(postId: string, sourceUrl: string | null): string {
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl);
      const otrId = url.searchParams.get("vid");
      if (url.hostname === "otr.co.kr" && otrId && /^[0-9]{1,30}$/.test(otrId)) return `otr:${otrId}`;
    } catch {
      // 원문 주소를 읽지 못하면 공고 번호를 사용한다.
    }
  }
  return `post:${postId}`;
}

/** 서버에는 방문자 정보 없이 증가 요청만 보낸다. 실패하면 브라우저 표시를 지워 다음 방문에서 다시 시도한다. */
export async function recordOpenChatVisit({ kind, id, dedupKey }: OpenChatVisitTarget): Promise<void> {
  const key = `${OPENCHAT_COUNTED_PREFIX}${dedupKey ?? `${kind}:${id}`}`;
  const pending = pendingVisits.get(key);
  if (pending) return pending;
  const sending = sendVisit(kind, id, key);
  pendingVisits.set(key, sending);
  try {
    await sending;
  } finally {
    pendingVisits.delete(key);
  }
}

export function reserveOpenChatVisit(key: string): boolean {
  if (!isAnalyticsEnabled(readAnalyticsConsent())) return false;
  try {
    if (window.localStorage.getItem(key)) return false;
    window.localStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}

export function releaseOpenChatVisit(key: string) {
  try { window.localStorage.removeItem(key); } catch { return; }
}

async function sendVisit(kind: OpenChatVisitTarget["kind"], id: string, key: string): Promise<void> {
  if (!reserveOpenChatVisit(key)) return;
  try {
    const resource = kind === "post" ? "audition-posts" : "otr";
    await request<void>(`/v1/public/${resource}/${encodeURIComponent(id)}/openchat-visits`, {
      method: "POST",
      signal: AbortSignal.timeout(1_500),
    });
  } catch (cause) {
    releaseOpenChatVisit(key);
    throw cause;
  }
}

export function cleanOpenChatSource(postId: string) {
  const url = new URL(window.location.href);
  if (url.pathname !== `/posts/${postId}` || !isOpenChatSource(url.searchParams.get("src"))) return;
  url.searchParams.delete("src");
  const campaigns = url.searchParams.getAll(REMINDER_CAMPAIGN_PARAM);
  if (campaigns.length === 1 && isReminderCampaign(campaigns[0])) url.searchParams.delete(REMINDER_CAMPAIGN_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}
