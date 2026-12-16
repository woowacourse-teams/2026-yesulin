# 공고 인기순의 실제 조회수 적용과 재검토

작업 ID `2026-12-16-auditionpost-popular-views` · 공고 v3 · 2026-12-16 · [PR #684](https://github.com/woowacourse-teams/2026-yesulin/pull/684)

이 기록의 최초 게시 PR은 #684다. 이력의 `PENDING`은 PR 생성 전 당시의 값으로 보존한다.

| ID | 흐름 및 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| R01 | 홈 인기 줄에서 추정치가 순위를 뒤집음 | 실제 누적 조회순으로 표시하고 카드 숫자도 일치 | 실제와 추정 순서가 다른 입력으로 홈 렌더링 | 예 | PASS |
| R02 | 분야·동점·표시 상한 | 최신 모집 공고 48개에서 선택한 분야를 먼저 걸러 동점은 원래 최신순으로 최대 10개 노출 | 분야 필터와 동점, 빈 결과 및 상한 검사 | 예 | PASS |
| R03 | 인기순 목록 및 상세 추천 | 공개·모집 상태와 현재 공고 제외, 마감 시 동일 분야 우선 및 실제 누적 조회순 적용 | Spring 저장소·서비스와 프론트 테스트 | 예 | PASS |
| R04 | 본문·계측·호환성 | 추천 장애에도 원문을 표시하고 구 API, 노출·클릭·도달과 분석 거부 처리를 보호 | 라우트·상세·분석 회귀 테스트와 검토 | 예 | FAIL |
| R05 | 미사용 변경 및 문서 불일치 | 변경 파일·설정·호출·정본 점검 | 독립 평가 | 예 | FAIL |
| R06 | 운영 이벤트와 조회 비용 | 배포 후 실제 조회와 추천 전환 수신 및 DB 응답 시간 확인 | 운영 배포 후 관찰 | 예 | UNVERIFIED |

## 검증 내역

- 2026-12-16 기능 브랜치와 소스를 대조한 임시 사본에서 검증했다. 독립 평가 1회는 Claude CLI가 없어 별도 Codex 평가자가 ECC Java·TypeScript·React 기준으로 진행했다. 기준점은 `origin/dev`이며 추적 전 파일도 포함했다.
- R01·R02. `audition-post-home.test.tsx`에서 알림방 1,000명·조회 0회가 알림방 0명·조회 29회보다 앞서는 현상을 재현했다. `rankByViews`와 인기 카드의 표시 값을 수정한 뒤 29회, 0회 순서와 분야·동점·빈 목록·10건 상한을 확인했다.
- R03. Java 25, H2 MySQL 모드에서 `./gradlew test --tests 'art.yesulin.auditionpost.*' checkstyleMain checkstyleTest` 성공. 187건 통과. 저장소 정렬·공개 조건·중복 제외와 서비스의 `listsByRecordedViewsAndExcludesTheOpenSourceFromBothRecommendationLists`, `closedSourcePrioritizesItsCategoryThenFillsByRecordedViews`를 실행했다. Spring HTTP 매핑은 코드로 검토했다. 서비스 테스트 2건을 보강하기 전 전체 `./gradlew check`는 1,641건 중 1,637건 통과, 2건 건너뜀, 2건 실패. Docker 환경 부재로 `ReviewUploadRecoveryContainerTest`와 `DocumentConversionOutboxContainerTest`의 컨테이너 초기화가 실패했다.
- R04. 프론트 `npm test` 232개 파일 1,373건, 타입 검사, lint, Next.js 빌드 통과. 이전 API 폴백, 본문 우선 렌더링, 이벤트와 동의 테스트를 확인했다. 별도 임시 재현에서 응답 일부 누락과 모바일 마감 안내 중복을 확인했다. 임시 재현 파일은 브랜치에 포함하지 않았다.
- R05. 배포 스위치·목·집계 스크립트·문서·컴포넌트 사용처를 점검했다. 목록이 카드 컴포넌트를 직접 호출하면서 남은 분기는 F03에 기록했다. R06은 배포 전으로 미확인이다.
- 표시 정책 주의점. 인기 영역에만 실제 조회수를 적용했다. 동일한 합성 데이터(공고 ID 1, 조회 29회, 알림방 1,000명, 게시 시각 미상)를 렌더링하면 최신·마감 임박은 216회, 많이 본 공고는 29회로 나온다. 기존 일반 카드·상세의 추정치 정책은 이번 변경 대상에서 제외했다. 예시 숫자는 운영 측정값이 아니다.

## 후속 수정 결과

[공고 v4 수정 검증](./2026-12-16-auditionpost-recommendation-fixes.md)에서 R04·R05를 재검증했다. 현재 필수 PASS 5 / FAIL 0 / UNVERIFIED 1 / N/A 0. 발견 4 / 해결 4 / 미해결 0. 현재 상태는 아래 E06~E08을 포함한 사건 이력을 기준으로 한다. 운영 관찰 R06은 배포 후 확인한다.

## 최초 평가와 문제 이력

- 필수 PASS 3 / FAIL 2 / UNVERIFIED 1 / N/A 0. 검증률 3/6. 인기순 요구는 확인했고 추천 기능 전체 평가는 조건부다.
- 발견 4 / 해결 1 / 미해결 3 / P0 0 · P1 0 · P2 3 · P3 1. PRECHECK 1 / INDEPENDENT_REVIEW 3 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 기록 PR은 모두 PENDING.
- 인기순 실제 조회수 변경과 별도로 재검토한 기존 추천 변경분의 F02~F04는 리뷰 결과만 전달하는 범위로 유지했다.

| 문제 ID | 심각도 · 유형 · 유입 · 경로 | 최초 확정 · 해결 | 근거 · 조치 · 상태 |
| --- | --- | --- | --- |
| 2026-12-16-auditionpost-popular-views-F01 | P2 · FLOW · EXISTING · PRECHECK | 2026-12-16T14:40:04+09:00 · 2026-12-16T14:40:42+09:00 | 홈 인기 줄에서 추정치가 정렬과 표시를 바꿨다. 실제 조회수로 통일하고 홈·카드 테스트 10건 통과. FIXED |
| 2026-12-16-auditionpost-popular-views-F02 | P2 · FLOW · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T14:43:04+09:00 · 미해결 | 추천 200 응답이 빈 객체, 마감 임박 배열 누락, 인기 배열에 null 포함인 경우 상세 렌더링이 각각 length 또는 id 접근에서 실패했다. 서버·브라우저가 응답 검증을 공유하고 잘못된 값은 추천 없이 처리하도록 권고. OPEN |
| 2026-12-16-auditionpost-popular-views-F03 | P3 · UNUSED · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T14:43:04+09:00 · 미해결 | `AuditionPostCard` 호출자는 공연사 상세만 남고 notebook 옵션을 넘기지 않는다. 사용하지 않는 분기·옵션·import 제거 권고. OPEN |
| 2026-12-16-auditionpost-popular-views-F04 | P2 · FLOW · INTRODUCED · INDEPENDENT_REVIEW | 2026-12-16T14:43:50+09:00 · 미해결 | 1,000px 이하에서 `notebook.css`의 공통 notice 스타일이 PC 전용 배너 숨김을 덮는다. 모바일 기본 스타일을 jsdom에서 적용하니 두 요소 모두 flex다. 숨김 규칙을 공통 스타일 뒤로 이동하도록 권고. OPEN |

| 사건 ID | 문제 ID | 종류 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-16-auditionpost-popular-views-F01 | CONFIRMED | 2026-12-16T14:40:04+09:00 | 인기 줄에서 실제 0회가 29회보다 앞섬 · PENDING |
| E02 | 2026-12-16-auditionpost-popular-views-F01 | FIXED | 2026-12-16T14:40:42+09:00 | 정렬과 표시가 실제 조회수로 일치 · PENDING |
| E03 | 2026-12-16-auditionpost-popular-views-F02 | CONFIRMED | 2026-12-16T14:43:04+09:00 | 응답 검증 누락과 상세 렌더링 실패 · PENDING |
| E04 | 2026-12-16-auditionpost-popular-views-F03 | CONFIRMED | 2026-12-16T14:43:04+09:00 | notebook 옵션 사용처 없음 · PENDING |
| E05 | 2026-12-16-auditionpost-popular-views-F04 | CONFIRMED | 2026-12-16T14:43:50+09:00 | 모바일에 PC 안내 동시 표시 · PENDING |
| E06 | 2026-12-16-auditionpost-popular-views-F02 | FIXED | 2026-12-16T14:52:45+09:00 | 서버·브라우저 공통 검사와 원문 유지 테스트 통과 · PENDING |
| E07 | 2026-12-16-auditionpost-popular-views-F03 | FIXED | 2026-12-16T14:53:22+09:00 | 사용하지 않는 옵션·분기·import 제거 후 참조 및 타입 검사 통과 · PENDING |
| E08 | 2026-12-16-auditionpost-popular-views-F04 | FIXED | 2026-12-16T14:54:47+09:00 | Chrome 320·390·1000·1001·1440px에서 모집 중과 마감 각 1회 검증, 마감 안내 단일 노출 · PENDING |
