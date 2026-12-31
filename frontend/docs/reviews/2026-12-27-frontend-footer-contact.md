# 공개 푸터 링크와 개인정보 보호 담당자 표기

작업 ID `2026-12-27-frontend-footer-contact` · 2026-12-27 KST · 프론트 v1 · 최초 PR [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)

## 평가표

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| L01 | 문의 링크 장식 잔존·링크 손실 | 고객 지원과 협업 문의는 텍스트만 표시, 목적지와 새 창 안내·고정 의견 보내기 유지 | 렌더 테스트와 모바일·PC 확인 | 예 | PASS |
| L02 | 공개 문서 간 담당자 불일치 | 현행 처리방침·약관 및 각 원문에서 강민준으로 통일, 이전 게시본·연락처 유지 | 화면과 원문 대조·diff 확인 | 예 | PASS |
| L03 | 미사용 코드·파일·설정·의존성·옛 문서 잔존 | 불필요한 아이콘·간격·속성 제거 및 회귀 방지 | 참조 검사·독립 평가·lint | 예 | PASS |
| L04 | 외부 사이트·메일 전송, 입력·저장·재시도 | 링크의 표기 변경만 수행 | 외부 전송 제외 | 아니오 | N/A |
| L05 | 모바일 실기기 | 실제 단말 터치 | 브라우저 에뮬레이션과 구분 | 아니오 | UNVERIFIED |

## 근거와 검증 환경

2026-12-27 KST, macOS, 로컬 개발 서버의 MSW 모드, 기준 커밋 38409841.

- L01 `/producer-service`에서 320·390·1440px 브라우저로 확인했다. 도움말·문의 메뉴의 SVG 0개, 링크 다섯 개 높이 44px, 문서 가로 넘침 0, 의견 보내기는 고정 위치다. 카카오톡 두 링크의 새 창 안내와 협업 문의 mailto 주소를 확인했다.
- L02 `/privacy`의 담당자 표와 `/terms`의 제14조가 모두 강민준을 표시한다. 공개 정책 원문 두 곳도 동일하고, 이메일 주소와 과거 버전 파일, 버전 번호·시행일은 유지했다.
- L03 `npm run lint` 및 `npm test -- src/components/landing src/components/feedback src/components/auth/producer-entry.test.tsx` 9개 파일 55개 통과. `git diff --check` 통과. Claude CLI가 없어 별도 에이전트가 정적 독립 평가 1회를 수행했다. 아이콘 import, 선택 속성, 아이콘 간격, SVG 전용 선택자를 제거했다. 미사용 파일·코드·설정·의존성이나 옛 문서 문제는 확인되지 않았다.

## 문제 목록과 집계

문제 및 상태 사건 없음. 독립 평가 1회. 필수 PASS 3 / FAIL 0 / UNVERIFIED 0 / N/A 0. 필수 검증률 3/3. 선택 N/A 1 / UNVERIFIED 1(모바일 실기기).
발견 0 / 해결 0 / 미해결 0 / P0 0 / P1 0 / P2 0 / P3 0.
PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 PR #702.
