# 마감 임박 추천 더보기

작업 ID `2026-12-17-auditionpost-deadline-more` · 2026-12-17 · 공고 v2 · 최초 기록 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688)

| ID | 흐름 및 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| D01 | 마감 후보가 3개 이하인데 더보기 표시 | 현재·인기·미공개·마감·날짜 없는 공고 제외 후 3개 이하면 false | 저장소·서비스 테스트, HTTP 응답 | 예 | PASS |
| D02 | 4개 이상일 때 더보기 누락 또는 네 번째 행 노출 | 3개까지만 반환하고 추가 후보 여부를 제공 | 서비스 테스트와 HTTP 응답 | 예 | PASS |
| D03 | 구버전 응답·오류·빈 결과에서 잘못된 표시 | 이전 서버의 목록을 유지하고 확인된 추가 후보가 있을 때만 표시 | 서버·브라우저 파서, 목, UI 테스트 | 예 | PASS |
| D04 | 잘못된 이동·스크롤·추천 기록 회귀 | PC 더보기에서 마감 임박순 목록으로 이동. 기존 세 행·추적, 모바일 배치 유지 | 브라우저와 관련 테스트, 독립 평가 | 예 | PASS |
| D05 | 쓰기·권한 및 수동 편집 보호 | 공개 읽기 전용 경로이며 기존 저장·권한은 변경하지 않음 | 변경 범위 | 아니요 | N/A |

## 검증 근거

- D01·D02. 마감일이 있는 공개 모집 공고에서 현재 글과 인기 공고를 제외하고 첫 3개를 `Slice`로 조회한다. 전체 개수를 세는 추가 쿼리 없이 다음 후보 여부를 반환한다. `PublicAuditionPostController.findRecommendations`는 서비스 응답을 그대로 전달한다.
- 로컬 프로필의 Spring 서버에 격리한 H2와 합성 공고 10건을 사용했다. 실제 GET `/api/v1/public/audition-posts/{postId}/recommendations`에서 9번은 후보 3건으로 `[8,7,6]`과 false, 10번은 후보 4건으로 `[9,8,7]`과 true를 반환했다. 두 응답은 200이며 현재·인기·마감 임박 사이에 중복이 없었다. 없는 99번은 404였다. 임시 검증 환경에서 메일 상태 점검을 제외하고 스케줄러 잠금 테이블을 준비해 재검증했다.
- D03. `server.test.ts`에서 이전 응답과 문자열 플래그에 더보기가 꺼지고 추천이 유지된다. `audition-post-detail.test.tsx`에서 마감 3행을 유지하며 추가 후보 유무에 따라 링크를 구분한다. MSW는 정렬과 제외가 끝난 뒤 동일한 기준을 적용한다.
- D04. 로컬 예시 `/posts/200`의 1260×788 화면에서 마감 임박 3행과 제목 옆 링크를 확인했다. 추천 영역 표시 높이와 콘텐츠 높이는 모두 572px였다. 더보기 클릭 후 `/auditions?sort=deadline`에서 모집 중 17건, 마감 임박순 선택 상태와 D-11, D-13 순서를 확인했다. 추천 행의 노출·클릭 및 원문·조회·첨부·관리자 미리보기 경로에는 변경이 없다. 새 링크는 특정 공고 추천 클릭으로 집계하지 않는다.
- 백엔드 공고 테스트 192건, checkstyleMain·checkstyleTest·bootJar 통과. 프론트 공고·분석·MSW 테스트 238건, lint·build 및 `git diff --check` 통과. 운영 데이터와 MySQL 배포 검증은 범위에서 제외했다.

## 독립 평가와 문제 이력

Claude CLI를 사용할 수 없어 별도 Codex 평가자가 읽기 전용으로 1회 검토했다. 추가 결함과 미사용 파일·코드·설정·의존성·문서가 없었다.

- 필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 1. 검증률 4/4.
- 발견 1 / 해결 1 / 미해결 0 / P0 0 · P1 0 · P2 0 · P3 1. PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0.
- `2026-12-17-auditionpost-deadline-more-F01` · P3 TEST INTRODUCED PRECHECK FIXED · 최초 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688). 새 테스트에서 마감이 같은 최신 공고를 추가하고도 기존 세 공고 순위가 유지된다고 가정했다. 네 번째 후보의 마감일을 뒤로 정하고 테스트 메서드 이름도 검사 기준에 맞췄다.

| 사건 | 문제 ID | 상태 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-17-auditionpost-deadline-more-F01 | CONFIRMED | 2026-12-17T13:14:17+09:00 | AuditionPostImportServiceTest의 동률 순위 기대값 불일치 확인 · PENDING |
| E02 | 2026-12-17-auditionpost-deadline-more-F01 | FIXED | 2026-12-17T13:15:59+09:00 | signalsMoreOnlyWithFourEligibleDeadlinePosts 및 전체 공고 테스트와 Checkstyle 통과 확인 · PENDING |

## 더보기 세로 정렬

작업 ID `2026-12-17-auditionpost-deadline-align` · 공고 v3 · 2026-12-17 · 최초 기록 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688)

| ID | 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| A01 | 링크와 화살표가 제목보다 위에 보임 | 제목·링크·화살표가 같은 세로 중앙에 정렬 | 브라우저 좌표와 화면 확인 | 예 | PASS |
| A02 | 클릭 영역 축소·첫 행 겹침·노출 조건 변경 | 높이 44px 유지, 별도 스크롤 및 겹침 없음, 기존 조건과 이동 유지 | 브라우저, 공고 상세 테스트, 린트 및 독립 평가 | 예 | PASS |
| A03 | 권한·저장·중복 처리 | 읽기 화면의 CSS 범위로 한정 | 변경 범위 확인 | 아니요 | N/A |

- 1260px 로컬 화면에서 제목·링크 중심은 각각 502.21px, 화살표 중심은 502.21px였다. 44px 클릭 영역과 첫 행은 겹치지 않는다. 사이드바 높이와 콘텐츠 높이 모두 575px이며 3행과 `/auditions?sort=deadline` 경로를 유지했다.
- 마감 임박 영역의 CSS만 조정했다. 공고 상세 테스트 13건, `npm run lint`, `git diff --check` 통과. Claude CLI가 없어 별도 Codex 평가자가 읽기 전용으로 독립 평가 1회 진행했다. 추가 문제나 미사용 항목은 없었다.
- 필수 PASS 2 / FAIL 0 / UNVERIFIED 0 / N/A 1. 발견 1 / 해결 1 / 미해결 0 / P0 0 · P1 0 · P2 0 · P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 1 / 오탐 0.
- `2026-12-17-auditionpost-deadline-align-F01` · P3 CODE INTRODUCED EXTERNAL FIXED · 최초 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688).

| 사건 | 문제 ID | 상태 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-17-auditionpost-deadline-align-F01 | CONFIRMED | 2026-12-17T13:33:47+09:00 | 브라우저 주석 확인, 비대칭 여백으로 더보기와 화살표가 제목보다 3px 높음 · PENDING |
| E02 | 2026-12-17-auditionpost-deadline-align-F01 | FIXED | 2026-12-17T13:34:32+09:00 | 비대칭 여백을 제거하고 같은 행의 세로 중앙 정렬과 클릭 영역 확인 · PENDING |

## 추천 카드 행과 열

작업 ID `2026-12-17-auditionpost-recommendation-grid` · 공고 v4 · 2026-12-17 · 최초 기록 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688)

| ID | 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| G01 | 카드별 제목과 공고 시작선, 아이콘 중심, 행 높이가 서로 다름 | 두 카드가 같은 열과 행 간격을 공유하고 긴 제목은 줄바꿈 | PC 좌표와 화면 | 예 | PASS |
| G02 | 링크 겹침, 가로 넘침, 모바일 노출 회귀 | 더보기 44px, 내부 스크롤 없음, 작은 화면은 기존 인기 공고 유지 | 브라우저·공고 테스트·린트와 독립 평가 | 예 | PASS |
| G03 | 저장·권한·재시도 | 표시 정렬만 변경 | 변경 범위 확인 | 아니요 | N/A |

- G01. 1260px 화면에서 두 카드 아이콘과 순위·마감일의 가로 중심은 951.1px, 제목 시작선은 977.1px로 일치했다. 예시 8건의 높이는 모두 48px다. 긴 제목에는 필요한 줄만큼 높이를 허용한다.
- G02. 320·390·999·1001·1260px에서 가로 넘침이 없었다. PC 더보기의 클릭 높이는 44px였고 사이드바 표시 높이와 콘텐츠 높이가 561px로 같았다. 추천 제목 렌더링과 스타일만 변경했다. 공고·분석 테스트 231건, 린트와 `git diff --check` 통과.
- Claude CLI가 없어 별도 Codex 평가자가 읽기 전용으로 독립 평가 1회 진행했다. 추가 결함 및 미사용 항목은 없었다.
- 필수 PASS 2 / FAIL 0 / UNVERIFIED 0 / N/A 1. 발견 1 / 해결 1 / 미해결 0 / P0 0 · P1 0 · P2 0 · P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 1 / 오탐 0.
- `2026-12-17-auditionpost-recommendation-grid-F01` · P3 CODE INTRODUCED EXTERNAL FIXED · 최초 PR [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688).

| 사건 | 문제 ID | 상태 | 발생 시각 | 근거 · 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-17-auditionpost-recommendation-grid-F01 | CONFIRMED | 2026-12-17T13:41:52+09:00 | 공고명 시작선 17px 차이, 44~53.6px로 다른 행 높이 확인 · PENDING |
| E02 | 2026-12-17-auditionpost-recommendation-grid-F01 | FIXED | 2026-12-17T13:43:56+09:00 | 두 카드에서 열 너비와 최소 행 높이를 공유한 후 화면과 테스트 확인 · PENDING |

이력의 `PENDING`은 게시 전 상태를 보존한 표기이며, 세 문제의 최초 기록 PR은 [#688](https://github.com/woowacourse-teams/2026-yesulin/pull/688)이다.
