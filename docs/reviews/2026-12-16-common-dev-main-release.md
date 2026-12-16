# 12월 16일 dev 운영 릴리즈 평가

작업 ID `2026-12-16-common-dev-main-release` · 평가일 2026-12-16 (Asia/Seoul) · 공통 릴리즈 v1.

운영 `main` `b48c3c72`에 `dev` `d072c2f9`를 반영한다.

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 |
| --- | --- | --- | --- |
| R01 | 브랜치 통합 중 운영 회귀 테스트나 개발 변경 유실 | 두 원격 커밋을 보존하고 충돌한 테스트의 양쪽 시나리오를 실행한다. | 예 |
| R02 | 새 릴리즈의 환경 입력 오류 또는 운영 DB 기동 실패 | 운영 config 원격·버전·gitlink·배포 입력, Flyway 순서와 구버전 호환성을 확인한다. | 예 |
| R03 | 인증 재전송, 예매 동시 취소, 심사 메모, 배우 사진 삭제에서 상태 유실 | 백엔드 빌드와 기존 흐름의 실패·동시성·복구 회귀를 확인한다. | 예 |
| R04 | 공고 홈·추천·목록·관리 흐름 또는 분석 동의·중복 처리 회귀 | 프론트 빌드, 린트, 타입 검사, 기존 회귀 테스트와 집계 계약을 확인한다. | 예 |
| R05 | 배포 스크립트 또는 PDF 워커의 CI 선택 누락 | 대상 작업을 선택하는 규칙과 해당 스크립트의 테스트를 확인한다. | 예 |
| R06 | 자동 병합 중 불필요한 코드·설정·의존성 유입 | 별도 평가에서 병합 결과, 변경 범위의 참조와 남은 릴리즈 위험을 확인한다. | 예 |
| R07 | 새 프론트와 기존 백엔드가 함께 노출될 때 심사 저장 실패 | 배포와 롤백에서 판정·되돌리기 API가 유지되는지 두 버전의 계약을 비교한다. | 예 |
| R08 | 실제 운영에서 마이그레이션·외부 서비스·화면 전환 실패 | 운영 DB 적용, 배포 전환, SMTP·PostHog 실제 연동, 브라우저·실기기 확인. | 예 |
| R09 | 공개된 치명 등급 의존성이 운영에 남음 | 열린 Dependabot 경보의 영향 범위를 확인하고 운영 및 후보의 고정 버전을 비교한다. | 예 |

## 판정

| ID | 결과 | 근거 |
| --- | --- | --- |
| R01 | PASS | 직접 병합은 `audition-post-home.test.tsx` 한 곳에서 충돌했다. 운영의 한국 날짜 경계 캐시 검증과 개발의 인기순 두 검증을 한 파일에 보존했다. 홈 테스트 8개가 통과했다. |
| R02 | PASS | `config-version.txt`·gitlink·원격 config `main`이 `9f661a2`로 일치했다. `validate-pin.sh --local`과 암호화된 운영 설정을 사용한 `verify-build-source.sh`, `main` 기준 Flyway 버전·구버전 호환 검사 통과. 신규 마이그레이션은 nullable 컬럼 2개 추가다. |
| R03 | PASS | 후보 백엔드의 실행 코드·테스트·마이그레이션은 `dev`와 동일하다. [정확한 dev 커밋의 CI](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49747647963)에서 백엔드 전체 빌드 통과. 로컬 후보의 산출물과 Checkstyle, 일반 테스트 1,639개 통과. 첫 실행에서 Docker 기동 전 실패·건너뜀으로 표시된 스위트 3개는 Docker 기동 후 13개 전부 통과했다. |
| R04 | PASS | 로컬 후보에서 Vitest 1,397개, 전체 ESLint, Webpack 운영 빌드와 별도 TypeScript 검사 통과. 공고 탐색의 기능 플래그·구버전 폴백과 PostHog 동의·출처 연결 조건을 비교했다. |
| R05 | PASS | 경로 선택 20개, CloudWatch 11개, Flyway·환경 선택·readiness·모니터링 스크립트 테스트, GNU find가 있는 Linux에서 릴리즈 정리 테스트 통과. 워커 코드와 의존성은 동일하며 [#680의 Linux CI](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49258608083)에서 PDF 추출 테스트 단계가 실행돼 통과했다. |
| R06 | PASS | 독립 평가 1회에서 두 원격 브랜치, 충돌 해결, API·마이그레이션·운영 설정과 변경 범위의 미사용 코드·파일·의존성·문서 참조를 검토했다. 추가 P0·P1 및 새로 깨진 상대 링크를 발견하지 않았다. |
| R07 | FAIL | 새 프론트의 판정·되돌리기 요청은 `/decision`만 사용한다. 현 `main` 백엔드에는 이 경로가 없고, 새 백엔드는 기존 통합 PATCH도 제공한다. 프론트가 먼저 공개되거나 백엔드만 롤백되면 판정 저장이 실패한다. |
| R08 | UNVERIFIED | 운영 DB 적용, 실제 배포 순서·롤백, 운영 SMTP·PostHog, 브라우저·실기기 스모크 및 이 릴리즈 PR의 원격 CI는 로컬 평가에서 확인하지 않았다. |
| R09 | FAIL | GitHub Dependabot의 열린 Critical 경보 12건에 해당하는 버전이 후보에도 있다. 런타임 11건, 개발 1건이다. 의존성 선언과 잠금 파일은 운영 기준과 동일하다. |

심사 판정의 배포 순서가 병합 차단 항목이다. 운영 백엔드에서 판정 전용 경로가 동작하는 것을 확인한 뒤 프론트를 공개할 수 있어야 한다. 백엔드 롤백 시 프론트도 호환되는 버전으로 되돌릴 수 있어야 한다. 공고 추천은 운영 API 응답을 확인한 뒤 별도 플래그로 활성화한다.

## 기존 Critical 의존성 경보

GitHub가 추적 중인 기존 경보를 참조한다. 이번 작업의 신규 결함 수에는 합산하지 않는다.
릴리즈 후보의 `next` 16.2.12, `@sentry/nextjs` 10.72.0과 PDF 워커의 Pillow 12.3.0이 런타임 11건에 해당한다.
개발 의존성 `cross-spawn` 7.0.6 경보는 1건이다. 영향 버전은 각 경보의 범위와 잠금 파일을 대조했다.
서비스별 실제 노출 조건 확인과 의존성 수정은 남아 있다.

- Next.js [#13](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/13), [#15](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/15), [#28](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/28), [#47](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/47), [#49](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/49).
- Sentry [#48](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/48).
- Pillow [#55](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/55), [#64](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/64), [#81](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/81), [#86](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/86), [#95](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/95).
- cross-spawn [#127](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot/127).

## 문제 이력

| 사건 ID | 문제 ID | 사건 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-16-common-dev-main-release-F01 | CONFIRMED | 2026-12-16T17:08:48+09:00 | PRECHECK · P2 / FLOW / EXISTING. `main`과 `dev` 직접 병합 시 홈 테스트 내용 충돌. |
| E02 | 2026-12-16-common-dev-main-release-F01 | FIXED | 2026-12-16T17:10:45+09:00 | 릴리즈 브랜치에서 양쪽 테스트를 합치고 필수 `renderedAt`을 전달했다. 충돌 표시 없이 관련 테스트를 통과했다. |
| E03 | 2026-12-16-common-dev-main-release-F02 | CONFIRMED | 2026-12-16T17:11:51+09:00 | PRECHECK · P1 / FLOW / INTRODUCED. 새 프론트의 판정 전용 PATCH가 기존 운영 백엔드에 없다. 독립 평가에서 재확인. OPEN. |
| E04 | 2026-12-16-common-dev-main-release-F03 | CONFIRMED | 2026-12-16T17:15:46+09:00 | PRECHECK · P3 / TEST / EXISTING. 운영 브랜치에서 온 홈 공연 fixture가 문자열 필수 타입 `posterUrl`에 null을 넣어 별도 TypeScript 검사 실패. |
| E05 | 2026-12-16-common-dev-main-release-F03 | FIXED | 2026-12-16T17:16:43+09:00 | 유효한 로컬 포스터 경로를 넣고 관련 테스트·타입·린트 재검증. |

- 필수 PASS 6 / FAIL 2 / UNVERIFIED 1 / N/A 0. 검증률 6/9.
- 신규 발견 3 / 해결 2 / 미해결 1 / P0 0 / P1 1 / P2 1 / P3 1.
- PRECHECK 3 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0.

독립 평가에 같은 환경의 별도 평가자를 사용했다. 별도 CLI가 설치돼 있지 않아 저장소의 대체 절차를 적용했다. 최초 기록 PR 번호는 릴리즈 PR의 작업 평가 표에 연결한다. 관련 이슈 [#685](https://github.com/woowacourse-teams/2026-yesulin/issues/685).

## #687 병합 후 릴리즈 갱신

작업 ID `2026-12-16-common-release-pr687-refresh` · 평가일 2026-12-16 (Asia/Seoul) · 공통 릴리즈 v1 · [PR #686](https://github.com/woowacourse-teams/2026-yesulin/pull/686).

릴리즈 후보 `9b78103e`에 최신 `dev` `3bf19e01`을 통합한다.

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 |
| --- | --- | --- | --- |
| U01 | 후보 갱신 중 기존 충돌 해결이나 운영 변경 유실 | 기존 후보와 최신 dev를 보존하고 모의 병합 트리와 비교한다. | 예 |
| U02 | 관리자 공고 수·등록 경로 필터·소유권 회귀 | 연결된 공고 수, 필터 조합과 구버전 응답 실패 경계를 기존 테스트로 확인한다. | 예 |
| U03 | 공연사 조회수 이력 장애가 쓰기 또는 화면에 전파 | 등록·수정과 인원 조회를 분리하고 실측값 표시와 인기순 회귀를 검사한다. | 예 |
| U04 | 배포 입력·의존성·기존 위험 누락 | config·마이그레이션·잠금 파일, 기존 심사 배포 조건 및 Critical 경보를 재확인한다. | 예 |
| U05 | 불필요한 파일·코드·설정 또는 깨진 문서 링크 유입 | 독립 평가로 변경 범위의 실행 참조와 릴리즈 위험을 확인한다. | 예 |
| U06 | 실제 운영 전환·롤백과 화면 동작 | 배포 순서, 운영 DB·외부 연동 및 실제 화면을 검증한다. | 예 |

| ID | 결과 | 근거 |
| --- | --- | --- |
| U01 | PASS | 모의 병합과 평가 추가 전 스테이징 트리 `c9879aa`가 일치했다. 기존 홈 테스트 변경을 보존했고 #687의 31개 경로만 통합했다. |
| U02 | PASS | 관리자 API·화면과 `AdminDashboardControllerTest`에서 연결 공고 수, 소유자와 등록 경로 조합, 이전 서버의 불일치 응답 및 재시도를 확인했다. |
| U03 | PASS | 공고·관리자 백엔드 테스트 203개, Checkstyle 및 bootJar 통과. 인원 이력 조회 실패 시 실측 표시, 등록·수정 성공, 기존 소유권과 인기순·공개 상세 회귀를 확인했다. 전체 Vitest 1,409개, ESLint와 TypeScript 검사를 통과했다. 분석 이벤트 및 PostHog 집계 변경은 없다. |
| U04 | PASS | 운영 config 고정값 `9f661a2`와 Flyway 순서·호환 검사를 통과했다. 새 마이그레이션·잠금 파일 변경은 없다. 기존 심사 판정 배포 문제 F02와 Critical 경보 12건은 유지된다. 관리자 등록 경로 필터도 백엔드 응답 확인 후 프론트를 공개한다. |
| U05 | PASS | 독립 평가 1회에서 참조, API 계약, 변경 범위의 미사용 항목과 링크를 조사했다. 예비 미사용 지적은 기존 테스트 호출을 확인해 오탐으로 판정했다. 새 확정 문제는 없다. |
| U06 | UNVERIFIED | 실제 운영 트래픽 전환·롤백, 운영 DB·외부 연동, 브라우저·실기기는 점검하지 않았다. |

- 필수 PASS 5 / FAIL 0 / UNVERIFIED 1 / N/A 0. 검증률 5/6.
- 신규 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0.
- PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 1.
- 독립 평가에는 같은 환경의 별도 평가자를 사용했다. #687에 이미 기록된 문제와 기존 릴리즈의 F02는 신규 건수에 포함하지 않는다.

| 사건 ID | 문제 ID | 사건 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| U-E01 | 2026-12-16-common-release-pr687-refresh-F01 | REJECTED | 2026-12-16T19:05:59+09:00 | `findAllForAdmin(Long)`의 미사용 예비 지적 철회. `AuditionPostOwnerWriteTest`, `AuditionPostAuthorLinkServiceTest`, `AuditionPostImportServiceTest`에서 기존 무필터·소유자 단독 호출을 확인했다. |
