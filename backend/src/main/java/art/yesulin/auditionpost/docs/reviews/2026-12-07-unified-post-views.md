# 공개 공고 조회와 카카오 유입 집계 (v1)

작업 ID 2026-12-07-unified-post-views. [집계 기준](../../../../../../../../../docs/domain.md) 및 [API](../../../../../../../../docs/api.md).

| ID | 단계와 위험 | 기대 결과 | 검증 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| V1 | 첫 상세 진입 시 POST 중복 | 일반은 조회만, 첫 알림은 두 숫자를 한 요청으로 집계 | 프론트 테스트와 HTTP | 예 | PASS |
| V2 | 같은 탭·새 탭·OTR 재방문 | 탭별 조회와 브라우저별 유입을 독립적으로 제한 | 프론트 테스트 | 예 | PASS |
| V3 | 분석 거부·저장 실패·관리자 | 조회 유지, 유입 제외 | 프론트 테스트와 서버 확인 | 예 | PASS |
| V4 | 전송 실패·재진입 | 실패한 표시만 해제, 중복 호출 방지 | 프론트 테스트 | 예 | PASS |
| V5 | 동시 기록·DB 오류·공개 종료 | 증가분 복구, 숨김 조건별 반영, 공개 공고당 UPDATE 한 번 | 서비스·SQL 테스트 | 예 | PASS |
| V6 | 숨김·OTR 경유·분석 분모 | 원문 이동·관리자 통계·캠페인 의미 유지 | 흐름 검토 및 회귀 테스트 | 예 | PASS |
| V7 | 정리 | 미사용 참조, 문서와 진입 경로 점검 | 검색 및 독립 평가 | 예 | PASS |
| V8 | 실제 모바일에서 카카오 링크 열기 | 출처 정리와 열람 확인 | 실기기 | 예 | UNVERIFIED |

수동 편집은 누적 카운터에 해당하지 않는다.

백엔드 전체 빌드에서 1,631개 테스트가 통과했다. 최종 코드에서는 로컬 HTTP로 새 응답 헤더, 일반·카카오·관리자 집계, 숨김, CSRF를 검증했다.
Node 24에서 프론트 테스트 1,329개 및 lint와 production build가 통과했다. SQL 수는 Hibernate StatementInspector로 확인했다.
미사용 참조와 문서 링크를 확인했다. 유입 전용 HTTP 계약은 이전 프론트·원문 경유·같은 탭에서 본 공고의 첫 유입에 사용한다.
실제 배포 조합 및 카카오톡 모바일 실행과 새 코드의 부하 실험은 수행하지 않았다.
독립 평가 1회에서 F02와 F03을 확인했다. 두 건의 수정 여부와 미사용 참조를 재확인했다. 최초 기록은 [PR #669](https://github.com/woowacourse-teams/2026-yesulin/pull/669)다.

## 상태 이력

| 사건 | 문제 | 상태 | 시각 (KST) | 근거 |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-07-unified-post-views-F01 | CONFIRMED | 00:03 | 읽기 전용 MSW 배열 대입에서 TypeScript 오류 (PRECHECK, P3 CODE INTRODUCED) |
| E02 | 2026-12-07-unified-post-views-F01 | FIXED | 00:05 | 배열 타입 수정 후 production build 성공 |
| E03 | 2026-12-07-unified-post-views-F02 | CONFIRMED | 00:06:39 | 구버전 서버가 카카오 쿼리를 무시해 유입 누락 (INDEPENDENT_REVIEW, P2 FLOW INTRODUCED) |
| E04 | 2026-12-07-unified-post-views-F03 | CONFIRMED | 00:06:39 | PostHog 차트 설명에 새 링크 표시 누락 (INDEPENDENT_REVIEW, P3 DOC INTRODUCED) |
| E05 | 2026-12-07-unified-post-views-F02 | FIXED | 15:38 | 응답 헤더와 미지원 서버의 유입 전용 POST를 추가. 로컬 HTTP와 프론트 테스트 성공 |
| E06 | 2026-12-07-unified-post-views-F03 | FIXED | 15:38 | PostHog 차트 설명을 새 링크 표시와 일치시킴 |
