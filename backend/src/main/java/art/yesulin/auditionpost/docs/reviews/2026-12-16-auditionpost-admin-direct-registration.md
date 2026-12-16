# 관리자 직접 작성 공고 집계와 검색 조사

작업 ID `2026-12-16-auditionpost-admin-direct-registration` · 공고 도메인 · 평가표 v1 · 평가일 2026-12-16(KST)

최초 조사에서 저장, 회원 연결, 운영 목록 집계, 작성 경로 검색을 코드와 HTTP 계약으로 확인했다.

| ID | 흐름·실패 조건 | 기대 결과 | 검증 방법과 근거 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| E01 | 기획사·제작사 목록에 최근 공고가 집계되는지 혼동 | 표의 집계 대상과 현재 공고 저장 모델을 확인한다. | `AdminProducerTable`의 `auditionCount`가 `AdminDashboardRepository.auditionCountOf()`를 거쳐 이전 `auditions`를 센다. 관리자 작성은 `audition_posts`에 저장된다. | 예 | PASS |
| E02 | 작성 시 소유자 부여 또는 게시 상태를 잘못 안내 | 검토 전 저장과 기존 가입 회원 연결 경로를 확인한다. | `AuditionPost.write()`는 `PENDING`과 빈 `ownerId`로 시작한다. `AdminAuditionPostEdit`의 가입 회원 연결로 편집 권한이 생기며, 공고 관리의 회원 연결 탭은 `AuditionPostRepository.countByOwner()`를 사용한다. | 예 | PASS |
| E03 | OTR 수집 또는 기획사 작성 공고가 직접 작성 필터에 섞임 | 운영자가 처음 직접 쓴 공고를 구분하는 저장값과 기존 데이터 호환성을 확인한다. | `AuditionPostCreation.ADMIN_WRITE`와 `created_via` 백필을 확인했다. `YESULIN` 출처는 `PRODUCER_WRITE`와 공유한다. | 예 | PASS |
| E04 | 최신 OTR 공고가 오래된 직접 작성 공고를 검색 범위에서 밀어냄 | 조회 제한을 적용하기 전 작성 경로를 걸러낼 수 있는지 확인한다. | `AuditionPostService.findAllForAdmin()`이 최신 200건을 먼저 읽고, `AdminAuditionPosts`가 상태·분류·검색어를 적용한다. 서버에서 작성 경로와 기존 회원 조건을 함께 적용하는 방식으로 조회 범위를 좁힐 수 있다. 경로별 200건을 넘어서 탐색하려면 서버 페이지 조회가 필요하다. | 예 | PASS |
| E05 | 운영의 특정 공고가 누락됐거나 회원 연결 상태가 다름 | 발행·소유 상태와 실제 화면의 숫자를 운영에서 확인한다. | 운영 공고 데이터와 관리자 화면은 조회하지 않았다. | 예 | UNVERIFIED |

독립 평가 1회. 작성·집계·권한·검색 경로와 작성 경로 백필을 별도 평가자가 확인했다. 조사 범위에서 추가된 코드, 설정, 의존성은 없으며 이 기록 외 변경은 없다. 제품 변경과 수정 후 검증은 조사 범위에 포함되지 않는다.

| 문제 ID | 경로 · 유입 · 유형 · 심각도 | 근거와 후속 검증 | 상태 · 최초 PR |
| --- | --- | --- | --- |
| 2026-12-16-auditionpost-admin-direct-registration-F01 | PRECHECK · EXISTING · FLOW · P2 | 기획사·제작사 목록은 현재 공고 데이터를 세지 않는다. 집계 대상 변경 시 `ownerId`가 연결된 공고와 미연결 공고를 각각 검증한다. | OPEN · PENDING |

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| F01-E01 | 2026-12-16-auditionpost-admin-direct-registration-F01 | CONFIRMED | 2026-12-16T17:25:52+09:00 | `AdminDashboardRepository.auditionCountOf()`의 집계 테이블과 `AuditionPost`의 저장 테이블 불일치 · PENDING |

필수 PASS 4 / FAIL 0 / UNVERIFIED 1 / N/A 0. 발견 1 / 해결 0 / 미해결 1 / P0 0 / P1 0 / P2 1 / P3 0. PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0. 오탐 0.

## 관리자 화면 수정 평가표 v2

검색 대상은 공연사 계정에서 직접 게시한 공고(`PRODUCER_WRITE`)다. 가입 회원 목록의 공고 열은 현재 연결된 공고 수를 표시한다.

| ID | 흐름·실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| E06 | OTR 수집이 최근 200건을 채워 오래된 공연사 공고 누락 | 작성 경로와 선택한 회원을 먼저 거른 최신 200건을 공개 상태와 관계없이 반환한다. | 서버 조회 통합 테스트 | 예 |
| E07 | 작성 경로 전환, 검색, 빈 목록, 늦은 응답 | 다른 등록 경로 공고가 섞이지 않고 제목·분류·상태를 함께 검색한다. 조건을 바꾸면 첫 페이지를 표시하며 빈 목록에서 해제할 수 있다. | 관리자 목록 테스트 | 예 |
| E08 | 기획사·제작사 목록 집계가 예전 공고만 셈 | 현재 공고의 `ownerId`로 집계하며 다른 회원 및 미연결 공고는 해당 회원 수에 포함하지 않는다. | 관리자 대시보드 조회 테스트 | 예 |
| E09 | 권한·기존 조회·분석 회귀 | 기존 관리자 권한을 사용하고 필터 미지정 목록과 공개 공고 분석 이벤트를 유지한다. | 호출 경로·분석 코드 검토 및 기존 테스트 | 예 |

| ID | 판정 | 확인 근거 |
| --- | --- | --- |
| E06 | PASS | `AuditionPostOwnerWriteTest`에서 더 최신인 운영자 공고 200건을 채운 뒤 오래된 공연사 공고를 최신순으로 조회했다. 숨김 공고 포함과 회원 조건 결합도 확인했다. |
| E07 | PASS | 관리자 목록 테스트에서 등록 경로·검색어·상태 조합, 빈 결과 후 전체 전환, 조건 변경에 앞서 시작한 요청, 가져오기와 조회의 경합을 검증했다. 분류와 페이지 초기화는 같은 목록 계산 경로를 확인했다. 로컬 테스트 데이터로 1200px와 390px 브라우저에서 필터 전환과 가로 넘침 여부를 확인했다. |
| E08 | PASS | `AdminDashboardControllerTest`에서 공연사 직접 등록 1건과 운영자가 같은 회원에게 연결한 1건을 합쳐 2건으로 집계했다. 미연결 공고와 다른 회원은 포함하지 않았다. |
| E09 | PASS | 기존 관리자 역할 검사와 미지정 쿼리 경로를 확인했다. MSW는 조회 조건을 서버로 그대로 전달한다. 공개 상세 이벤트 설명과 PostHog 집계 식을 점검했다. |

수정에 대한 독립 평가 1회. 작성 경로, 회원 범위, 상태·검색 조합, 권한, API 계약과 비동기 갱신을 리뷰했다. 변경에서 미사용 코드·파일·설정·의존성·문서를 발견하지 않았다.

| 문제 ID | 경로 · 유입 · 유형 · 심각도 | 조치와 검증 | 상태 · 최초 PR |
| --- | --- | --- | --- |
| 2026-12-16-auditionpost-admin-direct-registration-F01 | PRECHECK · EXISTING · FLOW · P2 | 현재 공고의 회원 소유자로 집계하고 실제 관리자 조회 응답을 검증했다. | FIXED · PENDING |
| 2026-12-16-auditionpost-admin-direct-registration-F02 | INDEPENDENT_REVIEW · EXISTING · FLOW · P2 | 필터를 전환하는 동안 늦게 도착한 조회가 성공한 가져오기를 덮을 수 있었다. 가져오기 성공으로 앞서 시작한 조회를 무효화하고 지연 응답 테스트로 재검증했다. | FIXED · PENDING |
| 2026-12-16-auditionpost-admin-direct-registration-F03 | POST_FIX_CHECK · INTRODUCED · CODE · P3 | Java 줄 길이와 변수 선언 위치를 조정하고 Checkstyle을 다시 실행했다. | FIXED · PENDING |

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| F01-E02 | 2026-12-16-auditionpost-admin-direct-registration-F01 | FIXED | 2026-12-16T17:35:35+09:00 | 관리자 목록에서 테스트 회원의 연결 공고 2건을 반환 · PENDING |
| F02-E01 | 2026-12-16-auditionpost-admin-direct-registration-F02 | CONFIRMED | 2026-12-16T17:33+09:00 | 이전 조회 응답이 가져온 공고를 덮는 경로 확인 · PENDING |
| F02-E02 | 2026-12-16-auditionpost-admin-direct-registration-F02 | FIXED | 2026-12-16T17:34:05+09:00 | 가져오기와 등록 경로 전환이 겹칠 때의 지연 응답 테스트 통과 · PENDING |
| F03-E01 | 2026-12-16-auditionpost-admin-direct-registration-F03 | CONFIRMED | 2026-12-16T17:32:51+09:00 | Gradle Checkstyle의 줄 길이 및 변수 선언 위치 진단 · PENDING |
| F03-E02 | 2026-12-16-auditionpost-admin-direct-registration-F03 | FIXED | 2026-12-16T17:35:36+09:00 | Checkstyle 본문·테스트 검사 통과 · PENDING |

수정 평가표 필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0. 작업 누적 발견 3 / 해결 3 / 미해결 0 / P0 0 / P1 0 / P2 2 / P3 1. PRECHECK 1 / INDEPENDENT_REVIEW 1 / POST_FIX_CHECK 1 / EXTERNAL 0. 오탐 0.

프런트 표적 테스트 24건과 ESLint, `npm run build -- --webpack`이 통과했다. 백엔드 표적 테스트 25건, Checkstyle과 `bootJar`가 통과했다. 브라우저에는 테스트 공고를 사용했으며 운영의 개별 공고 상태는 미확인이다.

## 최초 기록 PR 연결

[PR #687](https://github.com/woowacourse-teams/2026-yesulin/pull/687)에 이 작업의 F01·F02·F03을 처음 기록했다. 위 사건 이력의 최초 PR `PENDING`은 모두 #687에 연결한다. 조사 v1과 수정 v2를 합쳐 필수 PASS 8 / FAIL 0 / UNVERIFIED 1 / N/A 0이다. 조사 E05는 운영 데이터 확인이 필요한 항목으로 남는다.
