# 동일 예매 동시 취소 수정과 dev 통합

- 작업 ID `2026-12-08-show-reservation-cancellation-dev`, 평가표 v1, 평가일 2026-12-08 (KST).
- 초기 기준 `origin/dev` `82d12dc3`. 기존 브랜치의 응답 복구 변경과 순번 프로토타입을 옮기지 않았다. 취소 서비스, 회귀 테스트 두 건, 구현 설명과 평가 기록만 포함한다.
- 소유권은 예매의 회차 ID로 확인하고, 예매 상태는 해당 행에 쓰기 락을 잡으면서 처음 읽는다. 취소된 예매는 같은 정상 응답을 반환하되 취소 이벤트를 다시 등록하지 않는다. 공연과 회차 행의 잠금, API 계약, Flyway는 변경하지 않는다.

| ID | 흐름 | 실패 경계 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | 최신 dev 위에 변경 분리 | 다른 예매 변경이 이 PR에 포함됨 | 취소 코드·테스트·정본·평가 기록만 변경 | 기준 SHA, diff 및 기존 워크트리 비교 | 예 | PASS |
| D2 | 같은 예매의 동시 취소 | 취소 이벤트가 중복됨 | 같은 성공 응답 두 건, 취소 이벤트·로그 각 한 건, 확정 0매 | RED→GREEN, 격리 MySQL 실제 HTTP와 SQL, 커밋 후 이벤트·로그 | 예 | PASS |
| D3 | 매수 변경과 취소 경합 | 최신 매수와 취소 응답·이벤트가 다름 | 변경이 먼저 커밋하면 응답·DB·이벤트 모두 4매 | RED→GREEN, 격리 MySQL의 잠금 대기 제어와 HTTP | 예 | PASS |
| D4 | 다른 기획사 소유 예매 | 취소 허용 또는 예매 행 잠금 대기 | 404, 상태나 이벤트 변화 없음 | H2 권한 회귀와 격리 MySQL의 별도 기획사 HTTP | 예 | PASS |
| D5 | CI 및 dev 통합 | 필수 CI 없이 병합 또는 배포 확정 오판 | CI 통과 후 dev 병합, 배포는 별도 근거 확인 | GitHub PR·Actions 및 개발 서버 | 예 | UNVERIFIED |
| D6 | 개발 서버 재확인 | 동일 두 응답만으로 이벤트 한 건을 단정 | 테스트용 예매만 사용, 이벤트는 직접 근거로 별도 확인 | 개발 서버 기획사 세션 및 필요한 로그 | 아니오 | UNVERIFIED |

## 검증 근거

- 최신 dev에서 RED를 재현했다. 취소 두 건의 이벤트가 `[2, 2]`였고, 매수 변경과 경합하면 취소 응답이 기대 4매 대신 2매였다.
- H2 공연·예매 테스트 92개 및 Checkstyle 메인/테스트를 통과했다.
- 격리 MySQL 9.7.0에 Flyway 125개를 적용하고 실제 HTTP 시험 세 건을 통과했다. 같은 행의 두 락 대기를 확인한 뒤 락을 풀었고 두 200의 본문이 같았다. 확정은 0매, 취소 이벤트와 로그는 각 한 건이었다. 매수 변경 우선은 응답·DB·이벤트가 4매였다. 다른 기획사는 같은 행이 잠겨 있어도 404였고 확정 2매와 이벤트 없음이 유지됐다. 임시 MySQL과 루프백 소켓·데이터·접속 값을 정리했다.

## 문제와 상태 이력

| 문제 ID | 분류·발견 경로 | 최초 확인(KST) | 상태 | 근거·조치 |
| --- | --- | --- | --- | --- |
| `2026-12-07-show-reservation-mixed-writes-F01` | 기존 · P3 · CODE · PRECHECK | 2026-12-07T15:23:18+09:00 | FIXED | 기존 작업의 중복 취소 이벤트 결함. 이번 기준에서 RED 재현 후 해당 예매 행 잠금으로 해결. |
| `2026-12-07-show-reservation-mixed-writes-F02` | 기존 · P2 · CODE · PRECHECK | 2026-12-07T15:23:18+09:00 | FIXED | 기존 작업의 취소 시 최신 매수 불일치. 최신 엔티티를 잠금과 함께 처음 읽어 해결. |
| `2026-12-08-show-reservation-cancellation-dev-F01` | 신규 · P3 · TEST · PRECHECK | 2026-12-08T15:35:15+09:00 | FIXED | 회귀 테스트를 분리하면서 두 줄이 Checkstyle 120자 규칙을 넘었다. 줄을 나누고 Checkstyle을 재검증했다. |

| 사건 ID | 문제 ID | 사건 | 발생 시각(KST) | 최초 기록 PR | 근거 |
| --- | --- | --- | --- | --- | --- |
| OLD-F01-E01 | `2026-12-07-show-reservation-mixed-writes-F01` | CONFIRMED | 2026-12-07T15:23:18+09:00 | PENDING | 원진단의 이벤트와 로그 두 건 |
| OLD-F01-E02 | `2026-12-07-show-reservation-mixed-writes-F01` | FIXED | 2026-12-07T15:59:45+09:00 | PENDING | 원수정의 HTTP 200 두 건과 이벤트 한 건 |
| OLD-F02-E01 | `2026-12-07-show-reservation-mixed-writes-F02` | CONFIRMED | 2026-12-07T15:23:18+09:00 | PENDING | 원진단의 DB 4매, 응답·이벤트 2매 |
| OLD-F02-E02 | `2026-12-07-show-reservation-mixed-writes-F02` | FIXED | 2026-12-07T15:59:46+09:00 | PENDING | 원수정의 DB·응답·이벤트 4매 일치 |
| F01-E01 | `2026-12-08-show-reservation-cancellation-dev-F01` | CONFIRMED | 2026-12-08T15:35:15+09:00 | PENDING | 두 테스트 줄 길이 규칙 위반 |
| F01-E02 | `2026-12-08-show-reservation-cancellation-dev-F01` | FIXED | 2026-12-08T15:35:38+09:00 | PENDING | 줄을 나눈 뒤 H2와 Checkstyle 재검증 성공 |

## 독립 평가

읽기 전용 독립 평가 1회에서 최신 dev 기준 분리 범위, 회차 ID 조회와 예매 잠금 순서, 실제 HTTP·SQL·이벤트·로그와 임시 인스턴스 정리를 대조했다. 미사용 코드·설정·의존성·파일이나 깨진 링크는 없었다.

- 필수 PASS 4 / FAIL 0 / UNVERIFIED 1 / N/A 0. 선택 미확인 1.
- 신규 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 1 / 오탐 0. 기존 사건 2건의 해결을 최신 dev 기준으로 재검증했다.
- 발견 경로 PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0.

## 최초 PR 연결

PENDING.
