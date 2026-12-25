# 이벤트 도메인 문서

현재 동작은 코드와 테스트를 우선한다. 공통 규칙 다음에 [도메인 규칙](AGENTS.md)을 읽는다.

- HTTP 계약·참가 신청·사진 확정: [백엔드 API](../../../../../../../docs/api.md)의 이벤트 참가 신청 절
- 작업 평가 기준: [공통 평가 규칙](../../../../../../../../docs/agent-review.md)
- 모바일 명함 사진 조사: [2026-10-30 평가 기록](reviews/2026-10-30-event-photo-upload-investigation.md)
- 명함 사진 복구·진단 변경: [평가 기록](reviews/2026-10-30-event-photo-upload-recovery.md)
- [프로필 점검 동의와 보관 기간](reviews/2026-12-25-event-review-consent.md)
- [프로필 점검 동의 변경·철회와 만료 후 처리 검토](reviews/2026-12-25-event-consent-pr700.md)
- [개선용 PDF 동의 확인과 철회 경로](reviews/2026-12-25-event-improvement-consent.md)
- [만료된 업로드를 대체한 뒤 도착한 결과와 하루 제한](reviews/2026-12-25-event-import-merge-review.md)
- [참가 신청 재전송·사진 처리 통합 검증](reviews/2026-12-22-event-registration-integration.md)
- [점검 PDF 사본 정리와 만료된 업로드 처리](reviews/2026-12-25-event-copy-cleanup.md)
- [점검 PDF 가져오기와 배우 프로필 계정 전환 검증](reviews/2026-12-24-event-import-review.md)
- [점검 신청 PDF로 배우 프로필 채우기](reviews/2026-12-24-event-profile-import.md)
- [점검 행사 롤백과 회원별 임시 PDF 발급 한도](reviews/2026-12-24-event-upload-limit.md)
- [모집 변경 경합과 신청 브라우저 호환성](reviews/2026-12-24-event-publishing-review.md)
- [프로필 점검 이벤트 공개와 회원 모집](reviews/2026-12-24-event-profile-review-publishing.md)
- [관리자 프로필 점검 신청자 조회와 PDF 다운로드](reviews/2026-12-24-event-profile-review-admin.md)
- [관리자 명단의 브라우저 호환성과 ZIP 중단 처리 검증](reviews/2026-12-24-event-admin-download-review.md)
- [점검 자료 다운로드 분리와 동의 상세·오류 진단 검증](reviews/2026-12-24-event-review-export.md)
- [회원 프로필 점검 신청 화면과 인증 복귀](reviews/2026-12-23-event-profile-review-application.md)
- [점검 신청의 계정 전환·로그인 재시도·PDF 읽기 지연 검증](reviews/2026-12-23-event-profile-application-pr695-review.md)
- [점검 신청 연락처 자동 입력의 회원 일치 검증](reviews/2026-12-24-event-profile-review-contact.md)
- [회원 전용 점검 신청·PDF 검증](reviews/2026-12-23-profile-review-registration.md)
- [점검 신청의 파일 검증·정원·추적 정보 보완](reviews/2026-12-23-profile-review-registration-pr694-review.md)
- [점검 초안 보호와 서버 버전 전환 검증](reviews/2026-12-23-event-registration-type-pr693.md)
- [행사 신청이 공고 조회에 미치는 영향과 동시 진입 제한 검증](../../../../../../../../design/event-registration-read-contention.md)

이 문서는 기존 API 계약을 연결하는 입구다. 조사에서 제시한 원인 후보는 구현된 정책이나 확정 장애 원인으로 취급하지 않는다.
