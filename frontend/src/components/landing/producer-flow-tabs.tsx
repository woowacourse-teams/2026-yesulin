"use client";

import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react";
import { PiArrowRight } from "react-icons/pi";
import { ApplicantList, DecisionCard } from "./producer-landing-parts";
import styles from "./producer-landing.module.css";

const steps = [
  { title: "공고 올리기", text: "작품과 모집 배역, 마감일을 담아 공고를 올리면 배우들이 바로 확인할 수 있어요." },
  { title: "지원서 모으기", text: "메일로 받은 PDF를 심사함에 직접 올리세요. 예술in에 공고를 올리지 않은 작품도 괜찮아요." },
  { title: "심사하기", text: "한 명씩 보며 합격, 보류, 불합격을 기록하세요. 첫 화면에서 하던 심사를 이어서 체험할 수 있어요." },
];

function scrollRange(section: HTMLElement) {
  const stage = section.firstElementChild as HTMLElement;
  const distance = section.offsetHeight - stage.offsetHeight;
  if (distance <= 0) return;
  const offset = parseFloat(getComputedStyle(stage).top);
  if (!Number.isFinite(offset)) return;
  return { distance, start: section.getBoundingClientRect().top - offset };
}

function useFlowSteps() {
  const section = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");

  function activate(index: number, focus: boolean) {
    setActive(index);
    const tab = section.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index];
    if (focus) tab?.focus({ preventScroll: true });
    return tab;
  }

  function select(index: number) {
    const tab = activate(index, true);
    if (!section.current) return;
    const range = scrollRange(section.current);
    if (!range) return tab?.scrollIntoView?.({ block: "nearest" });
    const top = window.scrollY + range.start + range.distance * [0, 0.49, 0.93][index];
    window.scrollTo({ top, behavior: "instant" });
  }

  const syncScroll = useEffectEvent(() => {
    if (!section.current) return;
    const range = scrollRange(section.current);
    if (!range) return;
    const progress = Math.max(0, -range.start / range.distance);
    const index = Math.min(steps.length - 1, Math.floor(progress * steps.length));
    if (active !== index) activate(index, section.current.contains(document.activeElement));
  });

  useEffect(() => {
    if (!window.matchMedia) return;
    const compact = window.matchMedia("(max-width: 980px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function resize() {
      let axis: "vertical" | "horizontal" = "vertical";
      if (compact.matches) axis = "horizontal";
      setOrientation(axis);
      syncScroll();
    }
    const frame = window.requestAnimationFrame(resize);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", syncScroll, { passive: true });
    reduced.addEventListener("change", resize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", syncScroll);
      reduced.removeEventListener("change", resize);
    };
  }, []);

  return { section, active, orientation, select };
}

function tabIndexFor(current: boolean) {
  if (current) return 0;
  return -1;
}

export function ProducerFlowTabs() {
  const { section, active, orientation, select } = useFlowSteps();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const stage = section.current?.firstElementChild;
    if (!stage || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    }, { threshold: 0.25 });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [section]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const last = steps.length - 1;
    const moves: Record<string, number> = {
      ArrowUp: active - 1, ArrowLeft: active - 1, ArrowDown: active + 1, ArrowRight: active + 1, Home: 0, End: last,
    };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    select((moves[event.key] + steps.length) % steps.length);
  }

  return <section ref={section} className={styles.flow} id="flow" aria-labelledby="producer-flow">
    <div className={`${styles.wrap} ${styles.flowLayout}`}>
      <div className={styles.flowCopy}>
        <h2 id="producer-flow" className={styles.sectionTitle}>배우 모집과 서류 심사,<br /> 이렇게 진행해요</h2>
        <div className={styles.flowNav} role="tablist" aria-label="오디션 진행 예시" aria-orientation={orientation} onKeyDown={move}>
          {steps.map((step, i) => <button key={step.title} type="button" role="tab" id={`producer-step-${i}`}
            aria-selected={i === active} tabIndex={tabIndexFor(i === active)} aria-controls="producer-step-panel" onClick={() => select(i)}>
            <span className={styles.stepNum}>{i + 1}</span><strong>{step.title}</strong><small>{step.text}</small>
          </button>)}
        </div>
        <p className={styles.flowMobileCopy}>{steps[active].text}</p>
      </div>
      <div className={styles.flowPreview}>
        <div key={active} className={styles.flowPanel} data-play={visible} role="tabpanel" tabIndex={0}
          id="producer-step-panel" aria-labelledby={`producer-step-${active}`}>
          {active === 0 && <PostScreen />}
          {active === 1 && <ApplicantsScreen />}
          {active === 2 && <ReviewScreen />}
          {active < steps.length - 1 && <button type="button" className={styles.sampleAction} onClick={() => select(active + 1)}>
            {active === 0 && "지원서 모아보기"}{active === 1 && "한 명씩 심사해 보기"}<PiArrowRight aria-hidden />
          </button>}
        </div>
      </div>
    </div>
  </section>;
}

function PostScreen() {
  return <>
    <div className={styles.between}><h3>새 오디션 공고</h3><span className={styles.sampleTag}>작성 예시</span></div>
    <div className={styles.fieldSample}><b>공연명</b><div><em className={styles.typing}>창작뮤지컬 〈오늘도, 온에어〉</em></div></div>
    <div className={styles.fieldSample}><b>분야</b><div>
      <span>연극</span><span className={styles.chosen}>뮤지컬</span><span>퍼포먼스</span><span>단원</span>
    </div></div>
    <div className={styles.fieldPair}>
      <div className={styles.fieldSample}><b>모집 배역</b><div>앨리스, 앙상블</div></div>
      <div className={styles.fieldSample}><b>마감일</b><div>1월 15일 (금)</div></div>
    </div>
  </>;
}

function ApplicantsScreen() {
  return <>
    <div className={styles.between}><h3>PDF 심사함</h3><span className={styles.sampleTag}>지원서 예시</span></div>
    <p className={styles.panelNote}>오늘도, 온에어　·　지원자 3명</p>
    <ApplicantList />
  </>;
}

function ReviewScreen() {
  return <>
    <DecisionCard />
    <p className={styles.safeguard}>예시 심사 결과는 저장되거나 전송되지 않아요.</p>
  </>;
}
