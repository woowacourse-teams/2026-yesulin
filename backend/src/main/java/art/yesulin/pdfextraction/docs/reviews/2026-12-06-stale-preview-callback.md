# 이전 PDF 변환 시도의 완료 요청

작업 ID `2026-12-06-pdf-stale-preview-callback` · 평가표 v1

| ID | 흐름 및 실패 조건 | 기대 결과 | 검증 |
| --- | --- | --- | --- |
| C1 | 재요청 후 이전 워커가 READY 또는 FAILED 전송 | 전용 409, 현재 작업 상태와 이벤트 보존 | 서버 완료 처리 테스트 |
| C2 | 동일 결과 재전송, 같은 시도의 다른 결과, 미래 시도 번호 | 동일 결과만 성공, 충돌은 기존 오류 코드 | 서버 완료 처리 테스트 |
| C3 | 워커가 이전 시도 전용 409 수신 | 추출 입력 게시와 SQS 실패 보고 없이 종료 | SQS 핸들러 테스트 |
| C4 | 삭제된 작업, 다른 409, 일시 장애 또는 잘못된 오류 응답 | 확인된 삭제만 정상 종료, 나머지는 기존 오류 처리 | 워커 콜백 테스트 |

네 항목 모두 필수. 인증, DB 스키마, 큐 설정 변경은 범위 밖이다. 기준은 [변환 복구 흐름](../flows/pdf-extraction.md)과 [콜백 멱등 정책](../policies/pdf-processing.md)이다.

## 검증 결과

- C1·C2 PASS. 로컬 Spring Boot와 MySQL 8.4에서 현재 시도가 1인 작업으로 HTTP 요청 5건을 보냈다. 이전 READY·FAILED는 전용 409, 미래 시도와 현재 시도의 다른 결과는 일반 충돌 409, 현재 시도의 같은 결과는 204였다. DB의 시도 번호·상태·PDF 해시는 유지됐다.
- 백엔드 전체 빌드 `./gradlew --offline build` 통과. JUnit 테스트 1,623개 통과(실패·건너뜀 0). `DocumentPreviewReceiverTest` 6개와 Checkstyle 검사를 포함한다.
- C3·C4 PASS. Python 워커 테스트 37개 통과. `test_stale_completion_acknowledges_message_without_publishing_or_signalling`에서 READY·FAILED 모두 실패 메시지 0건, 추출 입력 게시와 후속 신호 0건을 확인했다. 일반 충돌, 손상된 JSON, 일시 오류는 SQS 실패 목록에 남았다.
- 독립 평가 1회. 별도 에이전트가 서버의 작업 잠금, 오류 응답의 HTTP 상태·코드 조합, 워커의 게시 분기, 구버전 호환, 미사용 변경과 문서 링크를 대조했다. 추가로 발견한 문제는 없다. 구버전 워커는 새 409를 받으면 기존처럼 재시도할 수 있다. 실제 AWS 배포·실행은 이번 검증 범위 밖이다.

작업 ID `2026-12-06-pdf-stale-preview-callback`, 평가일 2026-12-06. 필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0. 최초 기록 [PR #664](https://github.com/woowacourse-teams/2026-yesulin/pull/664).

| 문제 ID | 발견·해결 시각 (KST) | 근거 및 조치 |
| --- | --- | --- |
| 2026-12-06-pdf-stale-preview-callback-F01 | 2026-12-06T00:17+09:00 확인, 2026-12-06T00:21+09:00 해결 | PRECHECK, P2/FLOW/EXISTING, FIXED. 이전 시도 콜백도 일반 충돌과 함께 SQS 실패로 보고됐다. 전용 오류 응답만 정상 종료로 분류하고 HTTP 및 워커 테스트로 검증했다. |

신규 확정 1 / 해결 1 / 미해결 0, P0 0 / P1 0 / P2 1 / P3 0. PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0. 오탐 0.

## 상태 이력

| 사건 ID | 문제 ID | 사건 | 발생 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| F01-E01 | 2026-12-06-pdf-stale-preview-callback-F01 | CONFIRMED | 2026-12-06T00:17+09:00 | 이전 시도의 완료 요청도 일반 충돌로 처리돼 워커가 SQS에 실패로 보고 |
| F01-E02 | 2026-12-06-pdf-stale-preview-callback-F01 | FIXED | 2026-12-06T00:21+09:00 | 전용 409에서 후속 게시 및 실패 보고 없이 종료. 서버 HTTP 응답과 워커 테스트로 검증 |
