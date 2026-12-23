# 프로필 점검 접수 PR 검토와 보완

작업 ID `2026-12-23-profile-review-registration-pr694-review` · 2026-12-23 (Asia/Seoul) · 이벤트 v1 · PR #694

## 평가표

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| R1 | 훼손된 PDF로 신청 | 1회 접수를 소비하지 않고 읽을 수 있는 파일로 재신청 | 문서 파서, 서비스 테스트, 가상 행사 HTTP | 예 |
| R2 | 일반 신청이 남은 점검 행사 | 기존 신청을 포함한 정원으로 준비·확정 차단 | 서비스 테스트, MySQL 접수·관리 조회 | 예 |
| R3 | 비공개 업로드의 성능 추적 | 서명·객체 키가 전송 데이터에 남지 않음 | 합성 URL과 메모리 전송기 | 예 |
| R4 | 행사 삭제·정리 | 실제 예약이 기록되고 기한이 지난 해당 행사 원본만 삭제 | 별도 행사와 시계를 사용한 테스트 | 예 |
| R5 | 저장소 장애와 내부 오류 | 확인 장애만 재시도 안내, 원인 분류와 민감정보 보호 | 저장소 대역, 예외·로그 검증 | 예 |
| R6 | 업로드 진단 허용 목록 | 양쪽 타입과 문서 일치 | 허용 목록 대조 | 예 |
| R7 | 공개 제한·본인 키·중복·마감·동시 신청·명함 회귀 | 기존 차단과 일반 신청 보존 | 서비스·계약 테스트, 로컬 HTTP | 예 |
| R8 | 운영 버킷 비공개 | 비서명 조회 및 재업로드 거절 | 모집 환경 확인 | 예 |
| R9 | 신청 화면 수동 수정 보호 | 화면 변경 없음 | 신청 화면 구현 시 검증 | 아니요 |

## 수정 전 확인

`ea059318`의 PR 변경분을 검토한 뒤 F01~F06을 확정했다. 일반 신청 1건이 남은 정원 1명 행사에서
신규 접수 201과 관리자 집계 2/1을 재현했다. pdfinfo와 pdfjs-dist에서 열리지 않는 기존 성공 테스트 문서도
신청 201이었고 이후 교체용 발급은 409였다. 기존 브라우저 SDK의 성능 추적 데이터에 합성 PUT 서명이 남았다.
이전 [구현 평가](2026-12-23-profile-review-registration.md)에서 해결한 문제 5건은 이번 집계에서 제외했다.

## 수정 후 판정

수정본 독립 평가 1회. 상대 검토 CLI를 사용할 수 없어 구현에 참여하지 않은 별도 평가자가 변경분·테스트·
HTTP 결과와 문서를 대조했다. 평가에서 발견한 F08을 바로잡고 실제 단건·목록 쿼리와 재대조했다.
추가한 파서와 빈의 패키징, 기존 저장소 인터페이스의 사용처, 테스트·목·문서 링크를 확인했다.
미사용 파일·설정·의존성은 추가로 발견하지 못했다. 기존 명함의 헤더 확인과 사진 업로드 경로는 유지했다.

- 필수 항목 PASS 7 / FAIL 0 / UNVERIFIED 1 / N/A 1. 검증률 7/8. R8은 모집 환경에서 확인해야 한다.
- 신규 확정 문제 발견 8 / 해결 8 / 미해결 0. 요청한 리뷰 6건과 수정 과정의 테스트 규칙·구현 문서 2건을 구분했다.
- 신규 심각도 P0 0 / P1 0 / P2 3 / P3 5
- 발견 경로별 신규 확정 PRECHECK 1 / INDEPENDENT_REVIEW 7 / POST_FIX_CHECK 0 / EXTERNAL 0
- 오탐(REJECTED) 0 / 미확인 1

| ID | 결과 | 근거 |
| --- | --- | --- |
| R1 | PASS | ProfileReviewServiceTest에서 기존 115바이트 문서로 수정 전 실패를 확인했다. 수정 후 문서 손상·0페이지·비밀번호 필요 시 거절했다. HTTP로 손상본 400, /me 미신청, 26,214,401바이트 발급 거절, 26,214,400바이트 정상본 재접수 201 및 저장 용량을 확인했다. |
| R2 | PASS | 가상 행사에 기존 신청을 넣고 업로드 발급과 이미 발급한 파일의 접수 모두 409를 확인했다. 관리자 1/1 유지. 마지막 한 자리를 두 회원이 다툴 때 한 명만 성공하는 서비스 테스트와 MSW 계약 테스트도 통과했다. |
| R3 | PASS | instrumentation-client.test.ts에서 브라우저 SDK의 자동 fetch 계측과 메모리 전송기를 사용했다. 최종 오류·트랜잭션에 합성 서명·저장 키가 없고 일반 API 기록은 유지했다. 실제 외부 전송은 수행하지 않았다. |
| R4 | PASS | eventDeletionSchedulesOnlyItsOwnPdf에서 삭제 시 기록한 한 시간 뒤 정리 시각을 확인했다. 고정 시계로 예약 직전 보존과 정각 삭제, 다른 행사 원본·접수 보존을 검증했다. |
| R5 | PASS | ProfileReviewPdfStorageTest에서 권한 오류, 연결 풀 시간 초과, 원인 유지, 민감정보 없는 로그, 내부 예외 전파를 확인했다. 서비스 테스트에서 일시 장애 후 같은 키로 성공했다. |
| R6 | PASS | UploadFlow, safe-upload-types.ts, docs/upload-reliability.md의 uploadFlow 8개가 일치한다. |
| R7 | PASS | 공개 차단, 타인 키 거절, 마감 중 재확인, 동시·중복 신청, 명함 신청·QR·입금 회귀 테스트가 통과했다. 로컬 HTTP에서도 비회원 일반 신청 201을 확인했다. |
| R8 | UNVERIFIED | Moto에서 비서명 GET 403, 같은 키로 두 번째 PUT 412였다. LocalStack 3.8.1에서는 과거 비서명 읽기 200이 관찰됐다. 모집 전 실제 대상 버킷에서 확인해야 한다. |
| R9 | N/A | 신청 화면 연결 및 수동 입력은 후속 범위다. |

## 검증 환경과 한계

- MySQL 8.4와 Moto를 사용했다. 저장소 밖의 일회용 로컬 구성에서 가상 행사 한 건의 공개 판정만 대체했다.
  실제 공개 차단과 DB 제약은 유지한다. 과거 신청은 격리된 DB에만 구성했다.
- 서버 전체 테스트 1,747건(이벤트 157건)과 Checkstyle, bootJar, Flyway 순서·이전 버전 호환성 검사를 확인했다.
  프론트엔드 1,507건과 TypeScript·ESLint·Next.js 빌드가 통과했다. MSW는 대표적인 형식 오류를 재현한다.
- 저장소 길이·형식에 맞는 최대 25MiB의 원본을 읽고 문서와 첫 페이지 구조를 확인한다. 모든 페이지를 렌더링하지 않는다.
  8초는 요청의 검사 결과 대기 상한이다. 취소 시 작업에 인터럽트를 보내며 파서 실행을 별도 프로세스로 격리하지 않는다.
  점검 접수에서 기존 심사·추출·프로필 생성·분석 이벤트를 시작하지 않는다.

## 문제 목록

| 문제 ID | 신규/기존 | 심각도·유형·유입 | 발견 경로 | 최초 확정(+09:00) / 최초 기록 PR | 해결 시각(+09:00) | 문제·근거 | 조치·상태·수정 후 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23-profile-review-registration-pr694-review-F01 | 신규 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:18:53+09:00 / #694 | 2026-12-23T15:30:55+09:00 | 읽지 못하는 115바이트 PDF로도 1회 신청 소진 | FIXED · 첫 페이지 구조 확인 후 접수. 손상본 400, 본인 미접수 확인 후 정상 25MiB 파일 201 |
| 2026-12-23-profile-review-registration-pr694-review-F02 | 신규 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:19:12+09:00 / #694 | 2026-12-23T15:30:55+09:00 | 관리자 1/1 상태에서 과거 신청을 빼고 정원 계산 | FIXED · 일반·점검 합산. 발급과 확정 모두 409, 재조회 1/1 |
| 2026-12-23-profile-review-registration-pr694-review-F03 | 신규 | P2 CODE EXISTING | INDEPENDENT_REVIEW | 2026-12-23T15:20:38+09:00 / #694 | 2026-12-23T15:27:18+09:00 | 공통 성능 추적에 저장 키와 서명 URL 잔존 | FIXED · 요청 계측 제외 및 전송 직전 필터 적용. 합성 URL을 사용한 SDK 전송 데이터 검사 통과 |
| 2026-12-23-profile-review-registration-pr694-review-F04 | 신규 | P3 TEST INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:18:56+09:00 / #694 | 2026-12-23T15:29:41+09:00 | 삭제 예약을 직접 주입해 검증 누락 | FIXED · 실제 예약 시각 전후와 별도 행사 원본 보존 테스트 통과 |
| 2026-12-23-profile-review-registration-pr694-review-F05 | 신규 | P3 CODE INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:19:31+09:00 / #694 | 2026-12-23T15:34:12+09:00 | 저장소 확인 중 내부 오류까지 502로 처리 | FIXED · 저장소 예외 분류와 원인 보존. 로그 원문 제외·내부 오류 전파 테스트 통과 |
| 2026-12-23-profile-review-registration-pr694-review-F06 | 신규 | P3 DOC INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T15:20:38+09:00 / #694 | 2026-12-23T15:27:18+09:00 | 진단 허용 목록에 점검 PDF 누락 | FIXED · EVENT_PROFILE_PDF를 포함해 문서와 서버·클라이언트 유형 8종 일치 확인 |
| 2026-12-23-profile-review-registration-pr694-review-F07 | 신규 | P3 TEST INTRODUCED | PRECHECK | 2026-12-23T15:29:41+09:00 / #694 | 2026-12-23T15:35:18+09:00 | 회귀 테스트의 변수 선언 위치·이름 규칙 위반 | FIXED · 변수와 테스트 이름 정리 후 Checkstyle 통과 |
| 2026-12-23-profile-review-registration-pr694-review-F08 | 신규 | P3 DOC EXISTING | INDEPENDENT_REVIEW | 2026-12-23T15:33:17+09:00 / #694 | 2026-12-23T15:33:53+09:00 | 구현 문서에 일반 신청 집계만 설명 | FIXED · 일반·점검 합산과 목록 쿼리 설명을 EventRegistrationCounts와 대조 |

## 사건 이력

| 사건 ID | 문제 ID | 종류 | 발생 시각(+09:00) | 근거 | 최초 기록 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23-profile-review-registration-pr694-review-E01 | 2026-12-23-profile-review-registration-pr694-review-F01 | CONFIRMED | 2026-12-23T15:18:53+09:00 | 읽지 못하는 115바이트 PDF로도 1회 신청 소진 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E02 | 2026-12-23-profile-review-registration-pr694-review-F04 | CONFIRMED | 2026-12-23T15:18:56+09:00 | 삭제 예약을 직접 주입해 검증 누락 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E03 | 2026-12-23-profile-review-registration-pr694-review-F02 | CONFIRMED | 2026-12-23T15:19:12+09:00 | 관리자 1/1 상태에서 과거 신청을 빼고 정원 계산 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E04 | 2026-12-23-profile-review-registration-pr694-review-F05 | CONFIRMED | 2026-12-23T15:19:31+09:00 | 저장소 확인 중 내부 오류까지 502로 처리 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E05 | 2026-12-23-profile-review-registration-pr694-review-F03 | CONFIRMED | 2026-12-23T15:20:38+09:00 | 공통 성능 추적에 저장 키와 서명 URL 잔존 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E06 | 2026-12-23-profile-review-registration-pr694-review-F06 | CONFIRMED | 2026-12-23T15:20:38+09:00 | 진단 허용 목록에 점검 PDF 누락 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E07 | 2026-12-23-profile-review-registration-pr694-review-F03 | FIXED | 2026-12-23T15:27:18+09:00 | 요청 계측 제외 및 전송 직전 필터 적용. 합성 URL을 사용한 SDK 전송 데이터 검사 통과 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E08 | 2026-12-23-profile-review-registration-pr694-review-F06 | FIXED | 2026-12-23T15:27:18+09:00 | EVENT_PROFILE_PDF를 포함해 문서와 서버·클라이언트 유형 8종 일치 확인 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E09 | 2026-12-23-profile-review-registration-pr694-review-F04 | FIXED | 2026-12-23T15:29:41+09:00 | 실제 예약 시각 전후와 별도 행사 원본 보존 테스트 통과 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E10 | 2026-12-23-profile-review-registration-pr694-review-F07 | CONFIRMED | 2026-12-23T15:29:41+09:00 | 회귀 테스트의 변수 선언 위치·이름 규칙 위반 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E11 | 2026-12-23-profile-review-registration-pr694-review-F01 | FIXED | 2026-12-23T15:30:55+09:00 | 첫 페이지 구조 확인 후 접수. 손상본 400, 본인 미접수 확인 후 정상 25MiB 파일 201 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E12 | 2026-12-23-profile-review-registration-pr694-review-F02 | FIXED | 2026-12-23T15:30:55+09:00 | 일반·점검 합산. 발급과 확정 모두 409, 재조회 1/1 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E13 | 2026-12-23-profile-review-registration-pr694-review-F08 | CONFIRMED | 2026-12-23T15:33:17+09:00 | 구현 문서에 일반 신청 집계만 설명 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E14 | 2026-12-23-profile-review-registration-pr694-review-F08 | FIXED | 2026-12-23T15:33:53+09:00 | 일반·점검 합산과 목록 쿼리 설명을 EventRegistrationCounts와 대조 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E15 | 2026-12-23-profile-review-registration-pr694-review-F05 | FIXED | 2026-12-23T15:34:12+09:00 | 저장소 예외 분류와 원인 보존. 로그 원문 제외·내부 오류 전파 테스트 통과 | #694 |
| 2026-12-23-profile-review-registration-pr694-review-E16 | 2026-12-23-profile-review-registration-pr694-review-F07 | FIXED | 2026-12-23T15:35:18+09:00 | 변수와 테스트 이름 정리 후 Checkstyle 통과 | #694 |
