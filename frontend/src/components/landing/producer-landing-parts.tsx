"use client";

import Image from "next/image";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PiArrowCounterClockwise } from "react-icons/pi";
import { sampleApplicants } from "./producer-landing-content";
import styles from "./producer-landing.module.css";

const decisions = [
  { id: "fail", label: "불합격" },
  { id: "hold", label: "보류" },
  { id: "pass", label: "합격" },
] as const;
type Decision = (typeof decisions)[number];
type Applicant = (typeof sampleApplicants)[number];
const total = sampleApplicants.length;

function useSampleReview() {
  const [votes, setVotes] = useState<Decision[]>([]);
  const lastChange = useRef(-Infinity);

  function judge(decision: Decision) {
    const now = performance.now();
    if (votes.length >= total || now - lastChange.current < 310) return;
    lastChange.current = now;
    setVotes([...votes, decision]);
  }

  function restore(count: number) {
    lastChange.current = -Infinity;
    setVotes(votes.slice(0, count));
  }
  return { votes, judge, restore };
}

const DemoContext = createContext<ReturnType<typeof useSampleReview> | null>(null);

function useDemo() {
  const demo = useContext(DemoContext);
  if (!demo) throw new Error("심사 체험은 DemoProvider 안에서만 사용할 수 있습니다.");
  return demo;
}

export function DemoProvider({ children }: { readonly children: ReactNode }) {
  const demo = useSampleReview();
  const count = demo.votes.length;
  const next = sampleApplicants[count];
  return <DemoContext value={demo}>
    {children}
    <span role="status" aria-atomic="true" className="sr-only">
      {lastResult(demo.votes)} 심사 {count} / {total}.
      {next && `현재 지원자 ${next.name}`}{!next && "심사를 마쳤어요."}
    </span>
  </DemoContext>;
}

function lastResult(votes: readonly Decision[]) {
  if (!votes.length) return "";
  return `${sampleApplicants[votes.length - 1].name} · ${votes[votes.length - 1].label}`;
}

export function ScreeningPreview() {
  const { votes } = useDemo();
  return <div className={styles.auditionDemo} role="group" aria-label="지원자 세 명 심사 체험">
    <div className={styles.roster}>
      <div className={styles.between}>
        <h3>지원자 명단</h3><span className={styles.rosterCount}>심사 {votes.length} / {total}</span>
      </div>
      <div className={styles.meter} aria-hidden="true"><i style={{ width: `${votes.length / total * 100}%` }} /></div>
      <ApplicantList compact />
    </div>
    <div className={styles.hint} aria-hidden="true" data-started={votes.length > 0}>
      직접 심사해 보세요
      <svg width="94" height="67" viewBox="0 0 94 67" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M2 4C56 -1 89 22 73 61M62 46L73 61L90 50" />
      </svg>
    </div>
    <div className={styles.demoFront}>
      <DecisionCard />
      <p className={styles.safeguard}>체험 결과는 저장되거나 전송되지 않아요.</p>
    </div>
  </div>;
}

function progressLabel(vote: Decision | undefined, current: boolean) {
  if (vote) return vote;
  if (current) return { id: "now", label: "검토 중" };
  return { id: "waiting", label: "대기" };
}

export function ApplicantList({ compact = false }: { readonly compact?: boolean }) {
  const { votes } = useDemo();
  let list = styles.files;
  let row = styles.file;
  if (compact) {
    list = styles.rosterList;
    row = styles.actorLine;
  }
  return <ol className={list}>
    {sampleApplicants.map((person, index) => {
      const current = votes.length === index;
      const status = progressLabel(votes[index], current);
      return <li key={person.name} className={row} data-current={current}>
        <Image className={styles.avatar} src={person.photo} alt="" width={50} height={50} />
        <div><strong>{person.name}</strong><small>{person.role}</small></div>
        <span className={styles.status} data-color={status.id}>{status.label}</span>
      </li>;
    })}
  </ol>;
}

export function DecisionCard() {
  const { votes, judge, restore } = useDemo();
  const person = sampleApplicants[votes.length];
  const card = useRef<HTMLDivElement>(null);
  const focusAfterChange = useRef(false);

  useLayoutEffect(() => {
    if (!focusAfterChange.current) return;
    focusAfterChange.current = false;
    card.current?.querySelector<HTMLButtonElement>("[data-vote='hold'], [data-restart]")?.focus({ preventScroll: true });
  }, [votes.length]);

  function undoTo(count: number) {
    focusAfterChange.current = !person || count === 0;
    restore(count);
  }

  return <div ref={card} className={styles.decisionCard}>
    <div className={styles.between}><h3>1차 서류 심사</h3><span className={styles.sampleTag}>체험용</span></div>
    {person && <>
      <ApplicantProfile key={person.name} person={person} />
      <div className={styles.judgeButtons} role="group" aria-label={`${person.name} 심사 결과 선택`}>
        {decisions.map(decision => <button key={decision.id} type="button" data-vote={decision.id} onClick={() => {
          focusAfterChange.current = votes.length === total - 1;
          judge(decision);
        }}>{decision.label}</button>)}
      </div>
    </>}
    {!person && <ReviewResults votes={votes} restart={() => undoTo(0)} />}
    <div className={styles.verdictNote}>
      {!votes.length && <span>판정을 누르면 다음 지원서가 열려요</span>}
      {votes.length > 0 && <>
        <span className={styles.status} data-color={votes.at(-1)?.id}>{lastResult(votes)}</span>
        <button className={styles.undo} type="button" onClick={() => undoTo(votes.length - 1)}>
          <PiArrowCounterClockwise aria-hidden size={16} />되돌리기
        </button>
      </>}
    </div>
  </div>;
}

function ApplicantProfile({ person }: { person: Applicant }) {
  return <div className={styles.cardContent}>
    <Image src={person.photo} alt="" width={220} height={220} sizes="(max-width: 600px) 110px, 211px" />
    <div><b>{person.name}</b><p>{person.role}</p><small>{person.credit}</small></div>
  </div>;
}

function ReviewResults({ votes, restart }: { votes: readonly Decision[]; restart: () => void }) {
  return <div className={styles.results}>
    <h4>세 명의 심사를 마쳤어요</h4>
    <div className={styles.resultCounts}>
      {decisions.map(({ id, label }) => <span key={id} data-color={id}>
        {label} <b>{votes.filter(vote => vote.id === id).length}</b>
      </span>)}
    </div>
    <button className={styles.restart} type="button" data-restart onClick={restart}>다시 체험하기</button>
  </div>;
}
