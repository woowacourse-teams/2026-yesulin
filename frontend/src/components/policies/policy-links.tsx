import Link from "next/link";
import type { ComponentProps } from "react";
import { AnalyticsSettingsButton } from "@/components/analytics/analytics-settings-button";

export type FooterNavigation = Pick<ComponentProps<typeof Link>, "prefetch" | "target" | "rel" | "title" | "aria-description">;

type PolicyLinksProps = FooterNavigation & { readonly includeConsent?: boolean };

export function PolicyLinks({ includeConsent, ...navigation }: PolicyLinksProps) {
  return <nav aria-label="정책 및 분석 설정" className="notebook-footer-policies">
    <Link href="/terms" {...navigation}>이용약관</Link>
    <Link href="/privacy" {...navigation}>개인정보 처리방침</Link>
    {includeConsent && <Link href="/privacy/consents" {...navigation}>개인정보 동의문</Link>}
    <AnalyticsSettingsButton />
    <Link href="/privacy/analytics" {...navigation}>방문 분석 안내</Link>
  </nav>;
}
