# 공연사 소개 페이지 이용 지표 최신화

작업 ID `2026-12-06-producer-service-metrics` · 평가일 2026-12-06 · 공개 소개 페이지 v1 · 최초 기록 PR PENDING. [작업 이슈 #667](https://github.com/woowacourse-teams/2026-yesulin/issues/667).

## 지표 기준

| 표시 | 근거 |
| --- | --- |
| 30일간 공고 상세 조회 8,000+회 | 2026-11-06~12-05 KST. [PostHog](https://us.posthog.com/project/695875/sql)의 `audition_post_viewed`를 운영, `internal=false`, `test_object=false` 조건으로 합산했다. 같은 기간 [GA4 페이지 및 화면](https://analytics.google.com/analytics/web/#/a402322610p551658773/reports/explorer?collectionId=business-objectives&r=all-pages-and-screens)에서 페이지 경로 및 화면 클래스가 `^/posts/[0-9]+/?$`와 일치하는 조회수와 대조했다. 두 집계 모두 8천 회를 넘겼으며 동일 방문의 여러 조회를 포함한다. 두 도구의 수치를 합산하지 않았다. |
| 오픈채팅 배우 700+명, 함께하는 공연사 100+곳 | 2026-12-06 사용자 제공 하한. |
| 누적 공개 공고 260+건 | 2026-12-06 [운영 공개 목록 API](https://api.yesulin.art/api/v1/public/audition-posts?includeClosed=true&page=0&size=1)의 `allCount=269`. 마감 포함 6개 페이지의 공고 ID 중복 제거 결과와 [공개 목록](https://yesulin.art/auditions) 표기와 일치했다. |

[플필](https://plfil.com/about)의 제작사 화면에서 배우 풀 규모를 업무 흐름 가까이에 표시하는 구성과, [Backstage](https://www.backstage.com/about-us/)가 멤버와 공고를 각각의 단위로 설명하는 방식을 참고했다. 이 페이지에서는 공고가 얼마나 자주 열리는지를 먼저 표시하고, 배우·공연사·공고 규모를 그다음에 배치했다.

## 초기 문구와 레이아웃 검증

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 | 판정 |
| --- | --- | --- | --- | --- |
| R01 | 공고 조회를 고유 인원으로 해석하거나 현재 수보다 높게 표시 | 두 분석 도구의 같은 30일을 대조하고, 그 기간의 조회 횟수와 나머지 지표 기준일을 표기한다. 기존 렌더링 테스트에서 네 수치와 순서를 확인한다. | 예 | PASS |
| R02 | 작은 화면에서 숫자·단위가 잘리거나 읽기 순서가 달라짐 | 1440px, 390px, 320px Chromium 화면에서 가로 넘침 없이 숫자와 단위가 한 줄에 맞는다. 제목과 각 지표를 섹션 제목 및 `dt/dd`로 연결한다. | 예 | PASS |
| R03 | 소개 페이지의 기존 가입·로그인·문의 진입 회귀 | 로컬 실제 렌더링에서 기존 링크와 경로를 확인하고 소개 페이지·기능 탭·공용 헤더 관련 Vitest 15개, 변경 파일 ESLint를 통과한다. 실제 로그인 요청과 카카오톡 대화는 이 화면 지표 검증에서 실행하지 않았다. | 예 | PASS |
| R04 | 불필요한 구현·의존성이나 깨진 참조 추가 | 독립 평가 1회에서 지표 변경의 사용처와 기존 라우트·분석 코드·링크에 대한 영향 범위를 확인했다. | 예 | PASS |

프론트 운영 Webpack 빌드가 통과했고 생성된 /producer-service HTML에 누적 등록 공고와 공개·마감 집계 설명이 포함됐다.

필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 신규 문제 ID와 상태 사건 이력이 없다.

## 공고 수 재확인과 카운트업

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 | 판정 |
| --- | --- | --- | --- | --- |
| R05 | 전체 등록과 현재 공개 수를 혼용하거나 설명을 본문에 중복 | 공개 목록과 운영 API의 마감 포함 269건을 재확인했다. 공개 지표임을 라벨에 담아 260+건으로 표시하고 지표 하단 설명은 제거했다. 검토 전·숨김 공고 수는 이번 수치의 범위에 들지 않는다. | 예 | PASS |
| R06 | 첫 표시가 최종값에서 0으로 내려가거나 재진입 시 반복 | 지원 브라우저에서 숫자는 첫 진입 시 0부터 한 번만 오른다. 스크립트나 관찰 기능이 없거나 움직임 감소 설정이라면 정적 최종값을 쓴다. Vitest에서 첫 진입·진행·종료·반복 방지, 접근성용 최종값, 움직임 감소·프레임 정리를 확인했다. | 예 | PASS |
| R07 | 지표 변경에 무관한 코드나 의존성 추가 | 읽기 전용 독립 평가에서 안내 제거 범위, 기존 라우트와 분석 코드, 미사용 의존성과 참조를 확인했다. | 예 | PASS |

| 사건 ID | 문제 ID | 사건 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| 2026-12-06-producer-service-metrics-F01-E01 | 2026-12-06-producer-service-metrics-F01 | CONFIRMED | 2026-12-06T15:40:00+09:00 | INDEPENDENT_REVIEW · P3 / FLOW / INTRODUCED. 초기 렌더링에서 최종값을 보여준 뒤 관찰 콜백에서 0으로 바꾸는 흐름을 확인했다. 최초 기록 PR PENDING. |
| 2026-12-06-producer-service-metrics-F01-E02 | 2026-12-06-producer-service-metrics-F01 | FIXED | 2026-12-06T15:40:00+09:00 | 애니메이션 값은 초기 0으로 두고 정적 최종값 표시를 분리했다. 카운트업이 0에서 단조 증가하며 마지막에는 다시 초기화되지 않는지 회귀 테스트로 확인했다. |

후속 평가 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 1.
PRECHECK 0 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 관련 Vitest 18개와 ESLint 통과.

최종 Webpack 운영 빌드를 통과했다. 생성된 소개 페이지 HTML에서 공개 공고 라벨·설명 제거, CSS에서 스크립트 활성 및 움직임 설정 조건을 확인했다.

## 지표 제목 문구 조정

작업 ID `2026-12-06-producer-service-heading` · 평가일 2026-12-06 · 공개 소개 페이지 v1 · 최초 기록 PR PENDING.

- R08 PASS. 로컬 소개 페이지의 지표 제목이 요청한 “배우들이 오디션을 찾는 곳”과 정확히 일치한다.
- R09 PASS. 독립 평가 1회에서 제목과 섹션의 접근성 연결을 확인했다. 관련 Vitest 10개, ESLint와 변경점 검증을 통과했다.

필수 PASS 2 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 신규 문제 ID와 상태 사건 이력이 없다.

## PR 연결

이 파일에 기록한 두 작업과 문제 F01의 최초 기록 PR은 [#668](https://github.com/woowacourse-teams/2026-yesulin/pull/668)이다. 발견·해결 시각과 판정은 기존 이력을 따른다.
PR 등록 직전 최종 코드의 프론트 전체 Vitest 1,315개와 변경 파일 ESLint를 통과했다.

## PR #668 리뷰 후속 검증

작업 ID `2026-12-06-producer-service-metrics` · 평가일 2026-12-06 · 공개 소개 페이지 v1 · 최초 기록 [PR #668](https://github.com/woowacourse-teams/2026-yesulin/pull/668).

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 | 결과 |
| --- | --- | --- | --- | --- |
| R10 | 고정 조회 기간을 매일 바뀌는 기간으로 오해 | 제목 옆에 `2026.12.06 기준`, 조회 지표에 `11.06–12.05`와 해당 ISO 날짜를 표시했다. 하단 설명 없는 정적 HTML을 렌더링 테스트와 Chromium에서 확인했다. | 예 | PASS |
| R11 | 클라이언트 스크립트가 로드되지 않거나 첫 화면의 최종 숫자가 0으로 돌아감 | 기본 스타일에서 최종 숫자를 표시한다. Chromium에서 스크립트 30건의 로드를 차단하고 CSS가 적용된 320px 화면에서 네 최종값을 확인했다. 1440px 첫 화면에서 초기화한 경우에도 최종값을 유지했다. | 예 | PASS |
| R12 | 화면 아래 지표의 기존 동작, 접근성 값 또는 해제 처리 회귀 | 화면 밖에서 관찰 시작에 성공한 지표만 진입 시 한 번 카운트업한다. 정상 320px Chromium 재생, 숫자 고정 읽기, 움직임 감소 및 프레임 해제 테스트를 통과했다. 독립 평가에서 불필요한 코드·파일·의존성 변경을 발견하지 않았다. | 예 | PASS |

| 사건 ID | 문제 ID | 사건 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| 2026-12-06-producer-service-metrics-F02-E01 | 2026-12-06-producer-service-metrics-F02 | CONFIRMED | 2026-12-06T16:15:08+09:00 | EXTERNAL · P3 / FLOW / INTRODUCED. 지표의 고정 조회 기간과 기준일이 화면에서 보이지 않음. [최초 기록 PR #668](https://github.com/woowacourse-teams/2026-yesulin/pull/668#discussion_r4815664411). |
| 2026-12-06-producer-service-metrics-F02-E02 | 2026-12-06-producer-service-metrics-F02 | FIXED | 2026-12-06T16:21:42+09:00 | 제목과 조회 지표에 날짜만 표시. 최종 HTML과 렌더링 테스트로 확인했다. |
| 2026-12-06-producer-service-metrics-F03-E01 | 2026-12-06-producer-service-metrics-F03 | CONFIRMED | 2026-12-06T16:15:08+09:00 | EXTERNAL · P3 / FLOW / INTRODUCED. 스크립트 실행이 허용된 브라우저여도 파일 로드가 실패하면 CSS가 정적 값을 숨겨 0을 표시함. [최초 기록 PR #668](https://github.com/woowacourse-teams/2026-yesulin/pull/668#discussion_r4815664412). |
| 2026-12-06-producer-service-metrics-F03-E02 | 2026-12-06-producer-service-metrics-F03 | FIXED | 2026-12-06T16:21:42+09:00 | 명시적으로 초기화된 경우에만 애니메이션 숫자를 표시. 클라이언트 파일 차단과 첫 화면 진입을 실제 Chromium에서 검증했다. |

독립 평가 1회. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 2 / 해결 2 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 2.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 2 / 오탐 0. 전체 프론트 Vitest 1,317개, ESLint, Webpack 운영 빌드와 변경점 검증을 통과했다. 운영 배포 후 화면은 미확인이다.
