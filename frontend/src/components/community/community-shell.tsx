import type { ReactNode } from "react";
import { NotebookFooter, NotebookHeader } from "@/components/landing/notebook-site-layout";

export function CommunityShell({ children }: { readonly children: ReactNode }) {
  return <div className="public-notebook community-app">
    <a className="notebook-skip" href="#main">본문으로 바로가기</a>
    <NotebookHeader />
    <main id="main" className="community-main"><div className="community-column">{children}</div></main>
    <NotebookFooter />
  </div>;
}

export function CommunitySubbar({ children }: { readonly children: ReactNode }) {
  return <div className="community-subbar">{children}</div>;
}
