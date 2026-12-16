# 공고 관리 PR #687 리뷰 반영

작업 ID `2026-12-16-auditionpost-pr687-feedback` · 공고 도메인 · 평가표 v1 · 2026-12-16 (Asia/Seoul) · [최초 PR #687](https://github.com/woowacourse-teams/2026-yesulin/pull/687)

[리뷰 본문](https://github.com/woowacourse-teams/2026-yesulin/pull/687#pullrequestreview-6368223239)과 [테스트 의견](https://github.com/woowacourse-teams/2026-yesulin/pull/687#discussion_r4943522656)을 [공고 규칙](../AGENTS.md), [제품 정책](../../../../../../../../../docs/domain.md), [HTTP 계약](../../../../../../../../docs/api.md)과 대조했다.

| ID | 흐름 및 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| R1 | 인원 이력 장애로 공연사 등록·수정 롤백 | 쓰기 요청은 인원 이력을 읽지 않으며 소유권 검사와 저장이 유지된다. | 이력 조회 예외를 주입한 서비스 통합 테스트 | 예 |
| R2 | 이력 장애가 내 공고 목록을 막거나 과대 추정 | 실측으로 표시하고 다음 조회에서 복원한다. 비공개 공고만 있으면 이력을 읽지 않는다. | 서비스 및 표시 테스트 | 예 |
| R3 | 자동 저장기가 수동 조회수 반영과 경합 | 이 테스트에서 수동 반영만 수행한다. | 테스트 컨텍스트와 대기 건수 확인 | 예 |
| R4 | 이전 서버가 등록 경로 조건을 무시 | 불일치 응답은 오류로 안내하고 전체 경로와 정상 빈 결과는 유지한다. | 프론트 API·목록 테스트와 배포 안내 확인 | 예 |
| R5 | 공개 상세·실측 집계·문서 회귀 | 직접 조회와 통계 기준 유지, 미사용 코드·설정·문서 없음 | 변경·빌드·독립 검토 | 예 |

수동 데이터 복구는 저장 데이터의 일괄 변경이 없어 해당하지 않는다.

## 검증 결과

| ID | 판정 | 근거 |
| --- | --- | --- |
| R1 | PASS | 변경 전 이력 예외를 주입해 등록 실패를 재현했다. `AuditionPostOwnerWriteTest.savesWithoutHistoryAndUsesMeasuredViewsUntilHistoryRecovers`에서 등록·수정 중 해당 조회 0회, 제목 저장과 실측값 보존을 확인했다. 기존 타인 수정 거부 테스트도 통과했다. |
| R2 | PASS | local 프로필과 격리한 메모리 H2에서 이력 테이블을 일시적으로 읽지 못하게 했다. 미인증 내 공고 목록 401, 로그인 후 등록 201, 수정·목록 200 및 인원 0을 확인했다. 테이블 복구 후 목록과 상세 모두 인원 109를 반환했다. 비공개·빈 목록 이력 조회 생략과 인원 0에서 실측 표시를 테스트했다. |
| R3 | PASS | `AuditionPostOwnerWriteTest`의 전용 H2 컨텍스트에서 `AuditionPostCountFlusher`를 대체했다. 수동 반영 전후 대기 1→0, 저장값 1, 게시 당시 인원 150을 검증했다. |
| R4 | PASS | `features/admin/api.test.ts`에서 불일치 응답을 거절하고 전체 조회와 정상 필터 응답은 수용한다. `admin-audition-posts`의 실패 상태에 재시도가 있다. [배포 순서](../../../../../../../../../frontend/docs/deployment.md)에 백엔드 선배포와 프론트 우선 롤백을 명시했다. |
| R5 | PASS | 실측 저장 경로, 공개 상세·분석 이벤트와 대시보드 기준, MSW의 API 전달 방식은 유지했다. 독립 검토에서 범위와 참조를 점검했다. |

로컬에서 공고 도메인·관리자 테스트 203건, checkstyleMain·checkstyleTest·bootJar, 대상 Vitest 292건, lint, 프로덕션 빌드와 git diff --check를 확인했다. H2에서 별도 커뮤니티 신고 스케줄러의 SHEDLOCK 테이블 누락 로그가 있었고 공고 테스트 실패는 없었다. 실제 환경 배포와 롤백은 실행하지 않았다.

## 문제와 조치

시각은 2026-12-16 한국 시간이다.

| 문제 ID | 신규/기존 | 심각도·유형·유입 | 발견 경로 | 최초 확정(+09:00) / 최초 기록 PR | 해결 시각(+09:00) | 문제·근거 | 조치·상태·수정 후 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-16-auditionpost-pr687-feedback-F01 | 신규 | P2 FLOW INTRODUCED | EXTERNAL | 18:30:56 / #687 | 18:43:34 | 인원 이력 장애가 공고 등록과 수정, 목록 조회에 전파됨 | FIXED · 쓰기 경로에서 조회 제거. 장애를 주입한 HTTP 요청과 복구 후 실측·인원 검증 통과 |
| 2026-12-16-auditionpost-pr687-feedback-F02 | 신규 | P3 TEST INTRODUCED | EXTERNAL | 18:30:56 / #687 | 18:43:34 | 자동 저장기가 테스트의 수동 반영과 경합할 수 있음 | FIXED · 테스트에서 자동 저장기를 대체하고 명시적 반영 전후 대기 건수 1→0 확인 |
| 2026-12-16-auditionpost-pr687-feedback-F03 | 신규 | P3 FLOW INTRODUCED | EXTERNAL | 18:30:56 / #687 | 18:43:34 | 이전 서버에서 등록 경로를 무시하면 잘못된 검색 결과를 표시할 수 있음 | FIXED · 배포 순서를 명시하고 불일치 응답 오류, 정상 빈 목록과 전체 목록 테스트 통과 |
| 2026-12-16-auditionpost-pr687-feedback-F04 | 신규 | P3 CODE INTRODUCED | POST_FIX_CHECK | 18:41:51 / #687 | 18:43:34 | 테스트 변수 선언과 사용 간격 초과 | FIXED · 첫 사용 직전으로 선언 이동 후 Checkstyle과 회귀 테스트 통과 |

## 추가 전용 상태 이력

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| F01-E01 | 2026-12-16-auditionpost-pr687-feedback-F01 | CONFIRMED | 2026-12-16T18:30:56+09:00 | 인원 이력 장애가 공고 등록과 수정, 목록 조회에 전파됨 · #687 |
| F01-E02 | 2026-12-16-auditionpost-pr687-feedback-F01 | FIXED | 2026-12-16T18:43:34+09:00 | 쓰기 경로에서 조회 제거. 장애를 주입한 HTTP 요청과 복구 후 실측·인원 검증 통과 · #687 |
| F02-E01 | 2026-12-16-auditionpost-pr687-feedback-F02 | CONFIRMED | 2026-12-16T18:30:56+09:00 | 자동 저장기가 테스트의 수동 반영과 경합할 수 있음 · #687 |
| F02-E02 | 2026-12-16-auditionpost-pr687-feedback-F02 | FIXED | 2026-12-16T18:43:34+09:00 | 테스트에서 자동 저장기를 대체하고 명시적 반영 전후 대기 건수 1→0 확인 · #687 |
| F03-E01 | 2026-12-16-auditionpost-pr687-feedback-F03 | CONFIRMED | 2026-12-16T18:30:56+09:00 | 이전 서버에서 등록 경로를 무시하면 잘못된 검색 결과를 표시할 수 있음 · #687 |
| F03-E02 | 2026-12-16-auditionpost-pr687-feedback-F03 | FIXED | 2026-12-16T18:43:34+09:00 | 배포 순서를 명시하고 불일치 응답 오류, 정상 빈 목록과 전체 목록 테스트 통과 · #687 |
| F04-E01 | 2026-12-16-auditionpost-pr687-feedback-F04 | CONFIRMED | 2026-12-16T18:41:51+09:00 | 테스트 변수 선언과 사용 간격 초과 · #687 |
| F04-E02 | 2026-12-16-auditionpost-pr687-feedback-F04 | FIXED | 2026-12-16T18:43:34+09:00 | 첫 사용 직전으로 선언 이동 후 Checkstyle과 회귀 테스트 통과 · #687 |

독립 평가 1회. Claude CLI가 없어 별도 Codex 평가자가 검토했다. 필수 PASS 5 / FAIL 0 / UNVERIFIED 0 / N/A 0. 발견 4 / 해결 4 / 미해결 0 / P0 0 / P1 0 / P2 1 / P3 3. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 1 / EXTERNAL 3. 오탐 0.
