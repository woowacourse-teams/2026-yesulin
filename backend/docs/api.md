# 백엔드 API

이 문서는 현재 구현된 REST Mapping만 다룬다. 구현되지 않은 목표 경로와 프론트 seed/MSW 경로는
포함하지 않는다. 공통 형식은 [API 공통 규칙](../../docs/api-conventions.md)을 따른다.

## 인증 표기

| 표기 | 실제 조건 |
| --- | --- |
| 공개 | 세션 없이 호출 가능 |
| 세션 | `MemberPrincipal` 세션 필요, 역할 제한 없음 |
| Applicant | `APPLICANT` 세션 |
| Producer | `PRODUCER` 세션, PENDING·ACTIVE 모두 가능 |
| Pending Producer | `PRODUCER + PENDING` 세션 |
| Active Producer | `PRODUCER + ACTIVE` 세션 |
| Admin | `ADMIN` 세션. 가입 경로가 없고 서버 설정으로만 만든 운영자 계정 |

쓰기 요청은 공개 여부와 관계없이 CSRF header가 필요하다. OAuth 시작 `/oauth2/authorization/{provider}`와 callback
`/login/oauth2/code/{provider}`는 Spring Security 경로이며 아래 REST 목록에 포함하지 않는다.

## 오디션 안내 문자

일반 공고 prefix: `/api/v1/audition-roles/{roleId}/screening-rounds/{round}`.
OTR 공고 prefix: `/api/v1/otr-auditions/{auditionId}/roles/{roleOrder}/screening-rounds/1`.
OTR의 auditionId는 OTR 원문 번호가 아닌 내부 공개 UUID이고, roleOrder는 1부터 시작하는 배역 순번이다.
두 경로는 아래의 동일한 suffix·요청·응답 계약을 사용한다.
모두 Active Producer와 해당 공고 소유권을 요구한다. 쓰기는 CSRF가 필요하며, round는 stage ID가 아닌 순번이다.
OTR은 해당 공고·배역의 1차 PASS만 대상으로 하며 targetStageId=null로 별도 일정을 안내한다.
발송 직전에도 같은 출처에서 소유권·합격 여부를 재검증한다. 심사 마감 여부는 발송을 막지 않는다.
발송 내역·상세·재발송·호환용 초안은 공고 종류와 OTR 공고 UUID까지 구분한다.
본인 공고의 발송 내역이 없으면 200과 빈 배열을 반환하며, 없는 공고·다른 소유자·잘못된 배역/차수는
404 SMS_NOT_FOUND다. 미인증 401, 역할/상태 불일치 403은 공통 인증 규칙을 따른다.

| Method | suffix | 요청 / 응답 |
| --- | --- | --- |
| GET | `/sms-settings` | 발송 활성 여부, 발신번호, footer, messageHeader, 다음 전형, 합격자 이름·연락처 |
| GET | `/sms-draft` | `{version, command}`. 없으면 version 0, command null |
| PUT | `/sms-draft` | `{version, command}` → 증가한 version과 저장 내용 |
| POST | `/sms-previews` | command → 개인별 문구·유형·바이트·가격·오류, 경고, total, sender, token, sendable |
| POST | `/sms-batches` | `Idempotency-Key: UUID`, `{command, previewToken}` → 202 batch |
| GET | `/sms-batches` | 해당 배역·차수 최근 100개 `{batch, firstRecipientName, retainedCount, deliveredCount, failedCount, pendingCount, unknownCount, messageType}` |
| GET | `/sms-batches/{batchId}` | `{batch, deliveries}` |
| POST | `/sms-batches/{batchId}/retry-preview` | `{deliveryIds}` → 이전 스냅샷 기준 새 비용 미리보기 |
| POST | `/sms-batches/{batchId}/retries` | `Idempotency-Key`, `{deliveryIds, previewToken}` → 202 새 batch |

command: `{targetStageId, template, recipients: [{submissionId, appointment}]}`.
appointment는 `2026-10-01T14:30`처럼 한국 시간의 날짜·시간이다. 마지막 차수만 targetStageId=null이다.
초안의 미완성 일시는 null로 저장할 수 있지만 발송에서는 거부한다. 대상은 1~500명 이내이며 운영 상한도 적용한다.
template에는 `{오디션일시}`가 필요하며, `{이름}`은 template 또는 messageHeader에 있어야 한다.
서버는 DB의 제작사명·공고명으로 인사와 오디션 대상자 선정 안내인 `messageHeader`를 구성하고,
그 안의 `{이름}`을 수신자 이름으로 치환한다. 기본 template은 `오디션 일시: {오디션일시}`와 선택적 추가 안내사항이다.
header를 앞에, `문의: {공연사 연락처}`인 footer를 끝에 각각 빈 줄로 구분해 추가한다.
`footer`도 이 문의 문구다. 개인별 preview의 body가 저장·발송되는 최종 본문이며, 발송 내역은 당시 본문을 유지한다.
오류는 수신자별 error에 모아 반환한다. 단가 미설정이면 price/total=null, sendable=false다.
금액은 부가세 포함 KRW이며 내부 계산·발송 검증용으로 유지하되 공연사 UI에는 표시하지 않는다.
최종 본문을 EUC-KR로 검증하며 SMS 90 / LMS 2,000바이트 한도를 적용한다.

batch: `id, ownerId, roleId, sourceRound, sourceStageId, targetStageId, idempotencyKey, fingerprint, sender,
createdAt, retryOf, estimatedCost, count, scopeKey`.
scopeKey는 일반 공고 `STANDARD`, OTR `OTR:{공개 공고 UUID}`다. OTR의 roleId는 배역 순번이며
별도 전형 엔티티가 없으므로 sourceStageId도 null이다. 기존 일반 공고 기록은 STANDARD로 유지된다.
delivery: `id, batchId, submissionId, name, phone, appointment, body, type, price, status, providerId, code, updatedAt`.
202는 전달 성공이 아니다. status는 QUEUED / SENDING / ACCEPTED / DELIVERED / FAILED / UNKNOWN이다.
UNKNOWN은 자동 재전송하지 않는다. FAILED 중 code=RETRIED는 후속 시도가 있으므로 다시 재시도할 수 없다.
솔라피 발송 요청의 HTTP 401/403은 인증·접근 거절로 `FAILED`, `SOLAPI_HTTP_401/403`을 저장한다.
설정 확인 후 사용자가 재발송해야 하며 자동 재발송하지 않는다. 타임아웃·불명확한 오류는 UNKNOWN으로 유지한다.
삭제·보관 기간 만료 후에는 배치 집계만 남고 deliveries가 비거나 줄어들 수 있다.
목록의 상태별 인원은 남아 있는 수신자 기록만 집계하며 `count-retainedCount`는 기록 없음으로 표시한다.
`firstRecipientName`은 남아 있는 이름 중 하나이며 `messageType`은 SMS / LMS / SMS/LMS 또는 기록이 없을 때 null이다.
초안 API는 기존 데이터 정리·호환성을 위해 유지하지만 현재 문자 작성 UI에서는 조회·저장하지 않는다.

- `409 SMS_DISABLED`: 비활성 또는 요금·발신번호·상한 미설정. 초안·미리보기는 사용 가능.
- `409 SMS_CONFLICT`: 미리보기 변경, 동일 키의 다른 내용, 초안 버전 충돌.
- `409 SMS_LIMIT_EXCEEDED`: 계정 전체 일일 예약 건수 또는 요청 상한 초과.
- `404 SMS_NOT_FOUND`: 본인 공고/배역/발송 기록이 아니거나 없는 경우.
- `400 INVALID_REQUEST`: 합격자가 아닌 대상, 과거 일시, 잘못된 재전송 대상 등.

## PDF 추출 확인

`YESULIN_PDF_EXTRACTION_ENABLED=true`일 때만 아래 mapping을 등록한다. `/api/v1/**` 요청은 Active Producer를 요구하며,
본인 작업이 아니거나 없는 UUID에는 동일하게 `404 PDF_EXTRACTION_NOT_FOUND`를 반환한다. 쓰기는 CSRF가 필요하다.
이 API는 공연사 심사 작업(`PDF_REVIEW`)만 다룬다. 배우의 PDF로 프로필 채우기 작업은
[별도 API](#pdf로-프로필-채우기배우용--7개)가 다룬다.
전체 응답은 `Cache-Control: no-store`다. 제목·배역 기반 심사 등록과 선택적 AI 정보 정리(v1/v2 프로필)와 `PATCH /api/v1/pdf-reviews/{id}/role-assignments`는
[PDF 심사 API](pdf-reviews.md)를 따른다.
`PATCH /api/v1/pdf-reviews/{reviewId}/entries/{entryId}/title`은 Active Producer가 자기 지원서의 표시 제목만 수정한다. `{title}`과 EntryView 계약은 [PDF 심사 API](pdf-reviews.md)를 따른다.
`PATCH /api/v1/pdf-reviews/{reviewId}/entries/{entryId}/memo`는 메모만 자동 저장하며 현재 판정·제목·배역을 유지한다. `{memo}`(빈 문자열 허용, 필수, 최대500자)와 소유권/오류 계약은 [PDF 심사 API](pdf-reviews.md)를 따른다.
`PATCH /api/v1/pdf-reviews/{reviewId}/entries/{entryId}/decision`은 판정과 되돌리기에 쓰며 `{decision}`만 저장한다. 현재 메모·제목·배역을 유지하며, 두 필드를 함께 수정하는 구버전 경로는 호환용으로 남긴다.
`GET /api/v1/pdf-reviews/{reviewId}/progress`는 본인 심사의 DB 작업 상태만 집계한
`{total,uploading,waiting,completed,partial,failed,complete,pdf,ai,preview}`를 반환한다. PDF·S3·모델은 조회하지 않는다.
`pdf`는 `{uploading,queued,completed,partial,failed}`, `ai`는 `{notQueued,pending,running,completed,failed,skipped}` 건수다.
`complete`는 처리 종료 여부이며 실패가 없다는 뜻은 아니다. 상세 집계 규칙은 같은 PDF 심사 API 문서를 따른다.
심사 생성 요청의 `roles`는 빈 배열도 받는다(최대 50개, 중복 불가, 이름 100자 이하). 빈 배열은 배역 구분이 없는 자유 배역 심사이며,
이때 규칙·AI 모두 일치하는 배역을 찾지 못해 지원서는 `matchStatus=NEEDS_CHECK`, `roleId=null`이 된다.
심사 상세와 항목 변경 응답의 `previewStatus` 및 진행률의 `preview` 집계는 심사용 PDF를 열 수 있는지 나타낸다. [지원서 심사 API](pdf-reviews.md)를 따른다.
지원서 항목의 `processingStatus`(`UPLOADING`,`EXTRACTING`,`ENRICHING`,`READY`,`NEEDS_REVIEW`,`FAILED`)는 파일 처리 단계이며
판정·배역 일치와 독립이다.
AI 보정은 `YESULIN_PDF_AI_ENABLED=true`일 때 Spring의 DB 작업자가 수행하며 OCR은 포함하지 않는다.
모델은 `YESULIN_PDF_AI_MODEL_ID`로 지정한다. 로컬은 Gemini, dev·prod는 Bedrock이며 Bedrock 기본 모델 ID는 Haiku
(`global.anthropic.claude-haiku-5-5`)다. Luna 등 다른 모델은 같은 설정의 모델 ID 교체로 지정하며 코드에 모델별 분기는 없다.
Dev EC2 InvokeModel로 Haiku·Luna 호출 성공을 확인했다. 배포 Spring Converse 경로와 Prod 역할은 미확인이다. Bedrock 실패 시 Gemini로 대체하지 않는다.
상세 응답의 선택적 `applicantInfo` 형식은 유지한다. 기존 Lambda가 보낸 AI 결과도 계속 받아 배포 순서를 보장한다.
Spring AI 결과는 별도 테이블에서 응답에 조립하며 원래 콜백 payload와 멱등 해시는 바꾸지 않는다.
PDF 처리·오류·재시도 경계는 [공용 PDF 흐름](../src/main/java/art/yesulin/pdfextraction/docs/flows/pdf-extraction.md)을 따른다.

| Method | URL | 요청 / 응답 |
| --- | --- | --- |
| POST | `/api/v1/pdf-extractions/uploads` | `{originalFilename,size}` → 201 `{jobId,fileKey,duplicate:false,upload:{url,method,expiresAt,headers}}` |
| POST | `/api/v1/pdf-extractions/{jobId}/completion` | 빈 JSON → 202 job. 원본 크기·형식·파일 시그니처 확인. 이미 확인한 작업은 재사용 |
| GET | `/api/v1/pdf-extractions` | 최근 본인 작업 최대 800개 `{jobs:[job]}`. DB 메타데이터만 반환 |
| GET | `/api/v1/pdf-extractions/{jobId}?includeResult=false` | 기본 응답. 파일별 상태만 반환 |
| POST | `/api/v1/pdf-extractions/{jobId}/conversion-retry` | 활성 공연사 소유 심사 건. `{generation}`을 보내면 202와 현재 `{generation,previewStatus}`를 반환한다. 동일 재요청은 같은 시도를 가리킨다. 시도할 수 없는 상태는 409, 소유권 불일치는 404다. |
| GET | `/api/v1/pdf-extractions/{jobId}?includeDocument=true` | 원본과 미리보기의 임시 URL을 요청. 추출 결과·AI 정보·페이지 이미지를 읽지 않으며 `result`는 null |
| GET | `/api/v1/pdf-extractions/{jobId}?includeResult=true` | 미리보기 PDF·원본 다운로드 임시 URL과 페이지별 텍스트·추출 이미지 URL을 포함한 job. 최종 상태일 때만 DB에 저장된 결과를 읽음 |
| POST | `/internal/v1/pdf-extractions/completions` | Lambda 전용. 아래 "Lambda 결과 전달" 참고. 성공 시 200 `{jobId,status}` |

job은 `jobId,originalFilename,extension,size,createdAt,uploadedAt,status,sourceFileKey,resultFileKey,sourceUrl,originalUrl,previewStatus,conversionGeneration,result`다.
`sourceFileKey`는 업로드된 원본의 물리 키다. `sourceUrl`은 준비된 PDF 미리보기, `originalUrl`은 확인된 원본의 첨부 다운로드 URL이다.
extension은 접수 때 확인한 원본 형식(pdf, docx, pptx, hwp, hwpx)이다. 변환 진행 중이나 실패해도 원본을 받을 수 있다. `previewStatus`는 PENDING/RUNNING/DELAYED/RETRYABLE/READY/FAILED다. DELAYED와 RETRYABLE에서 현재 conversionGeneration으로 재요청할 수 있다.
목록·기본 조회의 `sourceUrl,originalUrl,result`는 null이다. `includeResult=true`이면 `includeDocument` 값에 관계없이 상세 결과를 요청한다. result는 `status,sourceSha256,errorCode,warnings,pages`와
선택적 `applicantInfo`(이전 워커는 생략)이고,
page는 `number,text,needsOcr,images`, image는 `fileKey,url,classification=UNCLASSIFIED`다.
URL은 응답 시 새로 서명하며 DB에는 저장하지 않는다. 원본·이미지는 공개 CDN으로 바꾸지 않는다.
`resultFileKey`는 Lambda 재시도용 `result.json` 위치를 알려 줄 뿐 조회 API는 이 객체를 읽지 않는다. Lambda만 재시도 때 재사용한다.

독립 추출·배우 업로드는 파일당 PDF 25MiB, 파일명 255자 이하를 받는다. 공연사 심사함은 [형식별 업로드 계약](pdf-reviews.md)을 따른다. 서버는 파일명과 크기를 검증하고 확장자 `pdf`와 미디어 타입 `application/pdf`를 고정한다.
새 작업의 `originalFilename`에는 요청으로 받은 이름을 그대로 저장한다. 심사 프론트는 최대 300개를 선택하고 파일별로 URL을 발급해 제한된 수로 PUT한다. 독립 추출 진단 화면의 선택 상한은 별도다.
URL은 파일 한 개의 PUT을 서명하며 파일 여러 개를 한 URL에 넣지 않는다. 크기·Content-Type·`If-None-Match: *`를 서명해
같은 원본 키를 덮어쓰지 않는다. URL 만료는 새 PUT만 막는다. 본인 작업의 원본이 이미 있고 크기·형식·PDF 서명이 맞으면
만료 후 시간이 지나도 completion이 확인하며, 확인을 마친 작업의 재확인은 멱등이다. 조회(GET)는 원본을 찾거나 확인하지 않는다.

PUT 완료가 Lambda 완료를 뜻하지 않는다. completion은 업로드만 확인하며 Lambda를 호출하지 않는다.
설정된 S3 ObjectCreated 트리거가 파일별 비동기 처리를 시작한다.
심사 화면은 진행률을 폴링하고 종료 시 DB 목록을 동기화한다. 별도 추출 진단 화면은 SSE(`/api/v1/pdf-extractions/events`)를 사용한다. SSE는 처리 보장의 필수 조건이 아니다.

상태는 `UPLOADING`, `UPLOAD_EXPIRED`, `QUEUED`, `DELAYED`, `COMPLETED`, `PARTIAL`, `FAILED`다.
10분 이상 결과가 없어도 실패로 단정하지 않고 DELAYED로 표시한다. `needsOcr`는 텍스트가 비었다는 힌트이며 OCR 수행 결과가 아니다.
로고와 사람 사진을 자동 분류하지 않는다. 추출 상세 JSON은 최대 2MiB다.

### Lambda 결과 전달

`POST /internal/v1/pdf-extractions/completions`는 `/api/v1`과 별도 보안 체인(`/internal/v1/pdf-extractions/**`, 전체 메서드)이며
이 체인은 세션을 쓰지 않고 CSRF 예외를 추출 및 미리보기 완료 POST 두 경로로 제한한다. 모든 요청은 `Authorization: Bearer <secret>`을 요구하고, secret은 `YESULIN_PDF_EXTRACTION_CALLBACK_SECRET`
(`yesulin.pdf-extraction.callback-secret`)과 상수 시간으로 비교한다. 32자 미만이거나 미설정이면 모든 요청을 거부한다.
인증 실패는 본문 없는 `401`이며 secret과 본문은 기록하지 않는다. 로컬 프로필의 값은 가짜 토큰이다.

운영 변환 워커는 `POST /internal/v1/pdf-extractions/preview-transfers`로 파일 한 건의 전송 주소를 발급받는다.
SQS 명령을 받은 워커는 먼저 `POST /internal/v1/pdf-extractions/preview-transfers/jobs`에 `{jobId, generation?}`을 보낸다. 시도 번호를 생략하면 최초 시도인 0을 사용한다.
접수된 비PDF이면 검증한 `{originalFileKey, sourceETag, size, trackingVersion: 1}`를 받고 아래 전송 API를 사용한다.
워커는 같은 경로에 `{jobId, generation, signal}`을 보낸다. INTERRUPTED는 중단 점검을 앞당기고 INPUT_PUBLISHED는 S3 입력의 체크섬을 확인한 뒤 점검을 끝낸다. 이전 시도의 조회·신호는 204다.
READY 재전송도 남은 입력 게시를 이어갈 수 있다. 변환 실패 또는 추출까지 종료된 작업은 204, 삭제·미존재는 404다.
이 두 경로는 별도 보안 체인을 사용하며 해당 POST만 CSRF 예외다. 전용 Bearer인 `YESULIN_PREVIEW_TRANSFER_SECRET`이
미설정, 32자 미만, 공백 포함 또는 완료 콜백 secret과 같으면 발급을 거부한다. 서명 주소 유효 시간은 5분이다.
요청은 `{jobId, originalFileKey, sourceETag, operation, size?, sha256?, generation?}`다. 매번 DB의 심사 원본 경로·크기·SHA-256 및
S3 HEAD의 크기·형식·체크섬·ETag를 확인한다. 삭제·미존재는 `404 PDF_EXTRACTION_NOT_FOUND`다.

| operation | 응답 |
| --- | --- |
| SOURCE | 원본에 대한 If-Match GET |
| PREVIEW_READ | READY이면 확정된 변환 PDF의 If-Match GET. 아직 확정 전이면 S3 미리보기를 조회하지 않고 204 |
| PREVIEW_FIND | 확정 전에도 해당 작업의 미리보기 키를 정확히 조회한다. 실제 부재만 204, 존재하면 검증 후 If-Match GET. 조회 권한·일시 오류는 재시도한다. |
| PREVIEW_RECOVER | 미리보기 조건부 PUT이 412일 때 이미 저장된 PDF의 형식·크기·체크섬을 확인하고 If-Match GET |
| PREVIEW_WRITE | PENDING 상태에서 조건부 PDF PUT. READY 재전송은 확정 해시·크기가 같아야 한다 |
| INPUT_WRITE | READY의 DB·S3 변환본과 같은 해시·크기의 추출 입력에 조건부 PUT |
| INPUT_VERIFY | READY 변환본 및 추출 입력의 형식·크기·체크섬이 같으면 204, 아직 확인되지 않으면 409 |

두 WRITE와 INPUT_VERIFY는 `size`와 소문자 64자리 hex `sha256`를 요구한다. 주소 발급 응답은
`{url, method, headers, size, sha256}`와 `Cache-Control: no-store`를 보낸다. 워커는 응답 헤더까지 그대로 전송한다.
PUT은 `If-None-Match: *`, Content-Length, PDF Content-Type, SHA-256으로 서명한다.

미리보기 워커는 `POST /internal/v1/pdf-extractions/previews`에
`{jobId,originalFileKey,originalSha256,status,previewSha256,generation?}`를 보낸다. READY는 64자리 소문자 hex PDF 해시를 요구하고 FAILED는 null을 요구한다.
서버가 원본 키·해시와 변환본 S3 체크섬·형식·크기를 확인하고 성공 및 동일 재전송은 204, 상충 결과는 409를 반환한다.
현재보다 낮은 시도 번호에는 `409 PDF_PREVIEW_STALE_ATTEMPT`를 반환한다. 워커는 추출 입력을 게시하지 않고 해당 메시지 처리를 끝낸다.
현재보다 높은 시도 번호와 같은 시도의 상충 결과에는 기존 `409 PDF_EXTRACTION_RESULT_CONFLICT`를 반환한다.
FAILED는 원본 식별 정보만 확인한다. 없는 작업이나 삭제된 작업은 404다.

기존 추출 완료 요청은 `{jobId,sourceFileKey,pipelineVersion,result}`다. `sourceFileKey`는 추출한 PDF의 물리 키(`inputs/.../source.pdf`)이고
`pipelineVersion`은 `pdfium-v1`이다. `result`는 Lambda `result.json`과 같은 manifest(`jobId,pipelineVersion,source.key/sha256,
status,warnings,pages[number,text,needsOcr,images[status,key]]`)다. 소유자는 `jobId`로 DB에서 찾으며 요청 값을 신뢰하지 않는다.
요청에 포함된 URL은 읽지도 저장하지도 않는다.

- 검증: `jobId`·`source.key`·`pipelineVersion`·이미지 key prefix(`.../results/{jobId}/pdfium-v1/images/*.png`)가 맞고,
  `status`가 `COMPLETED/PARTIAL/FAILED`이며 직렬화 2MiB 이하, 50쪽 이하, 이미지 100개 이하, 쪽당 문자 100,000자 이하(전체 결과 JSON은 2MiB 이하),
  쪽 번호가 1 이상이고 중복이 없어야 한다. 어긋나면 `400 INVALID_PDF_EXTRACTION_RESULT`, 없는 작업은 `404 PDF_EXTRACTION_NOT_FOUND`다.
- 저장: 검증한 결과(경고는 표시 문장으로 변환, 이미지는 `EXTRACTED`만, URL 제외)를 작업당 한 번 `pdf_extraction_payloads`에
  JSON과 서버가 계산한 SHA-256으로 저장한다(저장 뒤 수정하지 않으며 AI 결과는 별도 작업에 둔다). 작업 상태·`uploadedAt`을 같은 트랜잭션에서 갱신한다. 프론트 completion보다 먼저 와도
  유효하며 이때 `uploadedAt`을 기록한다. 이후 프론트 completion은 최종 상태를 덮지 않는다.
- 배우 프로필(`ACTOR_PROFILE`)은 추출 결과를 저장한 뒤 AI가 대기/실행 중이면 작업 상태를 `QUEUED`로 유지한다.
  AI 완료·최종 실패·생략 시 결과를 확정하고 종료 시각·일일 사용 여부를 기록한다. 공연사 추출 완료와 AI 완료는 별개다.
- 멱등성: 같은 작업에 같은 결과를 다시 보내면 `200`이고 이벤트를 다시 발행하지 않는다. 다른 결과는 `409 PDF_EXTRACTION_RESULT_CONFLICT`다.
- 이벤트: 최초 접수 시 실패 결과도 포함해 같은 트랜잭션에서 `PdfExtractionCompletedEvent(jobId, ownerId, text, applicantInfo)`를 동기 발행한다.
  `text`는 쪽 번호 순서로 `\n\n`으로 이은 추출 문자다. 리스너가 실패하면 저장과 상태 변경 전체를 되돌려 Lambda가 재시도할 수 있다.

조회 API는 `result.json`을 읽거나 목록 조회하지 않는다. 상세 조회는 DB 결과를 읽고 이미지·원본 URL만 새로 서명한다.

- `400 INVALID_PDF`: 확장자·크기·PDF 서명이 부적절하다.
- `409 PDF_UPLOAD_NOT_READY`: 아직 객체가 없거나 업로드 크기·형식이 맞지 않는다.

미확인 작업은 업로드 URL 만료 60초 뒤부터 목록·상태에서 `UPLOAD_EXPIRED`로 표시하지만 completion은 계속 가능하다.

## Health와 인증 — 10개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/health` | 공개 | 없음 | `200 HealthResponse`, DB 불가 시 `503 HealthResponse`. 응답한 서버의 사설 IP를 `X-Served-By` 헤더로 준다 |
| POST | `/api/v1/sessions` | 공개 | `LoginRequest(email, password)` | `200 SessionResponse` |
| GET | `/api/v1/sessions/current` | 세션 | 없음 | `200 SessionResponse` |
| DELETE | `/api/v1/sessions/current` | 공개 | 없음 | `204` |
| POST | `/api/v1/auth/email-verifications` | Pending Producer | 없음 | `204` |
| PATCH | `/api/v1/auth/email-verifications` | Pending Producer | `{ code: 숫자 6자리 문자열 }` | `200 SessionResponse`, 현재 세션을 ACTIVE로 갱신 |
| GET | `/api/v1/auth/email-verifications` | 공개 | query `token`, `redirectUri` | `302 Location: redirectUri` |
| POST | `/api/v1/auth/password-resets` | 공개 | `PasswordResetMailRequest(email)` | `204` |
| GET | `/api/v1/auth/password-resets` | 공개 | query `token` | `204` |
| PATCH | `/api/v1/auth/password-resets` | 공개 | `PasswordResetChangeRequest(token, password, passwordConfirm)` | `204` |

로그인은 email 형식과 password 존재를 검증한다. 로그아웃은 세션이 없어도 204를 반환한다.
현재 세션 조회는 세션의 회원 ID로 DB의 최신 역할과 인증 상태를 읽고 기존 세션에도 갱신한다. 삭제된 회원이면
401이며 응답은 `Cache-Control: no-store`다. 다른 브라우저에서 인증해도 기존 탭이 세션을 다시 조회하면 활성화가 반영된다.
기획사/제작사 가입과 재전송은 5분 유효한 숫자 6자리 인증번호를 메일로 보낸다. PATCH는 로그인한 본인의
인증번호만 검증하고, 성공하면 코드 발급 정보를 삭제한 뒤 세션을 ACTIVE로 바꾼다. 원문 대신 해시를 저장한다.
오입력은 발급당 5회까지 DB에 누적하며 5회째부터 `409 AUTH_EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED`다.
재전송은 최초 발급 또는 마지막 재전송 요청 후 60초가 지나야 가능하며, 이르면 `409 AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON`이다.
SMTP 수락을 확인하고 새 번호가 적용됐을 때만 기존 발급 정보를 교체하고 실패 횟수를 초기화한다. 만료는 `400 AUTH_EXPIRED_EMAIL_VERIFICATION`,
코드 불일치는 `400 AUTH_INVALID_EMAIL_VERIFICATION`이다. 흐름은 [인증 문서](../src/main/java/art/yesulin/auth/docs/README.md)를 따른다.
전환 전 발급된 링크는 기존 만료까지 GET으로 호환하며 같은 회원의 기존 세션만 갱신한다. 새 코드 발급 정보는
GET 링크로 검증할 수 없다. 신규 메일에는 URL이나 `redirectUri`를 넣지 않는다.
가입이 커밋된 뒤 최초 메일 요청이 실패해도 가입은 201로 응답한다. 미인증 계정으로 로그인한 뒤 재전송할 수 있으며,
재전송 발송 거절 또는 발송 결과 타임아웃은 `502 AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED`다. 기존 인증번호와 만료 시각,
오입력 횟수는 유지하며, 실패한 재전송 요청도 60초 간격에 포함한다. 타임아웃은 발송 여부 미확인으로 안내한다.
메일 전송 요청 성공이 수신함 도착을 보장하지는 않는다.

비밀번호 재설정 메일 요청은 계정 존재 여부를 노출하지 않고 항상 204를 반환한다. 기획사/제작사 이메일 계정에만 5분
유효한 일회용 링크를 보내며, GET으로 링크를 확인한 뒤 PATCH에서 8~64자의 새 비밀번호와 확인 값을 받는다.
`PASSWORD_RESET_URL`은 메일 링크가 여는 Frontend `/forgot-password` 경로다.

## 기획사/제작사 — 4개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/producers` | 공개 | `SignUpProducerRequest` | `201 ProducerResult`, `Location` |
| GET | `/api/v1/producers/me` | Producer | [회원 확인 헤더](#프로필-조회-회원-확인) 선택 | `200 ProducerProfileResult` |
| PATCH | `/api/v1/producers/me` | Producer | `UpdateProducerProfileRequest` | `200 ProducerProfileResult` |
| GET | `/api/v1/producers/me/navigation-tree` | Active Producer | 없음 | `200 ProducerNavigationResponse` |

가입은 회사명 100자, email 320자, password 8~64자, 비밀번호 일치와 `termsAgreed=true`를 검증한다.
프로필 PATCH는 전달한 필드만 바꾸며 회사명·담당자명은 빈 값으로 지울 수 없다.

### 프로필 조회 회원 확인

배우 프로필과 공연사 프로필 GET은 `X-Expected-Member-Id`를 생략하면 기존 본인 조회와 동일하다.
점검 신청서에서 연락처를 채울 때는 신청서 진입 당시 회원 번호를 이 헤더에 한 번 보낸다.
로그인과 역할 확인 후 값이 선행 0 없는 양의 10진 정수(최대 9223372036854775807)가 아니거나
헤더가 중복되면 400 `INVALID_REQUEST`, 세션 회원과 다르면 조회 전에 409 `AUTH_MEMBER_CHANGED`를 반환한다.
조회에는 세션 회원 번호만 사용한다. 헤더를 보낸 요청이 성공하면 해당 번호를 `X-Verified-Member-Id`에 담고
`Cache-Control: no-store`를 설정한다. 응답 본문은 동일하다.

배우 프로필 PATCH에는 편집을 시작한 회원 번호가 필수다. 지원서 제출 후 선택 저장도 제출 시점의 회원 번호를 보낸다.
누락·형식 오류·중복은 400 `INVALID_REQUEST`, 세션과 불일치는 409 `AUTH_MEMBER_CHANGED`로 저장 전에 거부한다.
배우 PDF 가져오기 현황 GET은 회원 번호를 보낸 경우 같은 규칙으로 조회 전에 검증한다.

## 공연 — 10개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/performances` | Active Producer | `CreatePerformanceRequest` | `201 PerformanceResponse`, `Location` |
| GET | `/api/v1/performances` | Active Producer | 없음 | `200 PerformanceListResponse` |
| GET | `/api/v1/performances/{performanceId}` | Active Producer | 없음 | `200 PerformanceResponse` |
| PUT | `/api/v1/performances/{performanceId}` | Active Producer | `UpdatePerformanceRequest` | `200 PerformanceResponse` |
| PATCH | `/api/v1/performances/{performanceId}/basic-information` | Active Producer | `UpdatePerformanceBasicInformationRequest` | `200 PerformanceResult` |
| PATCH | `/api/v1/performances/{performanceId}/period` | Active Producer | `UpdatePerformancePeriodRequest` | `200 PerformanceResult` |
| PATCH | `/api/v1/performances/{performanceId}/poster` | Active Producer | `UpdatePerformancePosterRequest` | `200 PerformanceResult` |
| DELETE | `/api/v1/performances/{performanceId}` | Active Producer | 없음 | `204` |
| POST | `/api/v1/performance-posters/upload-requests` | Active Producer | `PerformancePosterUploadRequest` | `201 FileUploadResult` |
| PATCH | `/api/v1/performance-posters/{fileId}/completion` | Active Producer | 없음 | `204` |

공연 제목은 200자, 장소명 200자, 도로명·상세주소 300자다. 공연 장소는 선택이며 입력할 때는 장소명과 주소를 함께
전달한다. 공연 시작일은 필수, 종료일은 선택(오픈런)이다. 위도·경도는 함께 전달하고 각각 -90~90, -180~180 범위다.
공연 배역 이름은 100자, 설명은 개행 없는 300자다. 포스터는 JPEG·PNG·WebP 최대 30MB다. 전체 수정 PUT은 포스터·기본
정보와 배역 목록을 함께 교체한다. 연결된 공고가 하나라도 있으면 전체·기본 정보 수정과 삭제를
`PERFORMANCE_HAS_AUDITIONS`로 거부하지만, 기존 기간 충돌을 확정하기 위한 `/period` 수정은 허용한다.

## 공고 — 13개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auditions` | Active Producer | `CreateAuditionRequest` | `201 AuditionResult`, `Location` |
| GET | `/api/v1/auditions` | Active Producer | `performanceId`, 선택 `keyword`, `phase` | `200 AuditionManagementListResponse` |
| GET | `/api/v1/auditions/{auditionId}` | Active Producer | 없음 | `200 AuditionResult` |
| DELETE | `/api/v1/auditions/{auditionId}` | Active Producer | 없음 | `204` |
| PUT | `/api/v1/auditions/{auditionId}/basic-information` | Active Producer | `UpdateAuditionBasicInformationRequest` | `200 AuditionResult` |
| GET | `/api/v1/auditions/{auditionId}/roles` | Active Producer | 없음 | `200 AuditionRolesManagementResponse` |
| PUT | `/api/v1/auditions/{auditionId}/roles` | Active Producer | `SaveAuditionRolesRequest` | `200 AuditionRolesResult` |
| GET | `/api/v1/auditions/{auditionId}/schedule` | Active Producer | 없음 | `200 AuditionScheduleResult` |
| PUT | `/api/v1/auditions/{auditionId}/schedule` | Active Producer | `SaveAuditionScheduleRequest` | `200 AuditionScheduleResult` |
| GET | `/api/v1/auditions/{auditionId}/application-form` | Active Producer | 없음 | `200 AuditionFormResult` |
| PUT | `/api/v1/auditions/{auditionId}/application-form` | Active Producer | `SaveAuditionFormRequest` | `200 AuditionFormResult` |
| PUT | `/api/v1/auditions/{auditionId}/publication` | Active Producer | 없음 | `200 AuditionResult` |
| GET | `/api/v1/public/auditions/{auditionId}` | 공개 | 없음 | `200 PublicAuditionResponse` |

공고 생성은 client UUID, 양의 performanceId, 제목 200자와 선택 연습 장소를 받는다. 공연 기간은 공연에서 읽어
공고와 지원서 스냅샷에 보존한다. 배역은 1개 이상이고 모집 인원은 1명 이상이며 성별은 `MALE/FEMALE/ANY`다.
일정은 사용자가 입력하는 모집 종료 시각과 1~5차 전형(차수별 선택 오디션 장소)을 받는다. 모집 시작 시각은
게시할 때 서버가 기록한다. 지원 폼은 사진·영상 요구 각 최대 3개와 텍스트 질문 최대 10개다. 사진 요구 장수의
전체 합도 도메인에서 최대 3장으로 검증한다.

공개 공고 response의 `postingSnapshotVersion`은 공고 ID와 개인정보 제3자 제공 대상 기획사·제작사명으로 만든
서버 발급 버전이다. 지원자는 화면에서 확인한 이 값을 제출 request에 그대로 포함해야 한다.

연습 장소나 차수별 오디션 장소를 입력하지 않은 경우 관련 응답 필드는 `null`이다.

게시에는 배역·일정·지원 폼과 미래 모집 종료 시각이 필요하다. 공개 조회는 `DRAFT`가 아닌 공고를 반환하며,
실제 제출 가능 여부는 제출 시 모집 기간 검증이 최종 판단한다.

삭제는 배역·일정·지원 폼과 해당 배역의 심사 기록을 함께 지운다. 접수된 지원서가 한 건이라도 있으면
`AUDITION_INVALID_STATUS`로 거부한다.

## OTR 공고 알림 경유 링크

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/otr` | 공개 | query `vid`: OTR 원문 번호(숫자 1~30자) | `302 Location: /posts/{postId}` 또는 `https://otr.co.kr/audition/?vid={vid}` |
| HEAD | 동일 경로 | 공개 | 동일 | `302`, 집계에서 제외 |

검증한 번호로 예술in에 공개 중인 공고가 있으면 상대 경로 `/posts/{postId}`로, 없거나 숨겼으면 OTR 원문으로 이동한다.
게시 여부만 DB에서 조회하고 저장이나 OTR 원문 존재 확인은 하지 않는다.
응답은 `Cache-Control: no-store`로 캐시하지 않으며 `Referrer-Policy: no-referrer`를 설정한다.
임의의 목적지 URL은 받지 않는다. 번호 누락·형식 오류는 `400 INVALID_REQUEST`다.
이 경로는 로그인·CSRF 없이 열 수 있다. HEAD는 Spring MVC의 GET mapping 지원으로 처리한다.

기존 `HTTP_REQUEST` 로그에서 `endpoint=/api/v1/otr`, `method=GET`, `status=302`만 집계한다.
검증된 OTR 번호는 `otrId` 필드로 남긴다. 전체 쿼리 문자열은 로그에 기록하지 않는다.
집계는 고유 방문자 수가 아닌 GET 요청 횟수다. 반복 클릭·미리보기 봇의 GET 요청도 포함될 수 있다.
이 이동 집계에는 클릭별 별도 로그·DB 카운터·GA 이벤트를 추가하지 않는다. 관리자 개요에서 파일 로그 기반 집계를 조회한다.
공유 링크는 `{프론트 origin}/otr?vid={번호}`이고, Slack 새 공고 알림은 `&src=kakao_openchat`을 붙인다.
`/otr`는 프론트 페이지다. 출처 표시가 없으면 서버 렌더링에서 바로 `/api/v1/otr?vid={번호}`로 이동하고, 있으면 브라우저가
오픈채팅방 링크 방문 POST(아래 가져온 공고 절)를 보낸 뒤 최대 1.5초 안에 같은 주소로 이동한다. `/api/v1/otr`는
Next.js의 `/api/v1/:path*` rewrite로 `{API_ORIGIN}`에 전달된다. 번호가 없거나 형식이 틀리면 프론트 404다.

## OTR 공고와 지원·심사 — 9개

기존 공연·공고와 별도의 저장 모델이다. `PRODUCER + ACTIVE`만 호출할 수 있고 다른 공연사의 목록은 볼 수 없다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/otr-auditions` | Active Producer | `CreateOtrAuditionRequest(otrId, title, roles, deadline)` | `201 OtrAuditionResult`, `Location` |
| GET | `/api/v1/otr-auditions` | Active Producer | 없음 | `200 OtrAuditionListResponse` |
| GET | `/api/v1/otr-auditions/{auditionId}` | Active Producer | 없음 | `200 OtrAuditionResult` |
| GET | `/api/v1/public/otr-auditions/{auditionId}` | 공개 | 없음 | `200 PublicOtrAuditionResult` |
| POST | `/api/v1/otr-auditions/{auditionId}/submissions` | Applicant | `SubmitOtrSubmissionRequest` | `201 OtrSubmissionResult`, `Location` |
| GET | `/api/v1/otr-auditions/{auditionId}/roles/{roleOrder}/screening-rounds/1/submissions` | Active Producer | `ScreeningFilterRequest` query | `200 ScreeningBoardResponse` |
| GET | `/api/v1/otr-auditions/{auditionId}/roles/{roleOrder}/screening-rounds/1/submissions/{submissionId}` | Active Producer | 없음 | `200 ScreeningSubmissionDetailResponse` |
| PATCH | `/api/v1/otr-auditions/{auditionId}/roles/{roleOrder}/screening-rounds/1/reviews` | Active Producer | `SaveScreeningReviewsRequest` | `200 ScreeningReviewsResult` |
| PATCH | `/api/v1/otr-auditions/{auditionId}/roles/{roleOrder}/screening-rounds/1/completion` | Active Producer | 없음 | `200 ScreeningCompletionResult` |

`otrId`는 숫자 1~30자, 제목은 200자 이하, 배역은 1~20개이며 각 이름은 100자 이하다. 마감일은 ISO 날짜다.
같은 공연사 내 OTR 번호 중복은 `409 OTR_AUDITION_DUPLICATE_OTR_ID`다. 응답의 `otrLink`는
`https://otr.co.kr/audition/?vid={otrId}`로 계산한다. 생성·목록 응답의 `applicationPath`는
`/apply/standard/{공고 UUID}`다. 이 경로는 공고 상세를 거치지 않고 고정 지원 폼을 연다.

공개 조회는 공연사명, `postingSnapshotVersion`과 `open`을 반환한다. 제출은 그 버전을 그대로 보내야 하며
공연사명이 바뀌면 `409 OTR_AUDITION_STALE_POSTING_SNAPSHOT`으로 재확인·재동의를 요청한다.
마감일은 한국 시간(`Asia/Seoul`)의 날짜이며 마감일 23:59:59까지
지원 가능하고 다음 날 00:00부터 `409 OTR_AUDITION_CLOSED`다. 제출 시 서버가 다시 확인한다.
지원서는 `type=OTR`, 공고의 배역 하나, 기본 정보 전체(이름·키·몸무게·생년월일·성별·연락처·이메일·거주지),
선택 추가 정보, 서로 다른 READY 사진 파일 ID 최대 3개, 서로 다른 YouTube 영상 URL 최대 3개와
개인정보 수집·이용 및 공연사 제공 동의를 받는다.
사진은 지원자 소유인지 검증한다. 같은 지원자의 동일 OTR 공고 재지원은 `409 OTR_AUDITION_DUPLICATE_SUBMISSION`이다.
OTR 심사는 기존 심사 화면의 계약을 사용하되 별도 경로와 저장 테이블에 기록한다. `roleOrder`는 공고의
배역 순서(1부터 시작), `submissionId`는 OTR 지원서의 공개 UUID다. OTR에는 별도 일정 입력이 없어
1차 서류 심사 한 차수를 제공한다. 배역별 심사 종료는 OTR 지원 마감 다음 날부터 가능하며,
그 전에는 `409 SCREENING_ROUND_NOT_READY`를 반환한다. 종료 후 심사 결과 수정은 거부한다.

## 가져온 공고(메인 목록) — 27개

운영자가 공고 알림을 받은 OTR 공고를 우리 공고로 옮기거나, 운영자나 기획사가 원문 없이 직접 쓴 `AuditionPost`다.
공개 상세에만 원문 출처·주소를 담는다. 공개 API는 로그인 없이 호출하고, 운영 API는 `ADMIN`만, 기획사 API는 `PRODUCER + ACTIVE`만 호출한다.
`postId`는 숫자 ID다. 모두 공개 대상인 공고라 다른 공고와 달리 UUID를 쓰지 않는다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/audition-posts` | 공개 | `page`(0부터, 기본 0), `size`(1~48, 기본 12), `includeClosed`(기본 false), `category`(선택: 연극·퍼포먼스·뮤지컬·단원·기획사), `sort`(`latest` 기본 / `deadline` / `popular`) query | `200 PublicAuditionPostPageResult(posts, page, size, totalPages, totalElements, openCount, allCount)` |
| GET | `/api/v1/public/audition-posts/{postId}` | 공개 | 없음 | `200 PublicAuditionPostResult`, 공개 중이 아니면 `302 Location: {원문 주소}`, 원문 없는 공고는 `404` |
| GET | `/api/v1/public/audition-posts/{postId}/recommendations` | 공개 | 없음 | `200 PublicAuditionPostRecommendations`, 비공개·없는 공고는 `404` |
| POST | `/api/v1/public/audition-posts/{postId}/views` | 공개(CSRF 필요) | 선택 쿼리 `src=kakao` | `204`, 공개 중이 아니거나 없는 공고는 `404` |
| POST | `/api/v1/public/audition-posts/{postId}/redirects` | 공개 | 없음 | `204`, 공개 중·없는 공고는 `404` |
| GET | `/api/v1/admin/audition-posts` | Admin | `ownerId`, `createdVia`(각각 선택) query | `200 AdminAuditionPostsResponse(posts)` |
| POST | `/api/v1/admin/audition-posts` | Admin | `WriteAuditionPostRequest(category, title, pay, deadlineText, authorName, bodyHtml?, tags, attachmentUrls)` | `201 AdminAuditionPostResult` |
| POST | `/api/v1/admin/audition-posts/uploads` | Admin | `PrepareAuditionPostUploadRequest(kind: IMAGE/ATTACHMENT, filename, contentType?, size)` | `201 AuditionPostUploadResult(url, method, headers, expiresAt, publicUrl)` |
| POST | `/api/v1/admin/audition-posts/otr-imports` | Admin | `ImportOtrAuditionPostRequest(otrId, overwriteEdited?)` | 처음이면 `201`, 다시 가져오면 `200 AuditionPostImportResult` |
| GET | `/api/v1/admin/audition-posts/{postId}` | Admin | 없음 | `200 AuditionPostEditResult` |
| PUT | `/api/v1/admin/audition-posts/{postId}` | Admin | `WriteAuditionPostRequest(category, title, pay, deadlineText, authorName, bodyHtml?, tags, attachmentUrls)` | `200 AdminAuditionPostResult` |
| PATCH | `/api/v1/admin/audition-posts/{postId}/status` | Admin | `ChangeAuditionPostStatusRequest(status: PUBLISHED/HIDDEN)` | `200 AdminAuditionPostResult` |
| PATCH | `/api/v1/admin/audition-posts/{postId}/owner` | Admin | `ChangeAuditionPostOwnerRequest(ownerId?)` | `200 AdminAuditionPostResult` |
| PATCH | `/api/v1/admin/audition-posts/{postId}/company` | Admin | `ChangeAuditionPostCompanyRequest(companyId?)` | `200 AdminAuditionPostResult` |
| GET | `/api/v1/admin/audition-post-owners` | Admin | 없음 | `200 AuditionPostOwnerOverview(owners, unlinkedAuthors, missingAuthorIdCount)` |
| POST | `/api/v1/admin/audition-post-author-links` | Admin | `LinkAuditionPostAuthorRequest(source, sourceAuthorId, ownerId)` | `201 AuditionPostAuthorLinkResult` |
| DELETE | `/api/v1/admin/audition-post-author-links/{linkId}` | Admin | 없음 | `204` |
| POST | `/api/v1/admin/audition-post-author-links/fills` | Admin | `FillAuditionPostAuthorsRequest(beforeId?)` | `200 AuditionPostAuthorFillResult` |
| GET | `/api/v1/admin/alert-chat-members` | Admin | 없음 | `200 AdminAlertChatMembersResult(currentMemberCount, initialMemberCount, history)` |
| POST | `/api/v1/admin/alert-chat-members` | Admin | `RecordAlertChatMembersRequest(memberCount)` | `201 AdminAlertChatMembersResult` |
| POST | `/api/v1/public/audition-posts/{postId}/openchat-visits` | 없음(CSRF 필요) | 없음 | `204` |
| POST | `/api/v1/public/otr/{externalId}/openchat-visits` | 없음(CSRF 필요) | 없음 | `204` |
| GET | `/api/v1/admin/openchat/visits` | Admin | `page` 기본 0, 선택 `startDate`·`endDate`(게시일, 함께 지정) | `200 AdminOpenChatVisitsResult(posts, page, size, totalPages, totalElements, totalVisits)` |
| GET | `/api/v1/producers/me/audition-posts` | Active Producer | 없음 | `200 ProducerAuditionPostsResponse(posts)` |
| POST | `/api/v1/producers/me/audition-posts` | Active Producer | `ProducerWriteAuditionPostRequest(category, title, pay, deadlineText, bodyHtml?, tags, attachmentUrls)` | `201 ProducerAuditionPostResult` |
| POST | `/api/v1/producers/me/audition-posts/uploads` | Active Producer | `PrepareAuditionPostUploadRequest(kind: IMAGE/ATTACHMENT, filename, contentType?, size)` | `201 AuditionPostUploadResult(url, method, headers, expiresAt, publicUrl)` |
| GET | `/api/v1/producers/me/audition-posts/{postId}` | Active Producer | 없음 | `200 AuditionPostEditResult` |
| PUT | `/api/v1/producers/me/audition-posts/{postId}` | Active Producer | `ProducerWriteAuditionPostRequest(category, title, pay, deadlineText, bodyHtml?, tags, attachmentUrls)` | `200 ProducerAuditionPostResult` |

공개 목록은 `PUBLISHED`만 반환하고, `sort=latest`(기본)는 원문 작성 시각 최신순이다. 작성 시각을 읽지 못한 공고는 뒤에 온다.
`sort=deadline`은 한국 날짜 기준 오늘을 포함한 모집 중 날짜 공고를 마감일 오름차순으로 먼저 보여 준다.
날짜가 없는 상시 공고가 다음이며, `includeClosed=true`로 포함한 지난 마감 공고는 마지막에 최근 마감일부터 보여 준다.
같은 마감일·날짜 없는 공고끼리는 원문 작성 시각 최신순, 같은 작성 시각은 ID 내림차순이다.
`sort=popular`는 실제 누적 조회수 내림차순이며 동점이면 원문 작성 시각 최신순, 같은 작성 시각이면 ID 내림차순이다. 누적 조회수는 DB에 반영된 값을 사용한다.
정렬과 분야·모집 상태 필터를 전체 공고에 적용한 뒤 페이지를 나눈다.
기본은 모집 중(마감일이 없거나 한국 날짜로 오늘 이후)인 공고만 세고, `includeClosed=true`면 마감된 공고도 포함한다.
`category`는 선택 사항이며 연극·퍼포먼스·뮤지컬·단원·기획사 중 하나다. 앞뒤 공백을 제거하고 비교한다.
분야를 지정하면 해당 분야만 대상으로 페이지를 나눈다. 생략하면 전체 분야다.
`totalElements`·`totalPages`는 요청 조건 기준이고, `openCount`·`allCount`는 페이지·마감 포함 조건과 관계없이
선택한 분야의 모집 중·전체 공개 공고 수다.
목록 항목은 `id`, `category`, `title`, `authorName`, `pay`, `deadlineText`(원문 표현),
`deadline`(날짜일 때만 `YYYY-MM-DD`), `closed`(한국 날짜 기준), `postedAt`(Instant), `thumbnailUrl`(본문 첫 사진의 카드용 축소본 URL. 준비 전에는 원본 URL, 사진이 없으면 null),
`attachmentCount`, `viewCount`, `alertChatMembers`(아래 공고 알림 오픈채팅방 인원)를 담는다. 공개 응답의 `authorName`은 기획사에 연결된 공고면 그 기획사의 지금 이름이고,
아니면 저장된 작성자(원문 닉네임이나 운영자가 쓴 이름)다. 운영 목록과 수정 상세의 `authorName`은 저장된 작성자다. 조회수는 상세 화면이 열릴 때 브라우저가 탭 세션당 한 번 보내는 POST로만 늘고,
서버 렌더링·메타데이터 조회는 세지 않는다. 서버는 조회를 메모리에 모았다가 3초마다 공고별로 한 번에 더하므로 응답의 조회수에 최대 3초 늦게 반영되고,
서버가 비정상 종료되면 마지막 기록 뒤의 조회는 잃는다. 정상 종료 때는 남은 값을 기록한다. 다시 가져와도 유지한다. 상세는 여기에 `bodyHtml`, `tags`, `attachments(name, contentType, size, url)`, 원문 출처 `source`(예: `OTR`)·`sourceUrl`,
`updatedAt`, 공연사 요약 `company`(아래 공연사 절, 연결이 없거나 공개 전이면 null)를 더한다. 상세에도 `alertChatMembers`가 있다. 운영자나 기획사가 직접 쓴 공고는 `source`가 `YESULIN`이고 `sourceUrl`이 null이다.
공개 상태는 `PENDING`(검토 전), `PUBLISHED`(공개 중), `HIDDEN`(내림)이다. 공개 중이 아닌 공고 상세는 본문 없이
`302 Location: {sourceUrl}`로 원문 공고에 보낸다. 원문 없이 쓴 공고는 보낼 곳이 없어 `404`다.
`Cache-Control: no-store`, `Referrer-Policy: no-referrer`를 붙인다. 프론트 서버 렌더링은 이동을 따라가지 않고 `Location`만 읽어
브라우저를 원문으로 보낸다. 없는 공고는 `404 AUDITION_POST_NOT_FOUND`이고, 조회수 기록은 공개 중이 아니어도 404다.
원문 이동 수는 프론트 서버가 공개 중이 아닌 공고를 원문으로 보내기 직전에 `redirects` POST를 한 번 보내 늘린다. 상세 GET은 세지 않는다.
DB에서 1을 더하고 다시 가져와도 유지한다.
page·size 범위 오류와 지원하지 않는 category·sort는 `400 INVALID_REQUEST`다.

추천 응답은 `{ popular, deadline, category, hasMoreDeadlinePosts }`다. 카드는 `id, category, title, deadline, deadlineText, thumbnailUrl`을 반환한다.
두 배열은 최대 인기 5개, 마감 임박 3개다. 추천은 공개·모집 중 공고에서 현재 공고를 제외하고, 마감 임박은 날짜가 있는
후보만 마감일 순서로 반환하며 인기 영역에 들어간 공고를 뺀다. 이 조건을 만족하는 마감 임박 후보가 4개 이상이면
`hasMoreDeadlinePosts`가 `true`다. 마감 상세에서 같은 분야의 모집 공고가 추천에 있으면
`category`로 분야를 준다. 그 외에는 `null`이다. 조회수를 증가시키지 않는다.

공개 공고를 해당 탭에서 처음 열고 브라우저에서도 첫 오픈채팅 유입이면 `POST /views?src=kakao` 한 번으로
조회수와 유입 수를 각각 1씩 올린다. 서버가 이 쿼리를 처리하면 `X-Audition-View-Source: kakao` 응답 헤더를 보낸다.
구버전 서버에서 헤더가 빠지면 프론트가 유입 전용 POST를 추가로 한 번 보낸다. 출처가 없거나 다른 값이거나 관리자 로그인 상태이면 조회수만 올린다.
공고별 두 증가량은 3초마다 한 UPDATE로 더한다. 반영 전에 숨긴 공고는 원문 주소가 있을 때 유입 수만 반영한다.
같은 탭에서 이미 조회한 공고를 처음 알림으로 열거나 원문으로 이동할 때는 유입만 기록하는 `openchat-visits` POST를 쓴다.
기존 클라이언트의 별도 POST도 지원한다. 브라우저가 공고별 유입 표시를 관리하며 서버에서 방문자 정보나 방문 이력을 저장하지 않는다.
유입 전용 POST는 관리자 로그인 상태면 증가 없이 `204`다. 일반 공고의 유입 전용 POST는 공개 상세 또는 원문 이동이 가능한 공고만 허용하고 나머지는
`404 AUDITION_POST_NOT_FOUND`다. OTR POST는 숫자 1~30자 원문 번호이며 해당 OTR 알림이 없으면 같은 404다.
형식 오류는 `400 INVALID_REQUEST`다. GET·미리보기는 이 숫자를 늘리지 않는다.
관리자 조회는 `startDate`·`endDate`(`YYYY-MM-DD`)를 함께 지정하면 한국 시간의 원문 게시일(`source_posted_at`)로
양 끝 날짜를 포함해 거른다. 둘 다 생략하면 게시일이 없는 공고까지 포함한 전체 기간이다. 한쪽만 지정하거나
시작일이 종료일보다 늦으면 `400 INVALID_REQUEST`다. 방문 발생일로 거르는 것이 아니므로 선택 기간 이후의 방문도 누적 수에 포함된다.
관리자 응답은 누적 링크 방문 수 내림차순, 동률이면 ID 내림차순으로 20개씩 반환하고 0회도 표시한다. 각 항목은 `postId`, `title`, `status`,
`postedAt`(Instant 또는 null), `visitCount`다. 가져오기 전 경유 방문 숫자는 원문 출처·번호로 연결된 알림에서 합산하며,
아직 가져오지 않은 알림의 숫자는 공고를 가져온 뒤 목록에 나타난다. `totalElements`와 `totalVisits`는 페이지와 관계없이
선택한 게시일 범위의 전체 공고 수와 누적 링크 방문 합계다. 음수 page는 `400 INVALID_REQUEST`다.
브라우저 저장값 삭제·동시 탭·요청 재시도 등에 따라 중복될 수 있는 대략적인 지표다.

`bodyHtml`은 서버가 Jsoup relaxed 허용 목록에서 `div`와 크기 속성을 빼고 편집기의 `s`(취소선)와 `hr`(구분선)를 허용한 HTML이다.
인라인 스타일과 스크립트는 제거한다.
링크는 `target="_blank" rel="noopener noreferrer nofollow"`이고, 사진 `src`는 응답할 때 공개 저장소 주소로 채운다.
첨부 `url`은 공개 저장소 주소이며 객체에 `Content-Disposition: attachment`와 원래 파일 이름이 설정돼 있다.

가져오기는 `otrId` 앞뒤 공백을 허용하는 숫자 1~30자다. 서버가 OTR 상세·첨부를 직접 내려받는 동안 요청이 길어질 수 있다.
`AuditionPostImportResult`는 `post`(`AdminAuditionPostResult`), `created`, 옮기지 않은 첨부 `skippedAttachments(filename, reason)`를
담는다. OTR 접속·구조 오류는 `409 AUDITION_POST_SOURCE_UNAVAILABLE`, 지원하지 않거나 20MB를 넘는 본문 사진은
`409 AUDITION_POST_FILE_REJECTED`, 같은 번호의 동시 가져오기 충돌은 `409 AUDITION_POST_IMPORT_CONFLICT`다.
분류가 연극·퍼포먼스·뮤지컬·단원·기획사가 아니면 파일을 받기 전에 `409 AUDITION_POST_CATEGORY_NOT_SUPPORTED`로 거절한다.
가져온 공고는 자동·직접 모두 `PENDING`으로 만들고, 다시 가져오면 공개 상태를 유지한다. 상태 변경은 `PUBLISHED`와 `HIDDEN`만
받으며, 공개하거나 내린 공고를 `PENDING`으로 되돌리면 `400 AUDITION_POST_INVALID_INPUT`이다.
운영 목록은 최근 가져온 200건을 상태와 관계없이 페이 `pay`(미기재 시 빈 문자열), 출처·원문 번호·원문 주소, 처음 만든 경로 `createdVia`
(`AUTO_IMPORT`, `ADMIN_IMPORT`, `ADMIN_WRITE`, `PRODUCER_WRITE`. 다시 가져오거나 고쳐도 바뀌지 않음),
조회수 `viewCount`와 원문 이동 수 `redirectCount`, 마지막으로 직접 고친 시각 `editedAt`(없으면 null), 연결된 기획사
`ownerId`·`ownerName`(없으면 null, 기획사 정보가 없어졌으면 이름만 null), 연결된 공연사 `companyId`(없으면 null)과 함께 반환한다.
가져오기, 공개 상태 변경, 내용 수정, 기획사 연결, 공연사 연결은 `admin_audit_logs`에 남긴다. 기획사의 작성·수정은 감사 기록 대신 Slack으로 알린다.

수정 상세(`AuditionPostEditResult`)는 출처·원문 번호·원문 주소·공개 상태와 `category`, `title`, `pay`, `deadlineText`, `authorName`, `tags`,
사진 자리를 공개 주소로 채운 `bodyHtml`, `attachments(name, contentType, size, url)`, `editedAt`, `updatedAt`, 연결된 기획사
`owner(memberId, companyName)`(없으면 null), OTR 작성자 회원 번호 `sourceAuthorId`(없으면 null), 그 작성자의 자동 연결
`authorLink(id, ownerId, companyName)`(없으면 null)를 담는다. 운영자와 기획사가 같은 모양을 받는다.
수정은 공개 상태·출처·원문 작성 시각을 바꾸지 않는다. `bodyHtml`이 null이면 본문과 사진을 그대로 두고, 값이 있으면 공개 본문과
같은 허용 목록으로 다시 거른 뒤 이 공고의 사진 공개 주소만 남긴다. 사진은 본문에 처음 나온 순서로 다시 정하고, 다른 주소의
사진은 지운다. 기준 주소가 없으므로 상대 주소 링크는 주소를 버린다. `attachmentUrls`는 남기거나 더할 첨부의 공개 주소
목록이며, 이 공고의 첨부나 이번에 올린 첨부가 아닌 주소나 중복은 `400 AUDITION_POST_INVALID_INPUT`이다. 빠진 사진·첨부는
커밋 뒤 저장소에서 지운다. 길이·분류 검증은 가져오기와 같다.

직접 쓰기(`POST /admin/audition-posts`)는 같은 요청으로 원문 없는 공고를 `PENDING`으로 만든다. `bodyHtml`이 null이면 빈 본문이고,
목록·정렬의 게시 시각(`postedAt`)은 작성 시각이다. 응답의 `source`는 `YESULIN`, `externalId`·`sourceUrl`은 null이며
`createdVia`는 `ADMIN_WRITE`다. 직접 쓴 공고는 원문으로 다시 가져올 수 없다.

사진·첨부를 더할 때는 먼저 `uploads`로 올릴 자리를 받는다. 서버가 형식을 정하고(사진은 브라우저 형식을 먼저, 첨부는 확장자만 본다)
가져오기와 같은 형식·크기 기준(사진 20MB, 첨부 50MB)을 넘으면 `409 AUDITION_POST_FILE_REJECTED`다. 브라우저는 `url`로 `method`와
`headers`를 그대로 붙여 올린다. 서명에는 `Content-Type`만 들어간다. 올린 뒤 `publicUrl`을 본문 사진 `src`나 `attachmentUrls`에 넣어
저장하면, 서버가 그 주소를 올린 운영자의 같은 종류 업로드로 확인하고 저장소의 형식·크기를 다시 확인한 뒤 공고 파일로 확정한다.
다른 운영자의 업로드는 이 공고의 파일이 아닌 것으로 본다. 아직 올라오지 않았거나 크기·형식이 다르면 `409 AUDITION_POST_FILE_REJECTED`다.

고친 공고(`editedAt`이 있는 공고)를 운영자가 다시 가져오면 `overwriteEdited=true`가 아닌 한 원문을 받기 전에
`409 AUDITION_POST_EDITED`로 거절한다. 원문을 받는 사이에 고쳐진 경우도 저장 직전에 같은 오류로 거절하고 이번에 올린 파일을
지운다. 덮어쓰면 수정 표시가 지워진다. 자동 가져오기는 이미 있는 번호를 건너뛰므로 고친 내용을 덮어쓰지 않는다.
수정과 다시 가져오기는 공고 행을 잠그고 순서대로 처리한다. 나중에 저장한 요청은 앞 요청이 뺀 파일을 이 공고의 파일로 보지 않는다.

운영 목록은 `ownerId`로 연결된 기획사를, `createdVia`로 처음 만든 경로를 거른 뒤 최근 200건을 준다.
두 조건을 함께 적용할 수 있다. 관리자 검색의 ‘공연사 직접 등록’은 `createdVia=PRODUCER_WRITE`를 사용한다.

OTR 작성자 자동 연결: 가져오기는 OTR 상세의 작성자 링크(`getUserMenu('회원 번호','공고 번호',…)`)에서 회원 번호를 읽어
`sourceAuthorId`로 저장한다. 공고 번호가 맞지 않거나 링크가 없으면 비운다. `author-links` POST는 그 OTR 회원 번호를 기획사에
자동 연결하고, 그 작성자의 기존 공고 중 기획사가 없는 공고를 함께 연결해 `connectedPostCount`로 알려 준다. 이후 운영자·자동
가져오기로 들어오는 그 작성자의 공고는 기획사가 없으면 바로 연결된다. 이미 다른 기획사에 연결된 작성자는
`409 AUDITION_POST_AUTHOR_ALREADY_LINKED`, 같은 기획사면 남은 공고만 다시 연결한다. 그 작성자의 공고가 없거나 기획사 정보가
없는 회원이면 `400 AUDITION_POST_INVALID_INPUT`이다. DELETE는 규칙만 지우고 이미 연결된 공고는 그대로 둔다.
둘 다 `admin_audit_logs`에 `AUDITION_POST_AUTHOR_LINKED`·`AUDITION_POST_AUTHOR_UNLINKED`로 남긴다.
`fills`는 회원 번호 없이 가져온 OTR 공고를 최근 순서로 20건씩 다시 읽어 번호만 채운다. 파일은 받지 않는다. 채운 번호에 자동 연결이
있으면 기획사가 없는 공고를 연결한다. 결과는 `checked`, `filled`, `connected`, `failed`(원문을 읽지 못한 수), 이어서 읽을
`nextBeforeId`(끝이면 null), 남은 수 `remaining`이다.
업체별 보기(`audition-post-owners`)의 `owners`는 공고나 자동 연결이 있는 기획사의 `ownerId`, `companyName`, `publishedCount`,
`pendingCount`, `hiddenCount`, `latestCreatedAt`, `authorLinks(id, source, sourceAuthorId, sourceAuthorName)`를 최근 등록 순서로 담는다.
`unlinkedAuthors`는 기획사가 없는 원문 공고를 작성자별로 묶은 `source`, `sourceAuthorId`(번호가 없으면 null이고 닉네임으로만 묶음),
`authorName`, `postCount`, `latestCreatedAt`를 공고가 많은 순서로 100명까지 담고, 자동 연결이 있는 작성자는 뺀다.

공개 목록·상세·공연사 공고 목록과 기획사 내 공고 목록의 공개 공고에서 `alertChatMembers`는 공고를 올린 시각(`postedAt`)까지 운영자가
마지막으로 적은 공고 알림 카카오톡 오픈채팅방 인원이다. 인기순 목록과 홈 ‘많이 본 공고’의 순위 및 조회수에는 `viewCount`만 쓴다.
그 외 공개 공고 카드와 상세, 기획사 내 공고 목록의 공개 중인 공고에는 오픈채팅방 확인 추정치와 실제 조회수 중 큰 값을 보여 준다.
응답의 `viewCount`는 항상 실제 조회수다. 처음 적기 전에 올라왔거나 `postedAt`이 null인 공고는 기록 전 인원 109명이다.
기획사 내 공고 목록에서 인원 이력 조회에 실패하면 `alertChatMembers`는 0이며 실측 조회수만 표시한다. 기획사의 올리기·수정
응답과 검토 전·숨김 공고에도 추정치를 사용하지 않으므로 이 값은 0이다. 이력 장애는 공고 저장에 영향을 주지 않는다.
`alert-chat-members` POST는 지금 인원(1~10,000)을 요청 시각으로 적고, 그 시각부터 올라오는 공고에만 적용한다. 이미 올라온 공고의
인원은 바뀌지 않으며 기록은 고치거나 지우지 않는다. 범위 밖이거나 빠진 값은 `400 INVALID_REQUEST`다. 응답과 GET의
`currentMemberCount`는 지금 적용하는 인원(기록이 없으면 109), `initialMemberCount`는 기록 전 인원, `history(id, memberCount, recordedAt)`는
최근 기록부터 100건이다. 적을 때마다 `admin_audit_logs`에 `ALERT_CHAT_MEMBERS_RECORDED`로 바뀌기 전·후 인원을 남긴다.

기획사 연결(`PATCH .../owner`)은 `ownerId`로 기획사 회원을 연결하고, null이면 연결을 끊는다. 기획사 정보가 없는 회원이면
`400 AUDITION_POST_INVALID_INPUT`이다. 연결된 기획사는 기획사 API로 이 공고를 고칠 수 있다. 원문에서 가져온 공고도 연결할 수 있다.

공연사 연결(`PATCH .../company`)은 `companyId`로 공연사를 연결하고, null이면 연결을 끊는다. 없는 공연사면 `400 AUDITION_POST_INVALID_INPUT`이다.
검토 전인 공연사도 연결할 수 있고 같은 공연사로 다시 보내면 기록하지 않는다. `AUDITION_POST_COMPANY_CHANGED`로 남긴다.

기획사 API는 자기가 올렸거나 운영자가 연결한 공고만 다룬다. 다른 기획사의 공고는 없는 공고처럼 `404 AUDITION_POST_NOT_FOUND`다.
목록 항목과 올리기·수정 응답 `ProducerAuditionPostResult`는 `id`, `category`, `title`, `deadlineText`, `closed`, `status`, `viewCount`,
`postedAt`, `alertChatMembers`, `createdAt`, `updatedAt`을 담는다. 목록은 검토 전·내린 공고도 포함해 최근 순 200건까지 반환한다.
올리기는 바로 `PUBLISHED`로 만들고 작성자를 기획사 이름으로 정한다. 요청에 작성자는 없다.
고치기는 작성자와 공개 상태를 바꾸지 않는다. 본문·첨부 규칙과 업로드는 운영자와 같고, 저장할 때
그 기획사가 올린 업로드만 확정한다. 올리기와 바뀐 항목이 있는 고치기는 커밋 뒤 공고 알림 Slack 채널로 알린다
(`YESULIN_SLACK_WEBHOOK_URL`, 없으면 로그만 남긴다). 알림 실패는 저장 결과에 영향을 주지 않는다.

## 공연사 — 22개

공고를 올린 극단·제작사·기획사의 공개 정보(`Company`)다. 기획사 계정과 따로 있다. 공개 API는 로그인 없이, 운영 API는 `ADMIN`만 호출한다.
`companyId`는 숫자 ID다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/companies/{companyId}` | 공개 | 없음 | `200 PublicCompanyResult` |
| GET | `/api/v1/public/companies/{companyId}/audition-posts` | 공개 | 없음 | `200 PublicCompanyAuditionPostsResponse(posts)` |
| POST | `/api/v1/public/companies/{companyId}/edit-requests/photo-uploads` | 공개 | `PrepareCompanyPhotoUploadRequest(contentType, size)` | `201 CompanyPhotoUploadResult` |
| POST | `/api/v1/admin/company-photos/uploads` | Admin | `PrepareCompanyPhotoUploadRequest(contentType, size)` | `201 CompanyPhotoUploadResult` |
| GET | `/api/v1/admin/company-edit-requests/{requestId}/photo` | Admin | 없음 | `200` 사진 바이트(`Cache-Control: no-store`) |
| POST | `/api/v1/public/companies/{companyId}/edit-requests` | 공개 | `CreateRequest(company: WriteCompanyRequest, changedFields, reason, contact?)` | `201 CreatedResponse(id)` |
| GET | `/api/v1/admin/kopis-companies?name=` | Admin | 없음 | `200 KopisCompanySearchResult(available, query, companies)` |
| GET | `/api/v1/admin/company-edit-requests` | Admin | 없음 | `200 PendingResponse(requests: AdminCompanyEditRequestResult[])` |
| POST | `/api/v1/admin/company-edit-requests/{requestId}/apply` | Admin | `ApplyCompanyEditRequest(company: WriteCompanyRequest, useRequestedPhoto, companyUpdatedAt)` | `200 AdminCompanyResult` |
| POST | `/api/v1/admin/company-edit-requests/{requestId}/reject` | Admin | 없음 | `204` |
| GET | `/api/v1/admin/companies` | Admin | 없음 | `200 AdminCompaniesResponse(companies)` |
| POST | `/api/v1/admin/companies` | Admin | `WriteCompanyRequest` | `201 AdminCompanyResult` |
| GET | `/api/v1/admin/companies/{companyId}` | Admin | 없음 | `200 AdminCompanyResult` |
| PUT | `/api/v1/admin/companies/{companyId}` | Admin | `WriteCompanyRequest` | `200 AdminCompanyResult` |
| PATCH | `/api/v1/admin/companies/{companyId}/status` | Admin | `ChangeCompanyStatusRequest(status: PUBLISHED/HIDDEN)` | `200 AdminCompanyResult` |
| GET | `/api/v1/admin/audition-posts/{postId}/company-profile` | Admin | 없음 | `200 AuditionPostCompanyProfile(company?, sharedByAuthor, suggestedName, sourceAuthorId?)` |
| PUT | `/api/v1/admin/audition-posts/{postId}/company-profile` | Admin | `SaveRequest(company: WriteCompanyRequest, publish)` | `200 AdminCompanyResult` |
| GET | `/api/v1/admin/audition-post-company-links` | Admin | 없음 | `200 AuditionPostCompanyAuthorOverview(authors, missingAuthorIdCount)` |
| POST | `/api/v1/admin/audition-post-company-links` | Admin | `LinkRequest(source, sourceAuthorId, companyId)` | `200 AuditionPostCompanyLinkResult` |
| POST | `/api/v1/admin/audition-post-company-links/companies` | Admin | `AuthorRequest(source, sourceAuthorId)` | `201 AuditionPostCompanyLinkResult` |
| POST | `/api/v1/admin/audition-post-company-links/companies/bulk` | Admin | 없음 | `200 BulkResult(createdCount)` |
| DELETE | `/api/v1/admin/audition-post-company-links/{linkId}` | Admin | 없음 | `204` |

`WriteCompanyRequest`는 `name`(필수, 100자), `representativeName`(50자), `representativeNamePublic`(공개 동의, 기본 false), `links`(http·https 주소 최대 3개, 각 500자, 빈 칸은 빼고 같은 주소는 한 번만), `foundedOn`(`YYYY-MM-DD`,
1900-01-01부터 한국 날짜로 오늘까지), `address(roadAddress, detailAddress, zonecode, latitude, longitude)`, `addressPublic`(상세 주소·지도 공개, 기본 false),
`region`(50자), `phone`(숫자로 시작하고 숫자·공백·괄호·`+`·`-` 7~30자), `description`(2000자), `history`(연혁, 2000자), `sourceNote`(운영자만 보는 정보 출처, 1000자)이다. 정보를 통째로 바꾸며, 빈 문자열이나 null인 항목은 지운다.
`address`가 null이거나 도로명주소가 비면 주소를 지운다. 위도·경도는 함께 보내거나 함께 비운다. 검증 오류는 `400 COMPANY_INVALID_INPUT`이다.

새 공연사는 `PENDING`이다. 상태 변경은 `PUBLISHED`와 `HIDDEN`만 받으며, 공개하거나 내린 공연사를 `PENDING`으로 되돌리면
`400 COMPANY_INVALID_INPUT`이다. `AdminCompanyResult`는 저장된 모든 항목과 `status`, `createdAt`, `updatedAt`을 담고 비운 항목은 null이다.
운영 목록은 최근 만든 200곳까지 준다. 생성·수정·상태 변경은 `admin_audit_logs`에 `COMPANY_CREATED`·`COMPANY_EDITED`·
`COMPANY_STATUS_CHANGED`로 남기며 정보 원문은 담지 않는다.

공개 API는 `PUBLISHED`인 공연사만 보여 주고, 없거나 공개 전·내린 공연사는 `404 COMPANY_NOT_FOUND`다. `PublicCompanyResult`는
`id`, `name`, `representativeName`, `links`, `foundedOn`, `location`, `address`, `phone`, `description`, `history`, `photoUrl`, `updatedAt`이다.
`photoUrl`은 대표 사진 공개 주소이고 없으면 null이며, 화면이 이름 첫 글자 이미지를 보인다. `CompanySummary`와 `AdminCompanyResult`에도 담는다.

대표 사진은 한 장이다. 브라우저가 사진을 긴 변 1600px JPEG로 줄인 뒤 `photo-uploads`/`company-photos/uploads`로 올릴 자리를 받고,
돌려받은 `url`·`method`·`headers`로 저장소에 바로 올린다. 형식은 `image/jpeg`·`image/png`·`image/webp`, 크기는 10MB까지이며 그 밖은
`400 COMPANY_INVALID_INPUT`이다. 운영자 업로드는 공개 경로라 `photoUrl`을 주고, `WriteCompanyRequest.photoUrl`로 확정한다.
`photoUrl`이 지금 사진이면 그대로, 이 운영자가 올린 사진이면 바꾸고, 비우면 지운다. 다른 주소나 다른 운영자의 업로드는 400이다.
수정 요청 업로드는 비공개 경로라 `uploadKey`만 주고, 요청의 `photoUploadKey`로 확정한다. 확정할 때 서버가 저장소의 형식·크기와
파일 앞부분(JPEG·PNG·WebP 서명)이 맞는지 확인하고, 다르면 400이다. 하루가 지나도록 확정하지 않은 업로드는 정리 작업이 지운다.
`representativeName`은 `representativeNamePublic`이 true일 때만, `address`는 `addressPublic`이 true일 때만 담고 아니면 null이다.
`sourceNote`는 공개 응답에 담지 않는다.
`location`은 주소가 있으면 도로명주소의 앞 두 단어(시·도와 시·군·구), 없으면 `region`이다. 지역은 공개 응답에 따로 담지 않는다.
공고 상세의 `company`(`CompanySummary`)는 `id`, `name`, `representativeName`, `links`, `foundedOn`, `location`만 담는다. 비운 항목은 null(링크는 빈 배열)이고 화면이 "비공개"로 보인다.
공연사 공고 목록은 그 공연사에 연결된 `PUBLISHED` 공고를 마감과 관계없이 원문 작성 최신순으로 30건까지 공개 목록 항목과 같은 모양으로 준다.

공고별 공연사 정보(`company-profile`)는 운영자가 공고 목록에서 공연사 정보를 바로 쓰는 API다. GET은 공고의 공연사, 없으면 같은 원문
작성자로 묶은 공연사(`sharedByAuthor=true`)를 주고, 둘 다 없으면 `company`가 null이며 `suggestedName`(원문 작성자 이름)을 준다.
PUT은 같은 순서로 찾은 공연사를 통째로 고치고, 없으면 `PENDING`으로 새로 만든다. 공고를 그 공연사에 연결하고, 원문 작성자 번호가
있고 그 작성자의 묶음 규칙이 없으면 규칙을 만들어 같은 작성자의 공연사 없는 공고와 이후 가져오는 공고에도 연결한다. `publish`면
저장하면서 `PUBLISHED`로 바꾸되 `HIDDEN`인 공연사는 내린 채로 둔다(운영자 화면은 항상 `true`로 보낸다). 없는 공고는 `404 AUDITION_POST_NOT_FOUND`다.

KOPIS 검색(`kopis-companies`)은 운영자가 공연사 정보를 쓸 때 처음 값을 찾는 API다. `name`에서 "(주)"·"㈜"·"주식회사"·"(사)" 같은
회사 형태 표시를 떼고 공연예술통합전산망 기획제작사 목록(`/openApi/restful/mnfct`, `entrpsnm`)을 최대 10건 찾는다. 뗀 이름이 2자보다
짧으면 부르지 않고 빈 목록을 준다. `companies` 항목은 `kopisId`(mt30id), `name`, `genre`, `phone`, `homepage`(relateurl),
`recentWorks`(최근 작품 최대 5개)이며 빈 값은 null이다. 인증키 `KOPIS_API_KEY`가 없거나 KOPIS가 응답하지 않거나 `returncode`로 오류(결과 없음 `04` 제외)를 돌려주면 오류 대신
`available=false`와 빈 목록을 준다. KOPIS는 짧은 시간에 여러 번 부르면 막으므로 같은 이름의 결과를 12시간 기억한다. 저장은 하지 않는다.

정보 수정 요청(`edit-requests`)은 공개된 공연사 화면에서 로그인 없이 누구나 보낸다. 공개 전이거나 내린 공연사는
`404 COMPANY_NOT_FOUND`다. `company`는 요청한 정보 전체이며 `WriteCompanyRequest`와 같은 규칙으로 검사하고 `sourceNote`는 무시한다.
`changedFields`는 요청자가 바꾼 항목(`NAME`, `REPRESENTATIVE_NAME`, `LINKS`, `FOUNDED_ON`, `ADDRESS`, `REGION`, `PHONE`, `DESCRIPTION`,
`HISTORY`)으로 하나 이상이어야 한다. 대표자 이름은 공개 동의, 주소는 상세 주소 공개까지 함께 묶는다. `reason`은 필수(1000자),
`contact`는 선택(100자)이다. `changedFields`에 `PHOTO`가 있으면 `photoUploadKey`의 사진으로 바꿔 달라는 뜻이고, 키가 없으면
사진을 지워 달라는 뜻이다. 저장 뒤 공고 알림 Slack 채널로 공연사 이름·사유 앞 200자·운영자 화면 주소를 알리며 연락처는 보내지 않는다.
운영자 목록은 처리하지 않은 요청을 최근 순으로 100건까지 `id`, 지금 정보 `company`(`AdminCompanyResult`), 요청 정보 `proposal`(사진은
`photoAttached`로만 알리고 `GET .../{requestId}/photo`로 본다),
`changedFields`, `reason`, `contact`, `createdAt`으로 준다. 운영자 화면은 바꾼 항목만 요청 값으로 덮어쓴 정보를 다듬어 `apply`로 보내며,
서버는 받은 정보로 공연사를 통째로 고치고 공개 상태는 그대로 둔다.
`useRequestedPhoto`면 요청 사진을 공개 경로로 복사해 대표 사진으로 쓰고, 아니면 `company.photoUrl`을 운영자 편집과 같이 쓴다.
적용·반려하면 비공개 요청 사진을 커밋 뒤 지운다.
정보는 통째로 저장하므로 `companyUpdatedAt`에 운영자가 본 공연사 정보의 `updatedAt`을 보낸다. 그 사이 다른 요청 적용이나 편집으로
공연사가 바뀌었으면 오래된 정보로 덮어쓰지 않고 `409 COMPANY_CHANGED`로 거절하며, 요청은 처리하지 않은 채 남는다. 적용·반려하면 연락처를 지우고, 이미 처리한 요청은
`409 COMPANY_EDIT_REQUEST_RESOLVED`, 없는 요청은 `404 COMPANY_EDIT_REQUEST_NOT_FOUND`다. 감사 로그는 `COMPANY_EDITED`와
`COMPANY_EDIT_REQUEST_APPLIED`·`COMPANY_EDIT_REQUEST_REJECTED`로 남기며 요청 내용과 연락처는 담지 않는다.

작성자별 묶기(`audition-post-company-links`)는 원문 작성자(`source`, `sourceAuthorId`=OTR 회원 번호)를 공연사로 묶는 규칙이다.
`authors`는 원문 공고(`externalId`가 있는 공고)를 번호별로, 번호가 없으면 닉네임별로 묶어 `source`, `sourceAuthorId`(없으면 null),
`authorName`(최근 닉네임), `postCount`, `companylessCount`, `latestCreatedAt`, `linkId`·`companyId`·`companyName`(묶지 않았으면 null)을
묶지 않은 작성자 먼저, 공고가 많은 순서로 500명까지 담는다. 번호가 없는 작성자는 묶을 수 없고, `missingAuthorIdCount`만큼 남은 공고는
`POST /api/v1/admin/audition-post-author-links/fills`로 번호를 먼저 읽는다(읽을 때 묶음 규칙이 있으면 공연사도 연결한다).
POST는 작성자를 공연사에 묶고 그 작성자의 공연사 없는 공고를 연결한다. 이미 다른 공연사에 묶여 있으면 규칙을 옮기고 예전 공연사에
연결됐던 그 작성자의 공고도 함께 옮긴다. `connectedPostCount`는 이번에 연결하거나 옮긴 공고 수다. `companies`는 작성자의 최근
닉네임으로 `PENDING` 공연사를 만들고 묶으며, `bulk`는 번호가 있고 묶지 않은 모든 작성자에 같은 일을 작성자마다 따로 저장한다.
공고가 없는 작성자, 없는 공연사, 이미 묶은 작성자에게 공연사 만들기는 `400 AUDITION_POST_INVALID_INPUT`이다. DELETE는 규칙만 지우고
이미 연결된 공고는 그대로 둔다. 이후 가져오는 공고는 기획사 자동 연결과 함께 묶음 규칙으로 공연사가 없는 공고에 공연사를 연결한다.
`admin_audit_logs`에 `AUDITION_POST_COMPANY_AUTHOR_LINKED`·`AUDITION_POST_COMPANY_AUTHOR_UNLINKED`로 남긴다.

## 회원 프로필 점검 신청 — 3개

`/api/v1/events/{eventId}/profile-review-registrations` 아래의 회원 API다. 세션의 `ACTIVE` 회원
(`APPLICANT` 또는 `PRODUCER`)만 사용한다. 쓰기에는 CSRF 헤더가 필요하다.
관리자가 공개한 점검 행사에서만 새 접수를 받는다. 공개 글의 상세는 로그인 없이 조회할 수 있다.

| Method | 하위 경로 | Request | Response |
| --- | --- | --- | --- |
| POST | `/pdf-uploads` | `originalFilename`, `contentType`, `size`, `noticeVersion`, `noticeEndsOn`, `noticeTransfer`, `privacyAgreed`, `aiReviewAgreed`, `overseasTransferAgreed` | 201 · `uploadKey`, `url`, `method`, `headers`, `expiresAt`, `noticeVersion` |
| POST | 기본 경로 | `uploadKey`, `name`, `phone`, `email`, `noticeVersion`, `noticeEndsOn`, `noticeTransfer`, `privacyAgreed`, `aiReviewAgreed`, `overseasTransferAgreed`, 선택 `improvementAgreed` | 201 · `id`, `createdAt` |
| GET | `/me` | 없음 | 200 · 본인의 `id`, `createdAt` 또는 미신청이면 두 값 모두 null |

- 파일 하나의 이름(255자 이내, .pdf), `application/pdf`, 1~26,214,400바이트를 보낸다. 발급된 헤더 그대로
  기한 안에 비공개 URL에 PUT하고 같은 기한 안에 최종 신청한다. PUT 성공만으로 신청이 끝나지 않는다.
- 회원당 모든 점검 행사를 합쳐 미확정 업로드 키를 최대 5개까지 보유할 수 있다. 전송 전이거나 서명이 만료된 키와
  정리 대기 중인 키도 포함한다. 접수 확정 또는 [임시 파일 정리](storage.md#이벤트-프로필-점검-pdf)가 끝나면 한 자리가 빈다.
  한도에 도달하면 새 키 발급만 429 `EVENT_PDF_UPLOAD_LIMIT`으로 거절한다. 이미 발급받은 유효한 키로는 신청할 수 있다.
- 이름은 50자 이내, 국내 휴대폰 번호는 하이픈 없이도 입력 가능하며 이메일은 254자 이내다.
  고지 버전은 `profile-review-v2`다. 개인정보 수집·이용, AI 점검, 국외 이전은 각각 JSON 불리언 true여야 한다.
  PDF 인식·점검 품질 개선은 선택 사항이다. 명시적인 true만 동의로 기록한다. 문자열이나 숫자를 참으로 변환하지 않는다.
- 업로드 주소 발급과 최종 신청에서 각각 세 동의와 고지 내용을 확인한다. 발급에는 연락처나 품질 개선 선택을 보내지 않는다.
  신청자가 확인한 공개 상세의 `endsOn`(한국 날짜)과 `profileReviewTransfer`(아래 두 문자열)를 각각 `noticeEndsOn`과
  `noticeTransfer`로 보낸다. 필수 날짜·객체 누락이나 국가·기간이 공백이면 400 `INVALID_REQUEST`, 접수 가능한 행사에서 고지한 종료일 또는
  이전 조건이 현재 값과 다르면 409 `EVENT_CHANGED`다. 새 내용을 읽고 다시 신청한다. 이전 버전으로 새 접수를 받지 않는다.
- 세 요청 모두 신청서 진입 당시 회원 번호를 `X-Expected-Member-Id` 헤더에 한 번 보낸다.
  값은 선행 0 없는 양의 10진 정수(최대 9223372036854775807)다. 누락·중복·형식 오류는 400 `INVALID_REQUEST`다.
  로그인·권한 확인 후 세션 회원과 다르면 발급·접수·본인 조회 전에 409 `EVENT_MEMBER_CHANGED`로 거절한다.
  헤더는 일치 여부만 검증하며 실제 조회·저장에는 세션 회원 번호를 사용한다. 저장소 PUT에는 보내지 않는다.
- 신청서 연락처를 자동 입력할 때는 [프로필 조회 회원 확인](#프로필-조회-회원-확인)을 사용한다.
- 미인증 401, 관리자·비활성 403, 일반 행사·비공개 점검 글 404 `EVENT_NOT_FOUND`다. 접수 이력이 있는
  본인은 마감·숨김 뒤에도 /me로 확인한다. 다른 사람의 연락처나 파일 주소는 제공하지 않는다.
- 형식 오류는 400 `INVALID_REQUEST`, 연락처·동의·파일 검증 실패와 타인·타 행사·만료 키는 400
  `EVENT_INVALID_INPUT`이다. 문서나 첫 페이지 구조를 열 수 없으면 신청 횟수를 차감하지 않으며
  발급 한도 내에서 새 키로 정상 PDF를 올려 다시 신청할 수 있다. [PDF 확인](storage.md#이벤트-프로필-점검-pdf) 중 저장소 장애·
  처리량 초과·시간 초과는 502 `EVENT_PDF_UNAVAILABLE`로 기한 내에 같은 키로 재시도할 수 있다.
  마감·정원 초과는 409 `EVENT_REGISTRATION_CLOSED`, 기존 접수는 409 `EVENT_REGISTRATION_DUPLICATE`다.
  최종 응답을 받지 못한 경우 본인 접수를 먼저 조회한다.

## 관리자 프로필 점검 신청 — 3개

`/api/v1/admin/events/{eventId}/profile-review-registrations` 아래의 `ADMIN` 전용 GET 요청이다.
점검 유형의 초안·숨김 글도 조회할 수 있다. 성공 응답은 `Cache-Control: no-store`로 전송한다.

| 경로 | 200 응답 |
| --- | --- |
| 기본 경로 | `registrations`(접수 번호 오름차순), `averageSizeBytes`(산술평균, 접수 0건이면 null), `improvements`(분리 보관 중인 개선 동의 배열) |
| `/{registrationId}/pdf` | `application/pdf` 첨부 파일 `profile-{registrationId}.pdf` |
| `/archive` | `application/zip` 첨부 파일 `profiles-event-{eventId}.zip`에 같은 이름의 개별 PDF 전체 |

- `registrations`의 각 항목은 `id`, `name`, `phone`, `email`, `createdAt`, `sizeBytes`, `noticeVersion`,
  `privacyAgreedAt`, `aiReviewAgreedAt`, `overseasTransferAgreedAt`, `improvementAgreedAt`과
  기본 자료·품질 개선용 PDF 각각의 접근 종료 시각 `retentionExpiresAt`, `improvementExpiresAt`을 담는다(UTC ISO 8601).
  v1의 추가 시각과 개선 미동의자의 개선 시각·기한은 null이다. 회원 번호와 저장소 키는 내리지 않는다.
- `agreedTransfer`는 신청 당시 동의한 이전 국가(`countries`)와 수령자의 보유 기간(`retentionPeriod`)이다.
  국외 이전 동의 시각이나 유효한 두 항목이 없으면 null이다. `transferCurrent`는 고지 버전이 현재와 같고
  그때 동의한 두 항목이 모두 현재 유효한 운영 설정과 일치할 때만 true다. 기존 기록을 현재 설정으로 채우지 않는다.
  불일치 시 외부 전송은 보류하며 점검용 파일을 내려받는 관리자 권한과 구분한다.
- [기본 보관 기간](storage.md#이벤트-프로필-점검-pdf)이 지나면 정리 작업 전에도 본인 조회·가져오기·관리자 명단·
  개별 다운로드·전체 ZIP·평균에서 제외한다. 품질 개선 동의자도 동일하다. 이미 시작된 전송은 소급 취소하지 않는다.
- `improvements`는 분리 후 파일 파기까지 해당 행사의 `registrationId` 오름차순으로 제공한다.
  각 항목에는 접수 번호 외에 `noticeVersion`, `improvementAgreedAt`, `improvementExpiresAt`, `usable`만 있다.
  고지 버전·동의 시각·기한이 없거나 유효하지 않은 경우, 철회·만료·삭제 재시도 중이거나 정리 예약이 원래 기한과 다르면
  `usable=false`다. 확인할 행이 없으면 빈 배열이다. 이 정보로 일반 신청자나 파일에 접근할 수 없다.
- 미인증 401, 관리자 외 403, 없는 행사·다른 행사 유형 404 `EVENT_NOT_FOUND`다.
  해당 행사에 없는 접수 번호나 0건 ZIP은 404 `EVENT_REGISTRATION_NOT_FOUND`다.
- [저장소에서 파일을 확인](storage.md#이벤트-프로필-점검-pdf)할 수 없으면 전송 시작 전에는
  `X-Request-Id`를 유지한 502 `EVENT_PDF_UNAVAILABLE` JSON을 반환한다. ZIP 전송이 시작된 뒤에는
  이미 보낸 200 상태를 바꿀 수 없어 요청 로그에 같은 오류 코드를 남기고, 오류 본문과 ZIP 종료 레코드는 쓰지 않는다.
  클라이언트는 종료 레코드가 없는 ZIP을 폐기하고 전체를 다시 요청한다.

## 이벤트 — 19개

운영자가 쓰는 이벤트 글(`Event`)과 메인 상단 이벤트 배너다. 공개 API는 로그인 없이, 운영 API는 `ADMIN`만 호출한다. `eventId`는 숫자 ID다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/events` | 공개 | 없음 | `200 PublicEventsResponse(events: PublicEventSummaryResult[])` |
| GET | `/api/v1/public/events/{eventId}` | 공개 | 없음 | `200 PublicEventResult` |
| GET | `/api/v1/public/events/banners` | 공개 | 없음 | `200 EventBannersResponse(banners: EventBannerResult[])` |
| POST | `/api/v1/admin/event-images/uploads` | Admin | `PrepareEventImageUploadRequest(contentType, size)` | `201 EventImageUploadResult(url, method, headers, expiresAt, imageUrl)` |
| GET | `/api/v1/admin/events` | Admin | 없음 | `200 AdminEventsResponse(events)` |
| POST | `/api/v1/admin/events` | Admin | 일반·외부 `WriteEventRequest` | `201 AdminEventResult` |
| POST | `/api/v1/admin/events/profile-review` | Admin | 점검 `WriteEventRequest` | `201 AdminEventResult` |
| GET | `/api/v1/admin/events/{eventId}` | Admin | 없음 | `200 AdminEventResult` |
| PUT | `/api/v1/admin/events/{eventId}` | Admin | 일반·외부 `WriteEventRequest` | `200 AdminEventResult` |
| PUT | `/api/v1/admin/events/{eventId}/profile-review` | Admin | 점검 `WriteEventRequest` | `200 AdminEventResult` |
| PATCH | `/api/v1/admin/events/{eventId}/status` | Admin | `ChangeEventStatusRequest(status: PUBLISHED/HIDDEN, expectedUpdatedAt)` | `200 AdminEventResult` |
| DELETE | `/api/v1/admin/events/{eventId}` | Admin | 쿼리 `expectedUpdatedAt` | `204` |
| POST | `/api/v1/public/events/{eventId}/registrations/photo-uploads` | 공개 | `PreparePhotoUploadRequest(contentType, size)` | `201 EventRegistrationPhotoUploadResult(url, method, headers, expiresAt, uploadKey)` |
| POST | `/api/v1/public/events/{eventId}/registrations` | 공개 | `RegisterRequest` | `201 CreatedResponse(id)` |
| GET | `/api/v1/admin/events/{eventId}/registrations` | Admin | 없음 | `200 AdminEventRegistrationsResponse(registrations)` |
| GET | `/api/v1/admin/events/{eventId}/registrations/business-card-archive` | Admin | 없음 | `200 application/zip` |
| DELETE | `/api/v1/admin/events/{eventId}/registrations/{registrationId}` | Admin | 없음 | `204` |
| PATCH | `/api/v1/admin/events/{eventId}/registration-status` | Admin | `{ closed: boolean }` | `200 AdminEventResult` |
| PATCH | `/api/v1/admin/events/{eventId}/registrations/{registrationId}/payment-status` | Admin | `{ paymentStatus: PENDING 또는 CONFIRMED }` | `200 AdminEventRegistrationResult` |

`WriteEventRequest`, 운영 목록·상세와 공개 상세는 `registrationType`으로 신청 방식을 구분한다.

| registrationType | registrationEnabled 응답 | 동작 |
| --- | --- | --- |
| `EXTERNAL` | false | 외부 링크를 열고, 주소를 비우면 신청 버튼을 숨긴다. |
| `GENERAL` | true | 기존 비회원 참가 신청서와 선택형 무료 명함을 사용한다. |
| `PROFILE_REVIEW` | false | 공개 후 회원 전용 경로로 접수한다. 정원·안내는 유지하고 외부 주소·명함 마감·확인 팝업·계좌는 지운다. |

요청의 명시적 유형이 `registrationEnabled`보다 우선한다. 유형이 없는 기존 요청은 이 값이 true면 `GENERAL`, false면 `EXTERNAL`로 해석한다.
점검 저장은 `/profile-review`가 붙은 두 경로에서만 가능하며 요청에 `registrationType=PROFILE_REVIEW`가 필요하다.
점검 글을 일반·외부로 전환할 때는 일반 수정 경로에 새 유형을 명시한다. 경로와 유형이 맞지 않거나 점검 글을 수정하면서 유형을 생략하면
`400 EVENT_INVALID_INPUT`이다. 두 불리언 `registrationEnabled`와 `registrationConfirmationEnabled` 자체가 빠지면 `400 INVALID_REQUEST`다.

점검과 다른 유형 사이의 전환은 공개 중이거나 기존 신청이 있으면 양방향 모두 거절한다.
분리 보관한 개선용 PDF가 남아 있는 점검 글의 유형 변경도 `400 EVENT_INVALID_INPUT`으로 거절한다.
점검 유형을 유지하면 공개 이후나 접수가 있는 상태에도 내용·정원·안내를 수정할 수 있다.
동의 v2로 접수가 확정될 때마다 해당 행사에 허용할 마지막 종료일을 현재 한도와 신청 당시 종료일 + 30일 중
이른 날짜로 정한다. 한도를 넘긴 종료일로 점검 글을 수정하면 `400 EVENT_INVALID_INPUT`과 허용 날짜를 반환한다.
종료일을 비우거나 숨김·재개·자료 파기를 거쳐도 한도는 남는다. 더 긴 기간은 새 행사로 접수한다.
점검 행사는 공개 후에도 `registrationEnabled=false`, `businessCardOpen=false`다. 회원 접수 가능 여부는
`registrationType=PROFILE_REVIEW`와 `registrationOpen`으로 확인한다. 공개 상세의 `profileReviewTransfer`는
점검 행사에 설정한 국외 이전 국가(`countries`)와 수령자의 보유·이용 기간(`retentionPeriod`)이다. 그 외에는 null이다.
두 값 중 하나라도 비거나 잘못됐거나 종료일이 없거나 9998-12-30을 넘으면 공개 글은 유지하되 모집 중 상태를
`DISABLED`로 표시하고 신규 발급과 접수를 막는다. 기존 접수 확인은 유지한다. 점검 행사에 대한 일반 신청·명함 사진 준비는
공개 여부에 관계없이 `404 EVENT_NOT_FOUND`다.

`WriteEventRequest`는 `title`(필수, 100자), `summary`(목록 소개, 200자), `body`(필수 개요, 대표 이미지 옆에 보이는 자유 형식 텍스트, 줄바꿈 유지, 2000자),
`registrationCapacity`(관계자·배우(일반 참가자 포함) 합산 총정원, null은 무제한, 1명 이상의 정수),
`startsOn`·`endsOn`(`YYYY-MM-DD`, 종료일이 시작일보다 앞서면 400), `applyUrl`(http·https 주소, 500자), `applyLabel`(신청 버튼 문구,
30자, `applyUrl`도 참가 신청서도 없으면 지운다), `registrationEnabled`(기존 내부 신청서 사용 여부),
`registrationNotice`(참가 신청서 위에 보일 보증금·계좌 같은 안내, 줄바꿈을 살린 2000자, 신청서를 끄면 지운다),
`registrationConfirmationEnabled`(기본 false, 신청 전 확인 팝업 사용), `registrationConfirmationMessage`(팝업 안내, 줄바꿈 유지, 2000자,
팝업을 켜면 필수이며 공백만 있는 값은 거절한다. 팝업이나 참가 신청서를 끄면 내용을 지운다),
`businessCardClosesAt`(배우의 프로필 명함 제작 희망을 받는 마감 시각, ISO-8601, 비우면 신청 기간 내내 받고 신청서를 끄면 지운다), `coverImageUrl`(대표 이미지), `detailBody`(선택적 하단 상세 설명, 줄바꿈 유지, 2000자),
`detailImageUrls`(선택적 하단 상세 이미지 주소 배열, 순서 유지, 최대 10장, 빈 주소·중복 거절), `banner(enabled, desktopImageUrl, mobileImageUrl, alt, endsOn, order)`다.
`detailBody`와 `detailImageUrls`는 각각 독립적이라 설명만 또는 이미지만 등록할 수 있다. 상세 이미지 배열을 생략하거나 null·빈 배열로 보내면 모두 지운다.
이미지는 기존 이벤트 이미지 업로드 API로 올리며, 이 이벤트에서 이미 쓰는 주소 또는 해당 운영자가 새로 올린 주소만 확정한다.
글을 통째로 바꾸며 빈 문자열이나 null인 항목은 지우고, `banner`가 null이면 배너를 끈다. 배너를 켜려면 PC·모바일 배너 이미지와 `alt`(200자)가
모두 있어야 한다. `banner.endsOn`은 이 날(한국 날짜)까지 노출하고 비우면 내릴 때까지 노출한다. `order`는 0~99이고 작은 순서가 먼저다.
검증 오류는 `400 EVENT_INVALID_INPUT`이다.

새 글은 `PENDING`이다. 상태 변경은 `PUBLISHED`와 `HIDDEN`만 받으며, 공개하거나 내린 글을 `PENDING`으로 되돌리면 400이다.
`AdminEventResult`는 저장된 모든 항목(`detailBody`, `detailImageUrls` 포함)과 이미지 공개 주소(`coverImageUrl`, `banner.desktopImageUrl`, `banner.mobileImageUrl`),
지금 메인 배너에 보이는지(`bannerVisible`, 아래 배너 API와 같은 기준이라 5개 제한에 밀린 글은 false), `phase`, `status`, `createdAt`, `updatedAt`을 담는다. 운영 목록은 최근 만든 200건까지 준다.
관리자 응답의 `hasRetainedImprovements`는 해당 점검 행사에 분리된 개선용 PDF가 남아 있는지 나타낸다.
삭제 재시도 중에도 true다. 정원과 신청 수에 더하지 않고 공개 목록·상세에는 제공하지 않는다.
공개·숨김은 JSON 본문에, 삭제는 쿼리에 운영자가 확인한 `updatedAt`을 정밀도 손실 없이 `expectedUpdatedAt`(ISO 8601)으로 보낸다.
기존 일반·외부 요청은 생략할 수 있다. 점검 행사에서 누락되거나 어느 유형이든 전송한 시각이 최신 값과 다르면
`409 EVENT_CHANGED`다. 최신 값을 보내도 점검 행사가 공개 중이거나 일반·점검 신청 또는 분리 보관한 개선용 PDF가 있으면 삭제 시 같은 오류를 반환한다.
충돌 시 최신 설정과 신청 현황을 다시 확인한다. 삭제가 허용되면 글과 일반 참가 신청을 지우고 대표·상세·배너 이미지·신청 사진은 커밋 뒤 저장소에서 지운다. 같은 이벤트의 다른 이미지 위치에서 계속 쓰는 객체는 수정 시 지우지 않는다.
없는 글은 `404 EVENT_NOT_FOUND`다. 생성·수정·상태 변경·삭제는 `admin_audit_logs`에 `EVENT_CREATED`·`EVENT_EDITED`·
`EVENT_STATUS_CHANGED`·`EVENT_DELETED`로 남기며 글 원문은 담지 않는다.

공개 목록·상세는 `PUBLISHED` 글만 보여 주고, 없거나 공개 전·내린 글은 `404 EVENT_NOT_FOUND`다. 목록은 최근 만든 순으로 100건까지
`id`, `title`, `summary`, `startsOn`, `endsOn`, `phase`, `coverImageUrl`, `registrationStatus`를 준다. 상세는 여기에 `body`(개요), `detailBody`, `detailImageUrls`(등록 순서), `applyUrl`, `applyLabel`,
`registrationType`, `registrationEnabled`, `registrationOpen`(지금 참가 신청을 받는지), `registrationNotice`, `businessCardClosesAt`,
`businessCardOpen`(참가 신청을 받는 중이고 명함 제작 마감 시각 전인지)을 더한다. 운영 결과도 `registrationType`, `registrationEnabled`,
`registrationNotice`, `businessCardClosesAt`, `registrationConfirmationEnabled`, `registrationConfirmationMessage`를 준다.
공개 상세도 팝업 설정 두 필드를 포함한다. 팝업은 입력 검사를 통과한 뒤 표시하며 최종 확인 전에는 신청을 보내지 않는다.
`phase`는 한국 날짜로 시작일 전이면 `UPCOMING`, 종료일이 지났으면 `ENDED`, 나머지(기간을 비운 글 포함)는 `ONGOING`이다.
배너 API는 `PUBLISHED`이고 배너를 켰으며 노출 종료일이 지나지 않은 글을 `order` 순(같으면 최근 글 먼저)으로 5개까지
`eventId`, `title`, `alt`, `desktopImageUrl`, `mobileImageUrl`로 준다. 화면은 이 배너를 고정 배너 앞에 넣고 누르면 이벤트 상세로 간다.

이미지는 대표 이미지와 PC(3.2:1)·모바일(4:3) 배너 세 자리다. 배너는 이미지 안에 글자가 있어 브라우저가 줄이지 않고 원본을
`event-images/uploads`로 올릴 자리를 받아 저장소에 바로 올린다. 형식은 `image/jpeg`·`image/png`·`image/webp`, 크기는 5MB까지이며 그 밖은
400이다. 공개 경로(`public/files/events/...`)라 `imageUrl`을 주고, 글을 저장할 때 이 주소로 확정한다. 각 이미지 주소가 지금 이미지면
그대로, 이 운영자가 올린 이미지면 바꾸고, 비우면 지운다. 다른 주소나 다른 운영자의 업로드, 형식·크기·파일 앞부분(JPEG·PNG·WebP 서명)이
다른 업로드는 400이다. 바꾸거나 지운 이미지는 커밋 뒤 저장소에서 지우고, 하루가 지나도록 확정하지 않은 업로드는 매일 04:50(한국 시간)
정리 작업이 지운다.

### 이벤트 참가 신청

`GENERAL` 이벤트는 로그인 없이 예술in 참가 신청서로 신청을 받는다. 신규 신청은 공개했고 참가 신청서를 켰으며 한국 날짜로
종료일이 지나지 않은 이벤트만 받는다. 공개하지 않은 이벤트는 `404 EVENT_NOT_FOUND`, 신청서를 끄거나 종료일이 지난 이벤트는
`409 EVENT_REGISTRATION_CLOSED`다. 명함 제작 마감 시각이 지나면 참가 신청은 계속 받되, 신규 명함 희망 신청과 명함 사진 업로드는
`409 EVENT_BUSINESS_CARD_CLOSED`다. 쓰기 요청은 CSRF 헤더가 필요하다.
명함 사진 검증 시간 초과 또는 일시적인 저장소 오류가 계속되면 해당 시도에서는 새로 저장하지 않는다.
요청 번호가 있으면 그 사이 접수된 신청을 다시 대조한다. 같은 내용이면 최초 ID를 담은 201, 유효한 내용이 다르면
409 충돌이다. 해당 신청이 없거나 요청 번호를 보내지 않으면 `502 EVENT_PHOTO_UNAVAILABLE`을 반환한다.
미확정 사진이 유효하면 같은 사진 키로 다시 신청할 수 있다.

최종 신청 POST의 JSON 본문에 선택 필드 `requestId`를 보낼 수 있다. 생략 또는 null은 종전과 같이 처리한다.
하이픈을 포함한 UUID v4 문자열만 허용한다. 대소문자는 구분하지 않는다. 빈 값·형식·버전·variant 오류는
`400 INVALID_REQUEST`다. 매 전송의 추적 헤더 `X-Request-Id`, 사진 업로드 키와는 별개다.

- CSRF·입력 검증과 공개 여부·개인정보 동의는 재시도에도 필요하다. 숨김·삭제된 이벤트는 `404 EVENT_NOT_FOUND`다.
- 같은 이벤트에 같은 요청 번호의 신청이 남아 있으면 저장한 신청 내용과 대조한다. 일치하면 처음과 동일한
  `201 {"id":42}` 형식으로 최초 신청 ID를 반환한다. 모집·명함 마감 후에도 사진을 다시 요구하거나 자리를 차감하지 않는다.
- 이름 등 문자열 양끝 공백과 휴대폰 표기는 저장 규칙대로 정리한다. 신청 구분에 따라 저장하지 않는 칸은 무시한다.
  명함의 사진 키는 정확히 같아야 하고 활동 분야는 집합으로, 경력은 순서대로 비교한다. 유효한 신청 내용이 다르면
  `409 EVENT_REGISTRATION_REQUEST_MISMATCH`다. 이전 신청 ID·내용을 응답에 담지 않는다.
- 같은 요청 번호의 신청이 없으면 그 시점의 신규 접수 조건을 적용한다. 운영자가 신청을 삭제하면 요청 번호도 사라진다.
  뒤늦은 일반 신청 재전송은 새 접수가 될 수 있다. 소비한 사진 키는 다시 사용할 수 없다.

`RegisterRequest`는 `participantType`(`ACTOR` 배우/일반 참가자·`PRODUCER` 관계자), `name`(50자), `phone`(`010-1234-5678`, 숫자만 적어도 같은 형식으로 정리),
`affiliation`(공연사 관계자만 필수인 소속, 100자), `currentWork`(공연사 관계자만 필수인 지금 하고 계신 일, 500자), `businessCardRequested`(배우가 프로필 명함 제작을 희망하는지),
`privacyAgreed`(true 필수)다. 명함을 희망한 배우는 명함에 들어갈 `email`(254자), 선택적인 `snsPlatform`(`INSTAGRAM`·`THREADS`·`YOUTUBE`)과
`snsHandle`(계정명 또는 채널명, 20자 이내, URL 불가), `birthDate`(미래 날짜 불가),
`photoUploadKey`, `activityFields`(하나 이상, `THEATER`·`MUSICAL`·`MEDIA`·`YOUTUBE`·`OTHER`), `otherActivity`(`OTHER`를 고르면 필수, 50자),
`noCareer`(신입이라 경력 없음), `careers`(`noCareer`가 아니면 1~10줄, 각 `performedMonth`(`YYYY-MM`)·`workTitle`(100자)·`role`(선택, 50자).
`noCareer`면 비워야 한다), `intro`(뒷면 한 줄 소개, 선택, 40자)를 더 적는다. 휴대폰 번호는 명함에 넣지 않는다. 구분에 맞지 않는 칸과 명함을 원하지 않는 배우의 명함 정보는
저장하지 않는다. SNS 유형과 계정명은 함께 입력하거나 둘 다 비운다. 예전 신청의 긴 SNS 값은 보존하고 유형을 추정해 채우지 않는다.
신규 접수 가능 상태에서 같은 이벤트에 같은 휴대폰 번호로 새로 신청하면 `409 EVENT_REGISTRATION_DUPLICATE`다.
도메인 입력 검증 오류는 `400 EVENT_INVALID_INPUT`이다. 신청 저장 중 기존 요청이나 휴대폰 중복으로 확인할 수 없는
DB 무결성 오류는 `500 EVENT_REGISTRATION_SAVE_FAILED`다. 해당 신청과 임시 사진 키 소비는 함께 롤백된다.
신청 화면은 입력과 사진을 유지하고, 사용자가 다시 제출할 때 유효한 키를 그대로 보낸다.
응답을 받지 못한 경우에는 이 오류를 가정하지 않는다.

명함을 희망한 배우는 먼저 `photo-uploads`로 비공개 경로(`private/event-registration-photos/...`)에 올릴 자리를 받아 저장소에 바로 올린 뒤, 받은 `uploadKey`를
신청에 담는다. 새 명함 사진의 PUT에는 응답의 `headers`(`Content-Type`, `If-None-Match: *`)를 그대로 보낸다.
기존 객체가 있으면 덮어쓸 수 없다. 전송 결과를 모르는 네트워크 오류나 저장소의 409·412는 새 주소를 받아 같은 사진을 한 번만 다시 전송한다.
PUT 성공을 확인한 키만 사용한다. 최종 신청의 409나 사진 검증 502에는 이 PUT 재시도 규칙을 적용하지 않는다.
형식·크기·파일 앞부분 기준은 이벤트 이미지와 같다(JPEG·PNG·WebP, 5MB). 신청할 때 올라온 사진을 확인해 한 번만 확정하고,
하루가 지나도록 확정하지 않은 업로드는 매일 04:55(한국 시간) 정리 작업이 지운다.

운영 목록은 이벤트의 신청을 먼저 온 순서로 주며, 배우 사진은 잠깐 열리는 내려받기 주소(`photoUrl`)로 주고, 명함 희망 여부(`businessCardRequested`)와
SNS 유형(`snsPlatform`, 기존 신청은 null 가능)과 관계자의 지금 하는 일(`currentWork`, 기존 신청은 null)을 함께 준다. 명함 자료 내려받기의 JSON과 CSV에도 SNS 유형을 포함한다. 분야는 위 순서대로,
경력은 적은 순서대로 준다. 없는 이벤트는 `404 EVENT_NOT_FOUND`다.
신청 삭제는 되돌릴 수 없고 사진도 커밋 뒤 저장소에서 지우며, `admin_audit_logs`에 `EVENT_REGISTRATION_DELETED`로 남기되 신청 내용은 담지 않는다.
이 이벤트에 없는 신청은 `404 EVENT_REGISTRATION_NOT_FOUND`다. 이벤트를 지우면 받은 신청과 사진도 함께 지운다.

참가 신청은 입금 여부와 무관하게 접수 완료 순으로 총정원을 차지한다. 정원 도달·수동 마감·기간 종료 후 신규 접수와 사진 업로드는
`409 EVENT_REGISTRATION_CLOSED`로 거절한다. 기존 신청과 안내는 유지한다. 정원 축소 시 기존 신청을 지우지 않는다.
관리자·공개 상세는 `registrationCapacity`, `registrationCount`, `registrationClosed`, `registrationStatus`를 포함한다.
공개 목록도 `registrationStatus`를 포함하며 값은 `OPEN`·`CLOSED`(수동)·`FULL`(정원 도달)·`ENDED`·`DISABLED`다.
`registrationOpen`은 이 상태가 OPEN일 때만 true다. 공개 여부·종료일·수동 마감·정원 순으로 판정한다.

모집 상태 PATCH는 `GENERAL`과 `PROFILE_REVIEW` 이벤트의 수동 마감 여부만 바꾼다. 안내·팝업·명함 마감·신청자는 유지한다.
false로 바꿔도 종료일과 정원 조건을 다시 검사한다. 변경은 `EVENT_REGISTRATION_STATUS_CHANGED`로 기록한다.
신청 삭제로 빈자리가 생기면 자동 마감은 해제되지만 수동 마감은 유지한다.

운영 명단은 `paymentStatus`(`PENDING` 기본·`CONFIRMED`)와 `paymentConfirmedAt`(미확인은 null)을 포함한다.
입금 상태 PATCH는 해당 이벤트의 신청만 수정한다. 없는 신청·다른 이벤트의 신청은 404, 누락·잘못된 상태는 400이다.
동일 상태는 확인 시각과 감사 기록을 추가하지 않는다. 실제 변경은 `EVENT_REGISTRATION_PAYMENT_CHANGED`로 남긴다.
기존 데이터도 미확인으로 시작하며 은행 조회는 하지 않는다. 일반 참가자는 `ACTOR`로 신청하며 명함 제작을 선택하지 않으면 이름·휴대폰·동의만 필요하다. 별도 일반인 구분은 없다.

명함 자료 내려받기(`business-card-archive`)는 명함을 희망한 배우만 먼저 온 순서로 zip 하나에 담는다. `business-cards.json`(명함 생성용,
`id`·`name`·`birthDate`·`email`·`snsHandle`·`snsPlatform`·`activityFields`·`otherActivity`·`noCareer`·`careers`·`intro`·`photoFile`·`createdAt`),
`business-cards.csv`(엑셀용 UTF-8 BOM, 수식으로 읽히지 않게 `=`·`+`·`-`·`@`로 시작하는 칸 앞에 `'`), `photos/{신청 번호}.{jpg|png|webp}`를 넣는다.
휴대폰 번호와 저장소 키는 넣지 않는다. 사진은 한 장씩 읽어 바로 내보내며, 읽지 못한 사진은 `photoFile`을 비운다.
내려받을 때마다 `admin_audit_logs`에 `EVENT_REGISTRATION_EXPORTED`(인원 수만)로 남긴다. 없는 이벤트는 `404 EVENT_NOT_FOUND`다.

## 무료 공연과 비회원 예매 — 21개

오디션용 공연·공고와 별도의 저장 모델이다. 관리 API는 `PRODUCER + ACTIVE`만 호출할 수 있고 자기 공연만 보이며,
다른 기획사의 공연·회차·예매는 `404`로 숨긴다. 관객 API는 로그인 없이 호출하지만 쓰기 요청은 CSRF 헤더가 필요하다.
공연 `showId`는 공개 UUID, `sessionId`와 `reservationId`는 숫자다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/shows` | 공개 | 없음 | `200 PublicShowListResponse` |
| GET | `/api/v1/public/shows/{showId}` | 공개 | 없음 | `200 PublicShowResponse` |
| POST | `/api/v1/public/shows/{showId}/external-reservation-visits` | 공개 | 없음 | `204` |
| POST | `/api/v1/public/shows/{showId}/sessions/{sessionId}/reservations` | 공개 | `CreateReservationRequest(bookerName, bookerPhone, ticketCount, privacyAgreed, requestId?)` | `201 ReservationReceiptResult`, `Cache-Control: no-store` |
| GET | `/api/v1/shows` | Active Producer | 없음 | `200 ProducerShowListResponse` |
| POST | `/api/v1/shows` | Active Producer | `SaveShowRequest` | `201 ProducerShowResponse`, `Location` |
| GET | `/api/v1/shows/{showId}` | Active Producer | 없음 | `200 ProducerShowResponse` |
| PUT | `/api/v1/shows/{showId}` | Active Producer | `SaveShowRequest` | `200 ProducerShowResponse` |
| DELETE | `/api/v1/shows/{showId}` | Active Producer | 없음 | `204` |
| POST | `/api/v1/shows/{showId}/opening` | Active Producer | 없음 | `200 ProducerShowResponse` |
| POST | `/api/v1/shows/{showId}/closing` | Active Producer | 없음 | `200 ProducerShowResponse` |
| PATCH | `/api/v1/shows/{showId}/visibility` | Active Producer | `ChangeShowVisibilityRequest(hidden)` | `200 ProducerShowResponse` |
| POST | `/api/v1/shows/{showId}/sessions` | Active Producer | `SaveShowSessionRequest(startsAt, capacity)` | `201 ProducerShowResponse` |
| PUT | `/api/v1/shows/{showId}/sessions/{sessionId}` | Active Producer | `SaveShowSessionRequest` | `200 ProducerShowResponse` |
| DELETE | `/api/v1/shows/{showId}/sessions/{sessionId}` | Active Producer | 없음 | `200 ProducerShowResponse` |
| GET | `/api/v1/shows/{showId}/sessions/{sessionId}/reservations` | Active Producer | 없음 | `200 ProducerReservationListResult` |
| POST | `/api/v1/reservations/{reservationId}/cancellation` | Active Producer | 없음 | `200 ProducerReservationResult` |
| PUT | `/api/v1/reservations/{reservationId}/ticket-count` | Active Producer | `ChangeTicketCountRequest(ticketCount)` | `200 ProducerReservationResult` |
| PUT | `/api/v1/reservations/{reservationId}/memo` | Active Producer | `UpdateReservationMemoRequest(memo)` | `200 ProducerReservationResult` |
| POST | `/api/v1/show-images/upload-requests` | Active Producer | `ShowImageUploadRequest(originalFilename, contentType, size)` | `201 FileUploadResult` |
| PATCH | `/api/v1/show-images/{fileId}/completion` | Active Producer | 없음 | `204` |

`SaveShowRequest`는 `title`(200자 이하), `genre`(`MUSICAL`·`PLAY`·`MUSIC`), `description`(2000자 이하), `venue`(장소명·도로명주소 필수),
`runningMinutes`(1~1440), `ageRating`(50자 이하), `inquiryPhone`(`02-123-4567` 형식), `posterFileId`,
`imageFileIds`(서로 다른 파일 최대 3개)다. 선택 값으로 `hostName`(관객에게 보여 줄 주최 이름, 50자 이하),
`links`(예매 안내 외부 링크 최대 3개, 각 `label` 30자 이하·`url` 500자 이하의 http/https 주소, 도메인에 점 필수),
`guides`(오시는 길 아래 추가 안내 최대 5개, 각 `title` 30자 이하·`content` 1000자 이하, 둘 다 필수),
`remainingSeatsVisible`(관객에게 잔여석 숫자 공개 여부)을 받는다. `links`·`remainingSeatsVisible`을 보내지 않으면
링크 없음·잔여석 공개로 저장하고, `hostName`·`guides`를 보내지 않으면 지금 값을 유지한다(새 공연은 계정 회사명으로
주최 표시·안내 없음). 빈 문자열·빈 배열을 보내면 지운다. `ProducerShowResponse`는 네 값을 그대로 돌려준다. `ProducerShowResponse.hostName`은
따로 적은 이름(없으면 빈 문자열)이고 `defaultHostName`은 비워 두면 대신 보일 기획사 계정 회사명이다.
`ProducerShowResponse.externalReservationUrl`은 운영자 공연의 외부 예매 주소이며 기획사 공연은 늘 빈 문자열이다.
`externalReservationVisits`는 관객이 예매하기를 눌러 외부 예매 페이지로 이동한 횟수이고 기획사 공연은 0이다.
기획사 요청으로는 바꿀 수 없고, 운영자가 등록한 공연은 기획사 API에서 찾을 수 없다(`404 SHOW_NOT_FOUND`).
잘못된 링크 주소와 개수·길이를 넘은 안내는 `400 SHOW_INVALID_INPUT`이다.
포스터와 상세 이미지는 요청한 기획사가 올린 READY 공개 파일이어야 하며
`show-images` 업로드로 받는다. 새 공연은 `DRAFT`이고, 시작 전인 회차가 하나 이상 있어야 `opening`으로 `OPEN`이 된다.
`closing`은 `OPEN`에서만 `CLOSED`로 바꾸며 `opening`으로 다시 열 수 있다. 회차 시작 시각은 ISO-8601 UTC이고 현재 이후여야 한다.

관객 목록·상세는 숨기지 않은 `OPEN`·`CLOSED` 공연을 반환하고 `DRAFT`·숨긴 공연은 `404 SHOW_NOT_FOUND`다.
목록 항목에는 `status`(`OPEN`·`CLOSED`)가 포함된다. 미래 회차가 있어도 `CLOSED`는 예매 마감으로 표시한다.
목록의 `posterUrl`은 준비된 카드용 축소본을 우선한다. 준비 전의 목록과 공연 상세는 원본 포스터 URL을 반환한다.
`ProducerShowResponse`, `ProducerShowListResponse` 항목과 운영 대시보드의 `AdminShowRow`는 `hidden`(boolean)을 반환한다.
`visibility`는 필수 boolean `hidden`만 받는다(누락·null은 `400 INVALID_REQUEST`). 공개 이력이 있는 공연만 바꿀 수 있고,
초안은 `409 SHOW_INVALID_STATUS`다. 숨김 여부만 바꾸므로 기존 예매·예매 상태는 유지하고 회차 시각을 검사하지 않는다.
숨김 해제는 지난 마감 공연에도 가능하며 `CLOSED`의 예매를 다시 열지 않는다. `OPEN`을 숨김 해제하면 시작 전 회차의 예매도 다시 가능하다.
숨긴 동안 `opening`은 `409 SHOW_INVALID_STATUS`이며 숨김 해제 후 호출해야 한다. 숨긴 동안 `closing`으로 예매 마감은 가능하다.
관객의 예매·외부 이동 기록 요청도 숨긴 공연은 `404 SHOW_NOT_FOUND`다.
상세 회차는 정원·예매 수 대신 `remainingSeats`, `maxTicketCount`(`min(10, 잔여석)`, 0이면 매진),
`bookable`(공연 `OPEN`, 시작 전, 잔여석 있음)만 준다. 공연이 잔여석을 숨기면(`remainingSeatsVisible=false`)
`remainingSeats`는 `null`이고 나머지는 같다. 상세에는 `guides`(`title`, `content`)와 `links`(`label`, `url`)도 포함한다.
상세의 `externalReservationUrl`은 외부 예매 주소이고 예술in 예매면 빈 문자열이다. 외부 예매 공연의 회차는 잔여석을 알 수 없어
`remainingSeats`가 `null`, `maxTicketCount`가 0이고, `bookable`은 공연 `OPEN`이고 시작 전인지만 뜻한다.
외부 예매 공연에 예매를 요청하면 `409 SHOW_EXTERNAL_RESERVATION`이다.
`external-reservation-visits`는 관객이 외부 링크 공연에서 예매하기를 누를 때 화면이 보내는 이동 기록이다. 관객 정보 없이
공연과 시각만 저장하며 CSRF 토큰이 필요하다. 없는 공연·`DRAFT`·숨긴 공연은 `404 SHOW_NOT_FOUND`, `OPEN`이 아니면 `409 SHOW_NOT_OPEN`,
외부 링크 공연이 아니면 `409 SHOW_INVALID_STATUS`다.
관객 목록·상세의 `hostName`은 공연에 따로 적은 주최 이름이고, 비어 있으면 기획사 계정의 회사명이다.
예매는 1~10매, 휴대폰 `010-1234-5678` 형식, 개인정보 수집·이용 동의가 필요하다. 서버는 회차 행을 잠근 뒤
같은 회차의 같은 휴대폰 확정 예매(`409 RESERVATION_DUPLICATE`)와 시작 시각 경과(`409 SHOW_SESSION_BOOKING_CLOSED`),
잔여석 부족(`409 SHOW_SESSION_NOT_ENOUGH_SEATS`)을 확인한다. 응답의 `code`는 8자리 예매번호다.
`requestId`는 관객이 새 예매 시도에 생성하는 임의 UUID v4다. 응답을 못 받으면 같은 회차와 입력에 같은 값을 보낸다.
확정된 재요청은 `201`과 기존 예매번호를 반환한다. 같은 요청 번호로 이름·전화·최초 매수를 바꾸면 `409 RESERVATION_REQUEST_MISMATCH`,
이미 취소됐으면 `409 RESERVATION_REQUEST_CANCELED`이다. 요청 번호를 생략하면 기존 중복 처리 방식을 따른다. 취소 뒤 새 예매는
새 요청 번호로 시작한다. 복구한 응답의 회차 시각과 매수는 현재 예매의 값이다.

관객 본인 취소는 없다. 기획사가 전화 요청을 받아 `cancellation`으로 취소하며 이미 취소된 예매는 그대로 반환한다.
`ticket-count`는 확정 예매의 매수를 1~10매로 바꾼다. 회차 행을 잠그고 정원을 넘으면 `409 SHOW_SESSION_NOT_ENOUGH_SEATS`,
취소된 예매면 `409 RESERVATION_NOT_CHANGEABLE`이다. 기획사 예외 처리를 위해 회차 시작·공연 마감 후에도 바꿀 수 있다.
`memo`는 관객별 메모(300자 이하, 빈 문자열이면 삭제)를 저장하며 취소된 예매에도 남길 수 있다. 메모는
`ProducerReservationResult.memo`로만 내보내고 관객 API에는 포함하지 않는다.
정원은 확정 매수보다 줄일 수 없고(`409 SHOW_SESSION_CAPACITY_BELOW_RESERVED`), 예매 기록이 있는 회차와 공연은
삭제할 수 없다(`409 SHOW_SESSION_HAS_RESERVATIONS`, `409 SHOW_HAS_RESERVATIONS`).

## 오디션 일정표 — 19개

### 공연사 계정의 일정 명단 — 7개

`/api/v1/producer-timetables`는 ACTIVE 공연사 로그인과 본인 소유권을 요구한다.
쓰기는 CSRF 필수, 응답은 no-store/성공 200이며 관리 열쇠를 반환하지 않는다.

| Method | Path (위 접두사 기준) | 요청 | 응답 |
| --- | --- | --- | --- |
| GET | `/` | 없음 | `[{id,title,actorCount}]` |
| POST | `/` | `{creationKey: UUID,title: 1~60자}` | 일정 명단 |
| GET | `/{id}` | 없음 | 일정 명단 |
| POST | `/{id}/imports` | `{reviewId: UUID,actors:[{entryId: UUID,name,phone?,email?}]}` | 일정 명단 |
| PATCH | `/{id}/actors/{actorId}` | `{name,phone?,email?,previousName,previousPhone,previousEmail}` | 일정 명단 |
| DELETE | `/{id}/actors/{actorId}` | 없음 | 일정 명단 |
| PATCH | `/{id}/assignments` | `{assignments:[{actorId,slot,previousSlot}]}` | 일정 명단 |

명단은 `{id,title,actors:[{id,name,phone,email,roleName,sourceReviewId,sourceApplicantId,sourceDecision,slot}]}`다.
전화 미입력은 null, 이메일 미입력은 빈 문자열이다. name 1~30자, 입력한 phone은 기존 휴대폰 형식(최대 13자),
email은 이메일 형식(최대 254자)이다. sourceDecision은 현재 원본 판정이며 출처가 없으면 null이다.
같은 creationKey로 생성 재시도 시 기존 일정과 제목을 유지한다. 가져오기는 같은 심사의 서로 다른 출처 1~300건을 받아
새 출처의 본인 소유·PASS 여부를 잠금 안에서 확인한다. 같은 일정에 등록한 동일 출처는 건너뛰며 기존 연락처를 유지한다.
다른 출처의 번호 중복은 409 TIMETABLE_DUPLICATE_ACTOR, 총 300명 초과는 409 TIMETABLE_TOO_MANY_ACTORS,
PASS 변경 또는 연락처 previous 불일치는 409 TIMETABLE_ASSIGNMENT_CONFLICT다. 실패 시 전체 요청을 롤백한다.
타인/없는 일정·원본·일정에 속하지 않은 배우는 404 TIMETABLE_NOT_FOUND다.
`slot`은 미배정이면 null, 배정이면 `{date:"YYYY-MM-DD",startTime:"HH:mm:ss"}`다.
배정 PATCH는 서로 다른 배우 1~300명을 받으며 변경한 행만 전송한다. `slot:null`은 배정 해제,
`previousSlot`은 편집 시작 시 조회값(미배정은 null)이다. 날짜는 1000~9999년, 한국 시간 분 단위이며
요청 시각은 `HH:mm` 또는 초가 00인 `HH:mm:ss`다. 날짜/시각 중 하나만 있는 slot은 400이다.
같은 시간 여러 명·과거 날짜를 허용하고 시간 칸/정원을 강제하지 않는다. 현재 값이 요청 slot과 같으면
재시도 성공으로 처리한다. 그렇지 않고 previousSlot과 다르면 409 TIMETABLE_ASSIGNMENT_CONFLICT다.
일정 소유권과 배우 소속을 잠금 안에서 확인하고 한 행이라도 실패하면 전체 배정을 롤백한다.
배정 API는 날짜/시각만 변경한다. 명단 작업·배정은 확정·초대·메시지 발송을 하지 않으며
심사 판정 저장으로 집계하지 않는다.

### 기존 비로그인 일정표

로그인 없이 링크 열쇠로 쓰는 독립 일정표다. 관리 API는 기획사의 관리 링크 열쇠, 배우 API는 배우의 개인 링크 열쇠를
`X-Timetable-Key` 헤더로 받는다. 열쇠는 URL-safe Base64 22자다. 열쇠는 요청 로그에 남지 않도록 경로·쿼리에 넣지 않는다. 헤더가 없으면
`400 INVALID_REQUEST`, 형식이 틀리거나 없는 열쇠는 `404 TIMETABLE_NOT_FOUND`다. 쓰기 요청은 CSRF header가 필요하고
응답은 모두 `Cache-Control: no-store`다. 날짜는 `YYYY-MM-DD`, 시각은 한국 시간이며 요청은 `HH:mm`, 응답은 `HH:mm:ss`다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/timetables` | 공개 | `CreateTimetableRequest(profile, setting)` | `201 TimetableCreatedResult(manageKey)` |
| GET | `/api/v1/timetables/manage` | 관리 열쇠 | 없음 | `200 TimetableBoardResult` |
| PUT | `/api/v1/timetables/manage/profile` | 관리 열쇠 | `TimetableProfileRequest` | `200 TimetableBoardResult` |
| PUT | `/api/v1/timetables/manage/invitation-template` | 관리 열쇠 | `InvitationTemplateRequest(template)` | `200 TimetableBoardResult` |
| PUT | `/api/v1/timetables/manage/board` | 관리 열쇠 | `SaveTimetableBoardRequest(setting, assignments)` | `200 TimetableBoardResult` |
| POST | `/api/v1/timetables/manage/actors` | 관리 열쇠 | `RegisterActorsRequest(actors: [{name, phone}])` | `201 TimetableBoardResult` |
| DELETE | `/api/v1/timetables/manage/actors/{actorId}` | 관리 열쇠 | 없음 | `200 TimetableBoardResult` |
| POST | `/api/v1/timetables/manage/publication` | 관리 열쇠 | 없음 | `200 TimetableBoardResult` |
| POST | `/api/v1/timetables/manage/requests/{requestId}/resolution` | 관리 열쇠 | 없음 | `200 TimetableBoardResult` |
| GET | `/api/v1/timetables/actor` | 배우 열쇠 | 없음 | `200 ActorTimetableResult` |
| PUT | `/api/v1/timetables/actor/attendance` | 배우 열쇠 | `AnswerAttendanceRequest(attendance)` | `200 ActorTimetableResult` |
| POST | `/api/v1/timetables/actor/requests` | 배우 열쇠 | `CreateTimeRequestRequest(message)` | `200 ActorTimetableResult` |

`profile`은 `title`(작품명, 60자 이하), `organizerName`(40자 이하), `organizerPhone`(`010-1234-5678`), 선택
`contactName`(담당자명, 30자 이하)·`location`(200자 이하)·
`guide`(1000자 이하)다. `setting`은 `slotMinutes`(5분 단위 5~240), `slotCapacity`(1~50), `windows`(1~200개의
`{date, startTime, endTime}`, 5분 단위, 같은 날 겹침 불가)다. 일정표를 만들면 관리 열쇠를 응답으로 한 번 주고
담당자 번호로 관리 링크 문자를 대기열에 넣는다. 형식·길이·시간대 규칙 위반은 `400 TIMETABLE_INVALID_INPUT`이다.

`TimetableBoardResult`는 일정표 정보와 `status`(`DRAFT`·`PUBLISHED`), `publishedAt`, 지금 쓰는 합격 문자 문구
`invitationTemplate`와 기본 문구 `defaultInvitationTemplate`, 설정, `actors`와 열린 `requests`를
담는다. 배우는 `id`, `name`, `phone`, `slot`(`{date, startTime, endTime}` 또는 null), `invited`, 참석 여부 `attendance`(`UNANSWERED`·`ATTENDING`·`ABSENT`)와 응답 시각
`attendanceAnsweredAt`, 등록 시각 `registeredAt`이다. `registeredAt`이 `publishedAt`보다 늦으면 확정 뒤 등록한 추가 합격자다.

보드 저장의 `assignments`는 옮긴 배우만 `{actorId, previous, next}`로 보낸다(null은 미배정, 최대 300개). `previous`가 지금
시간과 다르면 `409 TIMETABLE_ASSIGNMENT_CONFLICT`, 같은 배우가 두 번이면 `400 TIMETABLE_INVALID_INPUT`이다. 시간대 설정을
바꾼 뒤 모든 배정이 시간 칸 안에 있지 않거나 정원을 넘으면 `409 TIMETABLE_SLOT_UNAVAILABLE`, 확정 뒤 안내한 배우를
비우면 `400 TIMETABLE_INVALID_INPUT`이다. 저장한 시간대는 늘리기만 한다. 기존 시간 칸이 하나라도 빠지거나
`slotMinutes`가 바뀌거나 `slotCapacity`가 줄면 `409 TIMETABLE_SETTING_NOT_EXTENDABLE`이다. 확정한 일정표는 옮긴 안내 배우에게 변경 안내, 새로 시간을 받은 배우에게 첫 안내를
대기열에 넣고, 옮긴 배우의 열린 요청을 닫는다. 배우 등록은 1~300명이며 한 일정표에 같은 번호가 있으면
`409 TIMETABLE_DUPLICATE_ACTOR`, 합계 300명을 넘으면 `409 TIMETABLE_TOO_MANY_ACTORS`다. 확정은 배우가 없거나
미배정 배우가 있으면 `409 TIMETABLE_NOT_PUBLISHABLE`이다. 없는 배우·요청은 `404 TIMETABLE_ACTOR_NOT_FOUND`,
`404 TIMETABLE_REQUEST_NOT_FOUND`다.

합격 문자 문구는 1000자 이하이며 비우거나 기본 문구와 같으면 기본 문구를 쓴다. 저장하면 아직 보내지 않은 합격 안내 본문을
새 문구로 고친다.

배우 API는 확정 뒤 안내를 받은 배우만 열 수 있고 그 밖에는 `404 TIMETABLE_NOT_FOUND`다. `ActorTimetableResult`는
작품명·단체명·장소·안내 사항, 배우 이름, `slot`, `attendance`, 열린 `request`(`message`, `createdAt`)를 담고 다른 배우의 이름·번호·칸별 인원은
담지 않는다. 배우는 시간을 직접 바꿀 수 없다. 참석 여부는 `ATTENDING`·`ABSENT`만 보낼 수 있고 `UNANSWERED`는
`400 TIMETABLE_INVALID_INPUT`이다. 기획사가 시간을 옮긴 배우의 응답은 `UNANSWERED`로 돌아간다. 시간 변경 문의는 300자 이하이며 열린 문의가 있으면 내용을 바꾸고, 담당자 문의
알림은 아직 보내지 않은 알림이 없을 때만 대기열에 넣는다.

## 배우 프로필과 보관함·비공개 파일 — 18개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/applicants/me/profile` | Applicant | [회원 확인 헤더](#프로필-조회-회원-확인) 선택 | `200 ApplicantProfileResult` |
| PATCH | `/api/v1/applicants/me/profile` | Applicant | `UpdateApplicantProfileRequest`, 필수 헤더 `X-Expected-Member-Id` | `200 ApplicantProfileResult` |
| POST | `/api/v1/actor-photos/upload-requests` | Applicant | `ActorPhotoUploadRequest` | `201 FileUploadResult` |
| PATCH | `/api/v1/actor-photos/{fileId}/completion` | Applicant | 없음 | `204` |
| GET | `/api/v1/applicants/me/photo-library/photos` | Applicant | 없음 | `200 PhotoLibraryResult` |
| POST | `/api/v1/applicants/me/photo-library/photos` | Applicant | `AddPhotoToLibraryRequest(fileId)` | `201 PhotoLibraryItemResult` |
| PATCH | `/api/v1/applicants/me/photo-library/photos/{photoId}/representative` | Applicant | 없음 | `200 PhotoLibraryResult` |
| PATCH | `/api/v1/applicants/me/photo-library/photos/{photoId}` | Applicant | `MovePhotoRequest(displayOrder)` | `200 PhotoLibraryResult` |
| PATCH | `/api/v1/applicants/me/photo-library/photos/{photoId}/visibility` | Applicant | `{visibility: PUBLIC/PRIVATE}` | `200 PhotoLibraryResult` |
| POST | `/api/v1/applicants/me/photo-library/photos/{photoId}/public-copy/upload-requests` | Applicant | `{contentType, size}` | `201 {url, method, headers, expiresAt, uploadKey}` |
| PATCH | `/api/v1/applicants/me/photo-library/photos/{photoId}/public-copy/completion` | Applicant | `{uploadKey}` | `200 PhotoLibraryItemResult` |
| DELETE | `/api/v1/applicants/me/photo-library/photos/{photoId}` | Applicant | 없음 | `204` |
| GET | `/api/v1/applicants/me/video-library/videos` | Applicant | 없음 | `200 VideoLibraryResult` |
| POST | `/api/v1/applicants/me/video-library/videos` | Applicant | `AddVideoToLibraryRequest(url)` | `201 VideoLibraryItemResult` |
| PATCH | `/api/v1/applicants/me/video-library/videos/{videoId}` | Applicant | `MoveVideoRequest(displayOrder)` | `200 VideoLibraryResult` |
| PATCH | `/api/v1/applicants/me/video-library/videos/{videoId}/visibility` | Applicant | `{visibility: PUBLIC/PRODUCER}` | `200 VideoLibraryResult` |
| DELETE | `/api/v1/applicants/me/video-library/videos/{videoId}` | Applicant | 없음 | `204` |
| GET | `/api/v1/files/{fileId}/content` | 세션 | 없음 | `200` 원본 Content-Type의 파일 바이트 |

프로필 기본 정보는 이름, 양수 키·몸무게, 미래가 아닌 생년월일, 성별, `000-0000-0000` 연락처, email과 거주 지역이다.
거주 지역은 100자 문자열이고, 프론트가 `시·도 시·군·구` 형태로만 채운다.
추가 정보의 학력은 `educationLevel`(`NONE`·`HIGH_SCHOOL`·`UNIVERSITY`), `school`, `major`로 표현한다. 학력 없음은 학교·전공 없이, 고등학교 졸업은 학교만, 대학교 졸업은 학교와 전공을 함께 보낸다. 링크 최대 5개, 프로필 경력 최대 30개다.
프로필 경력은 `{year, month, title, roleName, genre?}`이며 month는 1~12 정수다. 신규·수정 경력의 월은 필수이며, 월이 없던 기존 경력은 연도·작품명·배역·장르가 그대로인 항목만 null/생략으로 보존할 수 있다. 같은 기존 항목을 월 없이 복제할 수 없다. genre는 선택 값이다. 생략하거나 null이면 미분류로 유지한다.
장르 값은 `THEATER`(연극), `MUSICAL`(뮤지컬), `DANCE`(무용), `FILM`(영화), `DRAMA`(드라마),
`WEB_DRAMA`(웹드라마), `SHORT_FORM`(숏폼), `COMMERCIAL`(광고), `OTHER`(기타)다. 잘못된 값은 `400 INVALID_REQUEST`다.
지원서 제출 경력은 최대 10개이며 `{year, month, title, roleName}`를 받는다. 신규 제출은 month(1~12)가 필수이고 장르는 포함하지 않는다. 기존 제출 스냅샷의 월은 null로 보존한다.
배우 사진은 JPEG·PNG·WebP 최대 20MB, 사진 보관함 최대 3개, 영상 보관함 최대 3개다.
사진 항목 응답은 `{id, fileId, imageUrl, displayOrder, representative, createdAt, visibility, publicCopyUrl}`이며 visibility는
`PUBLIC/PRIVATE`(기존 행·새 사진 모두 기본 PRIVATE)다. `publicCopyUrl`은 배우 페이지용 공개 사본의 CDN 주소이고, 사본이 없으면
null이다. 영상 항목 응답은 `{id, url, youtubeId, displayOrder, createdAt, visibility}`이며 `PUBLIC/PRODUCER`(기본 PRODUCER)다.
기존 대표 사진(`representative`)은 지원서용 보관함 첫 사진이고, 페이지 대표는 공개 사본이 있는 PUBLIC 사진 중 첫 사진이다.

공개 사본은 화면이 보관함 원본(`imageUrl`)을 받아 JPEG로 줄인 뒤 만든다. 업로드 준비는 PUBLIC 사진에만 할 수 있고
`contentType`은 `image/jpeg`, `size`는 10MB 이하여야 한다. 받은 `url`에 `headers`를 그대로 붙여 PUT하고, 같은 사진의
completion에 `uploadKey`를 보내면 서버가 형식·크기·JPEG 서명을 확인한 뒤 사진에 붙이고 그 사진 항목을 돌려준다.
이미 붙은 키로 다시 확정하면 같은 결과를 돌려준다. 새 사본을 붙이면 이전 사본은 커밋 뒤 지운다.

| 코드 | 상태 | 상황 |
| --- | --- | --- |
| PHOTO_LIBRARY_PHOTO_NOT_PUBLIC | 409 | 비공개 사진에 사본을 준비하거나 확정 |
| PHOTO_LIBRARY_INVALID_PUBLIC_COPY | 400 | JPEG가 아니거나 10MB 초과, 이 배우·사진에 준비하지 않은 업로드 키 |
| FILE_METADATA_MISMATCH | 409 | 아직 올리지 않았거나 크기·형식이 다르거나 JPEG가 아님. 같은 주소로 다시 올린 뒤 확정한다 |
다른 회원의 사진·영상 ID와 없는 ID는 기존 보관함 NOT_FOUND 규칙을 따른다.
비공개 사진 내용은 파일 소유 배우나 그 파일이 첨부된 지원서의 공고 소유 공연사만 조회한다. 사진을 찾을 수 없거나 접근할
수 없으면 모두 `404 FILE_NOT_FOUND`를 반환하고, `Cache-Control: no-store, must-revalidate`를 사용한다.

## 배우 페이지 설정(배우용) — 8개

모두 Applicant 세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다. 설정 조회는 페이지가 없어도 저장하지 않은 기본값을 반환한다.

| Method | URL | Request | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/applicants/me/actor-page` | 없음 | `200 ActorPageSettingsResult` |
| GET | `/api/v1/applicants/me/actor-page/preview` | 없음 | `200 PublicActorPageResult` |
| GET | `/api/v1/applicants/me/actor-page/handle-availability?handle=` | handle query | `200 {handle, available, reason}` |
| PUT | `/api/v1/applicants/me/actor-page/handle` | `{handle}` | `200 ActorPageSettingsResult` |
| PATCH | `/api/v1/applicants/me/actor-page/visibility` | `{education?, careers?, coverLetter?, specialty?, hobbies?, nationality?, links?}` | `200 ActorPageSettingsResult` |
| PUT | `/api/v1/applicants/me/actor-page/publication` | `{agreed, consentVersion}` | `200 ActorPageSettingsResult` |
| DELETE | `/api/v1/applicants/me/actor-page/publication` | 없음 | `200 ActorPageSettingsResult` |
| POST | `/api/v1/applicants/me/actor-page/publish-prompt` | 없음 | `204` |

`ActorPageSettingsResult`는 다음 필드를 반환한다.

```text
publicId(UUID, 미저장 기본값은 null), handle(null 가능), handleEditable, status(PRIVATE/PUBLIC),
autoHiddenReason(null/UNDER_14/MISSING_REQUIRED), locked, lockReason, unlockedAt,
firstPublishedAt, publishedAt,
fieldVisibilities{education, careers, coverLetter, specialty, hobbies, nationality, links},
readiness{ready, missing[], underAge, locked}, publishPromptShown, consentVersion,
pageRepresentativePhotoId(null 가능)
```

항목별 visibility는 PUBLIC/PRIVATE이고 생략된 항목은 유지한다. 저장된 설정이 없으면 PRIVATE다.
readiness.missing은 HANDLE, NAME, GENDER, BIRTH_DATE, PUBLIC_PHOTO 중 부족한 항목이며, 만 14세 미만이거나 잠금 중이면 ready=false다.
PUBLIC_PHOTO는 공개 사본이 있는 PUBLIC 사진이 하나도 없다는 뜻이다. PUBLIC 사진이어도 사본이 없으면 채우지 않는다.
비공개 요청(DELETE)은 공개 중이던 페이지의 모든 사진 사본을 지운다. 다시 공개하려면 사본을 다시 만든다.
현재 consentVersion은 `actor-page-publish-v1.0`이다. 공개 요청은 동의·현재 버전, 잠금, readiness 순으로 검사한다.
이미 공개 중이면 시각·동의 기록을 추가하지 않고, 비공개 요청도 멱등이다. 팝업 표시 시각은 최초 한 번만 기록한다.

아이디는 앞뒤 공백 제거·소문자로 정규화하고 영문 소문자·숫자·마침표·밑줄 1~30자만 허용한다.
마침표 시작·끝·연속은 금지한다. 예약어는 admin, administrator, yesulin, official, support, help, api, www,
me, root, system, null, undefined이며 정확히 일치할 때만 금지한다. 처음 공개한 후에는 배우가 변경할 수 없다.
availability는 정규화된 handle과 available, reason(null/INVALID_FORMAT/RESERVED/TAKEN/LOCKED)을 반환한다.
내 현재 아이디는 available=true이며, 다른 아이디는 handleEditable=false일 때 LOCKED다.

| 코드 | 상태 | 상황 |
| --- | --- | --- |
| ACTOR_HANDLE_INVALID | 400 | 아이디 형식 위반 |
| ACTOR_HANDLE_RESERVED | 400 | 예약어 |
| ACTOR_HANDLE_TAKEN | 409 | 다른 페이지에서 사용 중(동시 요청의 DB 중복 포함) |
| ACTOR_HANDLE_LOCKED | 409 | 처음 공개 후 아이디 변경 |
| ACTOR_PAGE_CONSENT_REQUIRED | 400 | 동의 없음·버전 불일치 |
| ACTOR_PAGE_LOCKED | 409 | 잠금 중 공개 시도 |
| ACTOR_PAGE_NOT_READY | 409 | 공개 조건 부족(한국어 메시지) |
| ACTOR_PAGE_CONFLICT | 409 | 프로필이 없는 회원의 첫 쓰기 요청이 동시에 들어와 페이지 생성이 겹침. 다시 시도하면 된다 |

잘못된 enum과 필수 값 누락은 기존 `400 INVALID_REQUEST`다. 공개 조회와 운영자 API는 아래 절을 따른다.

미리보기는 공개 상태·공개 조건과 무관하게 지금 공개하면 보일 내용을 공개 조회(`PublicActorPageResult`)와 같은 모양으로 준다.
항목·영상 공개 규칙은 공개 조회와 같고, 사진은 PUBLIC 사진을 보관함 순서로 담되 공개 사본이 없으면 본인만 받는 원본 주소
(`/api/v1/files/{fileId}/content`)를 쓴다. 페이지를 만든 적이 없으면 publicId·handle이 null이고 모든 항목이 비공개다.
이름·성별·생년월일을 입력하지 않았으면 name·gender·birthYear·age도 null이다. `Cache-Control: no-store`로 응답한다.

## 배우 목록과 배우 페이지(공개) — 2개

세션을 읽지 않으므로 로그인 여부·역할과 무관하게 같은 응답이다. 비공개 전환이 바로 보이도록 `Cache-Control: no-store`로 응답한다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/actor-pages?page=0&size=12&sort=recent&q=` | 공개 | query | `200 PublicActorPagePageResult(actorPages, page, size, totalPages, totalElements)` |
| GET | `/api/v1/public/actor-pages/by-handle/{handle}` | 공개 | 없음 | `200 PublicActorPageResult` |

목록은 공개 중이고 잠기지 않은 페이지만 담는다. page는 0 이상, size는 1~48이고 sort는 `recent`만 받는다(그 밖은 `400`).
`recent`는 `lastPublicActivityAt` 내림차순, 같으면 페이지 ID 내림차순이다. `q`는 선택이며 이름이나 아이디의 일부와 대소문자
구분 없이 맞는 공개 페이지만 담는다. 앞뒤 공백과 앞의 `@`를 떼고, 비면 검색어가 없는 것으로 본다. 30자를 넘으면 `400`이다.
검색어의 `%`·`_`는 문자 그대로 비교한다. 카드(`PublicActorPageSummaryResult`)는 다음 필드다.

```text
publicId, handle, name, gender(FEMALE/MALE), birthYear, age, height(null 가능), weight(null 가능),
representativePhotoUrl(null 가능)
```

`PublicActorPageResult`는 카드 필드에 다음 필드를 더한다.

```text
photos[{url}], videos[{url, youtubeId}], careerGroups[{genre(null=미분류), careers[{year, month(null=과거 월 미상), title, roleName}]}],
coverLetter, specialty, hobbies, nationality, education{level, school, major}(null 가능), links[{url}]
```

- age는 한국 날짜 기준 만 나이다. 생년월일 전체·연락처·주소·병역은 담지 않는다.
- 학력·경력·자기소개·특기·취미·국적·외부 링크는 배우가 공개로 설정한 항목만 담고, 나머지는 null 또는 빈 배열이다.
  학력은 공개여도 입력한 값이 없으면 null이다.
- photos는 공개 사본이 있는 PUBLIC 사진을 보관함 순서로 담은 공개 사본 주소이고, 첫 번째가 representativePhotoUrl이다.
  videos는 PUBLIC 영상만 담는다. PRODUCER 영상은 누가 보더라도 담지 않는다.
- careerGroups는 장르 순서(THEATER, MUSICAL, DANCE, FILM, DRAMA, WEB_DRAMA, SHORT_FORM, COMMERCIAL, OTHER) 뒤에
  미분류를 둔다. 묶음 안에서는 연도가 최근인 순이고, 같은 연도는 프로필 순서다.
- handle은 대소문자를 구분하지 않고 찾는다. 응답의 handle이 정규 아이디이므로 프론트가 다르면 정규 주소로 이동한다.

| 코드 | 상태 | 상황 |
| --- | --- | --- |
| ACTOR_PAGE_NOT_FOUND | 404 | 아이디 형식 위반, 없는 아이디, 비공개·운영자 잠금·자동 비공개·공개 조건 미충족. 모두 같은 응답이다 |

공연사의 관심 저장 여부는 이 응답에 넣지 않는다. 저장 버튼은 아래 공연사 관심 배우 API로 상태를 받아 화면에서 그린다.

## 배우 페이지 관리(운영자용) — 5개

모두 Admin 세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다. `publicId`는 배우 페이지의 UUID이며 아이디가 바뀌어도 유지된다.

| Method | URL | Request | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/admin/actor-pages?handle=&page=0&size=20` | query | `200 AdminActorPagePageResult(actorPages, page, size, totalPages, totalElements)` |
| GET | `/api/v1/admin/actor-pages/{publicId}` | 없음 | `200 AdminActorPageResult` |
| PUT | `/api/v1/admin/actor-pages/{publicId}/lock` | `{reason}` | `200 AdminActorPageResult` |
| DELETE | `/api/v1/admin/actor-pages/{publicId}/lock` | 없음 | `200 AdminActorPageResult` |
| PUT | `/api/v1/admin/actor-pages/{publicId}/handle` | `{handle}` | `200 AdminActorPageResult` |

목록은 공개·비공개·잠금·자동 비공개 페이지를 모두 포함한다. `handle`은 앞뒤 공백 제거·소문자 정규화 후 부분 일치로 찾고,
생략하거나 비우면 전체다. `page`는 0 이상, `size`는 1~100이며 범위를 벗어나면 `400 INVALID_REQUEST`다.
`updatedAt` 내림차순, 같으면 페이지 ID 내림차순이다. 목록 항목(`AdminActorPageSummaryResult`)은 다음 필드다.

```text
publicId, handle(null 가능), name(null 가능), status(PRIVATE/PUBLIC), autoHiddenReason,
locked, lastPublicActivityAt(null 가능), updatedAt
```

상세와 변경 성공 응답은 연락처가 있어 `Cache-Control: no-store`로 응답한다. `AdminActorPageResult`는 다음 필드다.

```text
publicId, handle(null 가능), ownerMemberId, status, autoHiddenReason, locked, lockReason,
lockedAt, unlockedAt, firstPublishedAt, publishedAt, lastPublicActivityAt,
readiness{ready, missing[], underAge, locked}, content(PublicActorPageResult),
producerOnlyVideos[{url, youtubeId}], phone(null 가능), email(null 가능)
```

- `content`는 페이지 상태와 무관하게 배우가 공개로 설정한 항목과 PUBLIC 영상을 담는다. 사진은 공개 사본만 담고
  원본 주소로 대체하지 않는다. 잠금 등으로 공개 사본을 지운 페이지는 사진이 비어 있다.
- `producerOnlyVideos`는 PRODUCER 영상이며, `phone`·`email`은 현재 프로필 연락처다. 연락처 열람은 기록하지 않는다.
- 잠금 사유는 공백만 있는 값을 허용하지 않고 500자 이하다. 앞뒤 공백을 제거해 저장하며 배우 설정 화면에 그대로 보인다.
  잠그면 비공개로 전환하고 모든 공개 사본을 뗀다. 이미 잠겨 있으면 사유와 잠금 시각을 바꾼다.
- 해제해도 비공개로 남고 해제 시각을 기록한다. 배우가 내용을 확인하고 공개 사본을 다시 만든 뒤 직접 공개한다.
  잠기지 않은 페이지의 해제 요청은 변경·감사 기록 없이 현재 상세를 반환한다.
- 운영자는 처음 공개한 뒤에도 아이디를 바꿀 수 있다. 배우용과 같은 정규화·형식·예약어·중복 규칙을 적용하지만
  `ACTOR_HANDLE_LOCKED`는 적용하지 않는다. 옛 아이디는 바로 풀리며 옛 주소에서 새 주소로 이동시키지 않는다.
  같은 아이디 요청은 변경·감사 기록 없이 현재 상세를 반환한다.
- 잠금(사유 수정 포함)·해제·아이디 변경은 `ACTOR_PAGE_LOCKED`, `ACTOR_PAGE_UNLOCKED`, `ACTOR_PAGE_HANDLE_CHANGED`로
  운영자 변경 기록에 남긴다. 대상 유형은 `ACTOR_PAGE`, 대상 ID는 내부 페이지 ID이며 사유 원문·연락처는 기록하지 않는다.

없는 페이지는 `404 ACTOR_PAGE_NOT_FOUND`다. 잘못된 UUID·필수 값 누락·잠금 사유 위반은 `400 INVALID_REQUEST`이며,
아이디 변경은 `400 ACTOR_HANDLE_INVALID`, `400 ACTOR_HANDLE_RESERVED`, `409 ACTOR_HANDLE_TAKEN`을 반환할 수 있다.

## 공연사 관심 배우 — 4개

모두 이메일 인증을 마친 공연사(`PRODUCER + ACTIVE`) 세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다. 저장은 아이디가 아니라
배우 페이지의 `publicId`를 쓴다.

| Method | URL | Request | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/producers/me/actor-bookmarks?page=0&size=12` | query | `200 ProducerActorBookmarkPageResult` |
| GET | `/api/v1/producers/me/actor-bookmark-ids` | 없음 | `200 {publicIds}` |
| PUT | `/api/v1/producers/me/actor-bookmarks/{publicId}` | 없음 | `204` |
| DELETE | `/api/v1/producers/me/actor-bookmarks/{publicId}` | 없음 | `204` |

```text
ProducerActorBookmarkPageResult: actorPages[카드], page, size, totalPages, totalElements,
savedCount, hiddenCount, limit
```

- 목록은 배우 목록과 같은 기준(공개 중이고 잠기지 않음)으로 보이는 저장만 저장한 최신순으로 담는다. 카드는 배우 목록 카드와 같다.
  page는 0 이상, size는 1~48이다(그 밖은 `400`). totalElements는 보이는 저장 수다.
- 배우가 비공개·잠금·자동 비공개가 되면 저장은 지우지 않고 목록에서만 숨긴다. savedCount는 숨긴 저장도 포함한 수이고
  hiddenCount는 그중 숨긴 수다. 다시 공개되면 목록에 다시 보인다.
- publicIds는 저장 버튼 상태용으로 숨긴 저장도 포함해 저장한 최신순으로 준다(최대 300개).
- 저장·해제는 같은 요청을 반복해도 결과가 같다. 이미 저장했으면 배우가 지금 비공개여도 `204`다. 새로 저장할 때는 배우 목록에
  보이는 페이지만 받고, 없는 ID·비공개 페이지는 공개 조회와 같은 `404 ACTOR_PAGE_NOT_FOUND`다. 해제는 저장하지 않았거나 없는
  ID여도 `204`다.
- 공연사당 300명까지이며 숨긴 저장도 포함한다. 한도에 닿은 상태에서 새로 저장하면 `409 ACTOR_BOOKMARK_LIMIT_EXCEEDED`이고,
  메시지에 숨긴 저장 수를 함께 적는다. 같은 공연사의 저장·해제는 회원 행을 잠가 순서대로 처리하므로 동시 요청도 한도를 넘지 않는다.
- 배우에게 누가, 몇 명이 저장했는지 알려 주는 API는 없다.

## 배우 페이지 좋아요 — 3개

좋아요는 아이디가 아니라 배우 페이지의 `publicId`를 쓴다. 조회는 누구나, 누르기·취소는 활성 일반 회원(`APPLICANT + ACTIVE`)
세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다. 응답은 모두 `Cache-Control: no-store`다.

| Method | URL | 인증 | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/public/actor-pages/{publicId}/likes` | 공개(로그인하면 내 상태 포함) | `200 ActorPageLikesResult` |
| PUT | `/api/v1/actor-pages/{publicId}/likes/me` | 활성 회원 | `200 ActorPageLikesResult` |
| DELETE | `/api/v1/actor-pages/{publicId}/likes/me` | 활성 회원 | `200 ActorPageLikesResult` |

```text
ActorPageLikesResult: count, me{loggedIn, owner, canLike, liked}
```

- 공개 배우 페이지 응답은 보는 사람과 무관하게 같아야 하므로 좋아요 수와 내 상태는 이 API로 따로 받는다. 누른 사람은 누구에게도
  알려 주지 않는다.
- me는 지금 보는 나의 상태이며 로그인하지 않았으면 모두 false다. `likes/me`는 "이 페이지에 대한 내 좋아요"를 뜻한다. owner는 이 페이지의 주인, canLike는 활성 일반 회원이고 주인이 아니라 누를 수
  있는 경우, liked는 내가 이미 누른 경우다. 공연사·운영자 계정과 대기 상태 계정은 canLike가 false다.
- 누르기·취소는 같은 요청을 반복해도 결과가 같고 갱신된 `ActorPageLikesResult`를 준다. 같은 회원의 요청은 회원 행을 잠가 순서대로
  처리하므로 동시에 보내도 하나만 남는다.
- 배우 목록에 보이는 페이지만 받는다. 없는 ID·비공개·잠금·자동 비공개 페이지는 조회·누르기·취소 모두 `404 ACTOR_PAGE_NOT_FOUND`다.
- 내 배우 페이지에 누르면 `403 ACTOR_PAGE_SELF_LIKE`다. 로그인하지 않았으면 `401`, 활성 일반 회원이 아니면(공연사·운영자 등) `403`이다.

## 배우 페이지 응원 글 — 4개

응원 글도 아이디가 아니라 배우 페이지의 `publicId`를 쓴다. 조회는 누구나, 쓰기·수정·삭제는 활성 일반 회원(`APPLICANT + ACTIVE`)
세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다. 응답은 모두 `Cache-Control: no-store`다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/public/actor-pages/{publicId}/cheers?before=&size=10` | 공개(로그인하면 내 글 표시 포함) | query | `200 ActorPageCheersResult` |
| POST | `/api/v1/actor-pages/{publicId}/cheers` | 활성 회원 | `{body}` | `201 ActorPageCheerResult` |
| PATCH | `/api/v1/actor-pages/{publicId}/cheers/{cheerId}` | 활성 회원 | `{body}` | `200 ActorPageCheerResult` |
| DELETE | `/api/v1/actor-pages/{publicId}/cheers/{cheerId}` | 활성 회원 | 없음 | `204` |

```text
ActorPageCheersResult: totalCount, cheers[ActorPageCheerResult], nextBefore(null 가능), me{loggedIn, owner, canWrite}
ActorPageCheerResult: id, fanNumber, body, mine, createdAt, edited
```

- 목록은 지우지 않은 응원 글을 최신순으로 담는다. X  다음 요청의 `before`로 쓴다. totalCount는 지우지 않은 글 수다.
- fanNumber는 그 배우 페이지에서 처음 응원한 순서(삭제한 글 포함)로 매긴 팬 번호이며 같은 회원은 같은 번호를 쓴다. 작성 회원은
  응답에 담지 않고, mine은 내가 쓴 글인지만 알린다. edited는 쓴 뒤에 고쳤는지다.
- me는 지금 보는 나의 상태다. owner는 이 페이지의 주인, canWrite는 활성 일반 회원이고 주인이 아니라 쓸 수 있는 경우이며 로그인하지
  않았으면 모두 false다.
- body는 앞뒤 공백을 제거하고 줄바꿈을 `\n`으로 맞춘다. 비었거나 500자를 넘으면 `400`이다.
- 배우 목록에 보이는 페이지만 받는다. 없는 ID·비공개·잠금·자동 비공개 페이지는 조회·쓰기·수정·삭제 모두 `404 ACTOR_PAGE_NOT_FOUND`다.
- 내 배우 페이지에 쓰면 `403 ACTOR_PAGE_SELF_CHEER`, 남의 글을 고치거나 지우면 `403 ACTOR_CHEER_NOT_AUTHOR`, 없거나 이미 지운 글은
  `404 ACTOR_CHEER_NOT_FOUND`다. 로그인하지 않았으면 `401`, 활성 일반 회원이 아니면 `403`이다.

## PDF 지원자 재분석 요청

공연사 심사의 재분석은 `POST /api/v1/pdf-extractions/{jobId}/ai-retry`를 사용한다.
Active Producer 본인 작업 또는 Active Admin 세션과 기존 CSRF 헤더가 필요하다. GET은 지원하지 않는다.
요청은 `{failedAttempts:1,failedAt:1793340000000,generation:0}`이며 failedAttempts 1~5, 나머지는 0 이상이다.
Slack 실패 알림의 같은 실패 세대를 사용한다. 타인·없는 작업은 같은 404, 배우 계정·미승인 계정은 403이다.
응답은 no-store의 `{status,message}`다. 202 QUEUED는 기존 대기열 등록, 200 ALREADY_PROCESSING은 중복 요청이다.
409 UNAVAILABLE은 완료·삭제·이전 실패 세대·유효하지 않은 원본, 409 DISABLED는 AI 비활성 상태다.
이미지를 다시 추출하거나 수동 심사 정보를 변경하지 않는다. 배우 가져오기 작업은 이 API로 재분석할 수 없다.

## PDF로 프로필 채우기(배우용) — 7개


`YESULIN_PDF_EXTRACTION_ENABLED=true`일 때만 등록한다. 모두 Applicant 세션이 필요하고 쓰기는 기존 CSRF 규칙을 따른다.
응답은 `Cache-Control: no-store`다. 업로드·추출은 [PDF 추출 확인](#pdf-추출-확인)과 같은 흐름이지만 작업 목적이
`ACTOR_PROFILE`이라 공연사 PDF API와 서로의 작업을 보지 않는다. 본인 작업이 아니거나 없거나 지운 작업은 같은
`404 PROFILE_IMPORT_NOT_FOUND`다.

| Method | URL | Request | Response |
| --- | --- | --- | --- |
| GET | `/api/v1/applicants/me/profile-imports` | 선택 헤더 `X-Expected-Member-Id` | `200 {usedToday, current}` |
| POST | `/api/v1/applicants/me/profile-imports/uploads` | `{originalFilename,size}` | `201 {jobId,upload:{url,method,expiresAt,headers}}` |
| POST | `/api/v1/applicants/me/profile-imports/from-profile-review` | `{eventId}`, 헤더 `X-Expected-Member-Id` | `201 ProfileImportResult` |
| POST | `/api/v1/applicants/me/profile-imports/{jobId}/completion` | 없음 | `200 ProfileImportResult` |
| GET | `/api/v1/applicants/me/profile-imports/{jobId}` | 없음 | `200 ProfileImportResult` |
| POST | `/api/v1/applicants/me/profile-imports/{jobId}/photos` | `{fileKey}` | `201 PhotoLibraryItemResult` |
| DELETE | `/api/v1/applicants/me/profile-imports/{jobId}` | 없음 | `204` |

```text
ProfileImportResult: jobId, status, originalFilename, createdAt, deletesAt, analysisStatus, analysisReason, proposals
proposals: name, birthDate, age, height, education ({value, evidence} 또는 null),
           careers[{title, part, genre, period, venue, company, evidence}], photos[{fileKey, url}]
```

- `from-profile-review`는 신청을 확인한 배우의 회원 번호와 양수 행사 번호가 필요하다. 세션과 회원 번호가 다르면
  `409 EVENT_MEMBER_CHANGED`, 본인의 확정된 점검 PDF가 없으면 `404 EVENT_REGISTRATION_NOT_FOUND`다.
  서버가 새 작업으로 복사하고 업로드 확인까지 처리한다. 복사 응답 유실 시에도 콜백으로 이미 확인된 작업은 그대로 반환한다.
  미확정 작업은 예약을 취소하고 `502 PROFILE_IMPORT_COPY_FAILED`로 응답한다. 사본 삭제가 지연돼도 다시 시도할 수 있다.
  직접 업로드와 진행 중 작업·하루 한도를 공유한다. 지우지 않은 이전 결과도 `409 PROFILE_IMPORT_RESULT_EXISTS`로 보호한다.
  업로드 기한과 60초 유예가 모두 지난 미확정 예약(`UPLOAD_EXPIRED`)은 지우지 않아도 접수한 PDF를 가져올 수 있다.
  응답이 유실되면 목록의 `current`에서 확인한다. 프로필 저장과 공개는 별도다.
- `current`는 완료 후 24시간 이내(미완료 시 생성 후 24시간 이내)의 지우지 않은 가장 최근 작업이고 없으면 null이다.
  `usedToday`는 오늘(한국 날짜)에 시작한 작업 중 제안 값이 나온 적이 있는지다.
- status는 PDF 추출 확인과 같다(`UPLOADING`, `UPLOAD_EXPIRED`, `QUEUED`, `DELAYED`, `COMPLETED`, `PARTIAL`, `FAILED`).
  proposals는 결과가 나왔을 때만 있다. 화면은 몇 초 간격으로 상태를 다시 읽으며, 공연사 완료 알림(SSE)은 쓰지 않는다.
- 제안 값은 Spring AI가 원문에서 옮겨 적고 근거를 검증한 문자열이며 근거 구절을 함께 준다. 날짜·키 단위·장르를 바꾸거나 추정하지 않는다.
  AI가 옮기는 경력은 원문 순서로 최대 5개다. photos는 워커가 사진일 가능성이 높다고 분류한(`CANDIDATE`) 이미지만 담고,
  url은 잠시 동안만 쓸 수 있는 비공개 주소다. 자동으로 프로필에 저장하지 않는다.
- 하루 1회(한국 날짜)다. 실패와 제안 값이 하나도 없는 결과는 세지 않고, 일부만 나온 결과는 1회로 센다. 닫거나 지운 작업도
  센다. 이미 썼으면 업로드 준비가 `409 PROFILE_IMPORT_DAILY_LIMIT`이다. 올리는 중이거나 읽는 중인 작업이 있으면 새 업로드와
  닫기가 `409 PROFILE_IMPORT_IN_PROGRESS`다. 업로드 준비는 회원 행을 잠가 순서대로 처리하므로 첫 업로드가 겹쳐도 작업은 하나만 만든다.
  직접 업로드나 점검 PDF 가져오기를 새로 예약하면 유예가 끝난 미확정 작업을 함께 취소한다. 취소된 작업의 완료 요청은
  `404 PROFILE_IMPORT_NOT_FOUND`이며 늦게 도착한 추출 결과는 저장하거나 사용 횟수에 포함하지 않는다.
  새 예약보다 먼저 확정된 작업에는 기존 진행 중·하루 제한을 적용한다.
- 사진 추가는 결과의 사진 후보 키만 받는다(아니면 `404 PROFILE_IMPORT_PHOTO_NOT_FOUND`, 결과 전이면
  `409 PROFILE_IMPORT_NOT_FINISHED`). 이미지를 새 비공개 배우 사진 파일로 복사해 사진 보관함 맨 뒤에 넣으며, 보관함 한도는
  기존 `409 PHOTO_LIBRARY_LIMIT_EXCEEDED`다. 넣은 사진은 추출 결과를 지워도 남는다.
- 결과를 지우면 해당 작업의 PDF·추출 본문·이미지를 바로 지운다. 점검 행사에 접수한 원본은 유지한다. 이미 지운 작업을 다시 닫아도 `204`다. 닫지 않아도 결과가 나온 뒤(결과가
  없으면 올린 뒤) 24시간이 지나면 30분마다 도는 정리 작업이 지운다. `deletesAt`은 정리 대상이 되는 시각이다. 지운 뒤 늦게 온 워커 결과는
  저장하지 않고 워커가 남긴 객체를 다시 지운다.

## 지원서 — 3개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auditions/{auditionId}/submissions` | Applicant | `Idempotency-Key` header, `SubmitSubmissionRequest` | `201 SubmitSubmissionResponse`, `Location` |
| GET | `/api/v1/applicants/me/submissions` | Applicant | 없음 | `200 ApplicantSubmissionListResponse` |
| GET | `/api/v1/applicants/me/submissions/{submissionId}` | Applicant | 없음 | `200 ApplicantSubmissionDetailResponse` |

세 endpoint는 서버에서 `APPLICANT` 역할을 검증한다. 세션이 없으면 `401 AUTH_UNAUTHENTICATED`, 다른 역할 세션이면
`403 AUTH_FORBIDDEN`을 반환한다.

제출 request의 `type`은 `STANDARD`다. 이전 클라이언트처럼 `type`이 없으면 서버가 `STANDARD`로 처리한다.
그 밖에 공개 공고에서 받은 `postingSnapshotVersion`, `basicInformation`, `additionalInformation`, 하나 이상의
`selectedRoleIds`, `formAnswers`, 두 필수 동의를 포함한다. 서버는 공고 양식과 정확히 일치하는 답변, 선택 배역,
모집 기간, 중복 제출, 사진 소유권·READY를 검증한다. 제출 전에 기획사·제작사명이 바뀌어 버전이 오래됐으면 아무
기록도 저장하지 않고 `409 SUBMISSION_STALE_POSTING_SNAPSHOT`을 반환한다.
생성 response는 `submissionId`와 서버가 기록한 `submittedAt`을 반환한다.

제출의 `Idempotency-Key`는 UUID이며 필수다. 같은 배우가 같은 키와 같은 내용으로 재요청하면 지원서를 다시 만들지 않고
최초의 `201`, `Location`, `submissionId`, `submittedAt`을 반환한다. 같은 키를 다른 공고나 다른 요청 내용에 재사용하면
`409 IDEMPOTENCY_KEY_REUSED`다. 다른 키로 같은 공고에 다시 지원하면 기존 규칙대로 `409 DUPLICATE_SUBMISSION`이다.
서버는 요청 원문 대신 SHA-256 hash와 최초 성공 결과를 지원서와 같은 트랜잭션으로 저장한다.

## 업로드 진단 — 1개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/upload-diagnostics` | Applicant 또는 Producer 또는 Admin | `UploadDiagnosticRequest` | `204` |

쓰기 요청이므로 CSRF header가 필요하다. 클라이언트가 생성한 UUID를 `X-Request-Id`로 보내면 응답 header와 Spring
MDC에 같은 값이 남는다. Request는 업로드 흐름·단계·1~2회 시도·실패 또는 재시도 성공·허용된 오류 코드·선택적
HTTP status·서비스 워커 제어 여부·거친 플랫폼과 브라우저 분류만 받는다. 파일명, 파일 내용, URL, 전체 User-Agent,
지원서 답변은 받거나 로그에 남기지 않는다.

## 의견 보내기 — 1개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/public/feedback` | 없음(로그인했으면 회원 번호 함께 저장) | `FeedbackRequest` (JSON) 또는 multipart | `201 { id }` |

쓰기 요청이므로 CSRF header가 필요하다. `FeedbackRequest`는 `type`(`INCONVENIENCE`·`BUG`·`SUGGESTION`, 필수),
`content`(앞뒤 공백 제거 후 1~1000자, 필수), `contact`(0~100자, 선택), `pagePath`(보낸 화면 경로, 선택)다.
`pagePath`는 쿼리·해시를 버리고 300자로 자른 뒤 `/`로 시작하는 URL 경로 문자만 있을 때 저장한다. 줄바꿈·공백·꺾쇠 등이 섞이거나
`//`로 시작하면 빈 값으로 저장하고 접수는 막지 않는다. 서버는 User-Agent를 300자까지 함께 저장한다.
사진을 첨부하면 `multipart/form-data`로 보낸다. `request` 파트에 같은 `FeedbackRequest` JSON(`application/json`)을,
`images` 파트에 사진을 0~3장 담는다. 사진은 JPEG·PNG·WebP 한 장 5MB 이하이며 서버가 파일 앞부분으로 형식을 다시 확인한다.
형식·크기·장수가 맞지 않으면 아무것도 저장하지 않고 `400 FEEDBACK_INVALID_IMAGE`, 요청 전체가 16MB를 넘으면 `413`이다.
`request` 파트가 없으면 `400 INVALID_REQUEST`다. 사진은 비공개 저장소 `private/feedback-images/{yyyyMMdd}/{uuid}`에 `Cache-Control: private, no-store`로 두며,
의견 저장에 실패하면 올린 사진을 지운다. 사진 없는 JSON 요청도 그대로 받는다.
같은 접속 주소에서 10분 안에 5건을 넘기면 `429 FEEDBACK_TOO_FREQUENT`를 돌려준다(서버 메모리 기준, 재시작 시 초기화).
저장이 커밋되면 `YESULIN_FEEDBACK_SLACK_WEBHOOK_URL` 채널(비어 있으면 `YESULIN_ERROR_SLACK_WEBHOOK_URL` 버그 알림 채널)로 종류·보낸 사람 구분(배우·공연사·운영자·비회원)·사진 장수·화면·
운영자 화면 링크(`/admin/feedback`)·내용 500자를 보낸다. 연락처 원문·회원 번호·사진은 알림에 넣지 않는다. 알림 실패는 접수 결과에 영향을 주지 않는다.

## 심사 — 4개

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/audition-roles/{roleId}/screening-rounds/{round}/submissions` | Active Producer | `ScreeningFilterRequest` query | `200 ScreeningBoardResponse` |
| GET | `/api/v1/audition-roles/{roleId}/screening-rounds/{round}/submissions/{submissionId}` | Active Producer | 없음 | `200 ScreeningSubmissionDetailResponse` |
| PATCH | `/api/v1/audition-roles/{roleId}/screening-rounds/{round}/reviews` | Active Producer | `SaveScreeningReviewsRequest` | `200 ScreeningReviewsResult` |
| PATCH | `/api/v1/audition-roles/{roleId}/screening-rounds/{round}/completion` | Active Producer | 없음 | `200 ScreeningCompletionResult` |

필터는 work, status, keyword, gender, 나이·키·몸무게 비교와 mismatchOnly를 지원한다. 결과 저장은 하나 이상의
submission ID와 변경할 status·memo·note 중 하나 이상을 요구한다. status는 대소문자 무관
`PENDING/PASS/FAIL/ETC`다. 현재 진행 중인 차수는 `PENDING`이 남아 있어도 마감할 수 있다. 응답은
`round`, `acceptedCount`, `unselectedCount`, `promotedCount`, `nextRound`, `allRoundsClosed`를 반환한다.
미선택자는 `PENDING`으로 보존하며, `PASS`만 다음 차수로 승격한다. 다음 차수 대상이 없으면 이후 빈 차수도
자동 마감한다. 마감한 차수의 결과는 수정하거나 되돌릴 수 없다.

## 운영 대시보드 — 19개

개발팀 전용 경로다. 모두 `ADMIN` 세션만 통과하며 다른 역할은 `403 AUTH_FORBIDDEN`이다.

| Method | URL | 인증 | Request | Response |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/overview` | Admin | 없음 | `200 AdminOverview` |
| GET | `/api/v1/admin/member-stats` | Admin | 없음 | `200 AdminMemberStats` |
| GET | `/api/v1/admin/activity` | Admin | 없음 | `200 AdminActivity` |
| GET | `/api/v1/admin/producers` | Admin | `status` query (`PENDING`/`ACTIVE`, 선택) | `200 AdminProducersResponse` |
| GET | `/api/v1/admin/auditions` | Admin | `status` query (`DRAFT`/`PUBLISHED`/`CLOSED`, 선택) | `200 AdminAuditionsResponse` |
| GET | `/api/v1/admin/auditions/{auditionId}/submissions` | Admin | 없음 | `200 AdminSubmissionsResponse` |
| GET | `/api/v1/admin/submissions/{submissionId}` | Admin | 없음 | `200 ApplicantSubmissionDetailResponse` |
| GET | `/api/v1/admin/shows` | Admin | `status` query (`DRAFT`/`OPEN`/`CLOSED`, 선택) | `200 AdminShowsResponse` |
| GET | `/api/v1/admin/audit-logs` | Admin | `page` query (선택, 0부터) | `200 AdminAuditLogsResponse` |
| GET | `/api/v1/admin/logs` | Admin | `keyword`, `limit`, `date`(`yyyy-MM-dd`) query (선택) | `200 AdminLogResponse` |
| GET | `/api/v1/admin/otr-redirects` | Admin | `days` query (1~14, 기본 14) | `200 OtrRedirectReport` |
| GET | `/api/v1/admin/feedback` | Admin | `before` query (양수, 선택. 이 번호보다 오래된 의견) | `200 AdminFeedbackPage` |
| GET | `/api/v1/admin/files/unreferenced` | Admin | `status` (`PENDING`/`READY`/`DELETING`), `page`(0부터), `size`(1~100) query, 모두 선택 | `200 UnusedFilesResult` |
| DELETE | `/api/v1/admin/files/{fileId}` | Admin | `DeleteAdminFileRequest(confirmationPassword)` | `204` |
| POST | `/api/v1/admin/files/deletions` | Admin | `BatchDeleteAdminFilesRequest(fileIds, confirmationPassword)` | `200 BatchFileDeletionResult` |
| POST | `/api/v1/admin/poster-thumbnails/backfill` | Admin | `auditionPostIds`, `showIds` 배열, 선택 `retryFailed` | `200` 항목별 상태 배열 |
| PATCH | `/api/v1/admin/members/{memberId}/status` | Admin | `ChangeMemberStatusRequest(status)` | `200 MemberStatusResult` |
| POST | `/api/v1/admin/members/{memberId}/email-verifications` | Admin | 없음 | `204` |
| PUT | `/api/v1/admin/shows/{showId}/host-name` | Admin | `ChangeShowHostNameRequest(hostName)` | `200 AdminShowHostNameResult` |
| POST | `/api/v1/admin/shows` | Admin | `AdminSaveShowRequest` | `201 ProducerShowResponse`, `Location` |
| GET | `/api/v1/admin/shows/{showId}` | Admin | 없음 | `200 ProducerShowResponse` |
| PUT | `/api/v1/admin/shows/{showId}` | Admin | `AdminSaveShowRequest` | `200 ProducerShowResponse` |
| DELETE | `/api/v1/admin/shows/{showId}` | Admin | 없음 | `204` |
| POST | `/api/v1/admin/shows/{showId}/opening` | Admin | 없음 | `200 ProducerShowResponse` |
| POST | `/api/v1/admin/shows/{showId}/closing` | Admin | 없음 | `200 ProducerShowResponse` |
| PATCH | `/api/v1/admin/shows/{showId}/visibility` | Admin | `ChangeShowVisibilityRequest(hidden)` | `200 ProducerShowResponse` |
| POST | `/api/v1/admin/shows/{showId}/sessions` | Admin | `AdminSaveShowSessionRequest(startsAt)` | `201 ProducerShowResponse` |
| PUT | `/api/v1/admin/shows/{showId}/sessions/{sessionId}` | Admin | `AdminSaveShowSessionRequest(startsAt)` | `200 ProducerShowResponse` |
| DELETE | `/api/v1/admin/shows/{showId}/sessions/{sessionId}` | Admin | 없음 | `200 ProducerShowResponse` |
| POST | `/api/v1/admin/show-images/upload-requests` | Admin | `ShowImageUploadRequest` | `201 FileUploadResult` |
| PATCH | `/api/v1/admin/show-images/{fileId}/completion` | Admin | 없음 | `204` |
| DELETE | `/api/v1/admin/submissions/{submissionId}` | Admin | `DeleteAdminSubmissionRequest(confirmationPassword)` | `204` |
| GET | `/api/v1/admin/timetable-messages` | Admin | `status` query (`PENDING`/`SENT`, 기본 `PENDING`) | `200 AdminTimetableMessagesResult` |
| POST | `/api/v1/admin/timetable-messages/completion` | Admin | `CompleteTimetableMessagesRequest(messageIds)` | `200 AdminTimetableMessagesResponse` |

포스터 백필은 기존 CSRF 헤더를 요구한다. 두 ID 배열을 모두 보내며 합계 1~27건을 지원한다. 공개 공고의 첫 사진과 공개
공연의 현재 포스터만 대상으로 삼는다. 응답 항목은 `type`(`AUDITION_POST`·`SHOW`), `id`(문자열), `state`다.
`PENDING`은 대기, `READY`는 준비 완료, `SKIPPED`는 원본 사용, `FAILED`는 자동 재시도 소진이다.
요청 시점에 공개 이미지가 없으면 `NO_PUBLIC_POSTER`를 반환하며, 삭제와 경합한 작업은 `REMOVING`·`REMOVED`일 수 있다.
같은 항목을 다시 제출하면 기존 작업의 상태를 돌려주고, `retryFailed: true`는 `FAILED`만 다시 예약한다.

관리자 메일 재전송은 CSRF 검증을 거친 뒤 `PENDING` 기획사/제작사의 등록 주소에 새 코드를 보낸다.
대상이 없거나 상태·유형이 다르면 `400 AUTH_INVALID_EMAIL_VERIFICATION`, 최초 발급 또는 마지막 재전송 요청 후 60초 이내면
`409 AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON`, 발송 실패는 `502 AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED`다.
본인 재전송과 간격을 공유하며, 발송 거절·타임아웃 시 이전 번호와 만료 시각을 유지한다.
유효한 대기 계정에 대한 관리자 요청은 애플리케이션 로그의 `ADMIN_VERIFICATION_RESEND_REQUESTED`로 남는다.

`AdminOverview`는 회원·공연·공고·지원서, OTR 공고·지원서, 무료 공연·확정 예매 매수 집계와 최근 7일 신규 수만 담고
개인 식별 정보를 담지 않는다. 예매 매수와 최근 7일 예매 수(`newReservationsInLastWeek`)는 현재 확정 상태인 예매만 센다.
`AdminMemberStats`는 배우·기획사 수, 가입 경로(`signupMethods`: 배우의 소셜 계정 `kakao`·`naver`·`google`, 기획사
이메일 가입 `email`, 소셜 계정이 없는 배우 `unknownApplicants`)와 한국 시간 오늘·최근 7일·최근 30일 신규 배우·기획사
수를 담는다. 한 배우가 여러 소셜 계정을 연결하면 경로마다 센다. 로그인·방문 기록은 저장하지 않으므로 활성 사용자 수는
제공하지 않는다. `AdminActivity.days`는 오늘을 포함한 최근 14일을 한국 날짜 오래된 순으로 담고, 날마다 신규 배우·기획사,
지원서, OTR 지원서, 현재 확정 상태인 예매 건수·매수를 0 포함으로 반환한다.

`AdminFeedbackPage`는 최신순 20건의 `items`와 `hasNext`다. 더 볼 때는 마지막 항목의 `id`를 `before`로 보낸다. 각 항목은 `id`, `type`, `content`, `contact`(원문), `pagePath`,
`memberId`(비회원이면 null), `userAgent`, `createdAt`, `imageUrls`(잠깐만 열리는 비공개 저장소 주소)다. 응답은 `Cache-Control: no-store`다.

`OtrRedirectReport`는 `environment`(`DEV`·`PROD`·`LOCAL`), 한국 날짜 `startDate`·`endDate`,
`totalClicks`, `links: [{otrId, clicks, lastClickedAt}]`, `available`, `truncated`, `readAt`을 반환한다.
현재 서버의 로그만 집계하며 다른 환경의 세션·서버·DB를 조회하지 않는다. 응답은 `Cache-Control: no-store`다.
현재 JSON 로그 파일과 선택 기간의 날짜별 `.gz`(오늘 rolling 파일 포함)를 스트림으로 읽고,
검증된 `otrId`가 있는 `HTTP_REQUEST`·GET·`endpoint=/api/v1/otr`·302만 센다. HEAD·실패·기존 텍스트는 제외한다.
공고별 이동 수 내림차순, 동률이면 번호 문자열 순이다. 총합은 반환한 모든 공고의 합이며 최근 500줄 제한과 무관하다.
파일 경로는 서버 설정으로 고정한다. 한 요청에 최신 파일부터 최대 200개·해제된 64 × 1024 × 1024문자까지 읽고,
상한 또는 파일 읽기 오류가 있으면 `truncated=true`로 부분 집계를 표시한다. 읽을 파일이 없으면
`available=false`다. 정상적으로 읽었으나 이동 로그가 없으면 `available=true`, `totalClicks=0`이다.
기간은 오늘 포함 1~14일이다. 범위 밖·잘못된 숫자는 `400 INVALID_REQUEST`다. 삭제된 보관 로그와 배포 전
기록은 복원하지 않으며 영구 누적 통계나 고유 방문자 수가 아니다.

미사용 파일 목록은 7일 미만도 포함한다. `files`의 각 항목은 `fileId`, `ownerId`, `status`, `storageScope`,
`createdAt`, `unusedSince`, `deletableAt`, `deletable`을 담는다. 응답에 `page`, `size`, `hasNext`가 포함된다.
파일 DELETE는 `PENDING`이면 업로드 요청 시각, `READY`이면 업로드 완료·마지막 연결 해제 시각부터 7일 이상
지난 경우만 허용한다. 요청 시 참조를 다시 검사하고 지원서 삭제와 같은 확인 비밀번호를 요구한다.
사용 중이면 `409 FILE_STILL_IN_USE`, 7일 미만이면 `409 FILE_TOO_RECENT`, 없는 ID는 `404 FILE_NOT_FOUND`다.
파일 삭제 확인은 지원서 삭제와 같은 `YESULIN_ADMIN_DELETION_PASSWORD_HASH` 설정과 관리자 계정별 입력 제한을 사용한다.
해시 미설정 시 파일 삭제는 `403 ADMIN_DELETION_CONFIRMATION_FAILED`로 거부된다.
일괄 삭제는 중복 없는 양의 파일 ID 1~100개와 확인 비밀번호를 한 번만 받는다. 결과는 요청 순서대로
`results: [{fileId, status, code}]`이며 `status`는 `DELETED`·`ALREADY_DELETED`·`FAILED`다.
실패 항목의 `code`는 `FILE_TOO_RECENT`, `FILE_STILL_IN_USE`, `FILE_NOT_FOUND`, `FILE_DELETION_FAILED` 중 하나다.
비밀번호가 틀리면 전체 요청을 거부하고 어떤 파일도 삭제하지 않는다. 파일별 실패는 다른 파일의 처리를 막지 않는다.
S3 삭제 실패 시 `DELETING` 상태가 남으며 같은 파일 ID로 재시도할 수 있다. 완료된 단건 삭제 재요청은 `204`다.

`AdminProducersResponse`의 `auditionCount`는 각 가입 회원에 연결된 현재 공고의 수다. 공개 상태와 작성 경로에 관계없이 `ownerId`로 집계한다.
기획사 목록은 이메일 미인증(`PENDING`) 계정을 앞에 두고 최근 가입 순으로 정렬한다. 공고 목록은 최근 생성 순으로 전체를 반환한다.
무료 공연 목록은 최근 생성 순으로 전체를 반환한다. 각 공연은 `showId`, `title`, `status`, `companyName`(계정 기획사명),
`hostName`(공연에 따로 적은 주최 이름, 없으면 빈 문자열이며 관객에게는 `companyName`이 보임),
`externalReservationUrl`(운영자 공연의 외부 예매 주소, 기획사 공연은 빈 문자열이며 운영자 공연은 `companyName`이 `null`),
`externalReservationVisits`(예매하기로 외부 예매 페이지에 간 횟수, 기획사 공연은 0), `createdAt`,
전체 회차 정원 합 `totalCapacity`, 확정 매수 `reservedTickets`, 확정 건수 `reservationCount`, 취소 건수
`canceledReservationCount`와 시작 시각 순의 `sessions`를 담는다. 회차는 `sessionId`, `startsAt`, `capacity`와 같은 이름의
회차별 집계를 담으며 예매가 없으면 0이다. 예매자 이름·휴대폰과 예매번호는 반환하지 않는다.
`host-name`은 기획사가 계정 이름을 개인 이름으로 적은 경우처럼 운영자가 공연의 주최 이름을 대신 고칠 때 쓴다.
50자 이하이고 기획사 공연은 빈 문자열이면 계정 기획사명으로 되돌린다. 외부 링크 공연은 주최 이름이 필수이며
빈 문자열·공백만 보내면 `400 SHOW_INVALID_INPUT`으로 거절한다. 응답은 `showId`, `hostName`, `companyName`이다.
없는 공연은 `404 SHOW_NOT_FOUND`다. `admin_audit_logs`에 `SHOW_HOST_NAME_CHANGED`로 남기되 이름 원문은 담지 않는다.
`POST /api/v1/admin/shows`와 그 아래 경로는 기획사 계정이 없는 공연을 운영자가 직접 등록·관리할 때 쓴다. 이 공연은 등록한
운영자가 소유하고, 네이버 폼 같은 외부 링크로만 예매받는다. `AdminSaveShowRequest`는 `SaveShowRequest`에서
`remainingSeatsVisible`을 빼고 `hostName`(50자 이하)과 `externalReservationUrl`(500자 이하 http/https, 도메인에 점 필수)을
필수로 받는다. 빠지거나 비어 있으면 `400 INVALID_REQUEST`, 주소 형식이 틀리면 `400 SHOW_INVALID_INPUT`이다.
조회·수정·삭제·공개·마감·숨김·회차 API는 외부 링크 공연만 찾고 기획사 공연은 `404 SHOW_NOT_FOUND`로 다룬다. 회차는 정원 없이
시작 시각만 받고 응답의 `capacity`는 0이다. 이미지는 요청한 운영자 계정의 파일로 올리며 공연 소유자의 파일만 연결된다.
그 밖의 응답·회차 규칙은 기획사 API와 같다.
`admin_audit_logs`에 등록(`SHOW_CREATED`), 공개·마감·숨김·숨김 해제(`SHOW_STATUS_CHANGED`), 삭제(`SHOW_DELETED`)를 남긴다.
공고별 지원서 목록과 상세는 제출 당시 스냅샷을 반환한다. 상세의 비공개 제출 사진은 운영자 세션으로 콘텐츠 API에서 읽는다.
운영자 변경 기록은 최신순으로 페이지당 10건씩 반환한다. `AdminAuditLogsResponse`는 `logs`, `page`, `size`,
`totalElements`, `totalPages`를 담는다.

지원서 삭제는 `YESULIN_ADMIN_DELETION_PASSWORD_HASH`에 설정된 BCrypt 해시와 매 요청의 확인 비밀번호가 일치해야 한다.
성공하면 지원서의 동의·심사 기록·파일 참조와 해당 배역의 심사 완료 표시를 한 트랜잭션에서 지우며,
`file_assets`와 S3 객체는 보존한다. 성공한 삭제만 개인정보 없이 `admin_audit_logs`에 남긴다. 비밀번호 불일치 또는
해시 미설정은 `403 ADMIN_DELETION_CONFIRMATION_FAILED`, 없는 지원서는 `404 SUBMISSION_NOT_FOUND`다.
관리자 계정별 최근 10분 내 확인 실패 5회 시 삭제 확인만 10분 잠근다. 잠금 중에는 올바른 비밀번호도
`403 ADMIN_DELETION_CONFIRMATION_FAILED`로 거부하고 `message`에 남은 대기 초를 안내한다. 조회·로그인은 영향받지 않는다.
확인 성공은 실패 이력을 초기화하며 잠금 중 재요청은 잠금을 연장하지 않는다. 메모리 제한의 재시작·다중 서버 제약은
[배포 문서](operations/deployment.md)를 따른다.

로그 조회는 `logging.file.name`이 가리키는 파일의 끝부분만 읽는다. 파일 경로는 요청으로 바꿀 수 없고 쓰기도 하지 않는다.
`date`가 서버 시간대 기준 지난 날짜면 그날 압축 보관된 `{로그 파일}.{date}.{번호}.gz`를 최신 번호부터 풀어 읽고,
조건에 맞는 마지막 `limit`줄을 오래된 순으로 반환한다. 하루에 풀어 읽는 양에 상한이 있어 넘치면 더 오래된 보관 파일은
건너뛰고 `truncated=true`다. 보관 파일이 없으면(보관 기간 14일이 지난 날짜 포함) `available=true`와 빈 목록이다.
`date`가 없거나 오늘 이후면 현재 파일을 읽는다. 날짜 형식이 틀리면 `400 INVALID_REQUEST`다.
`limit`은 1~500이며 기본값은 200이다. `keyword`는 대소문자를 구분하지 않는 부분 일치다. 한 번에 읽는 바이트에
상한이 있다. 생략된 더 오래된 줄이 있으면 `truncated=true`이며, 읽기 상한과 줄 수 상한 어느 쪽 때문이든 참이 된다.
파일을 읽을 수 없으면 `available=false`다. `AdminLogResponse.lines`는 기존 프론트 호환을 위해 원문 줄을 유지하고,
`entries`는 각 줄을 다음 공통 필드로 구조화한다.

| 필드 | 설명 |
| --- | --- |
| `format` | 새 JSON Lines는 `STRUCTURED`, 기존 텍스트와 파싱 불가 줄은 `LEGACY` |
| `timestamp` | 파싱 가능한 로그 시각. 없으면 `null` |
| `level` | `TRACE`·`DEBUG`·`INFO`·`WARN`·`ERROR`. 알 수 없으면 `null` |
| `logger`, `thread`, `requestId`, `message` | JSON 또는 기존 표준 텍스트에서 추출한 공통 필드 |
| `attributes` | JSON의 이벤트별 추가 필드. 공통 필드는 중복해서 넣지 않는다. |
| `raw` | 원본 한 줄. 기존·파싱 불가 로그도 손실 없이 표시할 수 있게 한다. |

배포 직후 같은 파일에 기존 텍스트와 새 JSON이 섞여 있어도 모두 반환한다. JSON 한 줄이 손상됐으면 그 줄만
`LEGACY`로 반환하고 전체 조회는 계속한다. `lines`는 관리자 프론트가 `entries`로 전환된 뒤 별도 계약 변경에서 제거한다.

상태 변경 대상은 `PRODUCER` 계정뿐이다. `ACTIVE` 전환은 이메일 인증을 대신하는 수동 활성화다. 배우와 운영자 계정은 `409 MEMBER_STATUS_CHANGE_NOT_ALLOWED`,
없는 회원은 `404 MEMBER_NOT_FOUND`다. 성공한 변경은 `admin_audit_logs`에 실행 운영자·대상·`이전 -> 이후`로 남는다.

일정표 문자 대기열은 기획사에게 자동 발송으로 안내한 문자를 운영자가 직접 보내기 위한 목록이다. `PENDING`은 오래된 순
최대 200건, `SENT`는 최근 보낸 순 최대 100건을 주며 `pendingCount`는 상한과 관계없는 전체 대기 건수다. 각 문자는 `type`
(`ORGANIZER_LINK`·`ORGANIZER_TIME_REQUEST`·`ACTOR_INVITATION`·`ACTOR_SCHEDULE_CHANGED`), 작품명·단체명, 받는 사람 이름·번호,
본문, 대기·발송 시각을 담고 응답은 `Cache-Control: no-store`다. 완료 표시는 서로 다른 ID 1~100개를 받아 대기 문자만 `SENT`로
바꾸고 `TIMETABLE_MESSAGE_SENT` 감사 기록을 번호·본문 없이 남긴다. 이미 보낸 문자는 처음 기록을 유지하고, 없는 ID가 섞이면
`404 TIMETABLE_MESSAGE_NOT_FOUND`로 전체를 거절한다.

## 주요 오류 코드

| 영역 | 주요 코드 |
| --- | --- |
| 인증 | `AUTH_UNAUTHENTICATED`, `AUTH_INVALID_CREDENTIALS`, `AUTH_FORBIDDEN`, `AUTH_INACTIVE_MEMBER`, `AUTH_INVALID_EMAIL_VERIFICATION`, `AUTH_EXPIRED_EMAIL_VERIFICATION`, `AUTH_EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED`, `AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON`, `AUTH_INVALID_PASSWORD_RESET`, `AUTH_EXPIRED_PASSWORD_RESET` |
| 기획사 | `PRODUCER_INVALID_*`, `PRODUCER_NOT_FOUND`, `PRODUCER_DUPLICATE_EMAIL` |
| 공연 | `PERFORMANCE_HAS_AUDITIONS`, `PERFORMANCE_INVALID_*`, `PERFORMANCE_NOT_FOUND`, `PERFORMANCE_ROLE_NOT_FOUND` |
| 공고 | `AUDITION_INVALID_*`, `AUDITION_*_NOT_FOUND`, `AUDITION_PUBLISHING_NOT_READY`, `AUDITION_INVALID_STATUS` |
| 파일 | `FILE_UNSUPPORTED_CONTENT_TYPE`, `FILE_NOT_FOUND`, `FILE_UPLOAD_NOT_FOUND`, `FILE_METADATA_MISMATCH`, `FILE_NOT_READY` |
| 프로필·보관함 | `PROFILE_INVALID`, `*_INVALID_*`, `*_NOT_FOUND`, `*_LIMIT_EXCEEDED`, 영상 중복 |
| 지원서 | `SUBMISSION_INVALID*`, `SUBMISSION_NOT_FOUND`, `DUPLICATE_SUBMISSION`, `RECRUITMENT_CLOSED` |
| 심사 | `INVALID_SCREENING_REVIEW`, `SCREENING_REVIEW_NOT_FOUND`, `SCREENING_ROUND_NOT_READY` |
| 무료 공연 | `SHOW_NOT_FOUND`, `SHOW_SESSION_NOT_FOUND`, `SHOW_INVALID_INPUT`, `SHOW_INVALID_STATUS`, `SHOW_NOT_OPENABLE`, `SHOW_NOT_OPEN`, `SHOW_HAS_RESERVATIONS`, `SHOW_SESSION_BOOKING_CLOSED`, `SHOW_SESSION_NOT_ENOUGH_SEATS`, `SHOW_SESSION_CAPACITY_BELOW_RESERVED`, `SHOW_SESSION_HAS_RESERVATIONS` |
| 예매 | `RESERVATION_NOT_FOUND`, `RESERVATION_INVALID_INPUT`, `RESERVATION_DUPLICATE`, `RESERVATION_NOT_CHANGEABLE` |
| 가져온 공고 | `AUDITION_POST_NOT_FOUND`, `AUDITION_POST_INVALID_INPUT`, `AUDITION_POST_CATEGORY_NOT_SUPPORTED`, `AUDITION_POST_SOURCE_UNAVAILABLE`, `AUDITION_POST_FILE_REJECTED`, `AUDITION_POST_IMPORT_CONFLICT`, `AUDITION_POST_EDITED` |
| 공연사 | `COMPANY_NOT_FOUND`, `COMPANY_INVALID_INPUT` |
| 이벤트 | `EVENT_NOT_FOUND`, `EVENT_INVALID_INPUT` |
| 오디션 일정표 | `TIMETABLE_NOT_FOUND`, `TIMETABLE_INVALID_INPUT`, `TIMETABLE_ACTOR_NOT_FOUND`, `TIMETABLE_DUPLICATE_ACTOR`, `TIMETABLE_TOO_MANY_ACTORS`, `TIMETABLE_SLOT_UNAVAILABLE`, `TIMETABLE_SETTING_NOT_EXTENDABLE`, `TIMETABLE_ASSIGNMENT_CONFLICT`, `TIMETABLE_NOT_PUBLISHABLE`, `TIMETABLE_REQUEST_NOT_FOUND`, `TIMETABLE_MESSAGE_NOT_FOUND` |
| 운영 | `MEMBER_NOT_FOUND`, `MEMBER_STATUS_CHANGE_NOT_ALLOWED`, `ADMIN_DELETION_CONFIRMATION_FAILED` |

인가 공통 오류는 `401 AUTH_UNAUTHENTICATED`, `403 AUTH_FORBIDDEN`, `403 AUTH_INACTIVE_MEMBER`다.

### 이벤트 명함 연결과 입금 계좌

이벤트 생성·수정, 운영 결과와 공개 상세는 선택 필드 `registrationBankAccount`를 함께 쓴다.
값은 `{bankName, accountNumber, accountHolder}`이며 앞뒤 공백을 제거한 값이 각 1~50자다. 사용할 때 모두 필요하고
계좌번호는 숫자·공백·하이픈만 허용한다. 생략·null은 미사용이며 참가 신청서나 확인 팝업을 끄면 지운다.
팝업 안내 문구와 별도이고 복사는 접수를 발생시키지 않는다.

| API | 인증 | 계약 |
| --- | --- | --- |
| `GET /api/v1/public/business-cards/{publicId}` | 없음 | `{profileUrl}`. 목적지 미설정은 null, 없는/삭제된 명함은 404 |
| `GET /api/v1/public/business-cards/{publicId}/visit` | 없음 | 같은 응답과 이벤트 날짜별 방문 기록. HEAD는 기록하지 않음 |
| `PUT /api/v1/admin/events/{eventId}/registrations/{registrationId}/business-card` | Admin | `{profileUrl}`. null은 목적지 제거. HTTPS 주소만 받고 QR 경유 주소 순환은 거절 |
| `POST /api/v1/applicants/me/member-link-code` | Active Applicant | `{code, expiresAt, reissueAvailableAt, expiresInSeconds, reissueAfterSeconds}`. 코드 유효 10분·재발급 대기 30초 |
| `POST /api/v1/admin/events/{eventId}/registrations/{registrationId}/business-card/member` | Admin | `{code}`를 한 번 소비해 회원 연결 |
| `DELETE /api/v1/admin/events/{eventId}/registrations/{registrationId}/business-card/member` | Admin | 회원 연결만 해제 |
| `GET /api/v1/admin/events/{eventId}/business-card/visits?days=14` | Admin | 1~90일, `{fromDate, toDate, daily:[{date, visits}]}` |

운영 신청 결과에는 `businessCard: {publicId, url, profileUrl, memberId} | null`이 추가된다. 명함 요청만 UUID v4를
발급하며 `/events/cards/{publicId}` 주소는 목적지·회원 연결을 변경해도 유지한다. 운영 변경 응답도 같은 명함 객체다.
배포 중 구버전이 접수해 QR 키가 빠진 명함은 관리자 목록 조회·입금 변경·명함 연결 변경 시 누락분만 발급·저장한다.
코드 응답의 `expiresInSeconds`(600)·`reissueAfterSeconds`(30)는 서버 기준 남은 초이며, 화면은 응답을 받은 뒤
단조 시계로 경과 시간을 계산한다. 절대 시각 필드는 호환성을 위해 유지하고 기기 시각과 직접 비교하지 않는다.
명함 신청은 공개 참가 신청 API에서 직접 작성한 값으로만 접수하며 프로필 자동 연결은 제공하지 않는다.
공개 목적지·통계·코드 응답은 `Cache-Control: no-store`다. 코드는 해시만 보관하고 잘못된·만료·사용된 코드는
`400 MEMBER_LINK_CODE_INVALID`, 재발급 대기는 `409 MEMBER_LINK_CODE_COOLDOWN`이다.
운영 변경은 `EVENT_BUSINESS_CARD_CONNECTED`로 기록하며 대상 신청 ID만 남기고 주소·코드는 남기지 않는다.
프론트 QR 라우트는 GET에서 방문 API를 호출하고 집계 실패 시 목적지 조회로 대체한다. HEAD는 조회만 한다.
목적지가 없으면 `/networking/{publicId}` 안내, 명함이 없으면 404이며 리다이렉션도 캐시하지 않는다.

### PDF 완료 알림

`GET /api/v1/pdf-extractions/events`는 Active Producer 세션으로 접근하는 SSE다. `connected`와 `completed` 이벤트를 보내며 데이터는 `{jobId}`만 포함한다. `completed`는 추출 완료와 AI 완료·최종 실패·수동 재분석 접수 후 DB를 다시 읽으라는 변경 신호이며, 성공 판정을 의미하지 않는다. 본인 작업만 전달하고 DB 커밋 후 알린다. 15초 heartbeat와 3분 연결 만료 후 재연결을 사용한다. 알림 이력을 영구 보관하지 않으므로 재연결 시 DB 목록으로 동기화한다. 현재 인스턴스에 연결된 화면만 즉시 알림을 받으며 다중 인스턴스 간 알림 중계는 별도 범위다.
## 공개 익명 커뮤니티

공개 읽기와 좋아요·신고는 비회원도 사용한다. 새 글·댓글 POST는 활성 배우 계정 세션이 필요하다.
제작사·관리자 등 다른 역할은 403, 비로그인 생성은 401이다. 쓰기는 기존 CSRF 쿠키·헤더 검증을 유지한다.
신규 작성물은 세션 회원 소유이고, `expectedMemberId`가 세션과 다르면 409로 거절한다. 본문 회원 ID로 소유권을 부여하지 않는다.
PUT·DELETE는 저장된 소유 유형으로 확인한다. 기존 비회원 글은 유효 쿠키만으로 관리 가능하며 로그인 강제를 추가하지 않는다.
회원 작성물은 본인 활성 배우 세션이 필요하고 쿠키가 같아도 다른 계정의 권한이 되지 않는다.

글 응답의 `topic`은 FREE(자유), AUDITION_REVIEW(오디션 후기), PRACTICE(연습/발성), QUESTION(질문), PERFORMANCE(공연 소식) 중 하나다. 댓글 응답은 null이다. 생성 시 생략하면 FREE, 수정 시 생략하면 기존 주제를 유지한다. 지원하지 않는 주제명은 400이다. 동일 생성 키로 주제만 바꿔 재시도하면 409다.

기존 소유권·비회원 좋아요·신고는 서버 발급 `yesulin-community-owner` HttpOnly 쿠키를 사용한다.
Path=/api/v1/public/community, SameSite=Lax, Max-Age=400일, host-only다. local/test HTTP 외에는 Secure를 적용한다.
쿠키 확인 때 갱신하며 기존 헤더 `X-Community-Key`는 사용하지 않는다. 좋아요·신고에 쿠키가 없으면 400이다.
기존 SHA-256 소유 해시는 유지한다. 회원 참여 키는 별도 member 접두사이며 공개 응답·URL·로그에 넣지 않는다.
조회·이전·참여 상태 응답은 `Cache-Control: no-store`다.
댓글 생성 시 선택 필드 `replyToId`에 같은 글의 보이는 최상위 댓글 ID를 전달한다. 생략 또는 null은 일반 댓글이다. 글·댓글 응답에 `replyToId`(답글 대상 또는 null)를 포함하며, 댓글 목록은 답글도 생성 ID 순으로 페이지에 포함한다. 다른 글·삭제된 댓글·답글을 대상으로 새로 쓰면 404, 같은 요청 번호의 대상을 바꾸면 409다. 원댓글을 삭제해도 기존 답글은 조회된다.

기존 localStorage 키는 `X-Community-Legacy-Key` 헤더로 이전 전용 identity API에만 전달한다.
서버는 기존 키를 HttpOnly 쿠키로 옮겨 소유권 해시·좋아요·익명 번호를 유지한다. 기존 쿠키와 이전 키가 다르면
409 `COMMUNITY_IDENTITY_CONFLICT`로 거절하고 기존 쿠키를 교체하지 않는다. 형식이 잘못된 값은 400이다.
POST 성공만으로 저장됐다고 판단하지 않고 GET에서 같은 이전 키로 `ready: true`를 확인한 후 localStorage를 지운다.
응답 유실·쿠키 차단 때는 기존 키를 유지하고 동일한 키로 재시도한다. 키를 이미 잃은 브라우저의 복구 API는 없다.

| Method | 경로 (`/api/v1/public/community` 뒤) | 요청 / 응답 |
| --- | --- | --- |
| GET | `/identity` | `{ready: boolean}`. 쿠키 확인만 하며 새 키는 발급하지 않음. 이전 헤더가 있으면 해당 키와 쿠키의 일치도 확인 |
| POST | `/identity` | 본문 없음, CSRF 필수 → 204 + HttpOnly Set-Cookie. 기존 쿠키 재사용, 기존 키 이전 또는 서버 32바이트 난수 신규 발급 |
| GET | `/posts?topic={topic}&before={id}` | 모든 페이지 공개. 두 파라미터 모두 선택. 해당 주제의 최신 글부터 5개씩, topic 생략 시 전체 주제. `before`는 양수이며 해당 ID는 미포함 |
| GET | `/posts/popular` | 공개. 최근 7일 점수순 최대 5개. `[{id, title}]`; 없으면 빈 배열 |
| POST | `/posts` | `{requestId: UUID, title, body, topic?, authorMode, expectedMemberId}` → 201 작성물 |
| GET | `/posts/participation?postId={id}` | 본인 참여 상태. postId 생략 시 새 글. `{memberId, canWrite, fixedMode, profile: {name, photoUrl, path} 또는 null}`. fixedMode는 호환용으로 항상 null. 비로그인은 memberId/profile/fixedMode null·canWrite false. 회원 ID는 이 본인 응답에만 포함 |
| GET | `/posts/{postId}` | 200 작성물, 없거나 삭제되었으면 404 |
| PUT | `/posts/{postId}` | `{title, body, topic?}` → 200 수정 작성물 |
| DELETE | `/posts/{postId}` | 204, 본인만 가능 |
| GET | `/posts/{postId}/comments?after={id}` | 오래된 댓글부터 20개. `after` 기본 0, 해당 ID 미포함 |
| POST | `/posts/{postId}/comments` | `{requestId: UUID, body, authorMode, expectedMemberId, replyToId?}` → 201 작성물 |
| PUT | `/posts/{postId}/comments/{commentId}` | `{body}` → 200 수정 작성물 |
| DELETE | `/posts/{postId}/comments/{commentId}` | 204, 본인만 가능 |
| PUT | `/posts/{postId}/likes` | 본문 없음 → 200 `{likeCount, liked: true}`. 반복해도 한 번만 반영 |
| DELETE | `/posts/{postId}/likes` | 본문 없음 → 200 `{likeCount, liked: false}`. 이미 취소했어도 200 |
| POST | `/entries/{entryId}/reports` | `{requestId: UUID, reason, detail?}` → 204 접수 |

작성물 응답은 `{id, title, body, author, authorPhotoUrl, authorPath, authorMode, postAuthor, memberOwned, createdAt, updatedAt, commentCount, editable, likeCount, liked}`다.
`memberOwned`는 회원 소유 여부이며, 기존 쿠키 소유 작성물의 로그인 없는 관리 화면을 구분한다. 회원 식별자는 포함하지 않는다.
`authorMode`는 `ANONYMOUS` 또는 `PROFILE`이며 생성 요청에서 필수다. `postAuthor`는 글쓴이가 글과 같은 방식으로 작성했는지 나타낸다.
익명은 글별 작성자·공개 방식 조합의 첫 참여 순서에 따라 익명1·익명2로 표시하고 사진·경로는 null이다. 공개 참여자도 번호를 차지한다.
공개 모드는 현재 공개 배우 페이지의 이름·사진·경로만 반환한다. 비공개/잠금/공개 조건 미충족은 `프로필 비공개`,
계정 없음은 `알 수 없는 사용자`이며 사진·경로는 null이다. 공개 가능한 페이지 없이 PROFILE로 생성하면 409 COMMUNITY_PROFILE_REQUIRED다.
새 댓글마다 모드를 선택한다. 같은 생성 요청 번호에 다른 계정·모드·대상·내용을 보내면 409 COMMUNITY_REQUEST_CONFLICT다.
기존 번호는 보존하며 삭제된 댓글도 참여 순서에 포함한다. 익명 작성자 회원 ID·해시·프로필 연결 정보는 반환하지 않는다.
`likeCount`는 글의 좋아요 수이며 `liked`는 해당 브라우저의 선택 여부다. 쿠키가 없으면 `liked`는 false다.
댓글에는 좋아요를 지원하지 않아 `likeCount: 0`, `liked: false`다.
댓글의 `title`은 null이며 글 목록에도 본문을 포함한다. 목록·상세의 `editable`은 현재 소유 권한에 따라 계산한다. 댓글의 `commentCount`는 0이다.
목록은 `{items: 작성물[], nextCursor: number | null}`이고 다음 페이지가 없으면 null이다.
날짜는 ISO Instant이며 `updatedAt`이 `createdAt`과 다르면 수정 표시를 한다.
제목은 1~100자, 글 본문 1~5,000자, 댓글 1~1,000자다. 요청의 최대 길이를 검사한 뒤 줄바꿈·앞뒤 공백을 정리한다.

로그인 회원의 `GET /api/v1/community/notifications`는 최신 알림 최대 20개를 `[{commentId, postId, title, replyToId, seen, author, preview, createdAt}]`으로 반환한다. `author`는 글에서 보이는 이름과 같다(익명 댓글은 글 안의 `익명N`, 프로필 공개 댓글은 지금의 공개 이름이나 `프로필 비공개`·`알 수 없는 사용자`). `preview`는 댓글 본문의 공백을 한 칸으로 줄인 앞 80자(넘으면 `…`), `createdAt`은 댓글 작성 시각이다. `PUT /api/v1/community/notifications/{commentId}/read`는 자신의 알림만 읽음 처리하고, `PUT /api/v1/community/notifications/read-all`은 자신의 알림을 모두 읽음 처리한다. 둘 다 204를 반환하며 모든 경로에서 비회원은 401이다.

신고 사유는 `SPAM`, `HARASSMENT`, `PERSONAL_INFORMATION`, `OTHER`이고 선택 설명은 최대 1,000자다.
신고 원문·신고자·접수 목록을 공개하는 API는 없다. 접수 성공은 Slack 수신 완료를 뜻하지 않는다.

생성 요청 번호는 글·댓글 전체에서 고유하며, 신고 요청 번호는 신고 전체에서 고유하다.
같은 번호·같은 권한·같은 원래 내용·같은 대상의 재시도는 중복 저장하지 않는다(생성 재시도도 201).
편집 후에도 원래 생성 내용으로 재시도할 수 있고, 현재 작성물을 반환한다. 삭제 뒤 재시도는 404다.
쓰기 도중 타임아웃이 나면 같은 번호로 재시도한다. 다른 내용이나 브라우저에서 번호를 재사용하면
409 `COMMUNITY_REQUEST_CONFLICT`다. 잘못된 입력은 400, 다른 작성자의 수정·삭제는
403 `COMMUNITY_NOT_OWNER`, 없는 글·댓글이나 다른 글에 속한 댓글은 404 `COMMUNITY_NOT_FOUND`다.
삭제 API를 다시 호출하면 404이며 댓글 수는 두 번 차감되지 않는다.

글 행을 잠근 상태에서 글 수정·삭제, 댓글 변경·신고·좋아요 등록/취소를 처리해 상태를 함께 맞춘다.
좋아요는 `(post_id, owner_hash)` 고유 제약을 두며 토글 요청 대신 원하는 상태를 PUT/DELETE로 지정한다.
두 요청이 동시에 오면 서버에서 처리한 순서대로 반영한다. 삭제·없는 글과 댓글 ID에 대한 좋아요 요청은 404다.
최초 신고 알림도 같은 트랜잭션에 기록한다. 별도 사용자 추적·조회수·분석 API는 없다.
