"use client";

import { PRODUCER_DASHBOARD_PATH, PRODUCER_LOGIN_PATH } from "@/features/auth/producer-navigation";
import Image from "next/image";
import { PiArrowUpRightBold, PiEnvelopeSimple } from "react-icons/pi";
import Link from "next/link";
import { FeedbackLauncher } from "@/components/feedback/feedback-launcher";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuthSession } from "@/components/auth/auth-session";
import { NotificationBell } from "@/components/community/notification-bell";
import { LogoutButton } from "@/components/auth/logout-button";
import { actorPageRoutes } from "@/features/actor-pages/types";
import { applicantRoutes } from "@/features/applicants/routes";
import { TrackedLoginLink } from "@/components/analytics/tracked-login-link";
import { PolicyLinks } from "@/components/policies/policy-links";
import { AUDITION_ALERT_CHAT_URL, auditionPostRoutes } from "@/features/audition-posts/types";
import { eventRoutes } from "@/features/events/types";
import { showRoutes } from "@/features/shows/types";
import { SiteIcon } from "@/components/ui/site-icon";

const menuItems = [
  { key: "auditions", href: auditionPostRoutes.list(), label: "오디션" },
  { key: "shows", href: showRoutes.list, label: "무료 공연" },
  { key: "events", href: eventRoutes.list, label: "이벤트" },
  { key: "actors", href: actorPageRoutes.list(), label: "배우" },
  { key: "community", href: "/community", label: "커뮤니티" },
] as const;

export function NotebookHeader({ service = "applicant" }: { readonly service?: "applicant" | "producer" }) {
  const pathname = usePathname() ?? "/";
  const current = currentMenu(pathname);
  return <header className="notebook-header"><div className="notebook-container notebook-header-inner">
    <Link href="/" aria-label="예술in 홈" className="notebook-logo">
      <Image src="/images/yesulin-wordmark.png" alt="예술in" width={707} height={320}
        sizes="(max-width: 760px) 76px, 88px" priority />
    </Link>
    <nav aria-label="주요 메뉴" className="notebook-main-nav">{menuItems.map((item) => <Link key={item.key} href={item.href} aria-current={current === item.key ? "page" : undefined}>{item.label}</Link>)}</nav>
    <div className="notebook-account"><HeaderAccountLinks service={service} serviceLinkClassName="notebook-producer-link" /></div>
    <NotificationBell />
    <MobileNavigation key={pathname} current={current} service={service} />
  </div></header>;
}

function currentMenu(pathname: string): (typeof menuItems)[number]["key"] | undefined {
  if (pathname === "/community" || pathname.startsWith("/community/")) return "community";
  if (pathname.startsWith("/shows")) return "shows";
  if (pathname === "/events" || pathname.startsWith("/events/")) return "events";
  if (pathname === "/actors" || pathname.startsWith("/actors/") || pathname.startsWith("/actor-page/")) return "actors";
  if (pathname === "/auditions" || pathname.startsWith("/auditions/") || pathname.startsWith("/posts/")) return "auditions";
  return undefined;
}

function HeaderAccountLinks({ service, serviceLinkClassName }: { readonly service: "applicant" | "producer"; readonly serviceLinkClassName?: string }) {
  const { session } = useAuthSession();
  const producer = service === "producer";
  const homeLink = <Link href="/" className={serviceLinkClassName}>예술in 홈</Link>;
  if (session) return <>
    {session.role === "APPLICANT" && <Link href={applicantRoutes.home}>마이페이지</Link>}
    {session.role === "PRODUCER" && <Link href={PRODUCER_DASHBOARD_PATH}>공연사 대시보드</Link>}
    <LogoutButton />
    {producer && homeLink}
  </>;
  return <>
    <TrackedLoginLink href={producer ? PRODUCER_LOGIN_PATH : "/login"} analytics={{ entry_point: producer ? "producer_landing_header" : "landing_header", login_reason: producer ? "manage_production" : "account_access", actor_type: service, return_target: producer ? "producer_home" : "other" }}>로그인</TrackedLoginLink>
    {producer && homeLink}
    {!producer && <Link href="/producer-service" className={serviceLinkClassName}>기획사·제작사 서비스</Link>}
  </>;
}

function MobileNavigation({ current, service }: { readonly current?: string; readonly service: "applicant" | "producer" }) {
  const [open, setOpen] = useState(false);
  let menuLabel = "메뉴 열기";
  if (open) menuLabel = "메뉴 닫기";
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div ref={rootRef} className="notebook-mobile-navigation" onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
    <button ref={buttonRef} type="button" className="notebook-menu-toggle" aria-label={menuLabel} aria-expanded={open} aria-controls="notebook-mobile-menu" onClick={() => setOpen(!open)}><SiteIcon name={open ? "close" : "menu"} size={26} /></button>
    {open ? <nav id="notebook-mobile-menu" aria-label="모바일 주요 메뉴" className="notebook-mobile-menu" onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setOpen(false); }}>
      {menuItems.map((item) => <Link key={item.key} href={item.href} aria-current={current === item.key ? "page" : undefined}>{item.label}</Link>)}
      <div className="notebook-mobile-account"><HeaderAccountLinks service={service} /></div>
    </nav> : null}
  </div>;
}

type NotebookFooterProps = {
  readonly service?: "applicant" | "producer";
  readonly className?: string;
  readonly prefetchInfoLinks?: boolean;
};

export function NotebookFooter({ className = "", service = "applicant", prefetchInfoLinks }: NotebookFooterProps) {
  return <footer className={`notebook-footer ${className}`} data-service={service}>
    <div className="notebook-container">
      <div className="notebook-footer-top">
        <div className="notebook-footer-brand">
          <Link className="notebook-footer-logo" href="/" aria-label="예술in 홈">
            <Image src="/images/yesulin-wordmark.png" alt="예술in" width={707} height={320} />
          </Link>
          <p className="notebook-footer-slogan">예술의 문을 열다, 예술in</p>
        </div>
        <FooterHelp service={service} prefetchInfoLinks={prefetchInfoLinks} />
      </div>
      <div className="notebook-footer-bottom">
        <p>© 2026 예술in 프로젝트팀. All rights reserved.</p>
        <FooterPolicies service={service} prefetchInfoLinks={prefetchInfoLinks} />
      </div>
    </div>
    <FeedbackLauncher />
  </footer>;
}

const contactEmail = "contact@yesulin.art";

function FooterHelp({ service, prefetchInfoLinks }: NotebookFooterProps) {
  const about = <Link href="/about" prefetch={prefetchInfoLinks}>서비스 소개</Link>;
  if (service === "producer") return <nav aria-label="도움말·문의" className="notebook-footer-menu">
    <div>
      <h2>서비스 안내</h2>
      {about}
      <a href="#faq">자주 묻는 질문</a>
    </div>
    <div>
      <h2>고객 지원</h2>
      <SupportLinks showArrow />
    </div>
    <div className="notebook-collaboration">
      <h2>협업 문의</h2>
      <a href={`mailto:${contactEmail}`}><PiEnvelopeSimple aria-hidden size={19} />{contactEmail}</a>
    </div>
  </nav>;
  return <nav aria-label="도움말·문의" className="notebook-footer-links">
    {about}
    <Link href="/#faq">자주 묻는 질문</Link>
    <SupportLinks />
    <span className="notebook-email-address">{contactEmail}</span>
  </nav>;
}

function SupportLinks({ showArrow = false }: { readonly showArrow?: boolean }) {
  const arrow = showArrow && <PiArrowUpRightBold aria-hidden size={13} />;
  return <>
    <a href="https://pf.kakao.com/_pbTBX/chat" target="_blank" rel="noopener noreferrer" aria-label="카카오톡 문의 (새 창에서 열림)">카카오톡 문의{arrow}</a>
    <a href={AUDITION_ALERT_CHAT_URL} target="_blank" rel="noopener noreferrer" aria-label="공고 알림 (새 창에서 열림)">공고 알림{arrow}</a>
  </>;
}

function FooterPolicies({ service, prefetchInfoLinks }: NotebookFooterProps) {
  const links = <PolicyLinks includeConsent={false} includeContact={false} prefetch={prefetchInfoLinks} />;
  if (service !== "producer") return links;
  return <div className="notebook-footer-policies">
    {links}
    <Link href="/privacy/analytics" prefetch={prefetchInfoLinks}>방문 분석 안내</Link>
  </div>;
}
