# 심사 지원서 변환 중단 복구 평가

작업 ID `2026-11-29-conversion-recovery`. 평가일 2026-11-29 (Asia/Seoul). Audit 평가표 v1 및 아래 변환 항목 v1을 적용했다.

| ID | 실패 조건과 확인한 결과 | 근거 | 판정 |
| --- | --- | --- | --- |
| C1 | 업로드 대기와 워커 시작 후 중단을 구분하고, 점검 기한이 지난 작업만 읽는다. | MySQL 8.4·LocalStack SQS, 인덱스와 JPQL 조회 | PASS |
| C2 | PDF 저장 후 콜백이 없으면 원본과 PDF 메타데이터를 검증하고 READY를 복구한다. S3 오류 시 보류한다. | DocumentPreviewTransfersTest, DocumentConversionRecoveryTest | PASS |
| C3 | READY 뒤 추출 입력이 이미 있으면 해시를 확인한다. 미확인 시 재발행을 한 번으로 제한한다. | DocumentConversionRecoveryTest, signed_storage 재전달 테스트 | PASS |
| C4 | 공연사 소유권, 원본 재사용, 중복 재요청, 늦은 이전 시도, 세대가 생략된 기존 요청을 검증한다. | DB·SQS 컨테이너, 서버 HTTP·Jackson 테스트, 워커 테스트 | PASS |
| C5 | 목록에서 중단된 지원서를 직접 열어 재요청하고 준비된 지원서를 우선 심사한다. | Next 로컬 페이지와 합성 API의 클릭 검증, 화면·내비게이션 테스트 | PASS |
| C6 | 새 필드와 설정의 소비자, 개발 큐 전환 전 S3 경로, 분석 이벤트 호환, API와 배포 순서를 확인한다. | 독립 평가 1회, 코드·정본 대조 | PASS |
| C7 | 새 ZIP·서버·화면을 함께 배포한 dev에서 실제 Lambda 중단·복구를 재현한다. | PR 게시 시점에는 미배포 | UNVERIFIED |

검토 중 확인한 다섯 문제를 아래에 기록했다. 시각은 KST이며 최초 기록 PR은 게시 후 연결한다. 평가자는 같은 종류의 독립 에이전트를 사용했다. 원본을 새로 올리는 동작과 변환을 다시 요청하는 동작을 분리했고, 준비된 PDF를 보는 동안 추출 입력 복구를 계속할 수 있다.

| 사건 | 문제 ID (접두사 `2026-11-29-conversion-recovery-`) | 상태 | 시각 (+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| E01 | F01 | CONFIRMED | 2026-11-29T13:36+09:00 | PRECHECK, P2/TEST/INTRODUCED. 한 ALTER문에 여러 ADD 절을 넣은 마이그레이션이 H2에서 실패했다. |
| E02 | F02 | CONFIRMED | 2026-11-29T13:37+09:00 | PRECHECK, P1/CODE/INTRODUCED. MySQL 네이티브 조회의 시각과 엔티티 기한 비교에서 장기 대기가 PENDING으로 남았다. |
| E03 | F03 | CONFIRMED | 2026-11-29T13:37+09:00 | INDEPENDENT_REVIEW, P1/FLOW/INTRODUCED. 배포 전에 READY가 됐지만 입력 게시 전에 중단된 기존 문서가 백필에서 빠졌다. |
| E04 | F04 | CONFIRMED | 2026-11-29T13:38+09:00 | INDEPENDENT_REVIEW, P1/CODE/INTRODUCED. Jackson 3에서 시도 번호 생략 시 primitive 생성자가 요청을 거절했다. |
| E05 | F05 | CONFIRMED | 2026-11-29T13:38+09:00 | INDEPENDENT_REVIEW, P2/FLOW/INTRODUCED. 입력 게시 장애가 지속되면 매 5분 새 SQS 메시지를 보낼 수 있었다. |
| E06 | F01 | FIXED | 2026-11-29T13:38+09:00 | 단일 컬럼 ALTER문으로 분리했다. H2와 MySQL 8.4에서 마이그레이션이 통과했다. |
| E07 | F02 | FIXED | 2026-11-29T13:39+09:00 | 다음 점검 시각을 Instant 속성으로 읽는 JPQL 투영으로 바꾸자 Testcontainers에서 DELAYED 전이가 통과했다. |
| E08 | F03 | FIXED | 2026-11-29T13:39+09:00 | 접수된 비PDF의 미완료 추출 전체를 백필한다. READY이면 입력 체크섬을 먼저 확인한다. |
| E09 | F04 | FIXED | 2026-11-29T13:43+09:00 | 세 요청 DTO 모두 생략된 generation을 0으로 처리한다. 실제 전송 보안 체인과 역직렬화 회귀 테스트가 통과했다. |
| E10 | F05 | FIXED | 2026-11-29T13:43+09:00 | 자동 재발행 1회 후 재점검과 경고로 제한했다. 두 번 점검해도 재발행은 한 번임을 검증했다. |

최초 기록 PR은 PENDING. PASS 6 / FAIL 0 / UNVERIFIED 1 / N/A 0. 신규 발견 5 / 해결 5 / 미해결 0. P0 0 / P1 3 / P2 2 / P3 0. PRECHECK 2 / INDEPENDENT_REVIEW 3 / POST_FIX_CHECK 0 / EXTERNAL 0. 오탐 0.

E01–E10의 최초 기록 PR은 [#658](https://github.com/woowacourse-teams/2026-yesulin/pull/658)이다.

## #657 큐 설정 이관

작업 ID `2026-11-29-conversion-queue-fold`. 2026-11-29에 [#657의 최초 평가 기록](2026-11-29-pdf-retry-timing.md)과 큐 설정을 #658에 포함했다. 기존 문제의 최초 기록 PR은 #657이다.

| 통합 평가 v1 | 확인한 결과 |
| --- | --- |
| I1 | 큐 템플릿과 최초 평가 기록을 #657 원본과 바이트 단위로 대조했다. |
| I2 | 기본·prod의 리소스 8개가 기존과 같고, dev에서는 가시성 300초와 최대 수신 3회만 달라진다. 동시성 2와 기존 DLQ 참조를 확인했다. |
| I3 | README에서 수동 큐 적용 절차, #658의 시도 번호와 새 워커 선배포 순서를 함께 확인했다. |
| I4 | 서울 리전 CloudFormation 정적 검사와 변환기 테스트 35개가 통과했다. 독립 검토에서 미사용 파일·설정 및 문서 충돌을 점검했다. |

독립 평가 1회. 필수 PASS 4 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 발견 0 / 해결 0 / 미해결 0. P0–P3와 각 발견 경로, 오탐 모두 0. 신규 상태 사건 0. 검증 범위는 PR 통합이며, 기존 C7의 실제 dev 장애 실험은 별도다.
