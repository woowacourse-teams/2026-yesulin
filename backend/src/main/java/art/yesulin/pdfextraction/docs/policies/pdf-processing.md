# 원본 저장·콜백·진행률 정책

## 저장 경계와 메타데이터

- 원본은 S3, 원본/심사 소유권과 상태는 DB다. 실제 PDF는 signed GET URL로 뷰어에 전달한다.
- 심사용 PDF 추출 입력: `inputs/{reviewId}/{jobId}/source.pdf`, 추출 캐시·이미지: `results/{reviewId}/{jobId}/pdfium-v1/`.
- 배우 프로필과 독립 추출은 PDF만 허용한다. 공연사 심사함은 [서버에 활성화된 지원 형식](../../../../../../../../docs/pdf-reviews.md)을 더 허용한다.
  원본 이름은 255자 이하이고 제어 문자는 허용하지 않는다. 공연사 심사함 원본은 1B~25MiB이며 확장자별 MIME·원본 SHA·크기를 서명한다.
  PDF와 비PDF 접수 원본은 다른 키에 둔다. 변환 미리보기는 원본 키·해시와 S3에 저장된 파생 PDF 체크섬을 확인한 후 제공한다.
  추출은 PDF에 대한 기존 입력 경로·파이프라인을 쓴다.
- 요청의 `originalFilename`은 공백과 유니코드 표현을 유지한 채 추출 작업과 심사 항목에 저장한다.
  같은 SHA의 심사 원본을 재등록하면 최초 저장한 파일명을 유지한다.
- 소유권과 타입 검증을 우회하는 임의 fileKey 등록은 허용하지 않는다. PUT은 조건부 서명으로 원본을 덮어쓰지 않는다.

## 멱등과 실패

- 추출 payload는 `pdf_extraction_payloads`에 JSON·SHA-256으로 한 번 저장한다.
  같은 jobId·같은 payload의 재전송은 새 이벤트 없이 성공하고 다른 payload는 409다.
- 이 SHA는 **콜백 동일성**이며 원본 바이트 SHA와 다르다. 심사 접수는 브라우저 원본 SHA로 같은 심사 안의 기존
  작업을 재사용한다. 소유 심사 잠금과 DB 유일 인덱스로 동시 접수도 보호한다. 배우/독립 진단은 이 중복 정책의 대상이 아니다.
- 추출기는 PDF의 SHA를 계산한다. 변환 파일은 원본과 변환 PDF의 SHA를 따로 관리한다. 이미지/result.json은 재시도에 재사용하지만 모델 결과는 새로 만들지 않는다.
- 레거시 결과의 캐시 applicantInfo는 fingerprint가 맞을 때만 그대로 전달해 예전 digest를 보존한다.
  AI 실행 없이 과거 캐시만 호환한다. Spring은 AI 결과를 별도 `pdf_ai_jobs`에 저장한다.
- 콜백 저장·규칙 반영·AI 작업 생성은 한 트랜잭션이다. 리스너 실패도 롤백하여 재전송 가능하다.
- Lambda 이벤트는 중복될 수 있다. 콜백과 모델 호출 각각의 정확히 한 번 실행/과금은 보장하지 않는다.
- PDF 실패, AI 실패, 서버 반영 실패는 구분한다. S3 이벤트 재시도·함수 실패 목적지/알림의 실제 설정은 운영 확인 대상이다.
  callback 최종 유실 복구·담당자 재처리 API는 미완료이며 무한 복구를 주장하지 않는다.
- ACTOR_PROFILE은 목적별 소유권과 하루 제한을 적용하며 AI 종료 뒤 완료 시각을 확정한다. 닫기·24시간 정리 시 S3 객체·payload·AI 결과를 지운다.

## 심사 원본 접수 복구

- 심사 항목은 업로드 URL을 만들 때 저장한다. 업로드 완료 통보가 사라지면 다음 검사 시각이 된 미접수 심사 작업을 인덱스 순서대로 32개까지 읽는다. 전용 스레드가 배치 종료 15초 뒤 다음 배치를 실행한다. 2분이 지나면 새 파일 검사를 시작하지 않는다. 배우 가져오기·독립 추출은 대상에서 제외한다.
- 새 접수는 예약 30초 뒤부터 확인한다. 기존 버전이 만든 미확인 행도 마이그레이션 시점부터 검사한다. 실제 파일은 크기·형식·파일 헤더와 예약된 SHA-256으로 확인한다. SHA를 저장하지 않았던 과거 접수는 당시 계약인 작업별 저장 경로·크기·형식·헤더로 확인한다.
- S3 조회 중 DB 행을 잠그지 않는다. 확인 후 같은 소유 작업의 행을 잠그고 삭제·원본 신원을 다시 검사한다. 브라우저와 복구 작업은 최초 접수만 같은 트랜잭션에서 심사 상태에 반영한다. PDF는 즉시 원본으로 열리고 다른 형식은 원본 다운로드부터 가능하다.
- 원본 경로·형식·크기·체크섬이 예약과 다르면 접수를 보류하고 작업 ID로 경고를 남긴 뒤 해당 예약의 자동 점검을 멈춘다. 원본이 없거나 S3가 일시 실패한 행은 URL 유효 기간에는 1분, 만료 후 1시간 동안은 5분, 만료 후 하루 동안은 1시간, 이후에는 하루 간격으로 확인한다. 만료 직전에 시작돼 나중에 끝난 PUT도 복구할 수 있다. 원본 재등록은 같은 작업의 확인 일정을 다시 앞당긴다.
- 인스턴스 재시작 후에도 DB에 저장한 다음 검사 시각부터 재개한다. 스케줄러가 겹치면 행 잠금과 조건부 재예약이 중복 반영을 막는다. 정상 업로드는 완료 요청의 응답을 즉시 받는다.

## 진행률과 표시

- PDF: UPLOADING → QUEUED → COMPLETED/PARTIAL/FAILED. URL 만료 60초 뒤 미확인은 UPLOAD_EXPIRED,
  확인 후 10분을 넘겨 결과가 없으면 DELAYED다. DELAYED는 실패 확정이 아니다.
- `AuditProgress`는 DB만 집계한다. total = uploading + waiting + completed + partial + failed.
  waiting은 추출 대기와 AI PENDING/RUNNING을 포함한다. complete는 uploading=0, waiting=0이다.
  실패가 있어도 종료되면 true이며 담당자의 합불 완료와 무관하다.
- 심사 UI는 폴링한다. 별도 `/dev/pdf-extractions` 진단 화면은 기존 SSE 소비자라 알림 코드를 유지한다.
- 처리 토스트는 진행 중에는 닫히지 않고, 모든 업로드/추출/AI가 종료된 뒤 닫을 수 있다.
- `needsOcr`는 텍스트 부족 표시다. OCR을 수행하지 않는다. 이미지 후보는 휴리스틱이라 로고가 포함될 수 있다.

## 후속 과제

배포 전 SHA 없는 미완료 원본의 중복 전환 경계, callback 최종 유실 복구, 영구 실패 수동 재처리,
25MiB 이상 PDF의 대체 처리, 300건 처리량·자원 측정은 별도로 결정·구현한다. 파일을 받는 상한과 모든 PDF를
성공적으로 해석할 수 있다는 약속을 혼동하지 않는다.

## 비PDF 변환 요청 전달

- 심사 원본 확인과 `document_conversion_outbox` 행의 삽입은 같은 트랜잭션이다. 전용 테이블의 기본키는 작업 ID다. 삭제된 작업과 일반 PDF, 배우 프로필에는 행을 만들지 않는다. 변환용 전송 토큰·접근 주소·지원자 정보는 메시지에 넣지 않는다.
- 비PDF 요청이 커밋되면 서버가 릴레이를 즉시 깨워 SQS에 발행한다. 동시에 들어온 신호는 묶고, 서버가 멈추거나 발행에 실패하면 기존 주기 릴레이가 미발행 행을 다시 가져간다. 원본 PDF는 변환 요청이나 신호를 생성하지 않는다.
- 기록은 항상 켜져 있다. 전달하려면 서버 속성 `yesulin.pdf-extraction.conversion-relay-enabled=true`와 해당 환경의 `conversion-queue-url`을 지정한다. 소비자·권한을 먼저 준비하고, 기존 S3 원본 이벤트는 큐에서 처리된 시험 업로드를 확인한 뒤 해제한다. 자세한 인프라 순서는 [변환기 운영 문서](../../../../../../../../../ops/document-preview-lambda/README.md)를 따른다.
- 전용 스레드는 1초 간격으로 발행 기한이 된 행을 최대 32건 조회한다. 한 행을 30초 동안 선점한 뒤 DB 트랜잭션 밖에서 전송한다. SQS 성공 응답을 받은 소유자만 `sent_at`을 기록한다. 전송 오류·응답 유실·프로세스 종료 시 선점 기한이 지나면 다시 발행한다. 큐가 이미 수신했다면 동일한 작업 ID가 두 번 올 수 있다.
- 전환 이전 원본을 복구하기 위해 30초마다 형식별로 아직 추출 완료 전인 작업을 ID순으로 32건씩 살핀다. 이미 접수됐지만 변환이 대기 중이거나 미리보기만 확정된 비PDF 작업에 누락된 아웃박스 행을 채운다. 마지막 ID를 넘으면 재순회하므로 이전 버전 서버가 늦게 확정한 행도 대상이다.
- dev CloudWatch 로그 그룹 `/yesulin/dev/backend`에서 `PDF_FLOW`와 `jobId`로 심사 지원서 한 건을 추적한다. 최초 접수 커밋은 `REVIEW_UPLOAD_COMMITTED`, 스케줄러가 접수 상태를 확인하면 `UPLOAD_RECOVERY_CONFIRMED`다. 브라우저가 동시에 먼저 접수를 확정해도 스케줄러는 확인에 성공할 수 있다. 다음 점검 예약은 `UPLOAD_RECOVERY_DEFERRED`의 UTC 시각, 원본 불일치로 자동 점검을 중단한 건은 `UPLOAD_RECOVERY_STOPPED`로 확인한다.
- `CONVERSION_QUEUE_ACCEPTED`는 서버가 SQS의 전송 성공 응답을 받은 단계이고, `CONVERSION_JOB_LOOKUP`은 변환기가 서버에 해당 작업을 조회한 시점이다. 같은 작업 ID가 여러 번 찍힐 수 있다.
- 서버 발행 장애는 SQS의 가장 오래된 메시지 지표에 잡히지 않는다. 서버 로그의 `CONVERSION_SEND_UNCONFIRMED`와 아래의 가장 오래된 미발행 시각을 함께 확인한다. 인덱스 `idx_document_conversion_unsent`로 첫 행만 읽는다. 릴레이가 꺼진 전환 준비 기간에는 미발행 행이 쌓일 수 있다.

```sql
SELECT job_id, created_at, next_attempt_at
FROM document_conversion_outbox
WHERE sent_at IS NULL
ORDER BY created_at
LIMIT 1;
```

표준 큐의 보관 기간은 4일, DLQ의 보관 기간은 14일이다. `sent_at`은 SQS 수락 시각이다. 장기 대기 시 해당 작업 ID의 로그·실행과 큐의 적체·처리 중 메시지·DLQ를 확인한다. DLQ에 남아 있으면 원인을 해결한 뒤 redrive한다. 큐 집계만으로 특정 메시지의 유실을 단정할 수 없다.

보관 기한이 지나 재전달할 메시지가 없고 S3 원본이 보존된 경우, 담당자가 [한 건 재발행 SQL](../../../../../../../../scripts/rearm_document_conversion.sql)을 실행할 수 있다. `QUEUED` 상태에서 미리보기가 대기 중이면 원본 식별값을 확인한다. 이미 미리보기가 준비됐다면 S3의 미리보기 SHA-256이 DB와 일치하고 해당 환경의 실제 키 접두사 아래 `private/pdf-extractions/inputs/{reviewId}/{jobId}/source.pdf`가 **없는 것**까지 확인한다. 접근 거부·타임아웃은 존재 여부 미확인이다. 입력이 있으면 기존 추출 처리 기록을 확인한다.

저장소 루트에서 시작한 MySQL 세션에서 다음 변수를 **매번 모두** 지정하고 실행한다. 시각은 같은 DB 세션에서 읽은 마이크로초까지, 미리보기 해시는 조회한 값 그대로 지정한다. SQL은 시각·해시·상태를 다시 비교한다. 0행이면 상태를 다시 조회하고 1행이면 릴레이의 재발행을 확인한다.

```sql
SET @verified_job_id = '<확인한 작업 UUID>';
SELECT o.sent_at, j.review_id, j.file_key, j.status, j.preview_sha256
FROM document_conversion_outbox o JOIN pdf_extraction_jobs j ON j.id = o.job_id
WHERE o.job_id = @verified_job_id;

SET @observed_sent_at = '<조회한 sent_at>',
    @observed_preview_sha256 = NULL,
    @verified_input_missing = 0;
-- READY이면 위의 마지막 두 값을 조회한 64자리 SHA-256과 입력 부재 확인값 1로 지정한다.
SOURCE backend/scripts/rearm_document_conversion.sql
```
