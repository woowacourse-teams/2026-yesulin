"use client";

import { useEffect, useRef, useState } from "react";
import { PRODUCER_STATS_AS_OF_DATE, producerStats } from "./producer-landing-content";
import styles from "./producer-landing.module.css";

const COUNT_UP_DURATION_MS = 1000;
const numberFormat = new Intl.NumberFormat("ko-KR");

export function ProducerStats() {
  const { listRef, progress } = useStatCountUp();

  return <section className={styles.stats} aria-labelledby="producer-stats"><div className={styles.wrap}>
    <div className={styles.statsHeader}>
      <h2 id="producer-stats" className={styles.statsTitle}>배우들이 오디션을 찾는 곳</h2>
      <span className={styles.statDate}><time dateTime={PRODUCER_STATS_AS_OF_DATE}>{PRODUCER_STATS_AS_OF_DATE.replaceAll("-", ".")}</time> 기준</span>
    </div>
    <dl ref={listRef} className={styles.statGrid}>{producerStats.map(({ label, value, unit, period }) => <div key={label} className={styles.stat}>
      <dt>
        {label}
        {period && <span className={styles.statDate}>
          <time dateTime={period.from}>{period.from.slice(5).replaceAll("-", ".")}</time>–<time dateTime={period.to}>{period.to.slice(5).replaceAll("-", ".")}</time>
        </span>}
      </dt>
      <dd>
        <span className="sr-only">{numberFormat.format(value)}+{unit}</span>
        <span aria-hidden="true" className={styles.statFinalValue}>{numberFormat.format(value)}+<span className={styles.statUnit}>{unit}</span></span>
        <span aria-hidden="true" className={styles.statAnimatedValue}>{numberFormat.format(Math.round(value * progress))}+<span className={styles.statUnit}>{unit}</span></span>
      </dd>
    </div>)}</dl>
  </div></section>;
}

function useStatCountUp() {
  const listRef = useRef<HTMLDListElement>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !canAnimate(list)) return;
    return observeCountUp(list, setProgress);
  }, []);
  return { listRef, progress };
}

function canAnimate(list: HTMLDListElement) {
  return typeof IntersectionObserver === "function"
    && typeof requestAnimationFrame === "function"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && list.getBoundingClientRect().top >= window.innerHeight;
}

function observeCountUp(list: HTMLDListElement, update: (progress: number) => void) {
  let cancelAnimation: (() => void) | undefined;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting || cancelAnimation) return;
    observer.disconnect();
    cancelAnimation = startCountUp(update);
  });
  observer.observe(list);
  list.dataset.countUp = "ready";
  return () => {
    delete list.dataset.countUp;
    observer.disconnect();
    cancelAnimation?.();
  };
}

function startCountUp(update: (progress: number) => void) {
  const start = performance.now();
  let frame = requestAnimationFrame(advance);
  function advance(timestamp: number) {
    const elapsed = Math.min((timestamp - start) / COUNT_UP_DURATION_MS, 1);
    update(1 - (1 - elapsed) ** 3);
    if (elapsed < 1) frame = requestAnimationFrame(advance);
  }
  return () => cancelAnimationFrame(frame);
}
