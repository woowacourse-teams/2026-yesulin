"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useAuthSession } from "@/components/auth/auth-session";
import { ANALYTICS_READY_EVENT } from "@/features/analytics/consent";
import {
  captureSiteVisit, isSiteVisitExcluded, refreshProductContext, startProductAnalytics,
} from "@/features/analytics/product-analytics";

export function ProductAnalyticsProvider() {
  const pathname = usePathname();
  const { session, sessionReady } = useAuthSession();
  const previous = useRef<string | null | undefined>(undefined);
  const lastSiteVisit = useRef<string | null>(null);
  useEffect(() => {
    if (!sessionReady) return;
    const credential = session?.credential ?? null;
    if (previous.current !== undefined && previous.current !== credential) refreshProductContext();
    previous.current = credential;
    void startProductAnalytics().then(ready => {
      if (ready) window.dispatchEvent(new Event(ANALYTICS_READY_EVENT));
    });
  }, [session?.credential, sessionReady]);

  useEffect(() => {
    if (lastSiteVisit.current === pathname) return;
    lastSiteVisit.current = null;
    if (!sessionReady || !pathname || isSiteVisitExcluded(pathname)) return;
    return observeSiteVisit(() => { lastSiteVisit.current = pathname; });
  }, [pathname, sessionReady]);
  return null;
}

function observeSiteVisit(onSent: () => void) {
  let active = true;
  let sent = false;
  const record = () => {
    if (!active || sent) return;
    sent = captureSiteVisit();
    if (sent) onSent();
  };
  window.addEventListener(ANALYTICS_READY_EVENT, record);
  record();
  if (!sent) void startProductAnalytics().then(record);
  return () => {
    active = false;
    window.removeEventListener(ANALYTICS_READY_EVENT, record);
  };
}
