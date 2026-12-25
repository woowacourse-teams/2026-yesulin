# 개선용 PDF 동의 확인과 철회 경로

작업 ID `2026-12-25-event-improvement-consent` · 이벤트 v1 · [PR #700](https://github.com/woowacourse-teams/2026-yesulin/pull/700) · 2026-12-25 (Asia/Seoul)

## 평가표

| ID | 흐름과 실패 조건 | 기대 결과 | 확인 방법 | 필수 |
| --- | --- | --- | --- | --- |
| I1 | 기본 기한 전후·분리 대기 | 만료 자료의 일반 조회·다운로드·평균·정원 복구 금지 | 서비스 테스트와 HTTP | 예 |
| I2 | 분리한 개선 동의 확인 | 관리자가 행사·접수 번호, 버전, 동의 시각, 고정 기한과 사용 가능 여부만 확인 | API·화면 | 예 |
| I3 | 철회·파기 예약·재시도·기한 누락 | 삭제 일정 변경으로 동의가 되살아나지 않음 | 저장소·서비스 테스트 | 예 |
| I4 | 권한 누락·다른 행사·새로고침 실패 | 다른 행사 자료나 이전 결과 사용 금지 | HTTP·화면 테스트 | 예 |
| I5 | 숨김·삭제·신청 방식 변경 | 개선용 원본이 남아 있는 동안 행사 참조 보호, 최종 파기 후 해제 | 서비스·모의 API | 예 |
| I6 | 숨긴 행사에서 철회 | 비공개 정보 노출 없이 기존 주소로 문의 가능, 행사 번호 식별 | 브라우저·화면 테스트 | 예 |
| I7 | 기존 명함·임시 업로드·이전 자료 | 일반 흐름과 기존 보관 기한 유지, 호환성·미사용 변경 점검 | 마이그레이션·회귀·독립 검토 | 예 |
| I8 | 운영 자료 | 실제 전송·운영 배포·운영 사본 정리는 수행하지 않음 | 범위 제외 | 아니요 |

## 추가 점검과 조치

[외부 검토](https://github.com/woowacourse-teams/2026-yesulin/pull/700#pullrequestreview-6504639865)에서 2026-12-25 14:32:04 KST에
`91a4cbf1` 기준으로 제기한 두 건을 확인했다. [앞선 검토](2026-12-25-event-consent-pr700.md)의 기본 기간 중 재조회·개선 동의 기한 표시와
다른 문제다. 이번에는 신청자와 분리된 이후의 권한 확인과 행사 참조 유지가 대상이다.

1. F01. 기존 관리자 조회는 기본 기한이 지나면 동의 기록까지 사라졌다. 분리된 업로드는 기한과 삭제 재시도에 같은 열을 사용했다.
   [개선용 원본](../../domain/review/ProfileReviewUpload.java)에 고정 기한과 사용 중단 상태를 두고
   [관리자 조회](../../application/review/AdminProfileReviewService.java)에 접수 번호·고지 버전·동의 시각·기한·사용 가능 여부만 추가했다.
   조회 중이거나 기록이 없으면 이전 사본도 사용하지 않는다. 일반 명단, 회원 조회, 파일 내보내기 권한은 그대로다.
2. F02. 기존에는 마지막 신청을 정리하면 보관 중인 PDF가 있어도 숨긴 행사를 지울 수 있었다.
   [이벤트 관리](../../application/EventService.java)에서 마지막 분리 파일을 파기할 때까지 삭제·유형 변경을 막는다.
   행사명 변경에도 같은 대상을 찾도록 행사 번호와 접수 번호를 사용하고
   [상세·신청 주소](../../../../../../../../../frontend/src/app/events/not-found.tsx)에서 숨김 여부를 노출하지 않고 철회 방법을 안내한다.
   [수동 처리 절차](../../../../../../../../docs/operations/deployment.md#기본-보관-기한이-지난-개선용-pdf-사용)에 기존 사본 사용과 파기 확인 방법을 추가했다.

## 검증 근거

- I1~I4. `AdminProfileReviewServiceTest`의 `onlyDetachedConsentRemainsAfterBaseExpiryAndItCannotReopenExports`,
  `expiryAndDeletionRetryCannotExtendOrReactivateImprovementConsent`, `incompleteOrStoppedGrantFailsClosedWithoutChangingTheOtherReceipts`에서
  분리 전·후, 기한 경계, 철회, 동의 증빙 누락, 재시도가 원래 기한과 겹치는 경우를 확인했다.
  임시 MySQL 8.4에서 관리자 응답의 다섯 필드를 대조했다. 다른 행사에서는 빈 목록, 비로그인·회원은 401·403, 개별 PDF·ZIP은 404였다.
  화면에서 갱신 실패·만료 시 사용 가능 표시가 사라졌다.
- I5. `ProfileReviewServiceTest.retainedImprovementProtectsHiddenEventWithoutCountingAsRegistration`에서
  접수 0명, 삭제 실패·재시도 중 보호, 이후 해제를 확인했다. HTTP에서 행사 삭제 409, 유형 변경 400, 마지막 원본 파기 후 삭제 204였다.
- I6. Chrome에서 비회원으로 숨김 주소의 상세와 신청 화면 및 없는 글을 열었다. 행사 이름과 내용은 보이지 않았고
  행사 번호와 문의처는 확인할 수 있었다. 서버와 브라우저에서 404가 발생하는 경로를 각각 검사했다.
- I7. `EventRegistrationTypeMigrationTest.legacyCleanupScheduleCannotBecomeEvidenceOfActiveConsent`로 기존 자료에
  임의의 동의 기한을 부여하지 않는 것을 검증했다. 기존 무료 명함, 신청, 25 MiB 다운로드 및 평균 집계도 확인했다.
- 2026-12-25, Java 25, 임시 MySQL 8.4, 가상 S3와 가상 신청자, Chrome 390px·1440px.
  서버 정리 시각은 테스트 DB에서만 조정했다. 기존 로컬 확인 스크립트의 빈 응답 기대값을 새 배열에 맞춘 뒤 24개 시나리오가 통과했다.
  테스트 메서드명에 걸린 Checkstyle 1건을 고쳤다. `git diff --check`와 Flyway 호환성 검사 통과.
- I8은 운영 자료를 사용하지 않았고 배포·실제 외부 전송·로컬 사본 파기는 범위에서 제외했다.

## 평가 결과

- 작업 ID `2026-12-25-event-improvement-consent` · 평가일 2026-12-25 (Asia/Seoul) · 이벤트 평가표 v1 · 최초 PR #700
- 수정본 독립 평가 1회. Claude CLI 사용이 불가능해 별도 Codex 평가자가 읽기 전용으로 검토했다.
  I1~I7 PASS, I8 N/A. 미사용 파일·코드·설정·의존성·구식 문서 또는 깨진 링크를 발견하지 않았다.
  롤백 확인 항목에도 분리 파일 확인 경로를 연결하고 상대 링크와 새 앵커를 다시 확인했다.
- `./gradlew build`와 Checkstyle 통과. 281개 스위트 1,838건, 실패·건너뜀 0건.
  프론트엔드 `npm test -- --maxWorkers=4 --reporter=verbose` 240개 파일 1,691건과 `npm run lint`, `npm run build` 통과.
- 필수 항목 PASS 7 / FAIL 0 / UNVERIFIED 0 / N/A 0. 선택 N/A 1(I8)
- 신규 확정 문제 발견 2 / 해결 2 / 미해결 0
- 신규 심각도 P0 0 / P1 0 / P2 0 / P3 2
- 발견 경로별 신규 확정 PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 2
- 오탐(REJECTED) 0

## 사건 이력

| 사건 ID | 문제 ID | 심각도·유형·유입 | 경로 | 종류 | 발생 시각 | 최초 PR | 근거 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | 2026-12-25-event-improvement-consent-F01 | P3 POLICY INTRODUCED | EXTERNAL | CONFIRMED | 2026-12-25T14:32:04+09:00 | #700 | 일반 접수 파기 후 개선 동의와 고정 기한 확인 불가 |
| E02 | 2026-12-25-event-improvement-consent-F02 | P3 FLOW INTRODUCED | EXTERNAL | CONFIRMED | 2026-12-25T14:32:04+09:00 | #700 | 개선용 PDF가 남은 행사를 삭제할 수 있고 기존 문의 경로가 사라짐 |
| E03 | 2026-12-25-event-improvement-consent-F01 | P3 POLICY INTRODUCED | EXTERNAL | FIXED | 2026-12-25T14:41:10+09:00 | #700 | 분리한 동의와 원래 기한을 관리자에게만 표시. 철회·만료·재시도 시 사용 불가, PDF·ZIP 404 확인 |
| E04 | 2026-12-25-event-improvement-consent-F02 | P3 FLOW INTRODUCED | EXTERNAL | FIXED | 2026-12-25T14:41:10+09:00 | #700 | 파일 파기 전 행사 삭제 409·유형 변경 400, 숨김 주소의 철회 안내와 최종 파기 뒤 삭제 204 확인 |
