# 12월 6일 dev 운영 릴리스 평가

작업 ID `2026-12-06-common-dev-main-release` · 평가일 2026-12-06 · 공통 릴리스 v1.

운영 `main` `52f78d2a`에 `dev` `5d014398`을 통합했다. 운영 기준 추가분은 커뮤니티 새 글 Slack 알림과 카카오톡 유입 측정(#663), 예매 응답 유실 복구와 예약 식별자 마이그레이션(#665), Blue/Green 운영 문서와 구성도(#656)다. 심사·PDF 변환 구현은 양쪽에 있어 운영 기준 추가분에 없다.

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 판정 |
| --- | --- | --- | --- |
| R01 | dev를 운영에 통합하는 중 충돌이나 변경 유실 | 정확한 main과 dev를 통합한다. 사전 자동 병합 결과와 index를 비교해 `config-version.txt`만 충돌 해결로 달라졌고 해당 파일과 gitlink가 dev와 같은 것을 확인했다. | PASS |
| R02 | 운영 CodeBuild가 config 핀 불일치로 중단 | 버전 파일, gitlink, 실제 config 원격 main과 체크아웃이 `9f661a2`로 일치한다. `validate-pin.sh --local`, 실제 운영 암호화 파일을 사용한 `verify-build-source.sh`와 `deploy_env_test.sh`를 통과했다. 기존 운영 환경 키의 암호문과 개발 환경 파일은 보존됐다. | PASS |
| R03 | 게시·예매 또는 DB 마이그레이션 호환성 회귀 | Gradle 커뮤니티·예매 테스트 29개, Vitest 공유 유입·예매 테스트 45개, Flyway 순서·호환 검사, `git diff --cached --check`를 통과했다. | PASS |
| R04 | 충돌 해결 과정에서 무관한 코드나 설정 변경 | 독립 평가 1회에서 충돌 해결의 추가 구현, 미사용 파일·설정·의존성, CI 변경, 깨진 참조가 없음을 확인했다. | PASS |

운영 배포, 운영 DB 마이그레이션 실행, Slack 실제 수신과 운영 PostHog 수집은 PR 단계에서 미확인이다.

## 문제 이력

| 사건 ID | 문제 ID | 사건 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| 2026-12-06-common-dev-main-release-F01-E01 | 2026-12-06-common-dev-main-release-F01 | CONFIRMED | 2026-12-06T15:15:13+09:00 | PRECHECK · P2 / FLOW / EXISTING. main과 dev 직접 병합 시 `config-version.txt` 내용 충돌. 최초 기록 PR PENDING. |
| 2026-12-06-common-dev-main-release-F01-E02 | 2026-12-06-common-dev-main-release-F01 | FIXED | 2026-12-06T15:16:26+09:00 | 릴리스 브랜치에서 `dev`의 `9f661a2`로 해결. index의 버전 파일과 gitlink 일치, 실제 운영 빌드 입력 검증 통과. |

필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0. 운영 후속 미확인 범위 1건.
신규 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 1 / P3 0.
PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0.

최초 기록 PR은 [#666](https://github.com/woowacourse-teams/2026-yesulin/pull/666)이다. F01-E01의 발견 시각과 판정은 이전 행대로 유지한다.

## #668 병합 후 릴리스 갱신

평가일 2026-12-06 · 공통 릴리스 v1 · [PR #666](https://github.com/woowacourse-teams/2026-yesulin/pull/666).

기존 릴리스 `db53b429`에 소개 페이지 PR [#668](https://github.com/woowacourse-teams/2026-yesulin/pull/668)이 병합된 `dev` `22c2ffcc`를 통합했다. 공고 조회·배우·공연사·공개 공고 지표, 집계 날짜와 카운트업이 추가됐다.

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 판정 |
| --- | --- | --- | --- |
| R05 | 소개 페이지 추가 과정에서 기존 릴리스 변경 유실 또는 원치 않는 변경 유입 | 기존 릴리스와 최신 dev를 충돌 없이 통합했다. 검증 기록 추가 전 스테이징 트리는 자동 병합 결과와 같았고 이전 릴리스 대비 파일 7개가 #668과 일치했다. | PASS |
| R06 | 새 앱 커밋과 운영 config 고정값 불일치 | 버전 파일, gitlink와 config 체크아웃 모두 `9f661a2`다. 로컬 핀, 실제 운영 암호화 파일을 사용한 배포 입력 검사와 환경 선택 테스트가 통과했다. | PASS |
| R07 | 소개 페이지 빌드 또는 기존 릴리스 동작 회귀 | 프론트엔드 Vitest 1,330개, 소개 페이지 변경 파일의 ESLint, Webpack 운영 빌드와 변경점 검사가 통과했다. 빌드된 소개 페이지의 제목·날짜·지표를 확인했다. 독립 평가에서 미사용 코드나 의존성, 관련 없는 변경을 발견하지 않았다. | PASS |

독립 평가 1회 완료. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 운영 배포와 실제 Slack 수신·PostHog 집계는 후속 확인 범위다.
