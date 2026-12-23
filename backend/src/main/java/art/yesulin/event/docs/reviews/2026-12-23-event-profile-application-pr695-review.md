# 회원 프로필 점검 신청 화면 PR 검토와 수정

작업 ID `2026-12-23-event-profile-application-pr695-review` · 이벤트·인증 v1 · PR #695
검토 기준 `bdb9c5ff` · 최초 검토 2026-12-23 · 수정 평가 2026-12-24 (Asia/Seoul)

## 수정 평가표

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| R1 | 다른 탭에서 로그인한 뒤 원 탭의 갱신 지연·실패 | 다른 회원의 자료를 발급·접수·조회하지 않고 기존 입력과 동의 초기화 | 서버·MSW·두 탭 브라우저 | 예 |
| R2 | 소셜 로그인 취소 후 재시도·이메일 전환 | 원래 내부 신청서로만 복귀, 일반 로그인 및 지원서 흐름 유지 | 인증 테스트·브라우저 | 예 |
| R3 | PDF 원본 읽기 중단 및 늦은 완료 | 시간 초과 후 입력 보존, 파일 교체·재시도 가능, 지연 전송 차단 | 지연 읽기 테스트·브라우저 | 예 |
| R4 | 파일 선택 안내 | 선택한 파일과 접근성 설명 일치 | 이전 검토에서 확인, 수정 보류 | 아니요 |
| R5 | 저장소 장애 후 만료 키 | 만료 후 첫 재시도에서 새 키 사용 | 이전 검토에서 확인, 수정 보류 | 아니요 |
| R6 | 정상·중복·마감·최종 응답 유실 | 실제 본인 접수로만 성공 판정, 권한·회원 일치 검사 | 백엔드·UI·MSW 검증 | 예 |
| R7 | 기존 명함·공개 차단·분석 | 일반 신청 유지, 공개 차단 유지, 분석에 식별자 미전송 | 회귀 테스트·변경 대조 | 예 |
| R8 | 정리 점검 | 미사용 파일·코드·설정·의존성·옛 문서 및 링크 문제 없음 | 독립 평가 | 예 |
| R9 | 외부 환경 | 운영 로그인·실제 버킷·실기기 | 공개 전 별도 확인 | 아니요 |

## 수정 후 검증

2026-12-24 로컬에서 합성 회원과 PDF를 사용했다. 공개 정책과 실제 서비스 데이터는 변경하지 않았다.

- 백엔드는 JDK 25에서 `./gradlew build --no-daemon`을 실행해 Checkstyle과 테스트 1,760건을 통과했다. 실패·오류·건너뜀은 0건이다.
- 프론트는 Node.js 24.16.0에서 `npx tsc --noEmit`, `npm run lint`, `npm test -- --maxWorkers=4`(236개 파일 1,556건), `npm run build`를 통과했다.
- 로컬 Spring·MySQL 8.4와 모의 S3에서 임시 행사 한 건에만 공개 조건을 완화해 접수를 검증했다. 비공개 검증에는 별도 초안을 사용했다.
  Chrome은 로컬 Next.js와 모의 인증·API·저장소를 사용했다. 실제 180초 대기 대신 브라우저의 해당 제한만 100ms로 줄였다.

| ID | 결과 | 근거 |
| --- | --- | --- |
| R1 | PASS | `ProfileReviewApplicantTest`와 HTTP에서 세 요청의 누락·중복·범위 초과는 400, 비회원·관리자는 401·403, 작성자 불일치는 409였다. 교차 요청 후 발급·접수 DB 0건을 확인했다. Chrome 두 탭에서 세션 갱신 503 시 발급이 차단됐고, PUT 직후 계정이 바뀌면 최종 신청이 거절됐다. `profile-review-registration.test.tsx`에서 응답 유실 후 조회도 이전 회원을 기준으로 처리했다. |
| R2 | PASS | `login-retry.test.tsx`와 `social-login-return-to.test.ts`에서 명시된 경로의 우선순위, 외부 주소·일반 로그인·저장소 오류를 확인했다. Chrome에서 인증 취소 후 소셜 재시도와 이메일 전환 양쪽 모두 원래 신청서로 돌아왔다. 가입 후 인증 및 세션 만료도 확인했다. |
| R3 | PASS | `profile-review-registration.test.tsx`에서 180초 만료 신호를 주고 입력과 동의가 유지되는지 확인했다. `profile-review.test.ts`와 Chrome에서 원본 읽기를 보류한 뒤 시간을 초과시켰다. 뒤늦은 완료로 인한 추가 요청 없이 파일을 교체해 접수했다. |
| R4 | FAIL | 최초 검토의 Chrome 접근성 트리에서 확인한 F04를 보류했다. |
| R5 | FAIL | 최초 검토에서 발급 기한을 줄이고 502 응답 후 재현한 F05를 보류했다. |
| R6 | PASS | HTTP에서 타 계정의 최종 접수 거절 후 작성자는 같은 키로 201을 받았다. 본인 조회와 중복 409를 확인했다. UI·MSW에서 마감·유실과 재확인을 검증하고 Chrome 390px·1440px에서 정상 접수 후 재방문을 확인했다. |
| R7 | PASS | 기존 명함 관련 테스트와 일반 비회원 HTTP 접수 201을 확인했다. 별도 비공개 초안은 세 요청 모두 404였다. 공개 제한과 분석 집계는 그대로다. 저장소 PUT과 진단에는 작성자 헤더가 없었다. |
| R8 | PASS | 독립 평가에서 진입 경로와 호출자, API 문서·목·테스트, 빌드와 링크를 대조했다. 변경 범위에 미사용 파일·코드·설정·의존성·옛 문서 및 깨진 상대 링크를 발견하지 못했다. |
| R9 | UNVERIFIED | 공개 전이며 실제 소셜 인증·운영 버킷·실기기는 확인하지 않았다. |

## 평가 결과

- 최초 리뷰 2026-12-23, 수정 후 독립 평가 1회 2026-12-24. 상대 도구를 사용할 수 없어 별도 평가자가 읽기 전용으로 검토했다.
  평가에서 F01의 재전환 안내가 누락되는 경우를 찾아 같은 건에 반영했다. A→B→A 테스트에서 수정 전 실패와 수정 후 통과를 확인하고 Chrome에서도 다시 확인했다.
- 필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0. 선택 FAIL 2 / UNVERIFIED 1.
- 발견 5 / 해결 3 / 미해결 2. P0 0 / P1 1 / P2 3 / P3 1.
- PRECHECK 0 / INDEPENDENT_REVIEW 5 / POST_FIX_CHECK 0 / EXTERNAL 0 / REJECTED 0.
  [최초 구현 평가](2026-12-23-event-profile-review-application.md)의 3건은 별도 집계한다.

| 문제 ID | 신규/기존 | 심각도·유형·유입 | 발견 경로 | 최초 확정(+09:00) / 최초 기록 PR | 해결 시각(+09:00) | 문제·근거 | 조치·상태·수정 후 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23-event-profile-application-pr695-review-F01 | 신규 | P1 / FLOW / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T21:34:59+09:00 / #695 | 2026-12-24T00:18:01+09:00 | 다른 탭에서 로그인한 뒤 원래 탭의 세션 갱신이 실패하면 이전 신청서가 새 회원에게 귀속됨 | FIXED · 신청서 회원과 세션 회원을 세 요청에서 대조한다. 갱신 503, PUT 직후 전환, A→B→A 재전환 시 오접수 없이 입력이 초기화되고 변경 안내가 표시됐다. |
| 2026-12-23-event-profile-application-pr695-review-F02 | 신규 | P2 / FLOW / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T21:34:43+09:00 / #695 | 2026-12-24T00:16:19+09:00 | 소셜 인증 취소 후 재시도와 이메일 로그인 링크에서 신청 주소 유실 | FIXED · 오류 복귀 시 검증한 내부 신청 주소를 복원한다. 소셜 재시도와 이메일 로그인 모두 같은 이벤트로 돌아왔다. |
| 2026-12-23-event-profile-application-pr695-review-F03 | 신규 | P2 / FLOW / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T21:34:30+09:00 / #695 | 2026-12-24T00:16:19+09:00 | PDF 읽기가 멈추면 시간 제한 후에도 신청서 잠김 | FIXED · 원본 읽기가 끝나기 전에 잠금이 풀렸다. 늦게 끝난 읽기의 요청은 0건이고 교체한 파일은 1회 접수됐다. |
| 2026-12-23-event-profile-application-pr695-review-F04 | 신규 | P2 / FLOW / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T21:34:43+09:00 / #695 | — | 파일을 선택해도 Chrome 접근성 트리에서 선택 파일이 없다고 안내 | OPEN · 사용자 지정 범위에서 제외했다. 파일 선택·교체·삭제 안내는 추가 검증이 필요하다. |
| 2026-12-23-event-profile-application-pr695-review-F05 | 신규 | P3 / FLOW / INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T21:35:36+09:00 / #695 | — | PDF 확인 502 후 키가 만료되면 첫 재시도가 400으로 실패 | OPEN · 사용자 지정 범위에서 제외했다. 기존 모의 검증에서 다음 시도는 새 키로 201이었다. |

## 상태 이력

E01~E05는 최초 로컬 검토 당시 이력이다. 다섯 건 모두 [PR #695](https://github.com/woowacourse-teams/2026-yesulin/pull/695)에 처음 기록한다. 당시 PENDING 표시는 유지하고 현재 상태와 근거는 위 표에 기록했다.

| 사건 ID | 문제 ID | 상태 | 발생 시각(+09:00) | 심각도·유형·유입 | 경로 | 최초 기록 PR | 해결 근거 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | 2026-12-23-event-profile-application-pr695-review-F01 | CONFIRMED · OPEN | 2026-12-23T21:34:59+09:00 | P1 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | PENDING | 미해결 |
| E02 | 2026-12-23-event-profile-application-pr695-review-F02 | CONFIRMED · OPEN | 2026-12-23T21:34:43+09:00 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | PENDING | 미해결 |
| E03 | 2026-12-23-event-profile-application-pr695-review-F03 | CONFIRMED · OPEN | 2026-12-23T21:34:30+09:00 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | PENDING | 미해결 |
| E04 | 2026-12-23-event-profile-application-pr695-review-F04 | CONFIRMED · OPEN | 2026-12-23T21:34:43+09:00 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | PENDING | 미해결 |
| E05 | 2026-12-23-event-profile-application-pr695-review-F05 | CONFIRMED · OPEN | 2026-12-23T21:35:36+09:00 | P3 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | PENDING | 미해결 |
| E06 | 2026-12-23-event-profile-application-pr695-review-F01 | FIXED | 2026-12-24T00:18:01+09:00 | P1 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | #695 | 6c75c5bd · R1 PASS |
| E07 | 2026-12-23-event-profile-application-pr695-review-F02 | FIXED | 2026-12-24T00:16:19+09:00 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | #695 | 757a093e · R2 PASS |
| E08 | 2026-12-23-event-profile-application-pr695-review-F03 | FIXED | 2026-12-24T00:16:19+09:00 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | #695 | 795923bb · R3 PASS |
