# 문서 라우터

모든 문서를 미리 읽지 않는다. `README.md`와 작업 영역의 `AGENTS.md`를 확인한 뒤 아래 표에서 필요한 문서만 읽는다.

## 정본

| 작업 | 읽을 문서 |
| --- | --- |
| 작업 평가·문제 건수·PR 기록 | [agent-review.md](./agent-review.md) |
| 공연사 가입·인증·세션 복구 | [인증 문서](../backend/src/main/java/art/yesulin/auth/docs/README.md) |
| 배우 프로필 입력·검증 | [배우 프로필 문서](../backend/src/main/java/art/yesulin/actor/docs/README.md) |
| 이벤트 참가 신청·무료 명함·사진 업로드 | [이벤트 문서](../backend/src/main/java/art/yesulin/event/docs/README.md) |
| 공용 PDF 추출·AI | [PDF 문서](../backend/src/main/java/art/yesulin/pdfextraction/docs/README.md) |
| PDF 심사 흐름·정책·평가 | [Audit 문서](../backend/src/main/java/art/yesulin/audit/docs/README.md) |
| 공개 공고 상세·원문 보기 | [공고 문서](../backend/src/main/java/art/yesulin/auditionpost/docs/README.md) |
| 화면 의견 보내기 | [의견 보내기 문서](../backend/src/main/java/art/yesulin/feedback/docs/README.md) |
| 공연사 일정 명단 | [일정표 문서](../backend/src/main/java/art/yesulin/timetable/docs/README.md) |
| 익명 커뮤니티·좋아요·신고 | [커뮤니티 문서](../backend/src/main/java/art/yesulin/community/docs/README.md) |
| 공연·회차·무료 예매 | [공연과 예매 문서](../backend/src/main/java/art/yesulin/show/docs/README.md) |
| 공통 도메인·상태·권한 | [domain.md](./domain.md) |
| 용어와 ID 의미 | [glossary.md](./glossary.md) |
| HTTP 공통 규칙 | [api-conventions.md](./api-conventions.md) |
| 실제 백엔드 API | [backend/docs/api.md](../backend/docs/api.md) |
| 프론트 구조 | [frontend/docs/architecture.md](../frontend/docs/architecture.md) |
| 프론트 API·MSW | [frontend/docs/api-integration.md](../frontend/docs/api-integration.md) |
| UI·접근성 | [frontend/docs/design-system.md](../frontend/docs/design-system.md) |
| MSW 시나리오 | [frontend/docs/msw-scenarios.md](../frontend/docs/msw-scenarios.md) |
| 백엔드 구조·코드 규칙 | [backend/docs/architecture.md](../backend/docs/architecture.md) |
| 파일 저장 | [backend/docs/storage.md](../backend/docs/storage.md) |
| 미사용 파일 관리자 조회·삭제 체크리스트 | [file-lifecycle-requirements.md](./file-lifecycle-requirements.md) |
| WebKit 업로드 신뢰성·진단 | [upload-reliability.md](./upload-reliability.md) |
| Git·PR | [git-workflow.md](./git-workflow.md) |
| 테스트 기준·수준·의존 처리 | [test-criteria.md](./test-criteria.md) |

## 기본 읽기에서 제외

- [미구현](./implementation-gaps.md): 구현 범위를 계획하거나 완료 여부를 바꿀 때만 읽는다.
- [미결정](./pending-decisions.md): 사용자의 정책 결정이 필요한 작업에서만 읽는다.
- [공연사 UI/UX 개선 체크리스트](./producer-ui-ux-improvement-checklist.md): 공연사 피드백 후속 UI/UX 작업을 직접 다룰 때만 읽는다.
- [출시 전 공개 정책](./policies/public/README.md): 개인정보·약관·정식 출시 준비 작업에서만 읽는다.
- `docs/policies/internal/`: Git에서 제외된 내부 출시 준비 자료다. 일반 개발 작업에서는 읽지 않는다.
- 과거 결정 기록은 현재 정본이 아니다. 현재 규칙은 위 정본과 코드를 따른다.

## 문서 원칙

1. 현재 동작은 코드와 테스트를 우선해 확인한다.
2. 공통 규칙은 `docs/`, 도메인 세부 흐름·정책은 각 도메인 루트의 `docs/`가 책임진다.
   프론트 공통 구현은 `frontend/docs/`, 백엔드 공통 구현·HTTP 계약은 `backend/docs/`에 둔다.
   도메인의 `docs/README.md` → `docs/AGENTS.md` → 해당 기능의 flows/policies 순서로 필요한 문서만 읽는다.
   도메인 AGENTS가 docs에 있어 코드에 자동 적용되지 않더라도 최상위 규칙에 따라 명시적으로 읽는다.
3. 미구현·미결정·출시 전 개인정보 정책을 현재 정본에 섞지 않는다.
4. 같은 사실은 한 문서에서만 설명하고 다른 문서는 링크한다.
5. 구현이나 계약이 바뀌면 해당 영역 정본을 같은 작업에서 갱신한다.
