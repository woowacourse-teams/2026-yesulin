# 공통 푸터 정책 링크 스타일 통일

작업 ID `2026-12-27-frontend-footer-link-weight` · 2026-12-27 KST · 프론트 v1 · 최초 PR [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)

| ID | 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| L01 | 개인정보 처리방침만 다른 글자 굵기·색·크기 | 정책 링크 모두 동일한 스타일, 기존 이동 경로 유지 | 데스크톱·모바일 계산 스타일과 링크 검사 | 예 | PASS |
| L02 | 미사용 선택자·코드·파일·설정·의존성·옛 문서 잔존 | 한 가지 공통 규칙 유지 | 참조 검사·독립 평가·lint·렌더 테스트 | 예 | PASS |
| L03 | 모바일 실기기 터치 | 별도 단말 | 브라우저 에뮬레이션과 구분 | 아니오 | UNVERIFIED |

## 근거와 집계

- L01 2026-12-27 KST 로컬 개발 서버의 1440px 기획사 소개와 390px 홈에서 정책 링크 네 개 모두 Wanted Sans Variable, 400, #596879였으며 크기는 각각 14px와 13px였다. 개인정보 처리방침의 /privacy 경로는 그대로다.
- L02 별도 에이전트의 독립 정적 평가 1회. 전용 선택자를 제거하고 디자인 규칙을 맞췄다. 미사용 코드·파일·설정·의존성·옛 문서 문제 없음. `npm run lint`, `npm test -- src/components/landing/notebook-site-layout.test.tsx` 12개 및 `git diff --check` 통과.

필수 PASS 2 / FAIL 0 / UNVERIFIED 0 / N/A 0. 필수 검증률 2/2. 선택 UNVERIFIED 1(모바일 실기기).
발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0. 문제·상태 사건 없음.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 PR #702.
