# 배우 프로필

[도메인 규칙](AGENTS.md)을 먼저 읽는다.

| 작업 | 기준 |
| --- | --- |
| 프로필 숫자·생년월일 입력 | [입력 정책](policies/profile-input.md) |
| 프로필 작성·사진·페이지 공개 UX | [작성·공개 흐름](flows/profile-setup.md) |
| 배우 페이지 좋아요·응원 글 | [응원 정책](policies/cheer.md) |
| 배우 화면 전체 흐름 | [배우 흐름](../../../../../../../../frontend/docs/user-flows/applicant.mmd) |
| HTTP 계약 | [백엔드 API](../../../../../../../docs/api.md#배우-프로필과-보관함비공개-파일--18개) |

검증 결과와 문제 이력은 `reviews/`에 기록한다.

- 배우 목록 검색 평가: [2026-11-12 목록 검색](reviews/2026-11-12-actor-list-search.md)
- 배우 페이지 좋아요 평가: [2026-11-12 좋아요](reviews/2026-11-12-actor-page-like.md)
- 배우 페이지 응원 글 평가: [2026-11-12 응원 글](reviews/2026-11-12-actor-page-cheer.md)
- 배우 페이지 공개 사진 삭제 복구 평가: [2026-12-15 공개 사본 삭제 예약](reviews/2026-12-15-actor-photo-deletion-recovery.md)
