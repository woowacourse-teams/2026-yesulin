# 이벤트 신청 변경 통합 검증

작업 ID `2026-12-22-event-registration-integration` · 2026-12-22 KST · 이벤트 신청과 사진 · v1 · PR #690

[도메인](../README.md) · [규칙](../AGENTS.md) · [참가 신청 API](../../../../../../../../docs/api.md) · [제품 정책](../../../../../../../../../docs/domain.md)

## 평가 기준

|ID|흐름|실패 조건|기대 결과|검증 방법|필수|
|---|---|---|---|---|---|
|R1|사진 검증과 최종 저장|검사 중 행사 잠금, 검사 후 마감이나 마지막 자리 재확인 누락|저장소 호출이 끝난 뒤 잠금과 정원·마감·중복·사진 재확인|트랜잭션 경계, 단위·경합 검사|예|
|R2|동일 요청 재전송|중복 저장, 다른 본문에 같은 ID 반환, 구버전 불가|같은 본문은 최초 ID 복구, 충돌 구분, 키 생략 호환|서비스·저장소·HTTP 오류 계약 및 테스트|예|
|R3|삭제와 복구|롤백 시 사진 삭제, 실패 시 삭제 작업 유실, 관리자 수정 훼손|DB 변경과 삭제 예약을 같이 커밋하고 재시도, 상태 보존|스케줄러·마이그레이션·서비스 테스트|예|
|R4|신청 화면과 재시도|응답 유실 시 입력 유실, 이탈 뒤 응답 적용, 요청 번호 저장·노출|같은 화면에서 수동 재시도, 편집·취소·정상 완료 구분|클라이언트·MSW·폼 테스트와 계약 대조|예|
|R5|운영 호환과 로그|사진 덮어쓰기, DB 오류에 연락처 노출, 비이벤트 흐름 손상|조건부 업로드, 저장 실패와 중복 구분, JDBC 로그 보호|스토리지·로깅 테스트, 계약·범위 대조|예|
|R6|통합 및 배포 준비|마이그레이션 충돌, 컴파일 실패, 잔여 실험 코드 또는 불필요한 설정|최신 통합 브랜치에 제품 변경·검증·문서만 포함|빌드·정적 검사·링크·미사용 파일 및 의존성 확인|예|
|R7|외부 연동·실기기|혼합 버전 복구, 실제 전송 및 단말 차이|개발 배포 후 서버 교체, 브라우저와 저장소 연동 확인|별도 배포 확인과 실기기 검증|아니오|

## 통합 단계 검증 근거

- 기준 커밋은 dev의 `7b62e029`이다. 2026-12-22에 제품 구현과 테스트, 계약 문서를 적용하고 공고 추천 등 최신 변경을 보존했다. 성능 측정용 코드와 모의 저장소 설정은 제품에 포함하지 않았다.
- R1~R3 및 R5의 검증 대상은 JDK 25의 `./gradlew build --offline --no-daemon --max-workers=3`과 정적 검사, `EventRegistrationServiceTest`, `EventRegistrationPhotoStorageTest`, `PhotoVerificationBudgetTest`, `JdbcErrorLogFilterTest`다. 첫 실행의 1,722건 중 이벤트 132건은 통과했다. 시간표 4건은 JVM 힙 부족 때문에 실행하지 못했다. 첫 컨텍스트 생성의 `OutOfMemoryError: Java heap space`와 이후 3건의 컨텍스트 로딩 실패를 구분했다. `tasks.withType<Test>`에만 최대 힙을 1g에서 2g로 조정했다. 서비스의 JVM 옵션은 유지했다. 전체 빌드를 다시 실행해 1,722건이 모두 통과했다. 실패·오류·건너뜀은 0건이다.
- 조립한 앱을 내부망에서 새 MySQL 8.4.11과 모의 사진 서버로 기동했다. 각 환경에 Flyway 131개를 적용했다. 실제 HTTP로 응답 유실·동시 접수 등 16개, CSRF·형식·유일성·재기동 등 28개 검사를 통과했다. 50석 중 49석이 찬 행사에 30건을 경합시켜 1건이 저장되고 29건이 마감 응답을 받았다.
- 같은 앱에서 조회 11종 107건과 사진 검증을 보류한 사이 공고 조회 3건을 확인했다. 잘못된 키와 파일 서명, 모의 저장소 실패, 저장 실패에서 각각 400·400·502·500과 신규 저장 없음, 사진 키 보존을 확인했다. 이 세 검사는 별도 로컬 검증 도구로 수행했고 각 임시 환경을 정리했다.
- R4는 Node 24.22.3에서 `npm test`, `npm run lint`, `npm run build`로 확인했다. 232개 파일의 테스트 1,477개가 통과했다. `event-registration-form.test.tsx`, `events/api.test.ts`, `event-handlers.test.ts`에서 동일 번호 재전송과 입력 보존, 거절·수정·이탈 흐름을 확인했다. 기본 Node 26의 기존 배우 화면 테스트 6건은 localStorage를 사용할 수 없어 실패했다. 로컬 포트 사용이 제한된 환경의 모의 서버 바인딩 오류도 분리했다. 저장소와 CI가 지정한 Node 24로 로컬 모의 서버를 사용할 수 있는 환경에서 재검증했다.
- R6은 신규 마이그레이션 4개의 버전 중복·순서와 이전 버전 계약 검사, 변경 파일과 문서 링크, 새 의존성 참조를 확인했다. `apache5-client`는 저장소 클라이언트, `httpcore5`는 S3 오류 분류에 사용한다.
- R7은 이번 통합 검증에서 실제 단말, 실서비스 사진·알림, 혼합 버전 배포, 운영 크기의 인덱스 생성 시간과 롤백을 확인하지 않았다. 신규 업로드의 조건부 PUT 헤더와 기존 화면의 호환성을 확인하고, 기존 정리 작업과 배포가 겹치지 않게 한다. 모든 API 인스턴스가 요청 번호를 지원해야 재전송 복구를 보장할 수 있다. 구버전 서버에 이미 저장한 신청에 요청 번호를 소급하지 않는다.

## 판정과 문제 집계

2026-12-22 KST · 이벤트 신청 v1 · 독립 평가 1회

|항목|판정|근거|
|---|---|---|
|R1|PASS|사진 확인 중 조회, 30건의 마지막 자리 경합과 최종 검증 순서를 대조했다.|
|R2|PASS|신청 ID 회수, 같은 키의 경합과 충돌, 키 생략, 재기동, 중복·정원 보존을 점검했다.|
|R3|PASS|삭제 예약을 같은 트랜잭션에 저장하고 재시도하는 흐름과 입금·수동 마감 보존, 롤백 검사를 확인했다.|
|R4|PASS|입력·사진·요청 번호를 같은 화면에서 유지하고 편집과 이탈, 실패 시 동작을 구분했다.|
|R5|PASS|저장 실패와 중복 판정, 조건부 PUT 재시도, 로그 필터 등록과 개인정보 비노출 검사를 대조했다.|
|R6|PASS|독립 평가 때 전체 빌드 결과는 미확인이었다. 이후 테스트 힙만 조정하고 백엔드 전체 재검증과 프론트 빌드 및 검사, 변경 범위를 확인했다. 사용하지 않는 파일·설정·의존성·코드·이전 문서와 끊긴 링크를 발견하지 못했다.|
|R7|UNVERIFIED|외부 저장소·알림·실기기·배포 환경은 이번 통합 검증 범위에 포함하지 않았다.|

필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0 · 검증률 6/6 · 선택 UNVERIFIED 1건(R7)

통합 작업 신규 발견 1 / 해결 1 / 미해결 0 · P0 0 / P1 0 / P2 1 / P3 0 · PRECHECK 0 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 0 / EXTERNAL 0 · 오탐 0.

기존 `2026-12-21-event-admission-review-F01`(P2, OPEN)은 동일 요청이 확인돼도 인원과 번호를 함께 조회하는 비용이다. 집계 생략 후보에서 신규 접수 비용이 늘어 현재 통합 조회를 유지했다. 선행 검토의 상태 변경은 [아래 이력](#선행-사건-이력)에 한 번씩 기록했다.

## 통합 검증의 문제와 추가 전용 이력

|문제 ID|심각도·유형·유입|경로|최초 확인 KST|최초 기록 PR|조치·재검증|상태|
|---|---|---|---|---|---|---|
|2026-12-22-event-registration-integration-F01|P2 TEST UNKNOWN|INDEPENDENT_REVIEW|2026-12-22T17:21:17+09:00|#690|전체 테스트 JVM의 힙 부족으로 마지막 컨텍스트 생성 실패. 테스트만 최대 2g로 조정. 전체 빌드를 다시 실행해 1,722건이 모두 통과했다. 실패·오류·건너뜀은 0건이다.|FIXED|

|사건 ID|문제 ID|사건|발생 시각|근거|관련 PR|
|---|---|---|---|---|---|
|INT-E01|2026-12-22-event-registration-integration-F01|CONFIRMED|2026-12-22T17:21:17+09:00|TimetableControllerTest 최초 오류의 원인이 Java heap space임을 확인|#690|
|INT-E02|2026-12-22-event-registration-integration-F01|FIXED|2026-12-22T17:25:54+09:00|테스트 JVM 2g에서 전체 1,722건 통과|#690|

## 이벤트 신청 구현의 선행 평가

작업별 평가일은 작업 ID의 날짜(한국 시각)다. 각 작업은 이벤트 평가표 v1로 독립 평가를 한 차례 진행했고 오탐은 0건이었다. 모든 최초 기록 PR과 아래 사건의 관련 PR은 #690으로 기록한다. 이 기록은 당시 판정과 이후 수정 확인을 연결한다. 과거에 확정된 문제를 통합 검토에서 새로 발견한 문제로 합산하지 않는다.

구현 작업 12개의 최초 확정 문제 31건을 각 원래 작업에 한 번씩 배정했다. 발견 31 / 해결 31 / 미해결 0, P0 0 / P1 0 / P2 6 / P3 25, PRECHECK 17 / INDEPENDENT_REVIEW 10 / POST_FIX_CHECK 4 / EXTERNAL 0이다. 저장 실패 구분의 F01은 뒤이은 JDBC 로그 작업에서 해결했다. 이 표의 문제 수는 후속 해결을 반영했다.

표의 판정은 PASS / FAIL / UNVERIFIED / N/A, 문제는 발견 / 해결 / 미해결, 심각도는 P0 / P1 / P2 / P3, 경로는 PRECHECK / INDEPENDENT_REVIEW / POST_FIX_CHECK / EXTERNAL 순서다. 마지막 열은 선택 항목 중 확인하지 못한 항목의 ID다.

|작업 ID|검토 범위|판정|문제|심각도|경로|선택 미확인|
|---|---|---|---|---|---|---|
|2026-12-16-event-photo-lock-scope|명함 사진 검증과 이벤트 접수 잠금 분리|5/0/0/0|3/3/0|0/0/2/1|0/2/1/0|—|
|2026-12-16-event-photo-range-get|명함 사진 Range GET|6/0/0/0|0/0/0|0/0/0/0|0/0/0/0|—|
|2026-12-16-event-photo-timeout|사진 검증 시간 제한|6/0/0/0|3/3/0|0/0/1/2|2/1/0/0|—|
|2026-12-16-event-pool-timeout|이벤트 사진 검증 연결 획득 시간 초과 처리|5/0/0/0|0/0/0|0/0/0/0|0/0/0/0|—|
|2026-12-16-event-order|행사 신청 잠금 순서 및 사진 정리 호환성|5/0/0/0|2/2/0|0/0/0/2|2/0/0/0|—|
|2026-12-17-event-photo-create-only|이벤트 명함 사진 덮어쓰기 방지|5/0/0/0|1/1/0|0/0/0/1|0/1/0/0|—|
|2026-12-18-event-photo-deletion|신청 삭제 후 명함 사진 정리 복구|7/0/0/0|2/2/0|0/0/0/2|0/0/2/0|—|
|2026-12-19-event-registration-save-error|중복과 저장 실패 구분|6/0/0/2|2/2/0|0/0/1/1|2/0/0/0|—|
|2026-12-19-event-registration-jdbc-log|이벤트 참가 신청 중 DB 오류 로그의 연락처 보호|6/0/0/2|0/0/0|0/0/0/0|0/0/0/0|—|
|2026-12-20-event-idempotency-backend|응답 유실 복구 백엔드 구현|8/0/0/0|7/7/0|0/0/1/6|5/2/0/0|B9|
|2026-12-20-event-idempotency-frontend|수동 재전송과 응답 유실 복구|8/0/0/0|9/9/0|0/0/1/8|6/3/0/0|U9|
|2026-12-21-event-admission-integration|조회 통합과 경합 회귀 테스트|6/0/0/0|2/2/0|0/0/0/2|0/1/1/0|I7|

B9는 당시 화면·혼합 배포·실기기·외부 연동과 부하 범위다. U9는 실제 iOS 단말·운영 경로·알림 전달·부하 한계, I7은 실제 인프라·실기기 입력 보존 및 재전송 최적화다. 이후 화면 동작을 별도로 검증했어도 이전 평가 당시의 미확인 표시는 유지했다. 저장 실패 검토의 N/A는 권한·수동 변경과 운영·브라우저·실저장소다. JDBC 로그 검토의 N/A는 권한·수동 변경과 운영·과거 로그·외부 전송이다.

### 구현 작업 문제

|문제 ID|심각도·유형·유입|발견 경로|최초 확정|해결 시각|문제|조치·검증 및 상태|
|---|---|---|---|---|---|---|
|2026-12-16-event-photo-lock-scope-F01|P2 FLOW INTRODUCED|INDEPENDENT_REVIEW|2026-12-16T01:49:57+09:00|2026-12-16T01:53:01+09:00|동일 전화번호와 사진의 동시 신청에서 400 반환|중복 판정 우선, 재현 시험에서 409 확인 · FIXED|
|2026-12-16-event-photo-lock-scope-F02|P2 FLOW EXISTING|INDEPENDENT_REVIEW|2026-12-16T01:50:08+09:00|2026-12-16T01:53:01+09:00|삭제 응답 유실 후 이미 지워진 사진으로 접수 가능|삭제 전 정리 시작 표시, 접수 거절 및 재정리 확인 · FIXED|
|2026-12-16-event-photo-lock-scope-F03|P3 CODE INTRODUCED|POST_FIX_CHECK|2026-12-16T01:52:18+09:00|2026-12-16T01:54:41+09:00|메서드 인자 줄 길이 초과|줄 분리 후 checkstyleMain 통과 · FIXED|
|2026-12-16-event-photo-timeout-F01|P2 CODE INTRODUCED|INDEPENDENT_REVIEW|2026-12-16T13:31:15+09:00|2026-12-16T13:33:56+09:00|부분 응답 본문 전송이 중단되면 재시도 누락|전송 중단 분류 보완, 1회 중단 후 201과 연속 중단 후 502 확인 · FIXED|
|2026-12-16-event-photo-timeout-F02|P3 CODE INTRODUCED|PRECHECK|2026-12-16T13:27:26+09:00|2026-12-16T13:32:49+09:00|저장소 클래스 import 순서 위반|정렬 후 checkstyleMain 통과 · FIXED|
|2026-12-16-event-photo-timeout-F03|P3 CODE INTRODUCED|PRECHECK|2026-12-16T13:27:26+09:00|2026-12-16T13:32:49+09:00|오버로드 배치 위반|메타데이터 메서드 구분 후 checkstyleMain 통과 · FIXED|
|2026-12-16-event-order-F01|P3 TEST INTRODUCED|PRECHECK|2026-12-16T17:32:38+09:00|2026-12-16T17:33:12+09:00|회귀 시험의 변수 선언 거리 위반|불변 선언 후 checkstyleTest 통과 · FIXED|
|2026-12-16-event-order-F02|P3 TEST INTRODUCED|PRECHECK|2026-12-16T17:33:37+09:00|2026-12-16T17:34:08+09:00|두 번째 요청이 너무 빨라 검증 지연 미재현|시점 조정과 GET 시각 대조를 추가해 두 차례 재측정 · FIXED|
|2026-12-17-event-photo-create-only-F01|P3 UNUSED INTRODUCED|INDEPENDENT_REVIEW|2026-12-17T19:06:25+09:00|2026-12-17T19:07:54+09:00|생성 전용 서명의 미사용 크기 인자|인자 제거, 이벤트·파일 154건과 조건부 PUT 200·412 확인 · FIXED|
|2026-12-18-event-photo-deletion-F01|P3 TEST INTRODUCED|POST_FIX_CHECK|2026-12-18T16:33:54+09:00|2026-12-18T16:35:00+09:00|정리 재시도 시험의 모의 저장소 설정 오류|예외 주입 후 실제 구현으로 전환해 재시도 확인 · FIXED|
|2026-12-18-event-photo-deletion-F02|P3 TEST INTRODUCED|POST_FIX_CHECK|2026-12-18T16:35:00+09:00|2026-12-18T16:36:04+09:00|롤백 시험의 변수 선언 거리 위반|불변 선언 후 관련 110건 및 정적 검사 통과 · FIXED|
|2026-12-19-event-registration-save-error-F01|P2 CODE EXISTING|PRECHECK|2026-12-19T10:12:14+09:00|2026-12-19T10:27:45+09:00|저장 시 중복 번호가 JDBC 경고에 노출|JDBC 로그 제한, H2·MySQL에서 기본·디버그 로그에 합성 번호가 없음을 확인 · FIXED|
|2026-12-19-event-registration-save-error-F02|P3 TEST INTRODUCED|PRECHECK|2026-12-19T10:14:50+09:00|2026-12-19T10:15:23+09:00|신규 시험 메서드명과 줄 길이 위반|명칭·개행 수정 후 이벤트 108건과 정적 검사 통과 · FIXED|
|2026-12-20-event-idempotency-backend-F01|P2 CODE INTRODUCED|PRECHECK|2026-12-20T13:18:06+09:00|2026-12-20T13:19:02+09:00|H2에서 컬럼·제약 동시 추가 실패|DDL 두 문장으로 분리, H2·MySQL 이관 및 이벤트 112건 확인 · FIXED|
|2026-12-20-event-idempotency-backend-F02|P3 CODE INTRODUCED|PRECHECK|2026-12-20T13:19:02+09:00|2026-12-20T13:20:59+09:00|엔티티 들여쓰기 오류|제약 선언 정렬 후 checkstyleMain 통과 · FIXED|
|2026-12-20-event-idempotency-backend-F03|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:19:02+09:00|2026-12-20T13:20:59+09:00|명함 입력 시험 명칭 위반|약어 수정 후 정적 검사 통과 · FIXED|
|2026-12-20-event-idempotency-backend-F04|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:20:59+09:00|2026-12-20T13:23:37+09:00|추상 저장소의 실제 메서드를 호출한 시험 실패|실제 CHECK 제약 롤백·재시도를 포함해 123건 통과 · FIXED|
|2026-12-20-event-idempotency-backend-F05|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:20:59+09:00|2026-12-20T13:23:37+09:00|시험의 변수 선언 거리 위반|변경 전 값 불변 지정 후 checkstyleTest 통과 · FIXED|
|2026-12-20-event-idempotency-backend-F06|P3 DOC INTRODUCED|INDEPENDENT_REVIEW|2026-12-20T13:28:24+09:00|2026-12-20T13:29:30+09:00|사진 확인 시간 초과 시 항상 502로 기술|커밋 유무별 확인 경로로 바로잡고 서비스 시험 두 건과 대조 · FIXED|
|2026-12-20-event-idempotency-backend-F07|P3 TEST INTRODUCED|INDEPENDENT_REVIEW|2026-12-20T13:28:40+09:00|2026-12-20T13:29:48+09:00|201 본문에 ID가 없으면 교체 시험 중단|ID 확인 후 불일치로 분류, 응답 대역 네 종류와 실제 28건 재검사 · FIXED|
|2026-12-20-event-idempotency-frontend-F01|P3 CODE INTRODUCED|PRECHECK|2026-12-20T13:50:05+09:00|2026-12-20T13:50:11+09:00|모의 서버의 불필요한 단언으로 lint 위반|매핑 사용을 수정하고 해당 파일 검사 통과 · FIXED|
|2026-12-20-event-idempotency-frontend-F02|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:55:45+09:00|2026-12-20T13:58:35+09:00|WebKit 사진 발급 시험에서 403|중계 방식 변경 후 쿠키·CSRF와 201 및 PUT 200 확인, 초기 원인 미확인 · FIXED|
|2026-12-20-event-idempotency-frontend-F03|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:56:56+09:00|2026-12-20T13:57:52+09:00|첫 연결 종료만으로 응답 유실을 재현하지 못함|추적 번호별 차단으로 호출 1회와 전송 7회 구분 · FIXED|
|2026-12-20-event-idempotency-frontend-F04|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:57:52+09:00|2026-12-20T13:58:35+09:00|시험 중계 경로 누락으로 사진 PUT 실패|경로 수정 후 발급·전송·신청 도달 확인 · FIXED|
|2026-12-20-event-idempotency-frontend-F05|P3 TEST INTRODUCED|PRECHECK|2026-12-20T13:58:35+09:00|2026-12-20T14:00:26+09:00|WebKit에서 Tab 단독으로 포커스 이동 실패|키 조합으로 실제 이동과 Enter 확인 · FIXED|
|2026-12-20-event-idempotency-frontend-F06|P3 FLOW INTRODUCED|PRECHECK|2026-12-20T13:58:35+09:00|2026-12-20T14:00:26+09:00|모바일 복구 안내 잘림|안내 영역 중앙 이동 후 두 화면 전체 노출 확인 · FIXED|
|2026-12-20-event-idempotency-frontend-F07|P2 FLOW EXISTING|INDEPENDENT_REVIEW|2026-12-20T14:04:26+09:00|2026-12-20T14:05:06+09:00|명함 편집 중 마감되면 일반 신청 차단|상태 해제 및 업로드 취소 후 일반 신청 확인, 폼 38건 통과 · FIXED|
|2026-12-20-event-idempotency-frontend-F08|P3 TEST EXISTING|INDEPENDENT_REVIEW|2026-12-20T14:04:44+09:00|2026-12-20T14:06:21+09:00|잘못된 경력 연월보다 모의 서버가 마감·숨김을 먼저 판정|행사 조회 전 월 형식 검사, 관련 80건 통과 · FIXED|
|2026-12-20-event-idempotency-frontend-F09|P3 DOC INTRODUCED|INDEPENDENT_REVIEW|2026-12-20T14:04:54+09:00|2026-12-20T14:06:41+09:00|추적 헤더 발급 단위 오기|화면 호출과 네트워크 재전송을 구분해 관측값과 대조 · FIXED|
|2026-12-21-event-admission-integration-F01|P3 TEST INTRODUCED|POST_FIX_CHECK|2026-12-21T01:58:21+09:00|2026-12-21T02:00:50+09:00|시험에서 중복 INSERT 시도 미검출|저장 횟수 검사 추가, 두 경합 검출 및 정상본 90회·이벤트 132건 재확인 · FIXED|
|2026-12-21-event-admission-integration-F02|P3 DOC INTRODUCED|INDEPENDENT_REVIEW|2026-12-21T02:01:50+09:00|2026-12-21T02:02:03+09:00|재전송 실험의 원신청 수 오기|원신청 1건의 예열 80회와 재전송 120회로 바로잡고 대조 · FIXED|

### 선행 검토에서 이어진 기존 문제

별도 설계·대조 기록에서 확인한 제품 관련 문제만 원래 ID로 참조한다. 이 11건 중 10건은 후속 구현으로 해결했고 1건은 남아 있다. 위 31건에 포함하지 않는다. 작업별 실험 도구와 조사 문서만의 문제는 계수에서 제외했다. 정리 대상 이관과 신규 서명 적용을 실제 배포에서 완료했음을 뜻하지 않는다.

|문제 ID|심각도·유형·유입|발견 경로|최초 확정|해결 시각|문제|조치·검증 및 상태|
|---|---|---|---|---|---|---|
|2026-12-16-event-timeout-choice-F01|P2 CODE EXISTING|PRECHECK|2026-12-16T17:02:01+09:00|2026-12-16T17:15:33+09:00|연결 풀 획득 실패가 500으로 노출|저장소 오류로 분류, 포화 9회의 사진 신청 900건에서 502 확인 · FIXED|
|2026-12-16-event-final-review-F01|P2 CODE INTRODUCED|PRECHECK|2026-12-16T17:24:36+09:00|2026-12-16T17:34:08+09:00|구·신 버전 요청의 행 잠금 순서가 달라 교착 발생|행사 행을 먼저 잠그도록 통일, 혼합 경합 두 차례 교착 없이 201·409 확인 · FIXED|
|2026-12-16-event-final-review-F02|P2 FLOW INTRODUCED|PRECHECK|2026-12-16T17:24:17+09:00|2026-12-16T17:34:08+09:00|구버전에서 정리 대상 사진으로 접수 가능|정리 대상 이관 후 양쪽 모두 400 확인, 전환 시 구버전 정리 분리 필요 · FIXED|
|2026-12-17-event-ec2-audit-F01|P2 CODE EXISTING|PRECHECK|2026-12-17T18:01:58+09:00|2026-12-17T19:07:54+09:00|기존 업로드 URL로 검증 후 사진 덮어쓰기 가능|신규 발급분에 생성 전용 서명, 합성 파일 PUT 200·412 확인 · FIXED|
|2026-12-17-event-ec2-audit-F02|P2 FLOW EXISTING|PRECHECK|2026-12-17T18:01:58+09:00|2026-12-18T16:36:04+09:00|삭제 대기 200건 실패로 신규 만료 처리 지연|처리 몫 분리, 실패 200건 보존 및 후속 항목 처리 확인 · FIXED|
|2026-12-17-event-ec2-audit-F03|P3 CODE EXISTING|PRECHECK|2026-12-17T18:01:58+09:00|2026-12-19T10:11:50+09:00|다른 무결성 오류도 번호 중복으로 안내|제약별 분류, 실제 번호 중복 409·기타 500과 롤백 후 201 확인 · FIXED|
|2026-12-18-event-stage2-F01|P2 FLOW EXISTING|PRECHECK|2026-12-18T16:21:33+09:00|2026-12-20T14:00:26+09:00|응답 유실 후 접수 결과 확인 불가|같은 화면·같은 신청의 재전송으로 마지막 자리 원래 접수 ID 확인 · FIXED|
|2026-12-18-event-stage2-F02|P1 FLOW EXISTING|PRECHECK|2026-12-18T16:21:33+09:00|2026-12-18T16:37:23+09:00|신청 삭제 시 사진 삭제 장애 후 복구 경로 누락|삭제 예약을 같은 트랜잭션에 기록, 개별·전체 삭제와 재기동 후 재처리 확인 · FIXED|
|2026-12-18-event-replay-decision-F01|P3 TEST EXISTING|PRECHECK|2026-12-18T16:52:01+09:00|2026-12-20T13:59:38+09:00|모의 서버에서 소비된 사진과 같은 번호로 재신청하면 400|모집 중 실제 API와 같은 409 중복 확인 · FIXED|
|2026-12-21-event-admission-review-F01|P2 CODE INTRODUCED|PRECHECK|2026-12-21T01:35:53+09:00|—|잠금 후 기존 키가 적중해도 인원과 번호를 조회|검사 행 수 증가 확인. 집계 생략 후보의 신규 비용이 증가해 보류. 대규모 재전송 시 재검토 · OPEN|
|2026-12-21-event-admission-review-F02|P3 TEST INTRODUCED|PRECHECK|2026-12-21T01:32:00+09:00|2026-12-21T02:00:50+09:00|같은 키·다른 키 병렬 회귀 시험 누락|키 경합 자동화 후 MySQL과 서비스 시험 통과 · FIXED|

### 선행 사건 이력

사건 ID가 해당 작업 안에서만 유일한 경우 원래 작업 ID를 앞에 붙였다. 2026-12-21-event-admission-review-F02의 최초 시각은 분 단위 관측이다.

|사건 ID|문제 ID|사건|발생 시각|근거|
|---|---|---|---|---|
|2026-12-16-event-photo-lock-scope-E01|2026-12-16-event-photo-lock-scope-F01|CONFIRMED|2026-12-16T01:49:57+09:00|동일 전화번호와 사진의 동시 신청에서 400 반환|
|2026-12-16-event-photo-lock-scope-E02|2026-12-16-event-photo-lock-scope-F02|CONFIRMED|2026-12-16T01:50:08+09:00|삭제 응답 유실 후 이미 지워진 사진으로 접수 가능|
|2026-12-16-event-photo-lock-scope-E03|2026-12-16-event-photo-lock-scope-F03|CONFIRMED|2026-12-16T01:52:18+09:00|메서드 인자 줄 길이 초과|
|2026-12-16-event-photo-lock-scope-E04|2026-12-16-event-photo-lock-scope-F01|FIXED|2026-12-16T01:53:01+09:00|중복 판정 우선, 재현 시험에서 409 확인|
|2026-12-16-event-photo-lock-scope-E05|2026-12-16-event-photo-lock-scope-F02|FIXED|2026-12-16T01:53:01+09:00|삭제 전 정리 시작 표시, 접수 거절 및 재정리 확인|
|2026-12-16-event-photo-lock-scope-E06|2026-12-16-event-photo-lock-scope-F03|FIXED|2026-12-16T01:54:41+09:00|줄 분리 후 checkstyleMain 통과|
|2026-12-16-event-photo-timeout-E01|2026-12-16-event-photo-timeout-F02|CONFIRMED|2026-12-16T13:27:26+09:00|저장소 클래스 import 순서 위반|
|2026-12-16-event-photo-timeout-E02|2026-12-16-event-photo-timeout-F03|CONFIRMED|2026-12-16T13:27:26+09:00|오버로드 배치 위반|
|2026-12-16-event-photo-timeout-E03|2026-12-16-event-photo-timeout-F01|CONFIRMED|2026-12-16T13:31:15+09:00|부분 응답 본문 전송이 중단되면 재시도 누락|
|2026-12-16-event-photo-timeout-E04|2026-12-16-event-photo-timeout-F02|FIXED|2026-12-16T13:32:49+09:00|정렬 후 checkstyleMain 통과|
|2026-12-16-event-photo-timeout-E05|2026-12-16-event-photo-timeout-F03|FIXED|2026-12-16T13:32:49+09:00|메타데이터 메서드 구분 후 checkstyleMain 통과|
|2026-12-16-event-photo-timeout-E06|2026-12-16-event-photo-timeout-F01|FIXED|2026-12-16T13:33:56+09:00|전송 중단 분류 보완, 1회 중단 후 201과 연속 중단 후 502 확인|
|2026-12-16-event-timeout-choice-E01|2026-12-16-event-timeout-choice-F01|CONFIRMED|2026-12-16T17:02:01+09:00|연결 풀 획득 실패가 500으로 노출|
|2026-12-16-event-timeout-choice-E06|2026-12-16-event-timeout-choice-F01|FIXED|2026-12-16T17:15:33+09:00|저장소 오류로 분류, 포화 9회의 사진 신청 900건에서 502 확인|
|2026-12-16-event-final-review-E01|2026-12-16-event-final-review-F02|CONFIRMED|2026-12-16T17:24:17+09:00|구버전에서 정리 대상 사진으로 접수 가능|
|2026-12-16-event-final-review-E02|2026-12-16-event-final-review-F01|CONFIRMED|2026-12-16T17:24:36+09:00|구·신 버전 요청의 행 잠금 순서가 달라 교착 발생|
|2026-12-16-event-order-E01|2026-12-16-event-order-F01|CONFIRMED|2026-12-16T17:32:38+09:00|회귀 시험의 변수 선언 거리 위반|
|2026-12-16-event-order-E02|2026-12-16-event-order-F01|FIXED|2026-12-16T17:33:12+09:00|불변 선언 후 checkstyleTest 통과|
|2026-12-16-event-order-E03|2026-12-16-event-order-F02|CONFIRMED|2026-12-16T17:33:37+09:00|두 번째 요청이 너무 빨라 검증 지연 미재현|
|2026-12-16-event-order-E04|2026-12-16-event-order-F02|FIXED|2026-12-16T17:34:08+09:00|시점 조정과 GET 시각 대조를 추가해 두 차례 재측정|
|2026-12-16-event-final-review-E03|2026-12-16-event-final-review-F01|FIXED|2026-12-16T17:34:08+09:00|행사 행을 먼저 잠그도록 통일, 혼합 경합 두 차례 교착 없이 201·409 확인|
|2026-12-16-event-final-review-E04|2026-12-16-event-final-review-F02|FIXED|2026-12-16T17:34:08+09:00|정리 대상 이관 후 양쪽 모두 400 확인, 전환 시 구버전 정리 분리 필요|
|2026-12-17-event-ec2-audit-01|2026-12-17-event-ec2-audit-F01|CONFIRMED|2026-12-17T18:01:58+09:00|기존 업로드 URL로 검증 후 사진 덮어쓰기 가능|
|2026-12-17-event-ec2-audit-02|2026-12-17-event-ec2-audit-F02|CONFIRMED|2026-12-17T18:01:58+09:00|삭제 대기 200건 실패로 신규 만료 처리 지연|
|2026-12-17-event-ec2-audit-03|2026-12-17-event-ec2-audit-F03|CONFIRMED|2026-12-17T18:01:58+09:00|다른 무결성 오류도 번호 중복으로 안내|
|2026-12-17-event-photo-create-only-01|2026-12-17-event-photo-create-only-F01|CONFIRMED|2026-12-17T19:06:25+09:00|생성 전용 서명의 미사용 크기 인자|
|2026-12-17-event-photo-create-only-02|2026-12-17-event-photo-create-only-F01|FIXED|2026-12-17T19:07:54+09:00|인자 제거, 이벤트·파일 154건과 조건부 PUT 200·412 확인|
|2026-12-17-event-ec2-audit-06|2026-12-17-event-ec2-audit-F01|FIXED|2026-12-17T19:07:54+09:00|신규 발급분에 생성 전용 서명, 합성 파일 PUT 200·412 확인|
|2026-12-18-event-stage2-ST2-F01-01|2026-12-18-event-stage2-F01|CONFIRMED|2026-12-18T16:21:33+09:00|응답 유실 후 접수 결과 확인 불가|
|2026-12-18-event-stage2-ST2-F02-01|2026-12-18-event-stage2-F02|CONFIRMED|2026-12-18T16:21:33+09:00|신청 삭제 시 사진 삭제 장애 후 복구 경로 누락|
|2026-12-18-event-photo-deletion-PD-01|2026-12-18-event-photo-deletion-F01|CONFIRMED|2026-12-18T16:33:54+09:00|정리 재시도 시험의 모의 저장소 설정 오류|
|2026-12-18-event-photo-deletion-PD-02|2026-12-18-event-photo-deletion-F01|FIXED|2026-12-18T16:35:00+09:00|예외 주입 후 실제 구현으로 전환해 재시도 확인|
|2026-12-18-event-photo-deletion-PD-03|2026-12-18-event-photo-deletion-F02|CONFIRMED|2026-12-18T16:35:00+09:00|롤백 시험의 변수 선언 거리 위반|
|2026-12-18-event-photo-deletion-PD-04|2026-12-18-event-photo-deletion-F02|FIXED|2026-12-18T16:36:04+09:00|불변 선언 후 관련 110건 및 정적 검사 통과|
|2026-12-18-event-photo-deletion-PD-05|2026-12-17-event-ec2-audit-F02|FIXED|2026-12-18T16:36:04+09:00|처리 몫 분리, 실패 200건 보존 및 후속 항목 처리 확인|
|2026-12-18-event-photo-deletion-PD-06|2026-12-18-event-stage2-F02|FIXED|2026-12-18T16:37:23+09:00|삭제 예약을 같은 트랜잭션에 기록, 개별·전체 삭제와 재기동 후 재처리 확인|
|2026-12-18-event-replay-decision-ERD-F01-01|2026-12-18-event-replay-decision-F01|CONFIRMED|2026-12-18T16:52:01+09:00|모의 서버에서 소비된 사진과 같은 번호로 재신청하면 400|
|2026-12-19-event-registration-save-error-01|2026-12-17-event-ec2-audit-F03|FIXED|2026-12-19T10:11:50+09:00|제약별 분류, 실제 번호 중복 409·기타 500과 롤백 후 201 확인|
|2026-12-19-event-registration-save-error-02|2026-12-19-event-registration-save-error-F01|CONFIRMED|2026-12-19T10:12:14+09:00|저장 시 중복 번호가 JDBC 경고에 노출|
|2026-12-19-event-registration-save-error-03|2026-12-19-event-registration-save-error-F02|CONFIRMED|2026-12-19T10:14:50+09:00|신규 시험 메서드명과 줄 길이 위반|
|2026-12-19-event-registration-save-error-04|2026-12-19-event-registration-save-error-F02|FIXED|2026-12-19T10:15:23+09:00|명칭·개행 수정 후 이벤트 108건과 정적 검사 통과|
|2026-12-19-event-registration-jdbc-log-01|2026-12-19-event-registration-save-error-F01|FIXED|2026-12-19T10:27:45+09:00|JDBC 로그 제한, H2·MySQL에서 기본·디버그 로그에 합성 번호가 없음을 확인|
|2026-12-20-event-idempotency-backend-BE01|2026-12-20-event-idempotency-backend-F01|CONFIRMED|2026-12-20T13:18:06+09:00|H2에서 컬럼·제약 동시 추가 실패|
|2026-12-20-event-idempotency-backend-BE02|2026-12-20-event-idempotency-backend-F01|FIXED|2026-12-20T13:19:02+09:00|DDL 두 문장으로 분리, H2·MySQL 이관 및 이벤트 112건 확인|
|2026-12-20-event-idempotency-backend-BE03|2026-12-20-event-idempotency-backend-F02|CONFIRMED|2026-12-20T13:19:02+09:00|엔티티 들여쓰기 오류|
|2026-12-20-event-idempotency-backend-BE04|2026-12-20-event-idempotency-backend-F03|CONFIRMED|2026-12-20T13:19:02+09:00|명함 입력 시험 명칭 위반|
|2026-12-20-event-idempotency-backend-BE05|2026-12-20-event-idempotency-backend-F02|FIXED|2026-12-20T13:20:59+09:00|제약 선언 정렬 후 checkstyleMain 통과|
|2026-12-20-event-idempotency-backend-BE06|2026-12-20-event-idempotency-backend-F03|FIXED|2026-12-20T13:20:59+09:00|약어 수정 후 정적 검사 통과|
|2026-12-20-event-idempotency-backend-BE07|2026-12-20-event-idempotency-backend-F04|CONFIRMED|2026-12-20T13:20:59+09:00|추상 저장소의 실제 메서드를 호출한 시험 실패|
|2026-12-20-event-idempotency-backend-BE08|2026-12-20-event-idempotency-backend-F05|CONFIRMED|2026-12-20T13:20:59+09:00|시험의 변수 선언 거리 위반|
|2026-12-20-event-idempotency-backend-BE09|2026-12-20-event-idempotency-backend-F04|FIXED|2026-12-20T13:23:37+09:00|실제 CHECK 제약 롤백·재시도를 포함해 123건 통과|
|2026-12-20-event-idempotency-backend-BE10|2026-12-20-event-idempotency-backend-F05|FIXED|2026-12-20T13:23:37+09:00|변경 전 값 불변 지정 후 checkstyleTest 통과|
|2026-12-20-event-idempotency-backend-BE11|2026-12-20-event-idempotency-backend-F06|CONFIRMED|2026-12-20T13:28:24+09:00|사진 확인 시간 초과 시 항상 502로 기술|
|2026-12-20-event-idempotency-backend-BE12|2026-12-20-event-idempotency-backend-F07|CONFIRMED|2026-12-20T13:28:40+09:00|201 본문에 ID가 없으면 교체 시험 중단|
|2026-12-20-event-idempotency-backend-BE13|2026-12-20-event-idempotency-backend-F06|FIXED|2026-12-20T13:29:30+09:00|커밋 유무별 확인 경로로 바로잡고 서비스 시험 두 건과 대조|
|2026-12-20-event-idempotency-backend-BE14|2026-12-20-event-idempotency-backend-F07|FIXED|2026-12-20T13:29:48+09:00|ID 확인 후 불일치로 분류, 응답 대역 네 종류와 실제 28건 재검사|
|2026-12-20-event-idempotency-frontend-UI01|2026-12-20-event-idempotency-frontend-F01|CONFIRMED|2026-12-20T13:50:05+09:00|모의 서버의 불필요한 단언으로 lint 위반|
|2026-12-20-event-idempotency-frontend-UI02|2026-12-20-event-idempotency-frontend-F01|FIXED|2026-12-20T13:50:11+09:00|매핑 사용을 수정하고 해당 파일 검사 통과|
|2026-12-20-event-idempotency-frontend-UI03|2026-12-20-event-idempotency-frontend-F02|CONFIRMED|2026-12-20T13:55:45+09:00|WebKit 사진 발급 시험에서 403|
|2026-12-20-event-idempotency-frontend-UI04|2026-12-20-event-idempotency-frontend-F03|CONFIRMED|2026-12-20T13:56:56+09:00|첫 연결 종료만으로 응답 유실을 재현하지 못함|
|2026-12-20-event-idempotency-frontend-UI05|2026-12-20-event-idempotency-frontend-F03|FIXED|2026-12-20T13:57:52+09:00|추적 번호별 차단으로 호출 1회와 전송 7회 구분|
|2026-12-20-event-idempotency-frontend-UI06|2026-12-20-event-idempotency-frontend-F04|CONFIRMED|2026-12-20T13:57:52+09:00|시험 중계 경로 누락으로 사진 PUT 실패|
|2026-12-20-event-idempotency-frontend-UI07|2026-12-20-event-idempotency-frontend-F02|FIXED|2026-12-20T13:58:35+09:00|중계 방식 변경 후 쿠키·CSRF와 201 및 PUT 200 확인, 초기 원인 미확인|
|2026-12-20-event-idempotency-frontend-UI08|2026-12-20-event-idempotency-frontend-F04|FIXED|2026-12-20T13:58:35+09:00|경로 수정 후 발급·전송·신청 도달 확인|
|2026-12-20-event-idempotency-frontend-UI09|2026-12-20-event-idempotency-frontend-F05|CONFIRMED|2026-12-20T13:58:35+09:00|WebKit에서 Tab 단독으로 포커스 이동 실패|
|2026-12-20-event-idempotency-frontend-UI10|2026-12-20-event-idempotency-frontend-F06|CONFIRMED|2026-12-20T13:58:35+09:00|모바일 복구 안내 잘림|
|2026-12-20-event-idempotency-frontend-UI11|2026-12-18-event-replay-decision-F01|FIXED|2026-12-20T13:59:38+09:00|모집 중 실제 API와 같은 409 중복 확인|
|2026-12-20-event-idempotency-frontend-UI12|2026-12-20-event-idempotency-frontend-F05|FIXED|2026-12-20T14:00:26+09:00|키 조합으로 실제 이동과 Enter 확인|
|2026-12-20-event-idempotency-frontend-UI13|2026-12-20-event-idempotency-frontend-F06|FIXED|2026-12-20T14:00:26+09:00|안내 영역 중앙 이동 후 두 화면 전체 노출 확인|
|2026-12-20-event-idempotency-frontend-UI14|2026-12-18-event-stage2-F01|FIXED|2026-12-20T14:00:26+09:00|같은 화면·같은 신청의 재전송으로 마지막 자리 원래 접수 ID 확인|
|2026-12-20-event-idempotency-frontend-UI15|2026-12-20-event-idempotency-frontend-F07|CONFIRMED|2026-12-20T14:04:26+09:00|명함 편집 중 마감되면 일반 신청 차단|
|2026-12-20-event-idempotency-frontend-UI16|2026-12-20-event-idempotency-frontend-F08|CONFIRMED|2026-12-20T14:04:44+09:00|잘못된 경력 연월보다 모의 서버가 마감·숨김을 먼저 판정|
|2026-12-20-event-idempotency-frontend-UI17|2026-12-20-event-idempotency-frontend-F09|CONFIRMED|2026-12-20T14:04:54+09:00|추적 헤더 발급 단위 오기|
|2026-12-20-event-idempotency-frontend-UI18|2026-12-20-event-idempotency-frontend-F07|FIXED|2026-12-20T14:05:06+09:00|상태 해제 및 업로드 취소 후 일반 신청 확인, 폼 38건 통과|
|2026-12-20-event-idempotency-frontend-UI19|2026-12-20-event-idempotency-frontend-F08|FIXED|2026-12-20T14:06:21+09:00|행사 조회 전 월 형식 검사, 관련 80건 통과|
|2026-12-20-event-idempotency-frontend-UI20|2026-12-20-event-idempotency-frontend-F09|FIXED|2026-12-20T14:06:41+09:00|화면 호출과 네트워크 재전송을 구분해 관측값과 대조|
|2026-12-21-event-admission-review-AR01|2026-12-21-event-admission-review-F02|CONFIRMED|2026-12-21T01:32:00+09:00|같은 키·다른 키 병렬 회귀 시험 누락|
|2026-12-21-event-admission-review-AR02|2026-12-21-event-admission-review-F01|CONFIRMED|2026-12-21T01:35:53+09:00|잠금 후 기존 키가 적중해도 인원과 번호를 조회|
|2026-12-21-event-admission-integration-AI01|2026-12-21-event-admission-integration-F01|CONFIRMED|2026-12-21T01:58:21+09:00|시험에서 중복 INSERT 시도 미검출|
|2026-12-21-event-admission-integration-AI02|2026-12-21-event-admission-integration-F01|FIXED|2026-12-21T02:00:50+09:00|저장 횟수 검사 추가, 두 경합 검출 및 정상본 90회·이벤트 132건 재확인|
|2026-12-21-event-admission-integration-AI03|2026-12-21-event-admission-review-F02|FIXED|2026-12-21T02:00:50+09:00|키 경합 자동화 후 MySQL과 서비스 시험 통과|
|2026-12-21-event-admission-integration-AI04|2026-12-21-event-admission-integration-F02|CONFIRMED|2026-12-21T02:01:50+09:00|재전송 실험의 원신청 수 오기|
|2026-12-21-event-admission-integration-AI05|2026-12-21-event-admission-integration-F02|FIXED|2026-12-21T02:02:03+09:00|원신청 1건의 예열 80회와 재전송 120회로 바로잡고 대조|
