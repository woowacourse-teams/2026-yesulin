# 공연사 소개 페이지와 푸터

작업 ID `2026-12-27-frontend-producer-landing-refresh` · 2026-12-27 KST · 프론트 v1 · 최초 PR [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)

## 평가표

| ID | 단계와 실패 조건 | 기대 결과 | 검증 방법 | 필수 | 판정 |
| --- | --- | --- | --- | --- | --- |
| L01 | 기획사 진입, 로그인 및 CTA 경로 변경 | /producer-service와 기존 로그인·가입·문의, 계정 분기 및 로그인 분석 유지 | 렌더·내비게이션 테스트와 링크 점검 | 예 | PASS |
| L02 | 예시 판정 중복·상태 유실·외부 저장 | 세 명의 판정과 되돌리기, 합계, 초기화, 예시 상태 공유와 실제 심사 분리 | 컴포넌트 및 브라우저 조작 | 예 | PASS |
| L03 | 잘못된 지표·기간, 반복 재생·중단 오류 | 숫자 네 개와 기준일, 노출 이후 롤링과 재생, 동작 줄이기 및 정적 값 | 스크롤·키보드·모션과 SSR 검사 | 예 | PASS |
| L04 | 단계·기능 소개에서 스크롤 가로채기, 키보드 접근 실패 | 위아래 스크롤·클릭·탭·모바일·기능 전환과 새 제목 | 실제 렌더와 테스트 | 예 | PASS |
| L05 | 포스터 조작·전환·복귀 실패 | 일시 정지, 이동, 확대, 공고 연결과 포커스 복원 | 브라우저 및 테스트 | 예 | PASS |
| L06 | 베타·FAQ·무대·푸터 링크 유실 | 직접 업로드와 직접 안내 구분, 정책·문의·피드백·앵커, 타 페이지 유지 | 화면과 링크 검증 | 예 | PASS |
| L07 | 화면 넘침·모션 과다·키보드 접근 누락 | 데스크톱·모바일 폭, 동작 줄이기 및 포커스 | 브라우저 크기별 검사 | 예 | PASS |
| L08 | 미사용 코드·자산·의존성·설정·옛 문서 잔존 및 빌드 실패 | 변경 범위 제한과 회귀 방지 | 참조·lint·테스트·빌드·독립 평가 | 예 | PASS |
| L09 | 계정 생성, 실제 심사·저장 실패/재시도와 권한 및 입력 보존 | 실제 서비스와 별도인 메모리 체험, 인증 계약 유지 | 새 입력·서버 처리 없음 | 아니오 | N/A |
| L10 | 실기기에서의 터치 동작 | 별도 모바일 기기 | 브라우저 에뮬레이션 | 아니오 | UNVERIFIED |

## 근거와 검증 환경

2026-12-27 KST. macOS, Node 24.16.0, Next.js 16.2.12. origin/dev 5ca9d7ff 기준 별도 작업 트리에서 검증했다. 기획사·제작사 로그인으로 이어지는 `/producer-service`에 한정했다. 로컬 백엔드 없이 세션 확인이 404를 반환해 브라우저 통합 검증에서는 저장소의 MSW 개발 모드를 사용했다. 실제 계정이나 문의 전송, 원격 배포는 수행하지 않았다.

- L01 공개 헤더 세션 분기, 로그인 유입 속성, CTA 경로 검사. 모바일 메뉴 열기와 Esc, 첫 화면 로그인에서 `/producer-service/login`의 이메일·비밀번호 폼 확인. 가입 및 카카오톡은 목적지까지만 확인했다.
- L02 `producer-flow-tabs.test.tsx`에서 중복 입력·조합·복구를 검증했다. 브라우저에서 첫 화면 보류 후 다음 지원자가 심사하기에 표시됐다. 합격·불합격 후 결과 1명씩 집계, 다시 체험하기 버튼으로 포커스 이동 및 초기화 확인. React 컴포넌트 메모리만 사용하며 실제 심사·분석 API를 호출하지 않는다.
- L03 2026-11-27~12-26 KST의 기존 검증 자료를 사용했다. GA4 전체 사이트 활성 사용자 3,085명, PostHog 운영 내부·테스트 제외 `audition_post_viewed` 13,583회와 `openchat_landed` 고유 사용자 1,039명. 공개 공고 332건은 12월 27일 마감 포함 별도 집계다. 사용자와 조회 횟수를 합산하지 않았다. 정적 HTML에 최종값 3,000+·13,000+·1,000+·330+와 기간을 확인했다. 58% 노출, 150ms 시차와 재생 시 동작 줄이기 전환 후 애니메이션 0개, 제목 포커스를 검사했다.
- L04 1440×900에서 스크롤 1→2→3→2→1→3 전환, 헤더 아래 89px 고정과 역방향 복귀 확인. 작은 화면과 동작 줄이기는 고정 해제. 키보드 순환·Home/End 처리와 기능별 설명 전환, 새 제목을 렌더 및 테스트로 확인했다.
- L05 포스터 테스트 6개에서 드래그·제어와 이미지 대체를 포함해 확인했다. 브라우저에서 자동 재생 정지, 첫 작품 확대, 다음 작품 공고 `/posts/123` 이동 링크, Escape 복귀 및 원래 버튼 포커스를 확인했다.
- L06 베타와 직접 업로드·일정 안내, 푸터의 페이지 내 FAQ 이동·펼침, 정책·분석·이메일·의견 보내기, 무대 등장과 CTA를 확인했다. 일반 공개 페이지의 공통 푸터와 기획사 예외를 각각 테스트했다.
- L07 너비 320·390·600·601·768·980·981·1024·1090·1091·1220·1280·1440px에서 브라우저 문서 가로 넘침 0, 헤드라인 2줄. 모바일 실기기와 실제 외부 전송은 확인 범위에서 제외했다.
- L08 Claude CLI가 없어 별도 Codex 에이전트가 구현 후 독립 평가 1회 수행. 기존 랜딩 표시용 샘플과 사용처를 대조했다. 김하린의 추가 사진 자산은 프로필 가져오기 목에서 사용한다. 미사용 코드·자산·설정·의존성 및 불필요한 문서 변경 없음. 운영 API·계측·패키지 변경 없음.
- 프론트 `npm run lint`, 최종 변경 경로 ESLint, `npm test -- src/components/landing src/components/auth/producer-entry.test.tsx` 8개 파일 50개 통과. 샌드박스에서 정지한 테스트와 빌드는 로컬 권한으로 다시 실행했다. `npm test -- --maxWorkers=4 --reporter=default` 241개 파일 1,705개 통과. `npm run build` 성공. Next.js는 루트와 frontend의 잠금 파일을 감지하고 저장소 루트를 선택했다.

## 문제 목록

| 문제 ID | 심각도 | 유형 | 유입 | 발견 경로 | 증상 | 조치와 표적 검증 | 상태 | 최초 PR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-27-frontend-producer-landing-refresh-F01 | P3 | TEST | INTRODUCED | PRECHECK | 숫자 애니메이션 테스트의 부분 객체 타입 단언에서 TS2352 발생 | IntersectionObserverEntry의 크기·시간 필드 추가 후 타입 검사 및 지표 테스트 5개 통과 | FIXED | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F02 | P2 | FLOW | INTRODUCED | PRECHECK | 320px에서 스크롤 위치에 따라 고정 의견 보내기가 합격 버튼 일부를 가림 | 기획사 푸터의 문의 영역으로 배치. 320px에서 position static, 대화상자 열기·닫기와 푸터 표시 확인 | FIXED | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F03 | P3 | DOC | INTRODUCED | INDEPENDENT_REVIEW | 의견 보내기 흐름과 컴포넌트 설명이 모든 페이지의 우측 하단 고정 배치를 가정 | 위치 제한을 제거하고 페이지별 위치는 디자인 문서에 명시. 해당 경로 재검토 | FIXED | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F04 | P2 | FLOW | INTRODUCED | INDEPENDENT_REVIEW | 390×610에서 다음 단계를 키보드로 선택하면 포커스가 화면 위 y=-160에 남음 | 고정되지 않은 단계의 직접 선택 시 가장 가까운 위치로 탭을 이동. y=85, 헤더 끝 y=73, End 키와 회귀 테스트 통과 | FIXED | #702 |

## 상태 사건

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거 | 최초 PR |
| --- | --- | --- | --- | --- | --- |
| 2026-12-27-frontend-producer-landing-refresh-F01-E01 | 2026-12-27-frontend-producer-landing-refresh-F01 | CONFIRMED | 2026-12-27T22:12:40+09:00 | 숫자 애니메이션 테스트의 부분 객체 타입 단언에서 TS2352 발생 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F01-E02 | 2026-12-27-frontend-producer-landing-refresh-F01 | FIXED | 2026-12-27T22:13:02+09:00 | IntersectionObserverEntry의 크기·시간 필드 추가 후 타입 검사 및 지표 테스트 5개 통과 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F02-E01 | 2026-12-27-frontend-producer-landing-refresh-F02 | CONFIRMED | 2026-12-27T22:17:27+09:00 | 320px에서 스크롤 위치에 따라 고정 의견 보내기가 합격 버튼 일부를 가림 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F02-E02 | 2026-12-27-frontend-producer-landing-refresh-F02 | FIXED | 2026-12-27T22:18:01+09:00 | 기획사 푸터의 문의 영역으로 배치. 320px에서 position static, 대화상자 열기·닫기와 푸터 표시 확인 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F03-E01 | 2026-12-27-frontend-producer-landing-refresh-F03 | CONFIRMED | 2026-12-27T22:18:55+09:00 | 의견 보내기 흐름과 컴포넌트 설명이 모든 페이지의 우측 하단 고정 배치를 가정 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F03-E02 | 2026-12-27-frontend-producer-landing-refresh-F03 | FIXED | 2026-12-27T22:20:09+09:00 | 위치 제한을 제거하고 페이지별 위치는 디자인 문서에 명시. 해당 경로 재검토 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F04-E01 | 2026-12-27-frontend-producer-landing-refresh-F04 | CONFIRMED | 2026-12-27T22:19:32+09:00 | 390×610에서 다음 단계를 키보드로 선택하면 포커스가 화면 위 y=-160에 남음 | PENDING |
| 2026-12-27-frontend-producer-landing-refresh-F04-E02 | 2026-12-27-frontend-producer-landing-refresh-F04 | FIXED | 2026-12-27T22:19:44+09:00 | 고정되지 않은 단계의 직접 선택 시 가장 가까운 위치로 탭을 이동. y=85, 헤더 끝 y=73, End 키와 회귀 테스트 통과 | PENDING |

### 최초 PR 정정

2026-12-28T11:02:25+09:00에 아래 사건의 최초 PR만 [#702](https://github.com/woowacourse-teams/2026-yesulin/pull/702)로 확정했다. 기존 상태와 발생 시각은 유지한다.

| 정정 대상 사건 ID | 최초 PR |
| --- | --- |
| 2026-12-27-frontend-producer-landing-refresh-F01-E01, 2026-12-27-frontend-producer-landing-refresh-F01-E02 | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F02-E01, 2026-12-27-frontend-producer-landing-refresh-F02-E02 | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F03-E01, 2026-12-27-frontend-producer-landing-refresh-F03-E02 | #702 |
| 2026-12-27-frontend-producer-landing-refresh-F04-E01, 2026-12-27-frontend-producer-landing-refresh-F04-E02 | #702 |

## 집계

독립 평가 1회. 필수 PASS 8 / FAIL 0 / UNVERIFIED 0 / N/A 0. 필수 검증률 8/8. 선택 N/A 1 / UNVERIFIED 1(모바일 실기기).
발견 4 / 해결 4 / 미해결 0 / P0 0 / P1 0 / P2 2 / P3 2.
PRECHECK 2 / INDEPENDENT_REVIEW 2 / POST_FIX_CHECK 0 / EXTERNAL 0 / 오탐 0. 최초 PR #702.
