"use client";

import type { ReactNode } from "react";
import { PiCheckBold } from "react-icons/pi";
import { SiteIcon } from "@/components/ui/site-icon";
import { betaIncludes, producerFaqs } from "./producer-landing-content";
import landing from "./producer-landing.module.css";
import styles from "./producer-ending.module.css";

export function ProducerEnding({ children }: { readonly children: ReactNode }) {
  return <>
    <BetaPrice />
    <ProducerFaq />
    <section id="start" ref={observeStage} className={`${landing.wrap} ${styles.stage}`} aria-labelledby="producer-final">
      <h2 id="producer-final">다음 공연의 배우, <span>예술in에서 찾아보세요</span></h2>
      <div className={styles.actions}>{children}</div>
    </section>
  </>;
}

function BetaPrice() {
  return <section id="price" className={`${landing.wrap} ${styles.price}`} aria-labelledby="producer-price">
    <div>
      <h2 id="producer-price" className={landing.sectionTitle}>베타 기간에는 <em className={landing.marker}>무료예요</em></h2>
      <p className={styles.cost}><b>0</b>원</p>
      <p className={landing.sectionNote}>요금제가 생기면 미리 알려 드려요.</p>
    </div>
    <ul>{betaIncludes.map(item => <li key={item}><PiCheckBold aria-hidden="true" />{item}</li>)}</ul>
  </section>;
}

function ProducerFaq() {
  return <section id="faq" className={`${landing.wrap} ${styles.faq}`} aria-labelledby="producer-faq">
    <h2 id="producer-faq" className={landing.sectionTitle}>자주 묻는 질문</h2>
    {producerFaqs.map(({ question, answer }) => <details key={question} name="producer-answers">
      <summary>{question}<SiteIcon name="plus" size={22} /><SiteIcon name="minus" size={22} /></summary>
      <p>{answer}</p>
    </details>)}
  </section>;
}

function observeStage(stage: HTMLElement | null) {
  if (!stage || typeof IntersectionObserver === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  stage.dataset.curtain = "closed";
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    stage.dataset.curtain = "open";
    observer.disconnect();
  }, { threshold: 0.24 });
  observer.observe(stage);
  return () => observer.disconnect();
}
