# 공고 상세 인기·마감 임박 추천 평가

작업 ID `2026-12-16-auditionpost-recommendations` · 평가일 2026-12-16 · 공고 v1 · [PR #684](https://github.com/woowacourse-teams/2026-yesulin/pull/684)

이 기록의 최초 게시 PR은 #684다. 이력의 `PENDING`은 PR 생성 전 당시의 값으로 보존한다.

당시 구현의 검증 기록이다. 배포 호환·추천 API·집계 수정의 현재 근거는 [후속 평가](./2026-12-16-auditionpost-recommendations-followup.md)에 있다.

기준은 [공개 상세 원문 흐름](../flows/public-detail-original-view.md), 공개 공고 목록 계약과 PostHog 분석 계약이다.

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 결과 |
| --- | --- | --- | --- | --- | --- |
| R01 | 정렬과 페이지 | 공개·분야·마감 조건 적용 후 실제 누적 조회 내림차순과 동점 순서 유지 | 저장소 및 MSW에서 동점·페이지·모집·분야 확인. 임시 Spring + H2 서버에 실제 GET 200 | 예 | PASS |
| R02 | 추천 후보 선정 | 자기 공고·마감·두 목록 간 중복 제외. 장르 우선·부족·0건 처리 | recommendations.test.ts에서 자기 공고·목록 중복·분야 부족·부분 실패 확인 | 예 | PASS |
| R03 | 반응형과 접근성 | PC 두 영역, 모바일 마감 제목 위 카드 및 키보드 조작, 모집 중 본문 아래 | 로컬 합성 공고 4가지 화면 확인. 320px에서 3개, 펼치기와 원문 포커스, 1,440px의 낮은 창에서 마지막 마감 링크 이동 확인 | 예 | PASS |
| R04 | 상세 회귀 | 본문 SSR·메타데이터·조회수·다운로드·원문 뷰어와 기존 302/404 유지 | 정상 SSR 초기 HTML의 단일 h1·본문·정규 공고 주소 확인. 기존 원문 뷰어·숨김 리다이렉트·첨부·SEO 테스트 | 예 | PASS |
| R05 | 노출과 클릭 | 실제 영역·행 노출과 클릭을 유형·순위·원문 상태로 구분하고 중복 제거 | 가시성 기준과 숨은 행 브라우저 구조 확인. PostHog 모의 SDK에서 노출 중복 제거 및 영역·순위 연결 확인 | 예 | PASS |
| R06 | 도달과 지원 경로 | 올바른 대상 상세가 표시될 때 도달로 기록하며 분류된 지원 경로 클릭 연결 | 모의 SDK에서 정확한 대상과 영역, 클릭 ID, 추천 도달 중복 방지와 확인된 양식만 후속 기록 검증 | 예 | PASS |
| R07 | 장애와 분석 경계 | 추천 실패에도 상세 유지. 내부·테스트·거부 처리와 민감 값 제외 | server.test.ts의 인기 503 격리. 650ms 제한 코드 확인. 테스트 공고 제외와 철회 이후 전송 차단 테스트 | 예 | PASS |
| R08 | 미사용 변경 | 변경 항목·설정·의존성·문서의 사용 여부 확인 | 독립 평가 1회. 미사용 파일·코드·설정·의존성·옛 문서 없음 | 예 | PASS |
| R09 | 운영 수신 | 운영 PostHog 이벤트와 차트 쿼리 확인 | 실제 배포 후 이벤트 수신 및 쿼리 확인 | 예 | UNVERIFIED |
| R10 | 서비스 성능 | 추천 조회가 운영 상세 응답 시간에 주는 영향 확인 | 목록 요청 응답의 실제 분포와 상세 TTFB 측정 | 예 | UNVERIFIED |

## 검증 내역

- Java 25에서 공고 관련 Gradle 테스트 183건 및 Checkstyle 통과. 임시 서버에서 `GET /api/v1/public/audition-posts?sort=popular&size=5`가 200과 목록 응답을 반환했다.
- Node 24에서 전체 Vitest 1,363건, lint, Next.js 프로덕션 빌드 통과. PostHog 운영·개발 대시보드 생성 스크립트 dry-run을 확인했다.
- 합성 공고로 PC와 모바일의 모집 중·마감 화면을 확인했다. 추천 URL의 canonical은 원래 상세 주소를 유지했다.
- 운영 PostHog 실제 이벤트 유입과 HogQL 실행, MySQL 운영 정렬 비용과 상세 응답 성능은 미확인이다.

## 독립 평가

Claude CLI를 사용할 수 없어 별도 Codex 평가자가 읽기 전용으로 1회 검토했다. 미사용 변경은 없었다.

- 필수 PASS 8 / FAIL 0 / UNVERIFIED 2 / N/A 0. 검증률 8/10.
- 발견 2 / 해결 2 / 미해결 0 / P0 0 · P1 0 · P2 1 · P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 2 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 기록 PR은 PENDING.

| 문제 ID | 심각도 · 유형 · 유입 · 경로 | 최초 확정 · 해결 | 조치 · 상태 |
| --- | --- | --- | --- |
| 2026-12-16-auditionpost-recommendations-F01 | P2 · FLOW · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T13:40:32+09:00 · 2026-12-16T13:42:52+09:00 | 사이드바 스크롤 컨테이너 안에서 카드 높이 보존. 낮은 창에서 마지막 마감 공고 이동 성공. FIXED |
| 2026-12-16-auditionpost-recommendations-F02 | P3 · CODE · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T13:42:52+09:00 · 2026-12-16T13:43:43+09:00 | 기존 WAU 첫 타일을 유지하고 추천 차트를 뒤에 배치. 대시보드 dry-run 출력에서 순서를 대조했다. FIXED |

| 사건 ID | 문제 ID | 종류 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-16-auditionpost-recommendations-F01 | CONFIRMED | 2026-12-16T13:40:32+09:00 | 제한 높이와 내부 카드 overflow의 배치 점검 · PENDING |
| E02 | 2026-12-16-auditionpost-recommendations-F01 | FIXED | 2026-12-16T13:42:52+09:00 | 1,440px 화면에서 사이드바 높이 제한과 마지막 링크 클릭 확인 · PENDING |
| E03 | 2026-12-16-auditionpost-recommendations-F02 | CONFIRMED | 2026-12-16T13:42:52+09:00 | 추천 차트가 첫 타일로 들어가 기존 핵심 WAU 순서 변경 · PENDING |
| E04 | 2026-12-16-auditionpost-recommendations-F02 | FIXED | 2026-12-16T13:43:43+09:00 | 운영 대시보드 dry-run에서 WAU 첫 타일과 추천 후순위 확인 · PENDING |
