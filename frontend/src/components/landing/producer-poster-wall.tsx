"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { PiArrowUpRightBold, PiPauseFill, PiPlayFill } from "react-icons/pi";
import { ModalShell } from "@/components/auditions/modal-shell";
import { FallbackImage } from "@/components/ui/fallback-image";
import { SiteIcon } from "@/components/ui/site-icon";
import { auditionPostRoutes } from "@/features/audition-posts/types";
import { landingPosters } from "./landing-posters";
import styles from "./producer-poster-wall.module.css";

const posters = [138, 123, 147, 154, 156, 85, 107, 143, 73, 137, 122, 97]
  .flatMap(id => landingPosters.filter(poster => poster.id === id));
const directions: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
const wrap = (value: number) => (value % posters.length + posters.length) % posters.length;

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!preference) return;
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener?.("change", update);
    return () => preference.removeEventListener?.("change", update);
  }, []);
  return reducedMotion;
}

function usePosterStrip(paused: boolean, reducedMotion: boolean) {
  const strip = useRef<HTMLUListElement>(null);
  const offset = useRef(0);
  const pitch = useRef(200);
  const manualFrame = useRef(0);
  const drag = useRef<{ id: number; x: number; start: number } | null>(null);
  const dragged = useRef(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");

  function position(next: number) {
    if (!strip.current) return;
    offset.current = wrap(next);
    Array.from(strip.current.children).forEach((tile, index) => {
      const shift = wrap(index - offset.current + 1) - 1 - index;
      (tile as HTMLElement).style.transform = `translate3d(${shift * 100}%,0,0)`;
    });
  }

  function stopShift() {
    cancelAnimationFrame(manualFrame.current);
    manualFrame.current = 0;
  }

  function shift(delta: number) {
    stopShift();
    const start = offset.current;
    if (reducedMotion) return position(start + delta);
    const time = performance.now();
    function slide(now: number) {
      const progress = Math.max(0, Math.min(1, (now - time) / 360));
      position(start + delta * (1 - (1 - progress) ** 3));
      if (progress === 1) return stopShift();
      manualFrame.current = requestAnimationFrame(slide);
    }
    manualFrame.current = requestAnimationFrame(slide);
  }

  useEffect(() => {
    const list = strip.current;
    if (!list) return;
    const measure = () => { pitch.current = list.firstElementChild?.getBoundingClientRect().width || 200; };
    measure();
    position(-Math.min(list.clientWidth * .075, 90) / pitch.current);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      stopShift();
    };
  }, []);

  useEffect(() => {
    if (!strip.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(strip.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || hovering || paused || focused) return;
    let last = performance.now();
    let frame = requestAnimationFrame(advance);
    function advance(now: number) {
      const distance = Math.min(60, Math.max(0, now - last)) * .033;
      if (!drag.current && !manualFrame.current) position(offset.current + distance / pitch.current);
      last = now;
      frame = requestAnimationFrame(advance);
    }
    return () => cancelAnimationFrame(frame);
  }, [visible, hovering, paused, focused]);

  function startDrag(event: PointerEvent<HTMLUListElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    stopShift();
    dragged.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, start: offset.current };
    (event.target as Element).setPointerCapture?.(event.pointerId);
  }

  function move(event: PointerEvent<HTMLUListElement>) {
    const point = drag.current;
    if (point?.id !== event.pointerId) return;
    const dx = point.x - event.clientX;
    if (!dragged.current && Math.abs(dx) < 7) return;
    dragged.current = true;
    event.currentTarget.dataset.dragging = "true";
    position(point.start + dx / pitch.current);
  }

  function endDrag(event: PointerEvent<HTMLUListElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
  }

  function focus(button: HTMLButtonElement, index: number) {
    if (!button.matches(":focus-visible") || !strip.current) return;
    stopShift();
    setFocused(true);
    const { width, left, right } = strip.current.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    if (bounds.left >= left + width * .065 && bounds.right <= right - width * .065) return;
    position(index - (width - bounds.width) / (2 * pitch.current));
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = directions[event.key];
    if (!step) return;
    event.preventDefault();
    const next = strip.current?.children[wrap(index + step)];
    next?.querySelector("button")?.focus({ preventScroll: true });
  }

  const handlers = {
    ref: strip, onPointerDown: startDrag, onPointerMove: move, onPointerUp: endDrag,
    onPointerCancel: endDrag, onLostPointerCapture: endDrag, onBlur: () => setFocused(false),
    onPointerEnter: (event: PointerEvent) => setHovering(event.pointerType === "mouse"),
    onPointerLeave: () => setHovering(false),
  };
  return { handlers, focus, navigate, shift, dragged };
}

type Choose = (delta: number) => void;

type PlaybackProps = {
  readonly paused: boolean;
  readonly reducedMotion: boolean;
  readonly toggle: () => void;
  readonly shift: Choose;
};

function Playback({ paused, reducedMotion, toggle, shift }: PlaybackProps) {
  let label = "포스터 자동 재생 일시정지";
  let title = "포스터 움직임 멈추기";
  let Icon = PiPauseFill;
  if (paused) {
    label = "포스터 자동 재생";
    title = "포스터 움직임 재개";
    Icon = PiPlayFill;
  }
  if (reducedMotion) title = "동작 줄이기 설정으로 자동 재생이 꺼져 있어요";
  return <div role="group" className={styles.controls} aria-label="포스터 흐름 조절">
    <button type="button" className={`${styles.icon} disabled:opacity-50`} aria-label={label} title={title}
      aria-pressed={paused} disabled={reducedMotion} onClick={toggle}><Icon size={21} aria-hidden /></button>
    <button type="button" className={styles.icon} aria-label="이전 포스터로 이동" onClick={() => shift(-1)}><SiteIcon name="previous" /></button>
    <button type="button" className={styles.icon} aria-label="다음 포스터로 이동" onClick={() => shift(1)}><SiteIcon name="next" /></button>
  </div>;
}

function PosterViewer({ index, change, close }: { index: number; change: Choose; close: () => void }) {
  const title = useId();
  const start = useRef<number | null>(null);
  const poster = posters[index];
  useEffect(() => {
    function navigate(event: globalThis.KeyboardEvent) {
      if (!directions[event.key]) return;
      event.preventDefault();
      change(directions[event.key]);
    }
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  }, [change]);

  function swipe(event: PointerEvent) {
    if (!event.isPrimary || start.current === null) return;
    const distance = start.current - event.clientX;
    start.current = null;
    if (Math.abs(distance) > 40) change(Math.sign(distance));
  }

  function beginSwipe(event: PointerEvent) {
    if (!event.isPrimary) return;
    start.current = event.clientX;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  return <ModalShell open onClose={close} labelledBy={title} className={`public-theme ${styles.dialog}`} scrimClassName="bg-[#0c1320]/75">
    <div className={styles.heading}>
      <h3 id={title} aria-live="polite">{poster.caption}</h3>
      <button type="button" className={styles.icon} aria-label="포스터 닫기" onClick={close}><SiteIcon name="close" /></button>
    </div>
    <div className={styles.large} onPointerDown={beginSwipe} onPointerUp={swipe} onPointerCancel={() => { start.current = null; }}>
      <FallbackImage src={poster.image} alt={`${poster.title} 포스터`} fill sizes="(max-width: 560px) 95vw, 530px" draggable={false} />
    </div>
    <div className={styles.navigation}>
      <div className={styles.controls}>
        <button type="button" className={styles.icon} aria-label="이전 포스터" onClick={() => change(-1)}><SiteIcon name="previous" /></button>
        <span className={styles.counter}>{index + 1} / {posters.length}</span>
        <button type="button" className={styles.icon} aria-label="다음 포스터" onClick={() => change(1)}><SiteIcon name="next" /></button>
      </div>
      <a href={auditionPostRoutes.detail(poster.id)} target="_blank" rel="noopener noreferrer" aria-label="공고 보기 (새 창)">
        공고 보기<PiArrowUpRightBold size={17} aria-hidden />
      </a>
    </div>
  </ModalShell>;
}

export function ProducerPosterWall() {
  const [selected, setSelected] = useState<number | null>(null);
  const [manuallyPaused, setManuallyPaused] = useState(false);
  const reducedMotion = useReducedMotion();
  const paused = manuallyPaused || reducedMotion;
  const belt = usePosterStrip(paused || selected !== null, reducedMotion);
  function change(delta: number) {
    setSelected(current => wrap((current ?? 0) + delta));
  }

  return <section id="posters" className={styles.wall} aria-labelledby="poster-title">
    <div className={styles.intro}>
      <div>
        <h2 id="poster-title">예술in에 올라온 공연들</h2>
        <p>포스터를 눌러 크게 보고 오디션 공고도 확인해 보세요.</p>
      </div>
      <Playback paused={paused} reducedMotion={reducedMotion} toggle={() => setManuallyPaused(value => !value)} shift={belt.shift} />
    </div>
    <ul className={styles.strip} aria-label="공연 포스터 모음" {...belt.handlers}>
      {posters.map((poster, index) => <li key={poster.id}>
        <button type="button" aria-label={`${poster.caption} 포스터 크게 보기`} aria-haspopup="dialog"
          onFocus={event => belt.focus(event.currentTarget, index)}
          onKeyDown={event => belt.navigate(event, index)}
          onClick={event => {
            if (belt.dragged.current && event.detail) return;
            event.currentTarget.focus({ preventScroll: true });
            setSelected(index);
          }}>
          <FallbackImage src={poster.image} alt="" fill sizes="(max-width: 1100px) 168px, 230px" draggable={false} />
        </button>
      </li>)}
    </ul>
    {selected !== null && <PosterViewer index={selected} change={change} close={() => setSelected(null)} />}
  </section>;
}
