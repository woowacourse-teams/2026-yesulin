# 서버 종료 후 다른 인스턴스에서 예매 응답 복구

- 작업 ID `2026-12-08-show-reservation-response-handoff`, 평가표 v1, 평가일 2026-12-08 (KST).
- [기존 응답 유실 복구](2026-12-04-show-reservation-retry.md)는 요청 ID가 같은 재시도를 원래 예매 결과로 돌려준다. 이번에는 같은 서버로 재시도하지 않고, **저장한 프로세스를 종료한 뒤 다른 프로세스**에 보냈다.
- 대상은 `dev` 병합 커밋 `e475b4f2`와 동일한 백엔드 소스다. 제품 코드나 배포 설정을 바꾸지 않고 [로컬 검증 스크립트](../../../../../../../../scripts/verify_reservation_instance_handoff.py)만 추가했다.

| ID | 흐름 | 실패 경계 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | 두 서버와 전용 DB | 같은 서버를 다시 호출하거나 실환경에 접속 | 서로 다른 JVM 두 개가 같은 격리 MySQL 사용 | PID·포트·readiness와 Flyway 확인 | 예 | PASS |
| H2 | 첫 응답 유실 | 타임아웃만 보고 커밋을 추정 | A의 201을 중계기에서 폐기. 클라이언트는 헤더 미수신. DB 확정 1건, 잔여 3→2석 | 실제 HTTP 및 MySQL 직접 조회 | 예 | PASS |
| H3 | A 종료 후 B로 재시도 | 새 예매로 처리되거나 좌석 중복 차감 | B가 같은 요청 ID에 원래 예매번호 반환. 잔여 2→2석, 최종 1건·1매 | 실제 프로세스 종료 후 201 본문·SQL 전후 대조 | 예 | PASS |
| H4 | 재현과 정리 | 임시 데이터 잔류 또는 운영 코드 변경 | 재현 스크립트와 근거가 남고 실험용 데이터·프로세스만 제거 | 실행 결과와 변경 범위 대조 | 예 | PASS |

## 재현 방법

JDK 25, Python 3, 로컬 MySQL 서버·클라이언트 실행 파일을 준비한다. 저장소 루트에서 실행한다.

```bash
(cd backend && ./gradlew bootJar)
python3 -B backend/scripts/verify_reservation_instance_handoff.py \
  --jar backend/build/libs/application.jar \
  --java "$JAVA_HOME/bin/java" \
  --mysql-bin /usr/local/mysql/bin
```

스크립트는 기존 DB나 `local.env`를 읽지 않고 임시 디렉터리와 계정을 만든다. 서버는 기존 `local` 프로필로 기동하고 파일 저장소의 버킷 초기화만 루프백 스텁으로 응답한다. 예매·CSRF·공개 잔여석은 실제 HTTP API를, 저장 결과는 MySQL을 사용한다. 실험 결과는 표준 출력에 JSON으로 남긴다.

이 검증은 두 JVM 사이에서 복구가 가능한지 확인한 것이다. 실제 AWS 배포, 로드밸런서 전환, 요청이 끊기지 않는다는 보장이나 선착순 대기열은 검증하지 않았다.

## 실행 근거

- 17:48 KST에 동일한 JAR로 A(PID 9311, 포트 59512)와 B(PID 9326, 포트 59513)를 실행했다. MySQL 9.7.0 전용 스키마 `yesulin_booking_handoff_lab`에 Flyway 125개가 적용됐다.
- A에서 잔여 3석을 조회한 뒤 1매를 예매했다. 중계기는 A의 `201`을 받았지만 클라이언트에는 응답 헤더를 보내지 않았다. A에서 잔여 2석과 DB 행 ID `1`을 확인한 뒤 A를 종료했다.
- A 종료 상태에서 동일 본문과 요청 ID로 B에 다시 보냈다. B의 `201` 본문은 원래 응답과 같았고 예매번호는 실험값 `KRJHLV88`이었다. B 재시도 전후에 DB 행 ID·요청 키·예매번호가 같았고, 확정 1건·1매와 잔여 2석이 유지됐다.
- 같은 소스에서 `./gradlew --offline --no-daemon test --tests 'art.yesulin.show.application.reservation.ReservationServiceTest'`로 기존 회귀 테스트 24개가 통과했다. 종료 후 두 애플리케이션과 MySQL의 루프백 포트가 모두 닫혔고, 스크립트가 합성 데이터 및 설정 디렉터리를 제거했다.

## 평가 문제

| 문제 ID | 심각도·유형·유입 | 발견 경로 | 상태 | 근거와 조치 |
| --- | --- | --- | --- | --- |
| `2026-12-08-show-reservation-response-handoff-F01` | P3 · TEST · INTRODUCED | PRECHECK | FIXED | `Path.open`이 지원하지 않는 인자를 넘겨 초기화 전에 종료됐다. 권한이 제한된 파일을 표준 `open`으로 생성하도록 고쳤다. |
| `2026-12-08-show-reservation-response-handoff-F02` | P3 · TEST · INTRODUCED | PRECHECK | FIXED | 격리 프로필에 공고 링크 기본 주소가 없었고 메일 빈을 끄면 애플리케이션이 기동하지 않았다. 루프백 URL·SMTP와 합성 주소로 기본 설정을 충족시켰다. |

| 사건 ID | 문제 ID | 사건 | 발생 시각(KST) | 최초 기록 PR | 근거 |
| --- | --- | --- | --- | --- | --- |
| F01-E01 | `2026-12-08-show-reservation-response-handoff-F01` | CONFIRMED | 2026-12-08T17:45:31+09:00 | #675 | 임시 설정 파일 열기 오류 확인 |
| F02-E01 | `2026-12-08-show-reservation-response-handoff-F02` | CONFIRMED | 2026-12-08T17:46:08+09:00 | #675 | 격리 기동 실패 확인 |
| F01-E02 | `2026-12-08-show-reservation-response-handoff-F01` | FIXED | 2026-12-08T17:48:37+09:00 | #675 | 최종 스크립트 실행 및 임시 파일 정리 확인 |
| F02-E02 | `2026-12-08-show-reservation-response-handoff-F02` | FIXED | 2026-12-08T17:48:37+09:00 | #675 | 독립 JVM 2개 readiness와 교차 인스턴스 HTTP 확인 |

## 독립 평가

읽기 전용 독립 평가 1회에서 두 JVM의 구분, 헤더 전달 전 응답 폐기, A의 종료 및 B 응답, SQL 전후 결과, 루프백 격리와 정리 근거를 대조했다. 미사용 코드·파일·설정·의존성·옛 문서 및 깨진 링크는 발견하지 못했다.

- 필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0.
- 신규 발견 2 / 해결 2 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 2 / 오탐 0.
- 발견 경로 PRECHECK 2 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0. 최초 PR #675에 연결.

## dev 기준 재검증

- 작업 ID `2026-12-08-show-reservation-response-handoff-dev`, 평가표 v1, 평가일 2026-12-08 (KST).
- 최신 `origin/dev` `161ae119` 기준으로 스크립트와 이 기록, 공연 문서 링크만 옮겼다. 예매 기능·Flyway·CI 설정·배포 설정은 수정하지 않았다.
- 동일한 JAR의 서로 다른 두 JVM에서 재현했다. MySQL 9.7.0에 Flyway 125개 적용 후 A가 응답 유실 전에 `201`을 반환했다. A 종료 후 B의 `201` 본문과 예매번호가 같았다. DB 행 ID·요청 키 유지, 잔여석 3→2→2, 최종 1건·1매를 확인했고, 임시 서버 두 개와 MySQL 리스너를 모두 닫았다.
- 필요할 때 수동으로 실행하는 교차 인스턴스 회귀 검증이다. CI나 AWS 배포 단계에서 이 스크립트를 자동 실행하지 않는다. 실제 배포 전환은 이 PR의 검증 범위가 아니다.

| ID | 흐름 | 실패 경계 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- | --- |
| P1 | 최신 dev에서 변경 분리 | 다른 제품 변경이 함께 들어감 | 스크립트·검증 기록·문서 링크만 포함 | dev SHA, 변경 파일 목록, 원래 워크트리 대조 | 예 | PASS |
| P2 | 교차 인스턴스 재현 | 같은 JVM에 재시도하거나 중복 차감 | A 종료 후 동일 본문·DB 행, 잔여석 3→2→2, 1건·1매 | 동일 JAR 두 개와 격리 MySQL 직접 실행 | 예 | PASS |
| P3 | 격리와 재사용 | 임시 DB가 남거나 런타임/CI에 자동 실행 | 세 포트 종료, 수동 실행 유지, 초기화 비밀번호 파일 미생성 | 종료 증거, 소켓 전용 초기화 및 패키징·CI 분류 확인 | 예 | PASS |
| P4 | dev 병합 | CI·CodeQL 통과 전 병합 또는 main·AWS 수동 변경 | 필수 CI 및 CodeQL 후 dev squash, main·AWS 수동 변경 없음 | GitHub 검사 및 병합 대상 대조 | 예 | UNVERIFIED |

읽기 전용 독립 평가 1회에서 이식 범위와 프로세스 종료 순서, MySQL 행과 응답 일치, 임시 정리, 배포 패키징 및 링크를 확인했다. 독립 평가에서 새 결함이나 불필요한 파일·코드·설정·의존성은 없었다. 이후 GitHub CodeQL에서 아래 한 건을 확인했다.

- 필수 PASS 3 / FAIL 0 / UNVERIFIED 1 / N/A 0.
- 신규 발견 1 / 해결 1 / 미해결 0 / P0 0 / P1 0 / P2 1 / P3 0 / 오탐 0.
- 발견 경로 PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 1. 앞 절 F01·F02는 기존 로컬 검증에서 해결했다.
- P4는 병합 후 PR 본문에 최종 증거를 연결한다.

## 추가 점검 문제

| 문제 ID | 심각도·유형·유입 | 발견 경로 | 상태 | 근거와 조치 |
| --- | --- | --- | --- | --- |
| `2026-12-08-show-reservation-response-handoff-dev-F01` | P2 · TEST · INTRODUCED | EXTERNAL | FIXED | [CodeQL](https://github.com/woowacourse-teams/2026-yesulin/runs/147397071593)이 권한 제한 임시 SQL에 합성 비밀번호를 평문으로 적는 코드를 확인했다. 초기화 단계에서 TCP를 닫고 전용 UNIX 소켓의 표준 입력으로 SQL을 전달한다. 인증을 설정한 뒤에만 루프백 TCP를 연다. |

| 사건 ID | 문제 ID | 사건 | 발생 시각(KST) | 최초 기록 PR | 근거 |
| --- | --- | --- | --- | --- | --- |
| DEV-F01-E01 | `2026-12-08-show-reservation-response-handoff-dev-F01` | CONFIRMED | 2026-12-08T19:46:11+09:00 | #675 | 최초 CodeQL 검사에서 평문 파일 기록 확인 |
| DEV-F01-E02 | `2026-12-08-show-reservation-response-handoff-dev-F01` | FIXED | 2026-12-08T19:47:55+09:00 | #675 | 임시 SQL 파일 제거. 소켓 전용 초기화 후 같은 201 응답·예매번호, 잔여석 3→2→2, 최종 1건·1매, 세 포트와 임시 데이터 정리를 재검증 |

## 최초 PR 연결

[PR #675](https://github.com/woowacourse-teams/2026-yesulin/pull/675)에 위 검증 기록을 최초 연결했다.
