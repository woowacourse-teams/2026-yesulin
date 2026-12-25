# 이벤트 신청 방식 분리 PR #693 추가 검토

작업 ID `2026-12-23-event-registration-type-pr693` · 2026-12-23 · 이벤트 평가표 v1 · [검토 대상 PR #693](https://github.com/woowacourse-teams/2026-yesulin/pull/693) · [문제별 근거와 수정 이력](#사건-이력)

사용자 요청으로 기존 구현 평가와 별개로 [T1~T6 기준](2026-12-23-event-registration-type.md)을 재검토했다. PR의 `14709088`에 게시된 27개 파일과 `dev`의 `5db68854`를 기준으로 했다.
독립 평가 1회. 상대 도구 CLI가 없어 같은 종류의 독립 평가자들이 서버·화면·테스트 및 문서를 분담해 읽기 전용으로 검토했다.
이전 PR #692에 기록된 4건은 집계에서 제외했다. 이 검토에서 추가로 확인한 6건은 #693에 처음 기록한다.

## 수정 전 판정

| ID | 흐름과 기대 결과 | 검증 방법·실패 조건 | 필수 | 판정 |
| --- | --- | --- | --- | --- |
| T1 | 마이그레이션 후 기존 신청 방식 유지 | 구버전에서 바꾼 외부 신청이 다시 열림 F02 | 예 | FAIL |
| T2 | 설정 요청·응답과 목의 동작 일치 | MSW와 실제 HTTP의 거절 사유가 다름 F06 | 예 | FAIL |
| T3 | 점검 글의 공개와 일반 신청 차단 | 같은 H2 DB로 두 버전의 JAR를 번갈아 실행한 결과 F01·F03 | 예 | FAIL |
| T4 | 기존 명함 신청·정원·중복·입금 보존 | 신버전 신청 테스트와 기존 신청자의 유형 전환 거절 확인 | 예 | PASS |
| T5 | 변경 저장 시 입력 보존 | 지연 응답을 준 React·jsdom 재현 F04 | 예 | FAIL |
| T6 | 계약·타입·미사용 항목 확인 | 새 미사용 항목 없음. 변경된 계약에 대한 타입 검사 실패 F05 | 예 | FAIL |

필수 PASS 1 / FAIL 5 / UNVERIFIED 0 / N/A 0. 검증률 1/6. 이전 독립 평가 이후 요청된 추가 검토로 기존 기록을 변경하지 않았다.
발견 6 / 해결 0 / 미해결 6 / P0 0 / P1 2 / P2 3 / P3 1 / 오탐 0 / 미확인 0. PRECHECK 1 / INDEPENDENT_REVIEW 5 / POST_FIX_CHECK 0 / EXTERNAL 0.

- 백엔드 `./gradlew test --tests 'art.yesulin.event.*' checkstyleMain checkstyleTest bootJar` 및 Flyway 순서·계약 검사 통과.
- 프론트 이벤트 관련 Vitest 149건과 ESLint 및 Next.js 빌드 통과. `tsc --noEmit --incremental false`는 PR에서만 실패했다.
- 로컬 테스트 계정과 H2 및 저장소 대역을 사용했다. 실운영 MySQL·S3와 두 버전의 동시 트래픽은 검증하지 않았다. 이 표는 수정 전 코드의 판정이다.

## 수정 후 판정

수정본 독립 평가 1회. 상대 도구 CLI를 사용할 수 없어 구현에 참여하지 않은 별도 평가자가 원본 PR과 이번 수정, 테스트 및 HTTP 결과를 대조했다.
검토 중 로컬에서만 유효한 평가 문서 링크를 이 문서 안의 사건 이력으로 바꿨다. 그 외 변경분의 미사용 코드·파일·설정·의존성·오래된 문서나 깨진 링크는 발견하지 않았다.

| 항목 | 결과 | 수정 후 검증 |
| --- | --- | --- |
| T1 | PASS | EventRegistrationTypeMigrationTest와 EventServiceTest가 기존 불리언 보존, 전환 양방향, 구버전 강제 공개 거절을 검증했다. |
| T2 | PASS | 실제 관리자 API와 MSW에서 전용 생성·수정, 경로 불일치 및 두 400 코드를 확인했다. 구버전 응답으로 잘못된 성공을 표시하지 않는다. |
| T3 | PASS | 점검용 저장 경로에 비회원 401, 관리자 생성 201·수정 200. 잘못 공개됐던 점검 글은 숨김으로 전환되고 신청 한 건이 남았다. 공개 목록·상세·배너 및 사진·신청 차단을 테스트했다. |
| T4 | PASS | 기존 명함·정원·중복·QR·입금 테스트와 버전 교체 후 비회원 접수 201 및 중복 409를 확인했다. |
| T5 | PASS | admin-event-management.test.tsx에서 저장 중 입력·중복 전송 차단, 실패 후 재시도, 숨기기·기존 참가자 확인, 유형 없는 응답 보호를 확인했다. |
| T6 | PASS | 전체 TypeScript 검사와 문서·경로 대조, 독립 정리 점검을 마쳤다. |

- 필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0. 검증률 6/6.
- 발견 6 / 해결 6 / 미해결 0 / P0 0 / P1 2 / P2 3 / P3 1 / 오탐 0 / 미확인 0. PRECHECK 1 / INDEPENDENT_REVIEW 5 / POST_FIX_CHECK 0 / EXTERNAL 0.
- 이벤트 관련 백엔드 테스트 141건과 프론트·관리자 API 테스트 186건이 통과했다. Checkstyle, bootJar, ESLint, Next.js 빌드, `tsc --noEmit --incremental false` 성공.
- 2026-12-23에 재현 DB의 사본으로 수정본 → `5db68854` → 수정본 순으로 로컬 서버를 재기동했다. 구버전은 점검 경로를 지원하지 않아 POST 405, PUT 404였고 일반 경로로 재시도하지 않는다.
  구버전 관리 API에서 점검 글의 공개·일반 접수를 직접 강제하면 제약 위반을 HTTP 500으로 반환하지만 데이터는 저장되지 않는다. 실제 MySQL·S3와 운영 동시 트래픽은 미검증이다.

| 문제 ID | 심각도·유형·유입 | 발견 경로 | 최초 확정 | 해결 | 최초 PR | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23-event-registration-type-pr693-F01 | P1 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T14:29:41+09:00 | 2026-12-23T14:39:51+09:00 | #693 | FIXED |
| 2026-12-23-event-registration-type-pr693-F02 | P1 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T14:29:49+09:00 | 2026-12-23T14:39:51+09:00 | #693 | FIXED |
| 2026-12-23-event-registration-type-pr693-F03 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T14:29:49+09:00 | 2026-12-23T14:39:51+09:00 | #693 | FIXED |
| 2026-12-23-event-registration-type-pr693-F04 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T14:28:59+09:00 | 2026-12-23T14:38:58+09:00 | #693 | FIXED |
| 2026-12-23-event-registration-type-pr693-F05 | P2 · TEST · INTRODUCED | PRECHECK | 2026-12-23T14:27:30+09:00 | 2026-12-23T14:39:21+09:00 | #693 | FIXED |
| 2026-12-23-event-registration-type-pr693-F06 | P3 · TEST · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T14:29:31+09:00 | 2026-12-23T14:39:34+09:00 | #693 | FIXED |

## 사건 이력

| 사건 ID | 문제 ID | 종류 | 발생 시각 | 근거·조치 방향 | 관련 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23-event-registration-type-pr693-F01-E01 | 2026-12-23-event-registration-type-pr693-F01 | CONFIRMED | 2026-12-23T14:29:41+09:00 | 구버전에서 점검 글을 관리자가 공개하자 일반 접수와 사진 준비 201. 구버전 저장 차단 및 신청 허용 불리언 분리 필요. | #693 |
| 2026-12-23-event-registration-type-pr693-F02-E01 | 2026-12-23-event-registration-type-pr693-F02 | CONFIRMED | 2026-12-23T14:29:49+09:00 | 외부 전환 후 신버전 복귀 시 내부 신청 201. 유형·불리언이 불일치하면 접수 차단 필요. | #693 |
| 2026-12-23-event-registration-type-pr693-F03-E01 | 2026-12-23-event-registration-type-pr693-F03 | CONFIRMED | 2026-12-23T14:29:49+09:00 | 공개된 점검 글은 복귀 후에도 상세 200. 일반 신청은 409지만 숨기기와 접수 복구 경로가 필요하다. | #693 |
| 2026-12-23-event-registration-type-pr693-F04-E01 | 2026-12-23-event-registration-type-pr693-F04 | CONFIRMED | 2026-12-23T14:28:59+09:00 | 응답 전 수정한 제목이 폼 재생성으로 유실되는 것을 지연 응답으로 확인했다. 저장 중 편집 잠금이나 수정분 보존이 필요하다. | #693 |
| 2026-12-23-event-registration-type-pr693-F05-E01 | 2026-12-23-event-registration-type-pr693-F05 | CONFIRMED | 2026-12-23T14:27:30+09:00 | PR의 일반 신청 테스트 데이터에 registrationType이 없어 TS2322가 발생했다. 빌드 후 재검증 및 이전 dev와 대조했다. | #693 |
| 2026-12-23-event-registration-type-pr693-F06-E01 | 2026-12-23-event-registration-type-pr693-F06 | CONFIRMED | 2026-12-23T14:29:31+09:00 | MSW의 유형 생략 요청은 실제 API에서 필수 불리언도 누락되어 INVALID_REQUEST를 반환했다. 요청 보정 및 오류 코드 검증이 필요하다. | #693 |
| 2026-12-23-event-registration-type-pr693-F01-E02 | 2026-12-23-event-registration-type-pr693-F01 | FIXED | 2026-12-23T14:39:51+09:00 | 저장 경로 분리와 DB 제약을 적용했다. 구버전에서 전용 저장 405·404, 강제 공개 거절 후 비회원 신청·사진 준비 404, 복귀 후 초안 유지. | #693 |
| 2026-12-23-event-registration-type-pr693-F02-E02 | 2026-12-23-event-registration-type-pr693-F02 | FIXED | 2026-12-23T14:39:51+09:00 | 일반·외부는 기존 불리언을 기준으로 읽고 쓴다. 외부 전환 뒤 신청·사진 준비 409, 반대 전환 뒤 비회원 신청 201과 중복 409. | #693 |
| 2026-12-23-event-registration-type-pr693-F03-E02 | 2026-12-23-event-registration-type-pr693-F03 | FIXED | 2026-12-23T14:39:51+09:00 | 점검 글을 공개 조회에서 제외하고 숨기기와 신청자 확인을 제공했다. 기존 DB 사본에서 숨김 복구, 신청 한 건 보존, 공개 상세 404를 확인했다. | #693 |
| 2026-12-23-event-registration-type-pr693-F04-E02 | 2026-12-23-event-registration-type-pr693-F04 | FIXED | 2026-12-23T14:38:58+09:00 | 저장 중 폼을 잠갔다. 관리자 화면에서 지연 응답과 실패 후 재편집을 검증했다. | #693 |
| 2026-12-23-event-registration-type-pr693-F05-E02 | 2026-12-23-event-registration-type-pr693-F05 | FIXED | 2026-12-23T14:39:21+09:00 | 일반 행사 테스트 데이터에 GENERAL을 명시했다. Next.js 빌드 후 테스트 파일을 포함한 타입 검사가 통과했다. | #693 |
| 2026-12-23-event-registration-type-pr693-F06-E02 | 2026-12-23-event-registration-type-pr693-F06 | FIXED | 2026-12-23T14:39:34+09:00 | MSW와 실제 PUT에서 유형 누락 EVENT_INVALID_INPUT과 필수 불리언 누락 INVALID_REQUEST를 구분하고 원래 점검 글이 유지됨을 확인했다. | #693 |
