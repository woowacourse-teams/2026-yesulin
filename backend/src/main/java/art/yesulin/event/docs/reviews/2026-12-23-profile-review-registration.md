# 회원 프로필 점검 신청 평가

작업 ID `2026-12-23-profile-review-registration` · 2026-12-23 (Asia/Seoul) · 이벤트 v1

## 평가표

| ID | 흐름과 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| T1 | 비회원·관리자·비활성 회원, 일반 행사·점검 초안 | 권한·공개 여부를 확인하고 준비·신청·조회 차단 | 실제 HTTP, 서비스 테스트 | 예 |
| T2 | 비공개 PDF 발급, 0 또는 25MiB 경계, 위장·미완료 업로드 | 실제 형식·크기와 발급 정보 확인, 한 번만 쓰기 | 저장소 대역, 경계 테스트 | 예 |
| T3 | 정상 접수·다른 회원/행사 키·동의 누락·잘못된 연락처 | 회원별 1건, 동의별 시각·문서 버전, 검증한 바이트 수 보존 | 서비스와 DB 조회 | 예 |
| T4 | 중복, 마지막 한 자리 경합, 확인 중 마감 | 저장소 호출 후 행 잠금과 최신 상태로 재검사 | 동시 제출, 마감 테스트 | 예 |
| T5 | 응답 유실·만료·삭제 실패 | 본인만 결과 복구, 미완료·삭제 대상만 재시도 | DB, 저장소 대역, 시간 진행 | 예 |
| T6 | 명함·유형 수정·행사 삭제 | 기존 흐름 유지, 점검 자료 분리와 집계·삭제 반영 | 이벤트 회귀 테스트 | 예 |
| T7 | API·프론트·목 계약, 재시도 | 동일한 주소·권한·오류, 추출·기존 분석 미호출 | 타입 검사, 목·API·분석 테스트 | 예 |
| T8 | 운영 화면 입력 보호 | 화면 변경 없음 | 신청 화면 연결 시 검증 | 아니요 |

## 독립 평가와 수정 후 근거

- 독립 평가 1회 완료. 최초 T2·T7 실패 후 해당 범위를 재검증했다.
- 필수 항목 PASS 7 / FAIL 0 / UNVERIFIED 0 / N/A 1
- 신규 확정 문제 발견 5 / 해결 5 / 미해결 0
- 신규 심각도 P0 0 / P1 0 / P2 1 / P3 4
- 발견 경로별 신규 확정 PRECHECK 2 / INDEPENDENT_REVIEW 3 / POST_FIX_CHECK 0 / EXTERNAL 0
- 오탐(REJECTED) 0 / 미확인 0

검토 도구를 별도로 실행할 수 없어 같은 종류의 독립 평가자가 변경분을 읽기 전용으로 검토했다.
T2는 LocalStack에서 비서명 GET 200을 관찰해 실패했다. 기존 로컬 정책을 수정하고 같은 설정을 적용한
Moto에서 아래 동작을 확인했다. T7의 세 문제는 아래와 같이 수정하고 계약 테스트를 추가했다.
DI·스케줄러·파일·의존성·이전 문서와 링크를 대조했고 진단 콜백 외에 정리할 항목은 없었다.
화면 연결 전까지 프론트 호출은 계약 테스트가 사용한다.

- T1 PASS. 변경한 서버 그대로 local·H2에서 발급·신청·조회 모두 비회원 401, 관리자·인증 대기 403,
  활성 회원의 초안 접근 404, 공개 전환 400, 일반 이벤트 PDF 발급 404를 확인했다.
- T2 PASS(저장소 대역 기준). MySQL 8.4와 Moto에서 26,214,401바이트 400, 26,214,400바이트
  서명 발급 201·PUT 200·두 번째 PUT 412·비서명 GET 403을 확인했다. 발급 서명에 길이·형식·If-None-Match가 있다.
  서비스 테스트에서 빈 파일, 다른 형식, 크기 불일치, 헤더·끝부분 누락, 만료를 거절했다.
- T3 PASS. 접수 201, 다른 회원 키 400, 원본과 연결한 크기 평균이 제출 바이트 수와 일치했다.
  ProfileReviewServiceTest에서 다른 행사 키·과거 고지 버전·동의 누락·연락처 오류를 거절하고 수집 항목과 시각을 확인했다.
- T4 PASS. 두 세션의 마지막 한 자리 동시 HTTP 신청에서 201과 409가 각각 한 번, DB 한 행을 확인했다.
  같은 회원 중복 409, 저장소 확인 중 마감과 동일 회원 동시 신청은 서비스 테스트로 확인했다.
- T5 PASS. /me가 기존 번호를 반환했다. 마감 뒤 본인 조회·타인 정보 미노출, 저장소 확인 실패 후 재신청,
  확정 원본 보존, 만료 파일 삭제 실패 후 이월과 다음 정리 성공은 서비스 테스트로 확인했다.
- T6 PASS. 일반 비회원 접수 HTTP 201, 행사 삭제 204 후 점검 접수 0건. 명함과 별도 집계, 신청 후 설정 변경 차단,
  초안 공개 차단, 명함 신청·사진·QR·입금 회귀를 포함한 이벤트 테스트 151건 통과.
- T7 PASS. 프론트 관련 279건과 ESLint·Next 빌드·테스트 포함 TypeScript 검사 통과. API와 MSW는 세션과
  업로드 키를 구분한다. 기존 PDF 분석 이벤트·집계 기준은 그대로 두며 추출·프로필 생성·전환을 호출하지 않는다.
- T8 N/A. 신청 화면, 가입 후 복귀와 입력 보호는 후속 범위다.

### 검증 환경과 한계

- 공개 차단은 유지한다. 모집 성공 경로에 한해 테스트에서 공개 판정만 대체했다. 실제 HTTP 성공 경로도
  저장소 밖의 일회용 로컬 테스트 구성으로 가상 행사 하나의 공개 판정만 대체했다. 운영 코드에 우회 설정은 없다.
- LocalStack 3.8.1은 public/으로 제한한 정책을 조회한 뒤에도 비서명 GET으로 가상 파일을 반환했다.
  이 대역에서는 가상 자료만 사용한다. Moto에서의 권한 확인은 실제 AWS 설정이나 운영 트래픽 검증을 대신하지 않는다.
- 최초 전체 빌드에서 Docker가 꺼져 컨테이너 초기화 두 건이 실패했다. Docker 기동 후 해당 테스트와
  생략된 MySQL 테스트를 포함한 백엔드 225건 및 Checkstyle, bootJar, Flyway 순서·호환성 검사가 통과했다.

## 문제 목록

| 문제 ID | 신규/기존 | 심각도·유형·유입 | 발견 경로 | 최초 확정(+09:00) / 최초 기록 PR | 해결 시각(+09:00) | 문제·근거 | 조치·상태·수정 후 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23-profile-review-registration-F01 | 신규 | P3 CODE INTRODUCED | PRECHECK | 2026-12-23T15:03:31+09:00 / #694 | 2026-12-23T15:05:31+09:00 | 저장소 범위 조회와 테스트의 줄 길이·변수 선언 위치가 규칙을 벗어남 | FIXED · 줄 분리와 지역 변수 고정 후 Checkstyle 통과 |
| 2026-12-23-profile-review-registration-F02 | 신규 | P2 POLICY EXISTING | PRECHECK | 2026-12-23T15:06:42+09:00 / #694 | 2026-12-23T15:12:58+09:00 | 로컬 버킷 정책에서 비공개 경로까지 익명 읽기를 허용 | FIXED · 익명 읽기를 public/으로 제한. Moto에서 원본 비서명 GET 403. LocalStack의 200 응답은 검증 환경에 별도 기록 |
| 2026-12-23-profile-review-registration-F03 | 신규 | P3 UNUSED INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:10:12+09:00 / #694 | 2026-12-23T15:11:19+09:00 | 인증 업로드 진단 콜백 누락으로 새 진단 구분이 사용되지 않음 | FIXED · 진단 연결 후 새 키로 재시도 성공과 이름·키·연락처·원문 미전송 검증 |
| 2026-12-23-profile-review-registration-F04 | 신규 | P3 FLOW INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:10:12+09:00 / #694 | 2026-12-23T15:11:19+09:00 | PDF 전송 실패 시 사진 안내 노출 | FIXED · PDF 안내와 오류 ID 표시 테스트 통과 |
| 2026-12-23-profile-review-registration-F05 | 신규 | P3 TEST INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:10:22+09:00 / #694 | 2026-12-23T15:11:19+09:00 | 모의 서버가 요청 형식 오류와 잘못된 PDF 위치 값을 구별하지 못함 | FIXED · 빈 값·0바이트·null·범위 밖 startxref의 400 오류 코드 검증 |

## 사건 이력

게시 전 이력의 PENDING은 최초 게시한 [#694](https://github.com/woowacourse-teams/2026-yesulin/pull/694)에 연결한다.

| 사건 ID | 문제 ID | 사건 | 발생 시각(+09:00) | 근거 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23-profile-review-registration-E01 | 2026-12-23-profile-review-registration-F01 | CONFIRMED | 2026-12-23T15:03:31+09:00 | 저장소 범위 조회와 테스트의 줄 길이·변수 선언 위치가 규칙을 벗어남 | PENDING |
| 2026-12-23-profile-review-registration-E02 | 2026-12-23-profile-review-registration-F01 | FIXED | 2026-12-23T15:05:31+09:00 | 줄 분리와 지역 변수 고정 후 Checkstyle 통과 | PENDING |
| 2026-12-23-profile-review-registration-E03 | 2026-12-23-profile-review-registration-F02 | CONFIRMED | 2026-12-23T15:06:42+09:00 | 로컬 버킷 정책에서 비공개 경로까지 익명 읽기를 허용 | PENDING |
| 2026-12-23-profile-review-registration-E04 | 2026-12-23-profile-review-registration-F03 | CONFIRMED | 2026-12-23T15:10:12+09:00 | 인증 업로드 진단 콜백 누락으로 새 진단 구분이 사용되지 않음 | PENDING |
| 2026-12-23-profile-review-registration-E05 | 2026-12-23-profile-review-registration-F04 | CONFIRMED | 2026-12-23T15:10:12+09:00 | PDF 전송 실패 시 사진 안내 노출 | PENDING |
| 2026-12-23-profile-review-registration-E06 | 2026-12-23-profile-review-registration-F05 | CONFIRMED | 2026-12-23T15:10:22+09:00 | 모의 서버가 요청 형식 오류와 잘못된 PDF 위치 값을 구별하지 못함 | PENDING |
| 2026-12-23-profile-review-registration-E07 | 2026-12-23-profile-review-registration-F03 | FIXED | 2026-12-23T15:11:19+09:00 | 진단 연결 후 새 키로 재시도 성공과 이름·키·연락처·원문 미전송 검증 | PENDING |
| 2026-12-23-profile-review-registration-E08 | 2026-12-23-profile-review-registration-F04 | FIXED | 2026-12-23T15:11:19+09:00 | PDF 안내와 오류 ID 표시 테스트 통과 | PENDING |
| 2026-12-23-profile-review-registration-E09 | 2026-12-23-profile-review-registration-F05 | FIXED | 2026-12-23T15:11:19+09:00 | 빈 값·0바이트·null·범위 밖 startxref의 400 오류 코드 검증 | PENDING |
| 2026-12-23-profile-review-registration-E10 | 2026-12-23-profile-review-registration-F02 | FIXED | 2026-12-23T15:12:58+09:00 | 익명 읽기를 public/으로 제한. Moto에서 원본 비서명 GET 403. LocalStack의 200 응답은 검증 환경에 별도 기록 | PENDING |
