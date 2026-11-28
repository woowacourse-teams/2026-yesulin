# PDF 업로드·추출

1. 소비 기능이 소유권과 목적을 확인하고 PdfExtractionJob을 만든다. Audit 업로드는 AuditApplicant도 같은 트랜잭션에서 만든다.
2. 파일별 presigned PUT을 발급한다. 브라우저가 S3에 직접 올린다. PDF 원본은 inputs/, 이미지·캐시는 results/에 저장한다. 공연사 심사의 비PDF 원본은 originals/에 보존한다.
3. 서버가 원본을 확인하면 같은 트랜잭션에서 비PDF 심사 지원서 한 건당 변환 요청 하나를 저장한다. 기본 설정에서는 S3 생성 이벤트가 변환기를 직접 호출한다. 큐 전환 뒤에는 서버가 요청을 SQS로 보내고 Lambda가 소비한다. 메시지에는 `jobId`와 `operation=CONVERT`만 담는다.
   큐 소비자는 작업 ID로 원본 메타데이터를 조회한다. 활성 작업의 원본을 검증한 다음 파일별 5분 전송 주소를 받는다. PDF 미리보기를 조건부 저장하고 서버가 SHA를 확정하면 같은 바이트를 `inputs/`에 게시한다. 완료 응답이 유실돼도 재시도는 이미 저장된 미리보기를 재사용하며 입력 게시까지 확인한다.
   기존 S3 직접 호출과 브라우저 업로드 확인의 선후 관계는 고정하지 않는다. PDF 원본은 변환 큐 없이 `inputs/`에 올라간다.
4. Lambda의 PDFium이 텍스트·이미지를 추출하고 이미지/result.json을 S3에 저장한다. 모델을 호출하지 않는다.
5. 인증된 완료 API로 작업 ID·문자·이미지 키를 직접 POST한다. Spring은 payload를 저장하고 목적별 후처리와 AI 작업을 연결한다.
6. 일반 조회는 DB payload와 AI 결과를 조립한다. Spring이 S3 result.json을 다시 읽지 않는다.

PDF_REVIEW는 심사 규칙 반영과 AI enqueue, ACTOR_PROFILE은 심사 없이 공용 AI를 enqueue한다.
새 배우 작업은 AI 대기 동안 QUEUED이며 AI 종료 시 결과·완료 시각·일일 집계를 확정한다.
파일별 오류와 콜백 최종 유실은 구분한다. 무한 재시도·최종 유실 자동 복구를 보장하지 않는다.
정책: [저장·멱등](../policies/pdf-processing.md).

심사 원본을 S3에 올렸지만 브라우저 완료 요청과 Lambda 통보가 모두 빠지면, 서버가 DB에 예약한 시각에 원본을 검증한 뒤 기존 심사 항목의 접수를 확정한다. [원본 접수 복구 정책](../policies/pdf-processing.md#심사-원본-접수-복구)을 따른다.
