# OTR 목록 조회 로그 검증

작업 ID `2026-12-13-auditionpost-list-fetch-logging`, 평가표 v1. OTR 목록 조회만 범위에 포함한다.

| ID | 흐름·실패 경계 | 기대 결과 | 검증 방법 | 필수 | 결과 |
| --- | --- | --- | --- | --- | --- |
| R01 | 첫 목록 조회의 HTTP 응답 지연 | 기존 스케줄러 성공과 별개로 조회 실패 원인·시간 한 줄 | 루프백 서버와 실제 Jsoup 클라이언트 전후 비교 | 예 | PASS |
| R02 | 다음 목록 조회 성공 | 조회 성공 한 줄과 목록 건수. 신규 등록·발송 건수와 혼동하지 않음 | 같은 루프백 시나리오 및 0건 경계 테스트 | 예 | PASS |
| R03 | HTTP 오류 및 Slack 기존 동작 | HTTP 상태만 추가 기록. 오류·정상 알림 및 대기 처리 방식 유지 | HTTP 503 예외·알림 테스트와 기존 공고 서비스 테스트 | 예 | PASS |
| R04 | CloudWatch 필터 | 새 이벤트만 추가로 통과. 기존 필터·미수집 발송 로그 유지 | dev/prod 설정을 로컬 렌더링하여 JSON 매칭 확인 | 예 | PASS |
| R05 | 운영 AWS 수집 | 운영 AWS 무변경. 실제 수신 여부는 차후 배포 검증 | 운영 배포 범위 제외 | 아니오 | N/A |
| R06 | 미사용 참조·문서 경로 | 새 코드·설정에 소비자가 있고 평가 링크가 해석됨 | 독립 검토와 수정 후 상대 경로 존재 확인 | 예 | PASS |

완료 조건은 [모니터링 흐름](../../../../../../../../docs/operations/monitoring.md)을 따른다.

## 로컬 결과

`AuditionListFetchLoggingTest`는 실제 Jsoup 요청을 127.0.0.1에 연결해 첫 응답은 보류하고 다음 응답은 합성 HTML 한 건을 반환한다. Slack과 저장소 경계는 모의 객체다. 변경 전에는 두 실행의 알림 검증을 통과한 뒤 목록 로그가 0개여서 새 요구사항의 단언만 실패했다. 변경 후에는 두 목록 결과를 기록했고 오류 경보 1번과 정상 알림 1번은 동일했다.

| 요청 | 변경 전 | 변경 후 |
| --- | --- | --- |
| 첫 조회 | `SLOW_SERVICE outcome=SUCCESS elapsedMs=5105`, 목록 로그 없음 | `AUDITION_LIST_FETCH result=FAILURE elapsedMs=5098 errorType=HttpTimeoutException`, `SLOW_SERVICE outcome=SUCCESS elapsedMs=5102` |
| 다음 조회 | 1건 알림은 검증됐으나 목록 로그 없음 | `AUDITION_LIST_FETCH result=SUCCESS elapsedMs=41 fetchedCount=1` |

503과 빈 정상 목록도 각각 상태 코드가 있는 실패와 조회 건수 0의 성공으로 구분했다. dev/prod 필터는 새 이벤트의 성공·실패를 모두 통과시켰고, 기존 `SLOW_SERVICE`의 통과와 `AUDITION_NOTICE_DELIVERY_FAILED`의 제외를 유지했다.

`./gradlew --offline test --tests 'art.yesulin.auditionpost.*' checkstyleMain checkstyleTest`에서 테스트 179개 및 두 스타일 검사가 통과했다. 운영 AWS 변경·배포는 하지 않았고 CloudWatch 원격 수신은 확인하지 않았다.

## 발견과 조치

| 문제 ID | 심각도 · 유형 · 유입 | 발견 경로 · 최초 기록 PR | 근거와 조치 | 상태 · 재검증 |
| --- | --- | --- | --- | --- |
| 2026-12-13-auditionpost-list-fetch-logging-F01 | P2 · TEST · INTRODUCED | PRECHECK · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) | 첫 실험의 상대 링크가 OTR에 맞는 형태가 아니어서 실제 상세 읽기로 이어졌다. 이 실행은 비교에서 제외했다. 합성 HTML에 올바른 절대 링크를 넣고 테스트는 목록 연결 이외의 모든 연결을 실패시키도록 바꿨다. | FIXED · 동일한 루프백 실험으로 변경 전후 재검증 |
| 2026-12-13-auditionpost-list-fetch-logging-F02 | P3 · DOC · INTRODUCED | INDEPENDENT_REVIEW · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) | 이 기록의 모니터링 문서 상대 경로가 한 단계 부족했다. 경로를 수정했다. | FIXED · 상대 링크 존재 확인 |

| 사건 ID | 문제 ID | 사건 | 기록 시각 | 근거 · PR |
| --- | --- | --- | --- | --- |
| F01-E01 | 2026-12-13-auditionpost-list-fetch-logging-F01 | CONFIRMED | 2026-12-13T21:06:27+09:00 | 외부 연결을 거절하도록 바꾼 테스트에서 상세 URL 호출이 드러남 · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) |
| F01-E02 | 2026-12-13-auditionpost-list-fetch-logging-F01 | FIXED | 2026-12-13T21:07:36+09:00 | 변경 전후 모두 같은 루프백 시나리오로 재검증 · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) |
| F02-E01 | 2026-12-13-auditionpost-list-fetch-logging-F02 | CONFIRMED | 2026-12-13T21:08:28+09:00 | 독립 검토의 끊어진 링크 확인 · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) |
| F02-E02 | 2026-12-13-auditionpost-list-fetch-logging-F02 | FIXED | 2026-12-13T21:08:28+09:00 | 수정된 상대 경로 존재 확인 · [#678](https://github.com/woowacourse-teams/2026-yesulin/pull/678) |

독립 평가 1회. 추가 미사용 파일·코드·설정·의존성·옛 문서 문제는 없었다. 필수 PASS 5 / FAIL 0 / UNVERIFIED 0. 전체 N/A 1. 발견 2 / 해결 2 / 미해결 0 / P0 0 / P1 0 / P2 1 / P3 1. PRECHECK 1 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 0 / EXTERNAL 0. 오탐 0.

## 최초 PR 연결

[PR #678](https://github.com/woowacourse-teams/2026-yesulin/pull/678)에 최초 기록했다.
