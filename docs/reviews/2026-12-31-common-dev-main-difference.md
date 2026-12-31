# 12월 31일 dev와 main 차이 확인

작업 ID `2026-12-31-common-dev-main-difference` · 2026-12-31 KST · 공통 배포 비교 평가표 v1 · PR 없음

비교 기준은 `origin/main` b5d87316, `origin/dev` 260db98d이며 공통 조상은 5ca9d7ff다. [Git 흐름](../git-workflow.md), [평가 절차](../agent-review.md), [프론트 운영 배포](../../frontend/docs/deployment.md)를 따른다.

| ID | 오인 가능성 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| C1 | 양 끝의 파일 차이를 새 릴리즈 범위로 오인 | 공통 조상 이후 dev에만 있는 변경을 PR 단위로 확인 | 두 점·세 점 diff, merge-base, PR 원문 | 예 | PASS |
| C2 | main 전용 운영 조치를 놓침 | 홈 300초 캐시, 프록시 주소 이동, 공고 사전 조회 제한, 운영 기록 식별 | main 쪽 세 점 diff와 #701 평가 기록 | 예 | PASS |
| C3 | 병합 가능 여부를 커밋 수로 추정 | 기준 커밋의 자동 병합 결과와 충돌 파일 확인 | 임시 Git 객체 디렉터리에서 merge-tree | 예 | PASS |
| C4 | 저장소 비교로 배포 결과를 단정 | 실제 배포와 런타임 검증은 이번 요청 밖 | 브랜치 비교만 수행 | 아니요 | N/A |

## 확인 근거

- dev 한정 변경 3건은 [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)의 기획사·제작사 서비스와 공통 푸터, 지원서 보호, 정책 안내 변경, [#704](https://github.com/woowacourse-teams/2026-yesulin/pull/704)의 추출 Lambda Pillow 12.3.0 → 13.0.0, [#705](https://github.com/woowacourse-teams/2026-yesulin/pull/705)의 홈 UNSEEN 배너다. 양 끝의 파일을 비교하면 104개, 공통 조상 이후 dev 쪽 파일만 비교하면 66개다. Java 실행 코드·Flyway·config 고정값 차이는 없다.
- main 쪽에는 동적 홈 대신 300초 재검증, 공고 날짜·공연 목록에 사용하는 렌더 시각 전달, 예전 홈 공고 목록 주소를 프록시에서 이동, 공고 카드 자동 프리페치 해제와 이전 릴리즈 및 부하 테스트 기록이 있다. [12월 25일 릴리즈](https://github.com/woowacourse-teams/2026-yesulin/pull/701) 평가에 운영 차이 보존이 기록돼 있다.
- 실제 브랜치와 인덱스에 손대지 않고 `git merge-tree --write-tree --name-only origin/main origin/dev`를 별도 객체 디렉터리에서 실행했다. 홈 배너 마감 테스트 `frontend/src/components/audition-posts/audition-post-home.test.tsx` 한 곳에서 main의 `renderedAt` 인수와 dev의 날짜 변경이 충돌했다.

## 독립 평가와 집계

상대 CLI 부재로 동종 에이전트가 1회 검토했다. C1~C3 통과, C4 해당 없음이다. 별도 임시 객체 저장소에서 동일한 충돌을 재현했다. 비교 문서의 연결과 미사용 자료를 확인했으며 추가 문제는 없었다.

- 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 · N/A 1 · 검증률 3/3
- 발견 1 / 해결 0 / 미해결 1 / P0 0 / P1 0 / P2 1 / P3 0
- PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 · 오탐 0 · 미확인 0

| 사건 ID | 문제 ID | 종류 | 시각 | 근거 및 상태 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| E01 | 2026-12-31-common-dev-main-difference-F01 | CONFIRMED | 2026-12-31T08:57:50+09:00 | P2 TEST EXISTING OPEN. 가상 병합 기준으로 배너 마감 테스트의 한 파일이 충돌한다. 릴리즈 할 때 main의 렌더 시각 인수와 dev의 날짜·공고를 함께 유지해야 한다. 이 작업에서는 병합하지 않았다. | PENDING |

운영 홈의 300초 재검증을 유지하면 마감 정각 전에 생성된 초기 HTML에 배너가 잠시 남을 수 있다. 브라우저가 활성화된 뒤에는 기기 시각으로 종료 여부를 다시 판단한다. 배포 후 마감 경계의 초기 HTML과 브라우저 표시는 별도 검증 범위다.

## 릴리스 통합 후속 기록

| 사건 ID | 문제 ID | 종류 | 시각 | 근거 및 상태 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| E02 | 2026-12-31-common-dev-main-difference-F01 | FIXED | 2026-12-31T09:04:35+09:00 | main의 renderedAt과 dev의 551 링크 및 종료일을 보존했다. 관련 25건과 전체 1,728건, 브라우저 정각 검증 통과. | PENDING |

[릴리스 검증](2026-12-31-common-dev-main-release.md) 기준 누적 발견 1 / 해결 1 / 미해결 0. 최초 기록 PR은 이 파일을 처음 포함한 릴리스 PR이며 E01은 당시의 상태로 보존한다.

최초 기록 PR 연결 · 2026-12-31-common-dev-main-difference-F01의 E01·E02에 기재한 PENDING은 [#706](https://github.com/woowacourse-teams/2026-yesulin/pull/706)으로 확정했다.
