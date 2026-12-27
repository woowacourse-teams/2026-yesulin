"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PRODUCER_STATS_AS_OF_DATE, PRODUCER_STATS_PERIOD, producerStats } from "./producer-landing-content";
import styles from "./producer-stats.module.css";

const format = new Intl.NumberFormat("ko-KR");
const initialRuns = producerStats.map(() => 0);
const threshold = 0.58;
const frames = 20;
const replayLabel = "숫자 애니메이션 다시 보기";

export function ProducerStats() {
  const { grid, replay, heading, runs } = useStatMotion();
  return <section className={styles.stats} aria-labelledby="producer-stats">
    <div className={styles.header}>
      <div className={styles.heading}>
        <h2 id="producer-stats" ref={heading} tabIndex={-1}>숫자로 보는 예술in</h2>
        <button type="button" ref={replay} hidden className={styles.replay} aria-label={replayLabel} title={replayLabel}>
          <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
            <path d="M3.5 4v5.5H9M4 9a8.5 8.5 0 1 1 .45 7.15" />
          </svg>
        </button>
      </div>
      <StatDate />
    </div>
    <dl ref={grid} className={styles.grid}>
      {producerStats.map(({ label, period, value, unit }, i) => <div key={label}>
        <dt><span>{period}</span> {label}</dt>
        <dd className="num">
          <span className="sr-only">{format.format(value)}{unit} 이상</span>
          <span aria-hidden="true" className={styles.number}>
            <StatNumber key={runs[i]} animate={runs[i] > 0} value={value} delay={i * 150} />
          </span>
          <small aria-hidden="true">{unit}</small>
        </dd>
      </div>)}
    </dl>
  </section>;
}

function StatDate() {
  const { from, to } = PRODUCER_STATS_PERIOD;
  return <p className="num">
    <time dateTime={PRODUCER_STATS_AS_OF_DATE}>{PRODUCER_STATS_AS_OF_DATE.replaceAll("-", ". ")}.</time> 기준
    <span className={styles.period}>30일 집계 기간{" "}
      <time dateTime={from}>{from.slice(5).replace("-", ". ")}.</time> – <time dateTime={to}>{to.slice(5).replace("-", ". ")}.</time>
    </span>
  </p>;
}

function useStatMotion() {
  const grid = useRef<HTMLDListElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [runs, setRuns] = useState(initialRuns);

  useEffect(() => {
    const button = replay.current;
    if (!button || !grid.current || !supportsMotion()) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = observeNumbers(grid.current, reduced, index => {
      setRuns(prev => prev.map((run, i) => run + Number(i === index)));
    });
    function restart() {
      stop();
      setRuns(prev => prev.map(run => run + 1));
    }
    function onPreferenceChange() {
      if (!button) return;
      if (reduced.matches && document.activeElement === button) heading.current?.focus({ preventScroll: true });
      button.hidden = reduced.matches;
      stop();
      setRuns(initialRuns);
    }
    button.hidden = reduced.matches;
    button.addEventListener("click", restart);
    reduced.addEventListener("change", onPreferenceChange);
    return () => {
      stop();
      button.removeEventListener("click", restart);
      reduced.removeEventListener("change", onPreferenceChange);
    };
  }, []);
  return { grid, replay, heading, runs };
}

function supportsMotion() {
  return typeof IntersectionObserver === "function" && typeof Element.prototype.animate === "function"
    && typeof window.matchMedia === "function";
}

function observeNumbers(grid: HTMLElement, reduced: MediaQueryList, start: (index: number) => void) {
  if (reduced.matches) return () => {};
  const numbers = Array.from(grid.querySelectorAll<HTMLElement>("." + styles.number));
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const number = entry.target as HTMLElement;
      if (!entry.isIntersecting || entry.intersectionRatio < threshold || !number.dataset.pending) continue;
      observer.unobserve(number);
      delete number.dataset.pending;
      start(numbers.indexOf(number));
    }
  }, { threshold });
  for (const number of numbers) {
    number.dataset.pending = "true";
    observer.observe(number);
  }
  return () => {
    observer.disconnect();
    numbers.forEach(number => { delete number.dataset.pending; });
  };
}

function StatNumber({ value, delay, animate }: { value: number; delay: number; animate: boolean }) {
  const [rolling, setRolling] = useState(animate);
  const columns = useMemo(() => buildColumns(value), [value]);
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!rolling || !element.current) return;
    const strips = element.current.querySelectorAll("." + styles.strip);
    const animations = columns.map(({ motion }, i) => strips[i].animate(motion, {
      duration: 1650, delay, easing: "cubic-bezier(.22,.48,.43,.94)", fill: "both",
    }));
    const last = animations[animations.length - 1];
    last.onfinish = () => setRolling(false);
    return () => {
      last.onfinish = null;
      animations.forEach(animation => animation.cancel());
    };
  }, [columns, delay, rolling]);

  if (!rolling) return <>{format.format(value)}+</>;
  return <span ref={element}>
    {columns.map(({ digit, text }, i) => <span key={i} className={styles.cell}>
      {digit}<span className={styles.mask}><span className={styles.strip}>{text}</span></span>
    </span>)}+
  </span>;
}

function buildColumns(value: number) {
  const final = format.format(value);
  const samples = Array.from({ length: frames + 1 }, (_, step) => {
    const progress = 1 - (1 - step / frames) ** 1.8;
    let sample = Math.floor(value * progress);
    if (step === frames - 1) sample = value - 1;
    return format.format(sample).padStart(final.length);
  });
  return Array.from(final, (digit, index) => ({ digit, ...buildReel(samples, index) }));
}

function buildReel(samples: string[], index: number) {
  const chars: string[] = [];
  const motion = samples.map((sample, i) => {
    if (sample[index] !== chars.at(-1)) chars.push(sample[index]);
    return { offset: i / frames, transform: `translateY(-${(chars.length - 1) * 100}%)` };
  });
  return { text: chars.join("\n"), motion };
}
