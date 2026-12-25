# 프로필 점검 동의와 보관 기한 PR #700 검토

[PR #700](https://github.com/woowacourse-teams/2026-yesulin/pull/700) · 작업 ID `2026-12-25-event-consent-pr700` · 2026-12-25 (Asia/Seoul) · 이벤트 리뷰 v1

대상은 `dev`의 `bf0bf9ec`에서 `feat/profile-review-consent`의 `abb3fc45`까지다. GitHub 변경 파일 53개의 목록과 diff, 커밋의 파일 내용을 대조했다.
구현 단계의 [기존 평가](2026-12-25-event-review-consent.md)와 분리해 추가 점검 결과만 집계했다. 실제 운영 자료를 쓰지 않았다.

최신 판정은 [수정 후 검증](#수정-후-검증)에 기록했다. 기존 5건과 추가 확인한 1건을 모두 해결했다.

## 수정 전 결론

P0·P1은 확인되지 않았다. 개발 브랜치 통합은 가능하다. 실자료 처리 전 F01~F03을 우선 보완하고, 같은 행사를 장기 연장하기 전 F04를 처리하는 편이 안전하다. 아직 확인되지 않은 국외 이전 조건과 처리방침은 [운영 절차](../../../../../../../../docs/operations/deployment.md#프로필-점검-행사-공개와-롤백)를 따른다.

## 수정 전 평가표

| ID | 흐름·실패 조건 | 기대 결과 | 근거 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| R1 | 필수 항목 누락, 잘못된 고지, 선택 미동의 | 두 요청 모두 고지 확인, 선택 거절 허용 | 가상 HTTP와 브라우저에서 필수 누락 400, 안내 변경 409, 선택 유무 모두 접수 201 | 예 | PASS |
| R2 | 관리자 권한·파일 다운로드 | 권한 확인, 원본 보존, 기한 뒤 차단 | 401·403, 25MiB 개별 파일 및 ZIP 바이트 일치, 정리 직전 만료 파일 404 | 예 | PASS |
| R3 | 보관 기간과 배우 프로필 가져오기 | 만료한 원본 사용 금지, 동의자만 연장 | 회원 조회·관련 서비스 테스트와 실제 정리 작업에서 파일 수 2 → 1 → 0 | 예 | PASS |
| R4 | 국외 이전 조건 변경 | 기존 동의 범위 식별 | F01. 관리자 응답에서 국가·기간·불일치 정보 누락 | 예 | FAIL |
| R5 | 수동 철회 후 점검용 다운로드 | 품질 개선에 대한 최신 선택 확인 | F02. 브라우저에서 이전 동의 표시 지속 | 예 | FAIL |
| R6 | 30일 이후 개선 동의 철회 | 연락처 보관을 연장하지 않고 접수 식별 가능 | F03. 만료 화면에 번호와 문의처가 없고 번호 분실 시 대체 절차 없음 | 예 | FAIL |
| R7 | 최초 기한을 넘긴 행사 연장 | 같은 행사에 중복 접수 금지 | F04. 정원 1명 행사에서 같은 회원으로 두 번 접수 | 예 | FAIL |
| R8 | 비정상 연결의 정리 | 오삭제 방지와 잔존 자료 식별 | F05. 불일치 건은 수동 수리 전까지 정리 대상에서 빠짐 | 예 | FAIL |
| R9 | 명함·기존 신청·정리 | 기존 동작 유지, 불필요한 추가 없음 | 이벤트 테스트, v1 호환 처리와 명함 분기 및 사용처 검토. 별도의 미사용 파일·코드·설정·의존성·오래된 문서를 찾지 못함 | 예 | PASS |
| R10 | 실제 행사와 국외 전송 | 운영자 확인 | 운영 배포·실제 외부 전송·실자료와 사본 파기는 검토 범위 밖 | 아니요 | N/A |

## 확인한 문제와 권장 조치

1. **F01 · 국외 이전 범위를 관리자가 구분할 수 없다.** [접수 행](../../domain/review/ProfileReviewRegistration.java#L80)은 국가와 기간을 저장하지만 [관리자 응답](../../application/review/AdminProfileReviewService.java#L86)에는 동의 시각과 고지 버전만 나온다. 로컬에서 동의 당시 조건이 현재 설정과 다른 행을 만들어 확인했다. 동일한 버전 아래 [화면](../../../../../../../../../frontend/src/components/admin/admin-profile-reviews.tsx#L166)은 여전히 동의로 표시한다. 신청 당시 국가·기간을 표시하고 현재 조건이 없거나 다르면 외부 전송 보류를 안내한다. 서버가 외부로 자동 전송한 것은 아니다.
2. **F02 · 개선 동의만 철회해도 열어 둔 화면은 계속 동의로 보인다.** [관리자 목록](../../../../../../../../../frontend/src/components/admin/admin-profile-reviews.tsx#L74)을 연 다음 운영 절차대로 가상 행의 개선 동의 시각·기한을 비웠다. 새 조회에서는 철회가 확인됐고 점검용 PDF 다운로드는 200이었다. 열어 둔 화면에서는 다운로드 뒤에도 동의로 표시됐고 새로고침 후 사용 불가로 바뀌었다. 품질 개선용으로 분류하기 직전에 동의를 다시 확인하고, 확인에 실패하면 개선용 사용을 보류한다.
3. **F03 · 개선용 보관 기간에 철회 경로가 끊긴다.** 기본 기한이 지난 뒤 개선용 파일은 남았지만 [회원 조회](../../application/review/ProfileReviewService.java#L101)는 접수 번호를 반환하지 않았다. Chrome 390px에서 [종료 화면](../../../../../../../../../frontend/src/components/events/profile-review-registration.tsx#L110)에 번호·철회 안내·이메일이 없었다. 분리된 파일의 회원 번호도 지워지므로 접수 번호를 보관하지 않은 신청자는 현행 수동 절차를 따르기 어렵다. 종료 화면에 문의처를 유지하고 보고서 메일에 접수 번호를 적는다. 번호 분실 시의 본인 확인 절차를 문서화한다.
4. **F04 · 최초 파기일 이후 동일 행사에 다시 접수할 수 있다.** 2028-02-29 종료·정원 1명인 행사에 접수한 다음 관리자 API로 2028-05-31까지 연장했다. 테스트 DB에서 기존 기한을 앞당겨 [실제 정리 작업](../../application/review/ProfileReviewRetention.java#L20)을 실행하면 [중복 확인](../../application/review/ProfileReviewAdmission.java#L56)에 쓰는 행이 사라진다. 같은 행사와 회원에 대해 두 번째 업로드 발급·접수가 모두 201이었고 접수 번호는 1에서 3으로 달라졌다. 행사별 1회 정책을 유지하려면 최초 파기일 이후의 모집 연장·재개는 새 행사로 분리한다. 원래 파기 기한은 유지한다.
5. **F05 · 잘못 연결된 만료 자료가 조용히 남는다.** [만료 조회](../../domain/review/ProfileReviewRegistrationRepository.java#L37)는 소유권 불일치나 정리 시각이 설정된 연결을 제외한다. [파일 정리](../../domain/review/ProfileReviewUploadRepository.java#L26)도 접수가 연결된 파일은 제외한다. [기존 테스트](../../../../../../../../src/test/java/art/yesulin/event/application/review/ProfileReviewServiceTest.java#L590)에서도 수동 복구 후에야 삭제된다. 정상 신청에서 해당 상태로 넘어가는 경로는 확인되지 않았다. 잘못된 파일을 지우지 않도록 현재 조건은 유지하고 불일치 건수 감지와 수리 절차를 둔다.

## 수정 전 검증

- Java 25에서 이벤트와 배우 프로필 가져오기 테스트를 캐시 없이 재실행했다. 234건 통과, 건너뜀 0건. Checkstyle과 Flyway 호환성 검사 통과.
- 프론트엔드 타입 확인, 테스트 240개 파일 1,667건, 린트와 빌드 통과.
- 임시 MySQL 8.4·가상 S3·Chrome 390px 및 1440px로 확인했다. 만료 시나리오에서는 테스트 DB의 기한을 앞당겼다. 가상 환경의 수동 조작을 실사용 이력으로 간주하지 않는다.
- 독립 평가 1회. Claude CLI를 사용할 수 없어 별도 Codex 평가자들이 같은 GitHub diff를 나눠 검토했고 중복 지적은 하나로 집계했다.
- 필수 PASS 4 / FAIL 5 / UNVERIFIED 0 / N/A 0. 선택 N/A 1. 검증률 4/9.
- 발견 5 / 해결 0 / 미해결 5. P0 0 / P1 0 / P2 4 / P3 1.
- PRECHECK 0 / INDEPENDENT_REVIEW 5 / POST_FIX_CHECK 0 / EXTERNAL 0. REJECTED 0.
- 이번 작업은 검토만 수행했다. 수정 후 재검증은 모두 미실시다. 검토 대상은 #700이고 신규 문제의 최초 게시 PR은 게시 전까지 PENDING이다.

## 수정 후 검증

보완 대상은 같은 PR의 `abb3fc45` 이후 변경이다. 앞선 5건을 해결했고, 수정본 독립 평가에서 찾은 F06도 해결했다.
최초 게시 PR은 모두 #700이다. 아래 이력 E01~E05의 PENDING은 게시 전 상태로 보존하고 E06~E10에서 실제 번호를 연결했다.

| 항목 | 수정 후 결과와 근거 | 판정 |
| --- | --- | --- |
| R1 | 가상 회원으로 발급·접수에서 필수 동의 누락, 국가·기간 누락과 변경, 버전·종료일 변경을 거절했다. 선택 동의와 미동의 모두 접수했다. | PASS |
| R2 | 권한 없는 요청을 거절하고 25 MiB 원본을 PDF와 ZIP에서 대조했다. 기한이 지나면 정리 전에도 내보낼 수 없었다. | PASS |
| R3 | 만료 직후 본인 조회와 프로필 가져오기를 제한했다. 실제 정리 작업으로 개선용만 회원 번호 없이 분리한 다음 파기했다. 가상 저장소의 PDF 수는 2 → 1 → 0이었다. | PASS |
| R4 | `AdminProfileReviewServiceTest.changedOrUnavailableTransferTermsKeepTheOriginalNoticeAndHoldTransfer`와 브라우저에서 신청 당시 국가·기간을 보존하고 변경 시 이전 보류로 표시했다. | PASS |
| R5 | `admin-event-management.test.tsx`로 창 복귀, 명시적 재조회, 내려받기 전 갱신, 실패와 늦은 응답을 검증했다. 명단을 연 채 개선 동의만 철회하고 점검용 PDF를 받으면 새 동의 상태가 표시됐다. F06의 기한 누락·형식 오류도 각각 사용 불가로 표시됐다. | PASS |
| R6 | 390px·1440px 화면, 기한이 지나 본인 조회에 접수가 없는 상태에서도 공개 글과 종료 화면에서 문의처와 번호 분실 안내를 확인했다. 발송 메일에 행사명과 접수 번호, 문의처를 포함하도록 [수동 절차](../../../../../../../../docs/operations/deployment.md#프로필-점검-행사-공개와-롤백)에 기록했다. | PASS |
| R7 | `ProfileReviewServiceTest.purgingReceiptsCannotReopenAnExtendedReviewForTheSameMember` 등에서 미확정 업로드, 숨김, 종료일 제거, 유형 변경을 확인했다. 2028-02-29 종료 건의 연장 상한인 03-30까지 허용하고 03-31은 파기 전후 400으로 거절했다. 상한이 지난 행사의 재신청은 409였다. | PASS |
| R8 | 잘못된 정리 예약을 한 건 넣었다. 보류 건수만 경고하고 정상 건은 정리했으며 복구 뒤 다시 처리했다. `monitorFailureCannotBlockTemporaryFileDeletion`으로 경고 조회 실패와 정리 작업도 분리해 확인했다. | PASS |
| R9 | 명함 등 일반 참가 신청, v1과 v2 호환, 마이그레이션과 모의 API를 확인했다. 독립 평가에서 미사용 파일·코드·설정·의존성·옛 문서와 깨진 링크를 찾지 못했다. | PASS |
| R10 | 운영 배포, 운영 저장소와 외부 사본 정리, 실제 신청자 자료 전송은 하지 않았다. 이전 조건 확정과 수동 발송·철회·파기는 운영자가 별도로 확인한다. | N/A |

- 2026-12-25, Java 25. 이벤트와 배우 프로필 가져오기 테스트 244건 및 Checkstyle 통과. `./gradlew build` 전체 281개 스위트 1,833건 통과, 실패·건너뜀 0건. Flyway 호환성 검사 통과.
- 프론트엔드 `npm test -- --maxWorkers=4 --reporter=verbose` 240개 파일 1,679건, `npm run lint`, `npm run build` 통과. 첫 실행은 로컬 테스트 서버의 127.0.0.1 바인딩이 거절돼 중단했고, 허용된 환경에서 전체를 재실행했다.
- 임시 MySQL 8.4·가상 S3·Chrome에서 가상 자료로 19개 확인을 마쳤다. 정리·불일치 시나리오에서만 테스트 DB의 값과 시각을 조절했다. 기존 시험판으로 받은 v2가 있다면 모집 재개 전 그때의 보관 상한을 대조한다.
- 수정본 독립 평가 1회. Claude CLI를 사용할 수 없어 별도 Codex 평가자가 변경분과 근거를 읽기 전용으로 확인했다.
- **F06 · 개선 기한 누락 시 표시**. 수동 수정으로 개선 동의 시각만 남으면 관리 목록이 사용 가능한 것으로 표시했다. 정상 신청·철회에서 발생한 사례는 없다. 누락 및 잘못된 형식으로 테스트 2건이 실패하는 것을 확인했다. 두 시각을 함께 검증한 뒤 관리자 화면 테스트 47건이 통과했다.
- 필수 PASS 9 / FAIL 0 / UNVERIFIED 0 / N/A 0. 선택 N/A 1(R10). 검증률 9/9.
- 발견 6 / 해결 6 / 미해결 0. P0 0 / P1 0 / P2 4 / P3 2.
- PRECHECK 0 / INDEPENDENT_REVIEW 6 / POST_FIX_CHECK 0 / EXTERNAL 0. REJECTED 0.

## 문제 및 사건 이력

| 사건 ID | 문제 ID | 심각도·유형·유입 | 경로 | 종류 | 확인 시각 | 최초 PR | 상태 | 해결 시각 | 근거 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | 2026-12-25-event-consent-pr700-F01 | P2 POLICY INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:05:18+09:00 | PENDING | OPEN | — | R4 · #700 검토 |
| E02 | 2026-12-25-event-consent-pr700-F02 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:06:25+09:00 | PENDING | OPEN | — | R5 · #700 검토 |
| E03 | 2026-12-25-event-consent-pr700-F03 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:05:18+09:00 | PENDING | OPEN | — | R6 · #700 검토 |
| E04 | 2026-12-25-event-consent-pr700-F04 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:05:18+09:00 | PENDING | OPEN | — | R7 · #700 검토 |
| E05 | 2026-12-25-event-consent-pr700-F05 | P3 CODE INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:06:04+09:00 | PENDING | OPEN | — | R8 · #700 검토 |
| E06 | 2026-12-25-event-consent-pr700-F01 | P2 POLICY INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:05:18+09:00 | #700 | FIXED | 2026-12-25T14:14:27+09:00 | R4. 신청 당시 값 표시, 현재 설정이 다르거나 누락된 경우 이전 보류 확인 |
| E07 | 2026-12-25-event-consent-pr700-F02 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:06:25+09:00 | #700 | FIXED | 2026-12-25T14:14:27+09:00 | R5. 창 복귀·버튼·다운로드 전 갱신, 철회 뒤 점검용 PDF 수신과 개선 사용 불가 표시 확인 |
| E08 | 2026-12-25-event-consent-pr700-F03 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:05:18+09:00 | #700 | FIXED | 2026-12-25T14:14:27+09:00 | R6. 접수 번호 보관 안내와 메일 절차 추가, 만료 뒤에도 공개 글·종료 화면에서 문의처 확인 |
| E09 | 2026-12-25-event-consent-pr700-F04 | P2 FLOW INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:05:18+09:00 | #700 | FIXED | 2026-12-25T14:14:27+09:00 | R7. 행사에 가장 이른 기본 보관 마지막 날 기록, 기한 초과 연장 400과 만료 후 재신청 409 확인 |
| E10 | 2026-12-25-event-consent-pr700-F05 | P3 CODE INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:06:04+09:00 | #700 | FIXED | 2026-12-25T14:14:27+09:00 | R8. 보류 건수만 경고, 정상 건 정리와 연결 복구 후 재처리 확인 |
| E11 | 2026-12-25-event-consent-pr700-F06 | P3 CODE INTRODUCED | INDEPENDENT_REVIEW | CONFIRMED | 2026-12-25T14:16:08+09:00 | #700 | OPEN | — | R5 · 수동 변경으로 개선 만료일이 빠져도 동의 표시 |
| E12 | 2026-12-25-event-consent-pr700-F06 | P3 CODE INTRODUCED | INDEPENDENT_REVIEW | FIXED | 2026-12-25T14:16:08+09:00 | #700 | FIXED | 2026-12-25T14:16:18+09:00 | R5. 개선 동의 시각과 기한을 함께 확인, 기한 누락·형식 오류 두 사례에서 사용 불가 표시 확인 |
