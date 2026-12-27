"use client";

import { useState } from "react";
import { PiArrowRight, PiChatCircleFill, PiCheckBold } from "react-icons/pi";
import { sampleApplicants } from "./producer-landing-content";
import styles from "./producer-landing.module.css";

const benefits = [
  {
    title: "메일로 받은 PDF를 한곳에",
    description: "받아둔 파일을 한 번에 올리세요. 지원자별로 원본과 심사 메모를 함께 볼 수 있어요.",
    preview: PdfPreview,
  },
  {
    title: "배우 오픈채팅에 공고 공유",
    description: "운영팀이 배우 오픈채팅에 공유해요. 배우들은 링크로 공고를 바로 확인할 수 있어요.",
    preview: ChatPreview,
  },
  {
    title: "합격자 명단에서 바로 일정 배정",
    description: "PDF 심사함에서 합격자를 골라 오디션 날짜와 시간을 배정하세요. 결과와 일정은 직접 안내해 주세요.",
    preview: SchedulePreview,
  },
];

export function ProducerPerks() {
  const [active, setActive] = useState(0);
  const Preview = benefits[active].preview;
  return <section className={`${styles.wrap} ${styles.perks}`} aria-labelledby="producer-perks">
    <h2 id="producer-perks" className={styles.sectionTitle}>시간이 오래 걸리던 일부터<br /> 하나씩 줄였어요</h2>
    <div className={styles.benefits}>
      <div className={styles.benefitList}>
        {benefits.map((item, i) => <button key={item.title} type="button" className={styles.benefit}
          aria-pressed={i === active} aria-controls="producer-preview" onFocus={() => setActive(i)} onClick={() => setActive(i)}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setActive(i); }}>
          <span><strong>{item.title}</strong><small>{item.description}</small></span><PiArrowRight aria-hidden size={26} />
        </button>)}
      </div>
      <div className={styles.benefitScene} role="group" aria-label="기능별 미리보기" id="producer-preview">
        <div className={styles.mini} key={active}><Preview /></div>
      </div>
    </div>
  </section>;
}

function PdfPreview() {
  return <>
    <div className={styles.miniIntro}>
      <div className={styles.paperLogo}>PDF</div>
      <div><h3>지원서 {sampleApplicants.length}건</h3><small>심사함 예시</small></div>
    </div>
    {sampleApplicants.map(({ name }) => <div key={name} className={styles.miniLine}>
      <b>{name}_지원서.pdf</b><PiCheckBold aria-hidden size={18} />
    </div>)}
  </>;
}

function ChatPreview() {
  return <>
    <div className={styles.miniIntro}>
      <div className={styles.chatShot}><PiChatCircleFill aria-hidden size={26} /></div>
      <div><h3>예술in 오디션 알림</h3><small>오픈채팅 공유 예시</small></div>
    </div>
    <div className={styles.chatBubble}>
      <b>창작뮤지컬 〈오늘도, 온에어〉</b><br />앨리스와 앙상블을 모집합니다.<br />1월 15일까지 지원해 주세요.
      <span>오디션 공고 보기 →</span>
    </div>
  </>;
}

function SchedulePreview() {
  const groups = [["앨리스 역", "13:00"], ["앨리스 역", "14:30"], ["앙상블", "16:00"]];
  return <>
    <div className={styles.miniIntro}>
      <div className={styles.calendarMark}>23</div>
      <div><h3>1월 23일 오디션</h3><small>시간 배정 예시</small></div>
    </div>
    {groups.map(([role, time], i) => <div className={styles.miniLine} key={time}>
      <b>{role}</b><span>{i + 1}조</span><time>{time}</time>
    </div>)}
  </>;
}
