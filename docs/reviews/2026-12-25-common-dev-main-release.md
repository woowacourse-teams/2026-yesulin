# 12월 25일 dev 운영 릴리즈 평가

작업 ID `2026-12-25-common-dev-main-release` · 2026-12-25 (Asia/Seoul) · 공통 릴리즈 v1

운영 `main` `9f9720bf`를 기준으로 `dev` `5ca9d7ff`까지의 변경을 통합한다.

| ID | 흐름과 실패 조건 | 기대 결과와 확인 방법 | 필수 |
| --- | --- | --- | --- |
| R1 | 브랜치 통합에서 운영 전용 코드·기록 또는 개발 변경 유실 | 두 부모의 계보와 자동 병합 트리, 변경 경로 비교 | 예 |
| R2 | 빌드 입력·DB 버전 불일치 | config 고정값과 운영 빌드 입력, Flyway 중복·순서·구버전 호환 검사 | 예 |
| R3 | 점검 접수·동의·파기, 명함 재시도 회귀 | 백엔드 소스·스키마 동일성, 해당 빌드와 통합 검증 근거 확인 | 예 |
| R4 | 공고·홈·배너·분석과 신청 화면의 통합 회귀 | 후보 프론트엔드 전체 테스트, 린트, 타입 및 운영 빌드 | 예 |
| R5 | 운영 준비·롤백 조건 누락 | 점검 신청 비활성 조건과 기존 신청 보호, 배포 순서 대조 | 예 |
| R6 | 병합에서 불필요한 코드·설정·의존성·문서 유입 | 독립 평가와 참조 경로 검토 | 예 |
| R7 | 운영 DB 적용·실서비스 전환 | 배포 후 운영 환경에서만 확인 가능 | 예 |

## 검증 결과

| ID | 판정 | 확인 근거 |
| --- | --- | --- |
| R1 | PASS | `main`과 `dev`를 두 부모로 보존했다. `git merge-tree` 결과 `d07d5713`와 비교한 추가 변경은 [배너 테스트](../../frontend/src/components/audition-posts/audition-post-home.test.tsx) 한 줄과 이 평가 기록이다. 운영 홈 캐시, 프록시, 과거 평가 기록을 유지했다. |
| R2 | PASS | config gitlink·고정 파일·config 원격 main이 `9f661a2d`로 일치한다. 같은 커밋의 로컬 config로 `verify-build-source.sh`의 암호화된 prod 입력 검사를 통과했다. 새 Flyway 14개는 기존 최대 버전 `20261215002103`보다 크며 순서·호환성 검사에 통과했다. |
| R3 | PASS | 백엔드 실행 코드·테스트와 PDF 워커는 dev와 동일하다. [dev CI](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/51741649446)의 서버 빌드 성공. 후보에서 Java 25로 Checkstyle과 bootJar, Python 3.12로 PDF 워커 25건과 CI 경로 규칙 20건을 확인했다. [신청·복구](../../backend/src/main/java/art/yesulin/event/docs/reviews/2026-12-22-event-registration-integration.md)와 [동의·삭제 보호](../../backend/src/main/java/art/yesulin/event/docs/reviews/2026-12-25-event-improvement-consent.md) 검증 기록도 대조했다. |
| R4 | PASS | 최초 전체 검사에서 배너 마감 경계 테스트 1건이 실패했다. 테스트에서 가상 시계의 값을 홈 생성 시각으로 전달했다. 관련 4개 파일 24건, 전체 240개 파일 1,704건과 린트, `tsc --noEmit`, 운영 빌드 통과. 제품 코드에는 추가 변경이 없다. |
| R5 | PASS | [점검 공개와 롤백](../../backend/docs/operations/deployment.md#프로필-점검-행사-공개와-롤백), [복사 중단과 정리](../../backend/docs/operations/deployment.md#점검-pdf-가져오기-중단과-사본-정리), [업로드](../../backend/docs/storage.md#이벤트-명함-사진) 조건을 확인했다. 설정과 행사 종료일이 없으면 점검 신청은 열리지 않는다. |
| R6 | PASS | 독립 평가 1회. 홈 화면·테스트와 기술 문서의 자동 병합 결과, 의존성·설정 사용처와 문서 링크를 검토했다. 미사용 코드·파일·의존성·설정·옛 문서 및 신규 링크 오류가 없었다. |
| R7 | UNVERIFIED | 운영 배포 전이다. 운영 DB·저장소·트래픽 전환·롤백, 실제 이벤트·전송과 실기기는 확인하지 않았다. |

## 운영 전 확인

- 변경된 PDF 추출기를 먼저 적용하고 구버전 재시도 종료, S3 복사 알림·콜백·취소 사본 정리와 워커 실행 시간 조건을 대조한다. 명함과 점검 PDF 업로드의 `If-None-Match` 허용을 확인한다.
- 서버 전환과 복귀 후보의 삭제 보호·사본 정리를 확인한다. 점검 모집은 국외 이전 조건과 안내 확정 후 운영 설정 두 값 및 종료일을 적용하고 별도로 연다.
- 홈은 운영에서 5분간 캐시될 수 있다. 12월 28일 0시(한국 시간) 전후 UNSEEN의 첫 HTML과 브라우저 표시를 구분해 확인한다.
- 기존 [동일 신청 재전송 비용](../../backend/src/main/java/art/yesulin/event/docs/reviews/2026-12-22-event-registration-integration.md) `2026-12-21-event-admission-review-F01`은 이번 신규 집계에서 제외했다.
- 기본 브랜치의 [기존 의존성 경보](https://github.com/woowacourse-teams/2026-yesulin/security/dependabot) 중 Critical 13건이 열려 있다. 프론트 런타임 6건·개발 2건, PDF 워커 런타임 5건이다. 실제 운영 노출과 조치 여부는 별도 확인이 필요하다.

## 평가 집계

- Claude CLI가 없어 별도 Codex 평가자가 읽기 전용으로 검토했다.
- 필수 PASS 6 / FAIL 0 / UNVERIFIED 1 / N/A 0. 검증률 6/7
- 신규 확정 문제 발견 1 / 해결 1 / 미해결 0
- 신규 심각도 P0 0 / P1 0 / P2 1 / P3 0
- 발견 경로별 신규 확정 PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0
- 오탐(REJECTED) 0

## 사건 이력

| 사건 ID | 문제 ID | 심각도·유형·유입 | 경로 | 사건 | 발생 시각 | 최초 PR | 근거 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | 2026-12-25-common-dev-main-release-F01 | P2 TEST INTRODUCED | PRECHECK | CONFIRMED | 2026-12-25T17:00:29+09:00 | PENDING | 자동 병합 후 새 UNSEEN 테스트에서 운영 홈의 필수 렌더링 시각이 없어 Invalid time value 발생 |
| E02 | 2026-12-25-common-dev-main-release-F01 | P2 TEST INTRODUCED | PRECHECK | FIXED | 2026-12-25T17:01:06+09:00 | PENDING | 가상 시계로 생성 시각을 전달한 뒤 마감 직전·정각과 기존 날짜 경계 테스트 통과 |
