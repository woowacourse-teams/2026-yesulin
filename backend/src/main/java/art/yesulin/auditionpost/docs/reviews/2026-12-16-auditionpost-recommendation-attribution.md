# 추천 클릭과 공고 도착의 연결 기한

작업 ID `2026-12-16-auditionpost-recommendation-attribution` · 공고 v5 · 2026-12-16 · [PR #684](https://github.com/woowacourse-teams/2026-yesulin/pull/684)

| ID | 흐름과 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| R01 | 도착 매칭 기한을 자동 삭제 시각으로 설명 | 같은 탭에서 대상·영역이 일치하고 클릭 후 2분이 지나기 전 도착한 경우만 연결 | 구현 대조와 경계값 검사 | 예 | PASS |
| R02 | 도착 뒤 양식 클릭에도 2분을 적용 | 해당 상세에서 도착 후 늦게 누른 지원 양식도 동일 클릭에 연결 | 첨부 이벤트 및 대시보드 쿼리 대조 | 예 | PASS |
| R03 | 문서 불일치 및 미사용 변경 | 실행 코드와 집계 기준 유지, 불필요한 변경 없음 | 독립 평가와 변경 목록 확인 | 예 | PASS |

## 확인 결과

- `takeRecommendationArrival`은 클릭 후 120,000ms가 되면 도착을 연결하지 않는다. `useRecommendationArrival`과 `trackAttachment`는 이미 확인한 도착을 같은 상세의 지원 양식 클릭에 사용한다. 대시보드는 선택 기간의 두 이벤트를 클릭 ID로 묶는다.
- 관련 분석 테스트 44건과 임시 경계값 검사 3건을 통과했다. 119,999ms에 도착한 뒤 10분 후 양식을 두 번 눌러도 한 번만 연결했고 120,000ms와 120,001ms에 도착하면 연결하지 않았다. 실행 코드·쿼리 변경은 없다.
- Claude CLI가 없어 별도 Codex 평가자가 1회 검토했다. 변경 범위와 미사용 항목 점검 결과 추가 문제는 없었다. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 검증률 3/3.
- 발견 1 / 해결 1 / 미해결 0 / P0 0 · P1 0 · P2 0 · P3 1. PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 1 / 오탐 0.

| 사건 ID | 문제 ID | 종류 | 시각 | 근거 및 최초 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-16-auditionpost-recommendation-attribution-F01 | CONFIRMED | 2026-12-16T15:21:26+09:00 | P3 · DOC · INTRODUCED · EXTERNAL · [#684 리뷰](https://github.com/woowacourse-teams/2026-yesulin/pull/684#discussion_r4941644460)에서 도착 기한을 메모리 보관 기간으로 설명한 오류 확인 |
| E02 | 2026-12-16-auditionpost-recommendation-attribution-F01 | FIXED | 2026-12-16T16:36:11+09:00 | #684 · 도착 연결 기한과 같은 상세에서의 지원 양식 클릭 조건을 구분하고 경계값 확인 |
