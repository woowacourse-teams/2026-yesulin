# 기획사·제작사 소개 문구 강조와 푸터 정리

작업 ID `2026-12-27-frontend-producer-footer` · 2026-12-27 KST · 프론트 v1 · 최초 PR [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)

## 평가표

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| L01 | 피드백 진입점 이동과 중복 | 공통 우측 하단 버튼 하나, 작성 창 열기와 닫기, 키보드 복귀 | 렌더 테스트·브라우저 | 예 | PASS |
| L02 | 문의·서비스 이동 혼동, 다른 페이지의 동작 변경 | 협업 문의 메일, FAQ, 고객 지원, 정책과 분석 설정 및 일반 푸터 유지 | 링크와 렌더 검사 | 예 | PASS |
| L03 | 강조 문구 때문에 제목이 깨지거나 모션 설정 무시 | 원문·가독성 유지, 동작 줄이기 적용 | 화면 크기와 애니메이션 검사 | 예 | PASS |
| L04 | 모바일 조작 가림, 줄 넘침과 키보드 접근 누락 | 심사 체험, 주요 링크와 푸터에 접근 가능 | 모바일·데스크톱 브라우저 조작 | 예 | PASS |
| L05 | 미사용 코드·파일·설정·의존성·옛 문서 잔존 및 회귀 | 범위 제한과 검증 통과 | 독립 평가·참조·테스트·lint·빌드 | 예 | PASS |
| L06 | 실제 피드백·메일 전송 및 실패·재시도, 인증과 저장 | 기존 입력·전송 계약 유지 | 전송을 바꾸지 않는 표시 변경 | 아니오 | N/A |
| L07 | 모바일 실기기에서의 터치 동작 | 실제 단말 검증 | 브라우저 에뮬레이션과 구분 | 아니오 | UNVERIFIED |

## 근거와 검증 환경

2026-12-27 KST, macOS, Next.js 16.2.12. `feat/producer-landing-refresh`의 ec9859b2에서 이어진 작업이다. 개발 서버의 MSW 모드로 `/producer-service`를 확인했다. 로그인, 지표 수집, 정책, 실제 전송 로직과 의존성은 변경하지 않았다.

- L01 공통 `FeedbackLauncher`는 푸터에서 한 번만 렌더링한다. 320px에서 탭으로, 1440px에서 Enter로 창을 열었다. Escape를 누른 뒤 대화상자가 닫히고 트리거가 포커스를 회복했다. 우측 하단 고정과 모바일 아이콘 형태를 확인했다.
- L02 `notebook-site-layout.test.tsx`에서 기본 푸터의 복사용 이메일과 홈 FAQ를 유지하고 기획사 푸터의 제목, 메일, 정책과 피드백 위치를 검사했다. 브라우저에서 협업 문의의 mailto 링크와 지원 링크 두 개, 정책·분석 설정을 대조했다. FAQ 클릭 시 같은 페이지 #faq로 이동했다. PC 푸터 링크와 버튼은 높이 44px 이상이다.
- L03 히어로와 베타 제목의 강조는 별도 문자열 없이 CSS로 그린다. 320~1536px에서 원문, 일반 모션과 동작 줄이기의 animation-name 및 transform 해제를 확인했다. 첫 화면 설명을 두 문장으로 줄였다.
- L04 높이 540px에서 너비 320·360·365·366·375·390·430·490·600·601·680·760·761·768·840·900·980·981·1024·1090·1091·1140·1210·1221·1280·1366·1440·1441·1536px를 확인했다. 가로 넘침 0, 첫 화면 제목과 설명 각 두 줄이다. 동작 줄이기에서 심사하기 탭을 열고 높이 610px의 19개 폭에서 두 번째 심사 카드의 합격 버튼과 고정 버튼의 가로 분리를 확인했다.
- L05 Claude CLI가 없어 별도 에이전트가 정적 독립 평가 1회를 수행했다. 피드백 이동 후 미사용 선택자를 제거했다. 사용처, 이전 설명, 자산, 파일, 설정과 의존성을 재확인했다. 구형 푸터의 링크·문의와 공통 버튼 동작은 유지한다. 변경한 흐름의 문서는 design-system.md에 맞췄다.
- `npm test -- src/components/landing src/components/auth/producer-entry.test.tsx src/components/feedback` 9개 파일 55개 통과. 최종 `npm run lint`, `npm test -- --maxWorkers=4 --reporter=default` 241개 파일 1,705개 통과, `npm run build` 성공. 별도 작업 트리의 루트와 frontend 잠금 파일을 감지해 Next.js가 루트를 선택했다.

## 문제 목록

| 문제 ID | 심각도 | 유형 | 유입 | 발견 경로 | 증상 | 조치와 표적 검증 | 상태 | 최초 PR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-27-frontend-producer-footer-F01 | P2 | FLOW | INTRODUCED | INDEPENDENT_REVIEW | 공통 고정 버튼 복원 후 1024×540에서 합격 버튼 중앙을 가리고 좁은 화면에서 되돌리기 일부와 겹침 | 화면 폭과 높이에 맞춰 카드와 조작 영역을 조절. 1024×540에서 중앙 클릭으로 다음 지원자 표시, 320×610에서 되돌리기 오른쪽 끝까지 클릭 가능, 이전 판정 복구 확인. 이전 작업의 F02와 관련 | FIXED | #702 |
| 2026-12-27-frontend-producer-footer-F02 | P3 | UNUSED | INTRODUCED | INDEPENDENT_REVIEW | 고정 버튼 복원 후 기존 링크 묶음의 버튼 선택자가 불필요하고 작은 화면에서 정책 nav 간격이 무효 | 미사용 분기와 display:contents 제거. 작은 폭에서도 정책 영역이 한 줄 44px이며 nav 자체 간격을 사용 | FIXED | #702 |

## 상태 사건

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-27-frontend-producer-footer-F01-E01 | 2026-12-27-frontend-producer-footer-F01 | CONFIRMED | 2026-12-27T22:27:58+09:00 | 합격 버튼 중앙의 elementFromPoint가 피드백 아이콘 경로를 반환 | PENDING |
| 2026-12-27-frontend-producer-footer-F02-E01 | 2026-12-27-frontend-producer-footer-F02 | CONFIRMED | 2026-12-27T22:28:02+09:00 | 기존 항목 이동으로 notebook-footer-links 내부 버튼과 모바일 nav 간격 적용 대상이 사라짐 | PENDING |
| 2026-12-27-frontend-producer-footer-F02-E02 | 2026-12-27-frontend-producer-footer-F02 | FIXED | 2026-12-27T22:29:30+09:00 | 사용하지 않는 분기와 display:contents 제거 후 29개 너비의 정책 링크 배치 확인 | PENDING |
| 2026-12-27-frontend-producer-footer-F01-E02 | 2026-12-27-frontend-producer-footer-F01 | FIXED | 2026-12-27T22:30:33+09:00 | 합격·되돌리기 모두 의도한 버튼에 클릭 전달 확인 | PENDING |

### 최초 PR 정정

2026-12-28T11:02:25+09:00에 아래 사건의 최초 PR만 [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)로 확정했다. 기존 상태와 발생 시각은 유지한다.

| 정정 대상 사건 ID | 최초 PR |
| --- | --- |
| 2026-12-27-frontend-producer-footer-F01-E01, 2026-12-27-frontend-producer-footer-F01-E02 | #702 |
| 2026-12-27-frontend-producer-footer-F02-E01, 2026-12-27-frontend-producer-footer-F02-E02 | #702 |

## 집계

독립 평가 1회. 필수 PASS 5 / FAIL 0 / UNVERIFIED 0 / N/A 0. 필수 검증률 5/5. 선택 N/A 1 / UNVERIFIED 1(모바일 실기기).
발견 2 / 해결 2 / 미해결 0 / P0 0 / P1 0 / P2 1 / P3 1.
PRECHECK 0 / INDEPENDENT_REVIEW 2 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 PR #702.
