import Link from "next/link";
import { adminAuditionPostRoutes } from "@/features/admin/audition-posts";

const TABS = [
  { value: "posts", label: "전체 공고", href: adminAuditionPostRoutes.list },
  { value: "owners", label: "회원 연결", href: adminAuditionPostRoutes.owners },
  { value: "companies", label: "공연사 정보", href: adminAuditionPostRoutes.companies },
  { value: "edit-requests", label: "수정 요청", href: adminAuditionPostRoutes.editRequests },
] as const;

/** 공고 목록, 가입 회원 연결, 공연사 공개 정보와 정보 수정 요청을 오간다. */
export function AdminAuditionPostTabs({ current }: { readonly current: (typeof TABS)[number]["value"] }) {
  return (
    <nav aria-label="공고 보기" className="flex flex-wrap justify-between gap-x-2 border-b border-border sm:justify-start sm:gap-x-8">
      {TABS.map((tab) => (
        <Link
          key={tab.value}
          href={tab.href}
          aria-current={current === tab.value && "page"}
          className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent text-dense font-semibold text-muted-strong transition-colors hover:text-foreground aria-[current=page]:border-brand aria-[current=page]:font-bold aria-[current=page]:text-brand-strong sm:min-h-12 sm:text-[15px]"
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
