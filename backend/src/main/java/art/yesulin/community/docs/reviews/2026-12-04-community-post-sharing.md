# 커뮤니티 새 글 공유 구현 평가

- 작업 ID `2026-12-04-community-post-sharing`
- 평가일 2026-12-04 · 커뮤니티 · 평가표 v1 · 독립 평가 1회
- Claude CLI를 사용할 수 없어 별도 에이전트가 변경분을 읽기 전용으로 평가했다.

| ID | 실패 조건 | 기대 결과와 검증 | 필수 | 판정 |
| --- | --- | --- | --- | --- |
| C01 | 새 글 이후 수정·댓글·동일 요청 재실행·경합 | `CommunityServiceTest`에서 동시 재시도와 수정·댓글·삭제 확인. 회원 글쓰기도 같은 신규 삽입 경로 사용 | 예 | PASS |
| C02 | 트랜잭션 롤백과 Slack 장애 | `CommunityServiceTest`에서 롤백과 커밋 전후 확인. 로컬 수신 대체 클라이언트로 가상 스레드 발송 확인. 실패 처리는 발송 스레드에서 수행 | 예 | PASS |
| C03 | 환경 혼용·작성자 정보나 포맷 노출 | 로컬 수신 대체 클라이언트에서 전용 웹훅, 개발 주소, 확인·복사 주소, 사용자 제목의 일반 텍스트 처리, 주소 설정 검증 확인 | 예 | PASS |
| C04 | 일반 방문·재조회·인증 전환·편집·삭제 글 | 커뮤니티 `page.test.tsx`에서 정상 상세, 일반 주소·중복 표시, 조회 실패 후 재시도, 인증 전환, 삭제와 편집 확인 | 예 | PASS |
| C05 | 분석 거부·환경 혼용·팀원 테스트·작성물 식별 | `product-analytics.test.ts`에서 거부·내부 표시·전송 필드 확인. 대시보드 dry-run과 주간 고유 사용자 및 환경/내부/테스트 필터 확인 | 예 | PASS |
| C06 | 미사용 코드·설정·의존성이나 깨진 문서 링크 | 독립 평가로 호출·설정·문서 참조를 확인했다. 신고 문단 위치 문제는 문서 diff와 제목별 문단 확인으로 재검증 | 예 | PASS |
| C07 | 운영 연동 | Slack 실제 수신과 운영 PostHog 차트에 기록 확인 | 후속 적용 | UNVERIFIED |

수동 설정은 전용 환경 변수로 받고, 기존 신고 알림과 공고 알림 설정을 건드리지 않는다. 웹훅 요청 결과가 불확실할 때는 자동 재전송하지 않는 공고 알림과 같은 전달 방식을 적용한다.

## 발견과 수정

| 문제 ID | 심각도 / 유형 / 유입 | 발견 경로 | 최초 확정 | 최초 PR | 해결 시각 | 상태와 근거 |
| --- | --- | --- | --- | --- | --- | --- |
| `2026-12-04-community-post-sharing-F01` | P3 / DOC / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-04T15:07:33+09:00 | PENDING | 2026-12-04T15:09:27+09:00 | FIXED · 기존 최초 신고 메시지와 운영 점검 문단을 신고 섹션으로 복원했다. 배포 문서 diff에서 기존 신고 섹션을 보존하고 새 절차만 덧붙인 것을 확인했다. |

| 사건 ID | 문제 ID | 사건 | 시각 | 근거 |
| --- | --- | --- | --- | --- |
| `2026-12-04-community-post-sharing-F01-E01` | `2026-12-04-community-post-sharing-F01` | CONFIRMED | 2026-12-04T15:07:33+09:00 | 처음 작성한 배포 문서에서 기존 최초 신고 운영 안내가 새 글 제목 아래에 위치 |
| `2026-12-04-community-post-sharing-F01-E02` | `2026-12-04-community-post-sharing-F01` | FIXED | 2026-12-04T15:09:27+09:00 | 제목별 문단 위치 검사와 `git diff -- backend/docs/operations/deployment.md` 확인 |

필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0. 후속 운영 확인 UNVERIFIED 1건. 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 이 작업의 PR은 없다.

## 실행 검증

- 백엔드 `./gradlew --offline build` 통과. 전체 1,532개 중 1,530개 통과, 2개 건너뜀. Checkstyle 통과.
- 프론트 `npm test` 전체 1,144개 통과. 최초 제한 실행의 로컬 테스트 서버 `listen EPERM`은 루프백 허용 뒤 재실행으로 해소했다. 변경 파일 ESLint와 TypeScript 확인 통과.
- 프론트 기본 Turbopack 빌드를 컴파일 단계에서 중단한 뒤 `npm run build -- --webpack`으로 전체 빌드와 `/community/[postId]` 라우트를 확인했다.
- 운영 대시보드 `POSTHOG_ENVIRONMENT=production node scripts/posthog/setup.mjs --dry-run`에서 새 차트 정의를 확인했다. Slack 실수신과 PostHog 운영 반영은 연결 후에 확인한다.

## 기능 브랜치 분리 검증

새 브랜치 `feat/community-slack-notifications`는 앱 `origin/main`의 `52f78d2a`에서 만들었다. 이전 폴더에는 모바일 홈 화면 아이콘 작업 이력과 인스타그램 유입·공고 마감 안내 변경이 있었다. 이번 기능에 해당하는 줄과 파일을 골라 별도 worktree에 반영했다.

| ID | 기대 결과 | 검증 근거 |
| --- | --- | --- |
| B01 | 최신 main의 기존 기능과 원래 작업 폴더를 보존한다 | 별도 worktree의 diff를 `origin/main`과 비교하고 알림·커뮤니티 카카오톡 유입·테스트와 관련 문서만 확인한다. |
| B02 | 배포 config 포인터와 버전 파일이 원격 config의 같은 커밋을 가리킨다 | `sh scripts/config/validate-pin.sh --remote` 통과. 새 SHA는 `9f661a2d428698c495c06e3c591c5a12a3d9c093`. 앱 main에서 이동한 config 커밋은 새 age 공개키와 운영 웹훅 설정 두 건이다. |
| B03 | 분리된 코드에서 기능과 수집 경계가 동작한다 | 백엔드 커뮤니티 테스트 44개·Checkstyle·배포용 JAR, 프론트 전체 테스트 1,320개·Webpack 빌드·변경 파일 ESLint, 운영 PostHog 대시보드 dry-run을 통과했다. |
| B04 | 실제 운영 연동을 확인한다 | 운영 Slack 실수신과 PostHog 차트 게시·수집은 배포 후 확인 항목이다. |

분리 브랜치 독립 평가 1회. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 후속 운영 확인 UNVERIFIED 1건. 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 배포용 입력 검증과 `deploy_env_test.sh`도 통과했다.

## dev 기준 반영 검증

기능 브랜치의 기준을 `origin/dev`의 `135db201`로 바꿨다. 기준 변경 전 알림 패치를 별도 인덱스에서 dev에 적용한 결과와 실제 스테이징된 패치가 일치했다. 커밋 `009fe4d`에서 `9f661a2`로의 config 이동은 기존 main 비교와 동일하다. 수신자 등록 1건과 운영 설정 커밋 1건이며 개발 환경 파일은 동일하고 운영 환경 파일의 변경 키는 웹훅과 링크 주소 2개다.

- 백엔드 커뮤니티 테스트 44개·Checkstyle·배포용 JAR 태스크는 입력값 동일로 최신 상태를 확인했다. 프론트 전체 테스트 1,307개와 Webpack 빌드, 변경 파일 ESLint, PostHog 운영 대시보드 dry-run을 통과했다.
- `validate-pin.sh --remote`, 개발 배포 입력 검사, 배포 환경 선택 테스트를 통과했다. 운영 수신과 대시보드 게시·수집은 후속 확인이다.

독립 평가 1회. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 후속 운영 확인 UNVERIFIED 1건. 발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0.

## PR #663 리뷰 후속 검증

| ID | 흐름과 실패 조건 | 기대 결과와 검증 | 필수 |
| --- | --- | --- | --- |
| R01 | 공유 유입 첫 기록 실패 후 분석 준비 신호 | 현재 보고 있는 상세 페이지에서 다시 시도하고 성공한 기록은 중복하지 않는다. 페이지 통합 테스트. | 예 |
| R02 | 분석 준비 신호가 기록 요청과 동시에 도착 | 진행 중인 시도를 기다리고 실패했을 때만 한 번 재시도한다. 지연된 첫 시도와 중복 신호 테스트. | 예 |
| R03 | 상세 화면을 떠나거나 수집을 거부함 | 화면을 떠난 뒤 대기 중이던 재시도는 생략하며 기존 분석 수집 설정을 따른다. 페이지 이탈과 분석 계약 테스트. | 예 |
| R04 | 운영 Slack 수신과 PostHog 수집 | 배포 후 실제 연동을 확인한다. | 후속 적용 |

| 사건 ID | 문제 ID | 사건 | 시각 | 근거 |
| --- | --- | --- | --- | --- |
| `2026-12-04-community-post-sharing-F02-E01` | `2026-12-04-community-post-sharing-F02` | CONFIRMED | 2026-12-06T00:31:26+09:00 | [PR #663 리뷰](https://github.com/woowacourse-teams/2026-yesulin/pull/663#discussion_r4811703611) 이후 코드에서 `trackProductEvent` 성공 전 방문을 완료 처리함을 확인. P3 / FLOW / INTRODUCED / EXTERNAL. |
| `2026-12-04-community-post-sharing-F02-E02` | `2026-12-04-community-post-sharing-F02` | FIXED | 2026-12-06T00:36:26+09:00 | 실패한 시도를 해제하고 화면이 유지되면 분석 준비 신호에서 재시도. 이벤트가 성공하면 중복 방지. |

F02의 최초 기록 PR은 #663이다. 발견 시각 2026-12-06T00:31:26+09:00, 해결 시각 2026-12-06T00:36:26+09:00. 프론트 전체 `npm test` 1,310개, 변경 ESLint, Webpack 빌드와 `validate-pin.sh --local` 통과. 추가 회귀 테스트 3개로 실패 후 재시도, 준비 신호 경합, 화면 이탈을 확인했다. 독립 평가 1회 결과 미사용 코드·설정·의존성이나 깨진 링크를 발견하지 않았다.

필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 기존 운영 미확인 R04 1건. 신규 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 1 / 오탐 0.
