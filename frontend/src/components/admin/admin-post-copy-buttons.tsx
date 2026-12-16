"use client";

import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import { PiLinkSimple, PiMegaphoneSimple } from "react-icons/pi";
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

type CopyButtonProps = {
  label: string;
  getText: () => string;
  compact: boolean;
  icon: IconType;
};

function CopyButton({ label, getText, icon: Icon, compact }: CopyButtonProps) {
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

  if (compact) {
    return (
      <div className="relative">
        <button type="button" onClick={copy}
          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-control px-1 text-xs font-medium text-muted-strong transition-colors hover:bg-brand-soft hover:text-brand-strong active:bg-brand-soft-strong sm:gap-1.5 sm:px-2.5 sm:text-dense">
          <Icon aria-hidden size={17} className="max-[385px]:hidden" />
          {label}
        </button>
        <span role="status" className="absolute bottom-full left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-foreground px-2 py-1 text-xs text-white empty:sr-only">
          {feedback?.message}
        </span>
      </div>
    );
  }

  return (
    <AdminActionButton onClick={copy} aria-live="polite">
      {feedback && <span className="sr-only">{label} · </span>}
      {feedback?.message ?? label}
    </AdminActionButton>
  );
}

export function AdminPostCopyButtons({ post, compact = false }: { post: SharePost; compact?: boolean }) {
  if (post.status !== "PUBLISHED" && !post.sourceUrl) return null;
  const link = () => new URL(auditionPostRoutes.detail(post.id), window.location.origin);
  const buttons = (
    <>
      {typeof post.pay === "string" && (
        <CopyButton label="알림 문구 복사" compact={compact} icon={PiMegaphoneSimple} getText={() => alertText(post, link())} />
      )}
      <CopyButton label="링크 복사" compact={compact} icon={PiLinkSimple} getText={() => link().href} />
    </>
  );
  if (compact) return <div className="flex items-center sm:gap-1">{buttons}</div>;
  return buttons;
}
