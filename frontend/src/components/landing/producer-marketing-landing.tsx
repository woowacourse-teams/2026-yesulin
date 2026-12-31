import Link from "next/link";
import { TrackedLoginLink } from "@/components/analytics/tracked-login-link";
import { PRODUCER_LOGIN_PATH } from "@/features/auth/producer-navigation";
import { NotebookFooter, NotebookHeader } from "./notebook-site-layout";
import { ProducerEnding } from "./producer-ending";
import { ProducerFlowTabs } from "./producer-flow-tabs";
import { PRODUCER_KAKAO_CHAT_URL } from "./producer-landing-content";
import { DemoProvider, ScreeningPreview } from "./producer-landing-parts";
import { ProducerPerks } from "./producer-perks";
import { ProducerPosterWall } from "./producer-poster-wall";
import { ProducerStats } from "./producer-stats";
import styles from "./producer-landing.module.css";

export function ProducerMarketingLanding() {
  return <div className={`public-notebook ${styles.page}`}>
    <a className="notebook-skip" href="#main">본문으로 바로가기</a>
    <NotebookHeader service="producer" />
    <main id="main">
      <DemoProvider>
        <Hero />
        <ProducerStats />
        <ProducerFlowTabs />
      </DemoProvider>
      <ProducerPerks />
      <ProducerPosterWall />
      <ProducerEnding><StartButtons /></ProducerEnding>
    </main>
    <NotebookFooter service="producer" />
  </div>;
}

function Hero() {
  return <section className={styles.hero} aria-labelledby="producer-hero">
    <div className={`${styles.wrap} ${styles.heroInner}`}>
      <div className={styles.heroCopy}>
        <h1 id="producer-hero">오디션 공고부터 <span>배우 심사까지, <em className={styles.marker}>한곳에서</em></span></h1>
        <p className={styles.heroDescription}>
          <span>공고를 올려 배우들에게 오디션을 알리세요.</span>{" "}
          <span>메일로 받은 PDF도 직접 올려 심사할 수 있어요.</span>
        </p>
        <StartButtons />
        <LoginPrompt />
      </div>
      <ScreeningPreview />
    </div>
  </section>;
}

function LoginPrompt() {
  return <p className={styles.signIn}>이미 계정이 있다면{" "}
    <TrackedLoginLink href={PRODUCER_LOGIN_PATH} analytics={{
      entry_point: "producer_landing_hero", login_reason: "manage_production",
      actor_type: "producer", return_target: "producer_home",
    }}>로그인</TrackedLoginLink>
  </p>;
}

function StartButtons() {
  return <div className={styles.heroActions}>
    <Link className={`${styles.btn} ${styles.primary}`} href="/signup">무료로 시작하기</Link>
    <a className={`${styles.btn} ${styles.secondary}`} href={PRODUCER_KAKAO_CHAT_URL}
      target="_blank" rel="noopener noreferrer" aria-label="카카오톡으로 문의 (새 창에서 열림)">카카오톡으로 문의</a>
  </div>;
}
