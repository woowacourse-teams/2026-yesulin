# PDF 업로드·추출

1. 소비 기능이 소유권과 목적을 확인하고 PdfExtractionJob을 만든다. Audit 업로드는 AuditApplicant도 같은 트랜잭션에서 만든다.
2. 파일별 presigned PUT을 발급한다. 브라우저가 S3에 직접 올린다. PDF 원본은 inputs/, 이미지·캐시는 results/에 저장한다. 공연사 심사의 비PDF 원본은 originals/에 보존한다.
3. 비PDF 원본의 S3 생성 이벤트가 변환 Lambda를 호출한다. 운영 변환기는 이벤트의 작업 ID·원본 키·ETag를 서버에 제출하여 원본과 파생 파일 각각에 대한 5분 전송 주소를 받는다. 파생 PDF를 previews/에 저장하고 서버에 해시를 확정한 다음 같은 파일을 inputs/에 게시한다. inputs/의 PDF 생성 이벤트가 기존 추출 Lambda를 실행한다. 브라우저 completion은 업로드 확인이며 Lambda를 호출하지 않는다.
   최초 변환은 미리보기 존재 조회 없이 시작한다. 조건부 저장에서 412를 받으면 이미 저장된 미리보기를 읽어 콜백을 보낸다. DB에서 미리보기가 확정된 중복 이벤트는 바로 그 PDF를 읽는다.
   두 신호의 순서는 고정하지 않는다. completion 전 결과 도착도 수신한다.
4. Lambda의 PDFium이 텍스트·이미지를 추출하고 이미지/result.json을 S3에 저장한다. 모델을 호출하지 않는다.
5. 인증된 완료 API로 작업 ID·문자·이미지 키를 직접 POST한다. Spring은 payload를 저장하고 목적별 후처리와 AI 작업을 연결한다.
6. 일반 조회는 DB payload와 AI 결과를 조립한다. Spring이 S3 result.json을 다시 읽지 않는다.

PDF_REVIEW는 심사 규칙 반영과 AI enqueue, ACTOR_PROFILE은 심사 없이 공용 AI를 enqueue한다.
새 배우 작업은 AI 대기 동안 QUEUED이며 AI 종료 시 결과·완료 시각·일일 집계를 확정한다.
파일별 오류와 콜백 최종 유실은 구분한다. 무한 재시도·최종 유실 자동 복구를 보장하지 않는다.
정책: [저장·멱등](../policies/pdf-processing.md).

심사 원본을 S3에 올렸지만 브라우저 완료 요청과 Lambda 통보가 모두 빠지면, 서버가 DB에 예약한 시각에 원본을 검증한 뒤 기존 심사 항목의 접수를 확정한다. [원본 접수 복구 정책](../policies/pdf-processing.md#심사-원본-접수-복구)을 따른다.
