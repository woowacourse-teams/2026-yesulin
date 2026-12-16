# 공고 추천 배포 호환과 성과 측정 평가

작업 ID `2026-12-16-auditionpost-recommendations-followup` · 평가일 2026-12-16 · 공고 v2 · [PR #684](https://github.com/woowacourse-teams/2026-yesulin/pull/684)

이 기록의 최초 게시 PR은 #684다. 이력의 `PENDING`은 PR 생성 전 당시의 값으로 보존한다.

| ID | 흐름과 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 결과 |
| --- | --- | --- | --- | --- | --- |
| R01 | 환경별 활성화와 구 백엔드 호환 | 기본 비활성. 직접 인기순 주소도 기존 목록을 사용하고 기존 상세 유지 | 플래그 off와 구 API 400 테스트. 로컬 목록 200과 최신 첫 페이지 canonical 확인 | 예 | PASS |
| R02 | 노출·클릭 시각이 날짜 범위를 넘음 | 노출 진입당 최대 한 번. 다른 진입의 클릭과 섞지 않음 | 최초 노출 기준 그룹과 시간 조건 검토. 두 환경 PostHog 영역·순위 쿼리 실행 | 예 | PASS |
| R03 | 추천 지연·과도한 조회 | 본문 SSR 우선, 카드에 필요한 필드만 조회, 인덱스 추가 없음 | H2 저장소 테스트와 로컬 HTTP 청크 확인. 제목·본문 수신 후 추천 링크가 도착함 | 예 | PASS |
| R04 | 마감 공고를 본 뒤 다른 공고 탐색 | 첫 상세가 마감인 세션에서 30분 이내 후속 공고 상세 조회 여부 집계 | 운영·개발 PostHog 실제 SQL 실행. 방문 수·조회·미조회 및 두 비율 열 확인 | 예 | PASS |
| R05 | 정렬과 조회 표시 불일치 | 인기순 카드에 실제 조회수 표시 | 추정치가 있는 공고에서 실제 값 0을 표시하는 카드 테스트와 정렬·페이지 테스트 | 예 | PASS |
| R06 | 가운데 버튼으로 새 탭 이동 | 해당 영역 클릭이 한 번 기록되고 기존 링크 동작 유지 | 실제 auxclick 이벤트로 가운데 클릭 한 번과 우클릭 제외, 기본 동작 유지 확인 | 예 | PASS |
| R07 | 기존 상세와 추천 실패 | 원문 SSR, 메타데이터, 조회·다운로드 보존. 마감·숨김·현재 공고·중복 제외 | 브라우저에서 PC·모바일 모집 중·마감 4조합 및 펼치기·원문 포커스 확인. 상세 canonical과 기존 테스트 통과 | 예 | PASS |
| R08 | 미사용 코드·설정·문서 | 변경 부분 사용처 확인 | 독립 평가. 교체한 테스트의 현재 근거는 이 평가서로 안내. 임시 HTTP 테스트 서버는 변경에서 제외 | 예 | PASS |
| R09 | PostHog 차트 게시 | 운영·개발에 탐색률·클릭률·순위 클릭률·지원 전환 표 노출 | 두 핵심 대시보드에 차트 4개씩 게시하고 실제 타일과 환경 필터 확인 | 예 | PASS |
| R10 | 배포 후 운영 수신 및 운영 DB 응답 시간 | 신규 데이터로 비율과 추천 성과 확인 | 현 브랜치의 기능과 마감 상태 이벤트 배포 이후 확인 | 예 | UNVERIFIED |

## 검증 내역

- Java 25 공고 테스트 185건 및 Checkstyle 통과. 새 projection에서 우선 분야, 날짜, 숨김 공고, 원문 및 중복 제외와 첫 이미지 조회를 검증했다.
- 프론트 전체 Vitest, ESLint, TypeScript 검사, Next.js 배포 빌드를 검증했다. 이후 메타데이터 폴백의 표적 테스트 22건을 통과했다.
- 로컬 브라우저 PC에서 본문 880px와 사이드바 280px를 확인했다. 모바일에서는 모집 중 상세의 본문 아래 추천과 마감 상세의 제목 위 3개·5개 펼치기·원문 포커스를 확인했다.
- [운영 마감 공고 탐색률](https://us.posthog.com/project/695875/insights/8HW9Bj2x?dashboard=2275484)과
  [개발 마감 공고 탐색률](https://us.posthog.com/project/695875/insights/6icOVShb?dashboard=2275526)을 게시했다.
  선택 기간에 첫 상세 상태가 수집된 방문을 센다. 해당 방문이 없으면 비율은 빈 값이다.

## 독립 평가

별도 평가자가 흐름과 변경 사용처를 읽기 전용으로 1회 검토했다.

- 필수 PASS 9 / FAIL 0 / UNVERIFIED 1 / N/A 0. 검증률 9/10.
- 신규 발견 2 / 해결 2 / 미해결 0 / P0 0 · P1 0 · P2 0 · P3 2. PRECHECK 0 / INDEPENDENT_REVIEW 2 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 기록 PR은 PENDING.

| 문제 ID | 심각도 · 유형 · 유입 · 경로 | 최초 확정 · 해결 | 조치 · 상태 |
| --- | --- | --- | --- |
| 2026-12-16-auditionpost-recommendations-followup-F01 | P3 · CODE · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T14:24:00+09:00 · 2026-12-16T14:27:00+09:00 | 구 백엔드 폴백에서 본문과 메타데이터가 같은 목록 쿼리를 사용. 실제 HTTP canonical, 제목과 테스트 확인. FIXED |
| 2026-12-16-auditionpost-recommendations-followup-F02 | P3 · DOC · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T14:25:00+09:00 · 2026-12-16T14:27:00+09:00 | 당시 근거는 보존하고 v1 평가에서 현재 평가를 연결. 링크 확인. FIXED |

| 사건 ID | 문제 ID | 종류 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-16-auditionpost-recommendations-followup-F01 | CONFIRMED | 2026-12-16T14:24:00+09:00 | 인기순 400 폴백의 메타데이터와 목록 불일치 · PENDING |
| E02 | 2026-12-16-auditionpost-recommendations-followup-F02 | CONFIRMED | 2026-12-16T14:25:00+09:00 | 이전 평가에서 교체된 추천 테스트 참조 · PENDING |
| E03 | 2026-12-16-auditionpost-recommendations-followup-F01 | FIXED | 2026-12-16T14:27:00+09:00 | 이전 API 응답에서 제목과 최신 첫 페이지 canonical 일치 · PENDING |
| E04 | 2026-12-16-auditionpost-recommendations-followup-F02 | FIXED | 2026-12-16T14:27:00+09:00 | 기존 평가에 현재 검증 기록 링크 추가 · PENDING |
