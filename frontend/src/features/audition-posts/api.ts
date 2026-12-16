import { OPENCHAT_COUNTED_PREFIX, recordOpenChatVisit, releaseOpenChatVisit, reserveOpenChatVisit } from "./openchat-visit";
import { request } from "@/features/auditions/api-client";
import { parsePostRecommendations } from "./recommendations";
import { auditionPostApiPaths, type AuditionPost, type AuditionPostPage, type PostRecommendations, type AuditionPostQuery } from "./types";

export function getAuditionPosts(query: AuditionPostQuery, size?: number): Promise<AuditionPostPage> {
  return request<AuditionPostPage>(auditionPostApiPaths.list(query, size));
}

function reserveView(key: string) {
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
  } catch {
    return true;
  }
  return true;
}

function releaseView(key: string) {
  try { sessionStorage.removeItem(key); } catch { return; }
}

const pendingViews = new Map<string, Promise<boolean>>();

export async function recordAuditionPostView(postId: number, openChatKey?: string): Promise<boolean> {
  const requestKey = `${postId}:${openChatKey ?? ""}`;
  const pending = pendingViews.get(requestKey);
  if (pending) return pending;
  const sending = sendView(postId, openChatKey);
  pendingViews.set(requestKey, sending);
  try {
    return await sending;
  } finally {
    pendingViews.delete(requestKey);
  }
}

async function sendView(postId: number, openChatKey?: string) {
  const key = `yesulin:audition-post-viewed:${postId}`;
  if (!reserveView(key)) {
    if (openChatKey) await recordOpenChatVisit({ kind: "post", id: String(postId), dedupKey: openChatKey });
    return false;
  }
  const visitKey = openChatKey && OPENCHAT_COUNTED_PREFIX + openChatKey;
  const countVisit = Boolean(visitKey && reserveOpenChatVisit(visitKey));
  try {
    if (countVisit && openChatKey && visitKey) await sendKakaoView(postId, openChatKey, visitKey);
    if (!countVisit) await request<void>(auditionPostApiPaths.view(postId), { method: "POST" });
    return true;
  } catch (cause) {
    if (countVisit && visitKey) releaseOpenChatVisit(visitKey);
    releaseView(key);
    throw cause;
  }
}

async function sendKakaoView(postId: number, openChatKey: string, visitKey: string) {
  let sourceHandled = false;
  await request<void>(auditionPostApiPaths.view(postId, true), { method: "POST" }, (headers) => {
    sourceHandled = headers.get("X-Audition-View-Source") === "kakao";
  });
  if (sourceHandled) return;
  releaseOpenChatVisit(visitKey);
  await recordOpenChatVisit({ kind: "post", id: String(postId), dedupKey: openChatKey }).catch(() => undefined);
}

export function getAuditionPost(postId: number | string): Promise<AuditionPost> {
  return request<AuditionPost>(auditionPostApiPaths.detail(postId));
}

export async function getPostRecommendations(postId: number): Promise<PostRecommendations | null> {
  const result = await request<unknown>(auditionPostApiPaths.recommendations(postId));
  return parsePostRecommendations(result);
}
