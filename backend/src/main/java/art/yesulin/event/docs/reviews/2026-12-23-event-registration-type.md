# 이벤트 신청 유형 분리

작업 ID `2026-12-23-event-registration-type` · 2026-12-23 · 이벤트 평가표 v1 · [PR #692](https://github.com/woowacourse-teams/2026-yesulin/pull/692)

기준은 이벤트 docs/README.md, docs/AGENTS.md, 공통 도메인 ‘이벤트 참가 모집과 입금 확인’, 백엔드 이벤트 API와 2026-12-23 범위 검토의 1단계다. 이전 변경이 있는 작업 트리에서 이번 변경만 검토한다.

| ID | 단계 | 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- | --- |
| T1 | 마이그레이션·수정 | 기존 글과 예전 요청의 유형이 달라짐 | 외부 링크와 일반 신청, 명함 설정 유지 | 마이그레이션·도메인 테스트·기존 요청 대조 | 예 |
| T2 | 유형 선택 | 숨긴 명함 정보가 점검 글에 저장됨 | 관리자 생성·수정과 응답, 프론트와 목 일치 | 신청 유형 전환·재조회 테스트 | 예 |
| T3 | 접근 권한 | 준비 중인 점검 글이 공개되거나 공개 신청·사진 API 허용 | 일반 폼 우회 및 공개 전환 차단 | 서비스 테스트와 실제 HTTP | 예 |
| T4 | 기존 신청 보호 | 신청이 있는 행사가 점검으로 바뀜 | 기존 신청·정원·일반 행사 편집 유지 | 잠금과 전환 테스트, 중복·정원·QR·입금 회귀 테스트 | 예 |
| T5 | 화면과 복구 | 잘못된 버튼·명함 기능 노출, 수정값 손실 | 선택 가능 범위 안내와 저장 후 화면 유지 | 화면 테스트, 모바일·데스크톱 확인 | 예 |
| T6 | 정리 | 미사용 항목·계약 불일치·깨진 링크 | 변경 범위 참조 및 문서 확인 | 독립 평가와 변경 파일 검사 | 예 |

회원 접수, PDF 및 프로필 전환은 후속 단계이며 이번 판정 대상에서 제외한다.

## 결과와 근거

2026-12-23에 로컬에서 검증했다. 독립 평가 1회는 상대 도구의 CLI를 사용할 수 없어 같은 종류의 별도 평가자가 읽기 전용으로 진행했다.
최초 T1~T4와 T6은 PASS, T5는 FAIL이었다. 독립 평가에서 재확인한 F03은 사전 점검과 중복 집계하지 않았다.

| ID | 최종 | 근거 |
| --- | --- | --- |
| T1 | PASS | H2 MySQL 모드에서 Flyway 119개 적용과 스키마 검증에 성공했다. EventServiceTest.preservesLegacyRowsAndExposesTheRegistrationType에서 유형이 비어 있는 두 종류의 행을 확인했다. 기존 형식의 HTTP 요청으로 일반 행사와 외부 링크를 저장했다. |
| T2 | PASS | EventServiceTest.profileReviewDraftCannotBePublishedOrSilentlyReplaced, draft.test.ts, event-handlers.test.ts가 통과했다. 실제 관리자 HTTP 생성 201, 수정·재조회 200에서 정원과 유형을 확인하고 링크·계좌·팝업·명함 마감이 지워지는지 확인했다. |
| T3 | PASS | 로컬 HTTP 점검 글 공개와 유형 누락 수정은 400, 비공개 글 상세·참가 신청·사진 준비는 404였다. EventRegistrationServiceTest.profileReviewRejectsBothPublicWritesEvenIfMarkedPublished로 DB에서 강제로 공개해도 두 쓰기가 차단됨을 검증했다. |
| T4 | PASS | EventService.update의 잠금 후 신청 수 검사를 확인했다. cannotRepurposeAnEventWithRegistrationsEvenWhenHidden, 기존 명함 신청·사진·정원·입금·QR·자료 내려받기 테스트가 통과했다. 로컬 일반 행사에서 비회원 사진 업로드 준비와 신청 201, 중복 409 및 전환 차단 후 기존 신청 수를 확인했다. |
| T5 | PASS | 로컬 브라우저 1500px·390px에서 방식 선택과 저장한 점검 설정을 확인했다. F03·F04 수정 후 admin-event-management.test.tsx에서 공개 버튼, 설정 주소, 취소, 일반 유형으로 저장한 뒤 안내를 검증했다. |
| T6 | PASS | 독립 평가와 변경 파일 대조에서 미사용 코드·파일·설정·의존성·옛 문서나 깨진 링크가 발견되지 않았다. 기존 글과 클라이언트를 위해 registrationEnabled 및 유형 생략 시 해석을 유지한다. 기존 행에 유형이 채워지고 구버전 요청과 응답 사용이 끝나면 호환 처리 제거를 검토한다. |

- 백엔드 `./gradlew test --tests 'art.yesulin.event.*' checkstyleMain checkstyleTest bootJar --console=plain` 성공. 테스트 75건 통과.
- 프론트 `npm test -- src/features/events src/components/events src/components/admin/admin-event src/mocks/event-handlers.test.ts src/app/events` 성공. 15개 파일 95건 통과. `npm run lint`, `tsc --noEmit --incremental false`, `npm run build` 성공.
- 로컬 서버는 local 프로필과 인메모리 H2, 테스트용 저장소를 사용했다. 실제 MySQL과 S3 파일 전송, 운영 배포는 이번 검증 범위에 포함하지 않았다.
- 최종 필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0. 검증률 6/6.
- 발견 4 / 해결 4 / 미해결 0 / P0 0 / P1 0 / P2 2 / P3 2 / 오탐 0 / 미확인 0. PRECHECK 3 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 0 / EXTERNAL 0.

## dev 통합 후 검증

2026-12-23에 dev의 `5db68854`를 기준으로 변경을 분리했다. 새 사진 처리와 신청 재전송 시 입력을 유지하는 조건을 보존하고, 일반 신청 차단 테스트에 유효한 요청 본문을 사용했다.
위 HTTP·브라우저 결과는 통합 전 로컬 검증이다. 통합 후 `ef30af30`에서 같은 이벤트 테스트 명령으로 백엔드 137건, 프론트 149건이 통과했다.
Checkstyle, bootJar, ESLint, Next.js 빌드, Flyway 마이그레이션 순서와 이전 릴리스 호환성 검사가 통과했다.

## 문제와 사건 이력

아래 사건이 발생한 시점에는 PR이 없어 관련 PR은 PENDING으로 남아 있다. F01~F04의 최초 게시 기록은 [#692](https://github.com/woowacourse-teams/2026-yesulin/pull/692)다.

| 문제 ID | 심각도·유형·유입 | 발견 경로 | 최초 확정 | 해결 | 최초 PR | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23-event-registration-type-F01 | P3 · CODE · INTRODUCED | PRECHECK | 2026-12-23T13:46:48+09:00 | 2026-12-23T13:47:37+09:00 | #692 | FIXED |
| 2026-12-23-event-registration-type-F02 | P3 · CODE · INTRODUCED | PRECHECK | 2026-12-23T13:46:48+09:00 | 2026-12-23T13:47:37+09:00 | #692 | FIXED |
| 2026-12-23-event-registration-type-F03 | P2 · FLOW · INTRODUCED | PRECHECK | 2026-12-23T13:56:18+09:00 | 2026-12-23T13:56:37+09:00 | #692 | FIXED |
| 2026-12-23-event-registration-type-F04 | P2 · FLOW · INTRODUCED | INDEPENDENT_REVIEW | 2026-12-23T13:56:38+09:00 | 2026-12-23T13:59:00+09:00 | #692 | FIXED |

| 사건 ID | 문제 ID | 종류 | 발생 시각 | 근거·수정 후 검증 | 관련 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-23-event-registration-type-F01-E01 | 2026-12-23-event-registration-type-F01 | CONFIRMED | 2026-12-23T13:46:48+09:00 | EventContent와 WriteEventRequest의 두 행이 Checkstyle 줄 길이 제한을 넘었다. | PENDING |
| 2026-12-23-event-registration-type-F01-E02 | 2026-12-23-event-registration-type-F01 | FIXED | 2026-12-23T13:47:37+09:00 | 매개변수와 조건의 줄을 나누고 checkstyleMain과 checkstyleTest 통과를 확인했다. | PENDING |
| 2026-12-23-event-registration-type-F02-E01 | 2026-12-23-event-registration-type-F02 | CONFIRMED | 2026-12-23T13:46:48+09:00 | Event의 normalize 오버로드가 떨어져 있어 Checkstyle에 실패했다. | PENDING |
| 2026-12-23-event-registration-type-F02-E02 | 2026-12-23-event-registration-type-F02 | FIXED | 2026-12-23T13:47:37+09:00 | 글 내용 검사를 normalizeContent로 구분하고 Checkstyle과 이벤트 테스트를 다시 통과했다. | PENDING |
| 2026-12-23-event-registration-type-F03-E01 | 2026-12-23-event-registration-type-F03 | CONFIRMED | 2026-12-23T13:56:18+09:00 | 일반 초안에서 점검 방식을 선택하고 저장하기 전까지 기존 공개 버튼이 남았다. 관리자 화면 테스트에서 재현했다. | PENDING |
| 2026-12-23-event-registration-type-F03-E02 | 2026-12-23-event-registration-type-F03 | FIXED | 2026-12-23T13:56:37+09:00 | 편집 중인 방식과 저장된 방식이 일치할 때만 일반 공개 동작을 제공한다. 변경 직후와 저장 후 모두 공개 버튼이 없는지 확인했다. | PENDING |
| 2026-12-23-event-registration-type-F04-E01 | 2026-12-23-event-registration-type-F04 | CONFIRMED | 2026-12-23T13:56:38+09:00 | 점검 초안의 기본 관리 주소가 참가자 탭이라 취소 시 같은 주소에 머물고 일반으로 저장하면 설정과 완료 안내가 사라졌다. | PENDING |
| 2026-12-23-event-registration-type-F04-E02 | 2026-12-23-event-registration-type-F04 | FIXED | 2026-12-23T13:59:00+09:00 | 목록 링크와 직접 접근을 설정 주소로 통일하고 취소 시 목록으로 돌아가게 했다. 관리자 화면 테스트에서 주소·취소·유형 전환 후 완료 안내를 포함한 9건이 통과했다. | PENDING |
