# 전체 방문자 DAU·WAU·MAU

- 작업 ID `2026-12-08-analytics-site-active-users` · 평가일 2026-12-08 · 평가표 v1
- 기준 [방문 분석과 이벤트](../analytics.md) · [PostHog 운영 안내](../posthog-setup.md) · [공통 평가 규칙](../../../docs/agent-review.md)

| ID | 실패 조건 | 기대 결과 및 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- |
| A01 | 공고 상세, 방문 기록이 있는 행동, 또는 페이지뷰가 없는 과거 기간을 전체 방문으로 해석 | 현재 수집 소스 및 최근 30일 운영 이벤트와 연결 데이터 소스 확인 | 예 | PASS |
| A02 | 비관리자 진입을 누락하거나 관리자 페이지에서 새 이벤트를 보냄 | 첫 진입, 경로 전환, 분석 재개, 준비 중 관리자 경로 전환, 중복 초기화를 [프론트 테스트](../../src/components/analytics/product-analytics-provider.test.tsx)로 확인 | 예 | PASS |
| A03 | 분석 거부, 주소 노출, 내부 사용자 또는 개발 기록이 운영 성과에 반영 | [수집 경계 테스트](../../src/features/analytics/product-analytics.test.ts)와 운영 SQL 필터, 공개 분석 안내를 확인 | 예 | PASS |
| A04 | 기간이 덜 찼는데 0으로 표시하거나 기간별 고유 사용자 수를 합산 | 운영 HogQL과 카드에서 기준일 `2026-12-07`, 세 칸 빈 값, `측정 전`을 확인했다. 고정 데이터로 KST 자정 경계, `측정 전`·`관측 중`, 중복·내부·테스트·개발 제외를 점검했다. 예상 DAU 2·WAU 2·MAU 4와 일치했다. | 예 | PASS |
| A05 | 중복 카드가 추가되거나 기존 공고 카드가 변경됨 | 기존 대시보드를 재조회해 새 카드 `uaaCo6gx` 1건과 공고 카드 `5dXuSwlT`의 연결을 확인했다. 관리 스크립트가 사용하는 이름, 대시보드, `yesulin-analytics-v1` 태그 일치도 확인했다. | 예 | PASS |
| A06 | 미사용 코드·파일·설정·의존성·깨진 문서가 남음 | 독립 평가에서 이번에 추가된 코드·테스트의 소비 경로, 의존성과 문서 링크를 대조했다. | 예 | PASS |
| A07 | 운영 배포 전 이벤트를 운영에서 검증한 것으로 해석 | 수집 코드는 운영에 배포하지 않았다. 운영 수집과 관리자 경로 표본 확인은 배포 이후에 가능하다. | 예 | UNVERIFIED |

사전 점검에서 최근 30일 PostHog 이벤트 이름별 건수와 페이지 경로·주소 속성을 조회했다. 35개 이벤트 유형에서
범용 방문 이벤트가 없었고, 경로·주소 속성이 있는 이벤트는 0건이었다. SQL Editor에 연결된 외부 데이터 소스도 없었다.

독립 구현 평가 1회. 관련 Vitest 66개, 대상 ESLint, `tsc --noEmit --incremental false`,
`npm run build -- --webpack`을 통과했다. 기본 Turbopack 빌드는 컴파일 단계에 머물러 중단했다.
새 카드와 기존 공고 카드가 운영 대시보드에 표시되는 것을 확인했다. [전체 방문자 카드](https://us.posthog.com/project/695875/insights/uaaCo6gx?dashboard=2275484)
고정 데이터 검증은 운영 쿼리의 조건을 유지하고 시간·집계 함수를 SQLite 테스트용으로 변환해 실행했다.

`dev` 기준 작업 트리에서 관련 Vitest 79개, 대상 ESLint, 설정 스크립트 dry-run, Webpack 빌드를 다시 검증했다.
범위 점검에서 기존 운영·개발 카드 정의와 홈 배너 안내를 보존했으며 신규 문제는 없었다.

## 발견과 수정

| 문제 ID | 심각도·유형·유입 | 근거 | 조치·상태·수정 후 검증 | 최초 경로·확정 시각 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-08-analytics-site-active-users-F01 | P2 / CODE / INTRODUCED | 운영 HogQL이 기준일의 `DateTime`에서 `toDateOrNull` 인자 타입 오류를 반환했다. | `formatDateTime`으로 변경 / FIXED / 운영 인사이트가 KST 기준일과 값 3개의 빈 상태를 반환함을 확인 | PRECHECK / 2026-12-08T21:13:49+09:00 | [#676](https://github.com/woowacourse-teams/2026-yesulin/pull/676) |

| 사건 ID | 문제 ID | 종류 | 시각 | 근거·관련 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-08-analytics-site-active-users-F01 | CONFIRMED | 2026-12-08T21:13:49+09:00 | 운영 HogQL 응답 400 / [#676](https://github.com/woowacourse-teams/2026-yesulin/pull/676) |
| E02 | 2026-12-08-analytics-site-active-users-F01 | FIXED | 2026-12-08T21:24:29+09:00 | 운영 카드의 KST 기준일 및 `측정 전` 표시 확인 / [#676](https://github.com/woowacourse-teams/2026-yesulin/pull/676) |

필수 PASS 6 / FAIL 0 / UNVERIFIED 1 / N/A 0. 신규 발견 1 / 해결 1 / 미해결 0. P0 0 / P1 0 / P2 1 / P3 0. PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0. 오탐 0.
