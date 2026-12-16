"use client";

import { useEffect, useState } from "react";
import type { AdminAuditionPost } from "@/features/admin/types";
import { OPENCHAT_SOURCE } from "@/features/audition-posts/openchat-reminder-tag";
import { auditionPostRoutes } from "@/features/audition-posts/types";
import { AdminActionButton } from "./admin-shell";

type SharePost = Pick<AdminAuditionPost, "id" | "status" | "sourceUrl" | "category" | "title" | "pay" | "deadlineText">;

function alertText(post: SharePost, link: URL) {
  link.searchParams.set("src", OPENCHAT_SOURCE);
  return [
    "🔔 예술in 오디션 공고 알림 · 1건",
    "",
    `[${post.category}] ${post.title}`,
    `페이: ${post.pay.trim() || "미기재"} | 마감: ${post.deadlineText.trim() || "미기재"}`,
    "자세히 보기",
    link.href,
  ].join("\n");
}

function CopyButton({ label, getText }: { label: string; getText: () => string }) {
  const [feedback, setFeedback] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(getText());
      setFeedback({ message: "복사됨" });
    } catch {
      setFeedback({ message: "복사 실패" });
    }
  }

  return (
    <AdminActionButton onClick={copy} aria-live="polite">
      {feedback && <span className="sr-only">{label} · </span>}
      {feedback?.message ?? label}
    </AdminActionButton>
  );
}

export function AdminPostCopyButtons({ post }: { post: SharePost }) {
  if (post.status !== "PUBLISHED" && !post.sourceUrl) return null;
  const link = () => new URL(auditionPostRoutes.detail(post.id), window.location.origin);
  return (
    <>
      {typeof post.pay === "string" && <CopyButton label="알림 문구 복사" getText={() => alertText(post, link())} />}
      <CopyButton label="링크 복사" getText={() => link().href} />
    </>
  );
}
