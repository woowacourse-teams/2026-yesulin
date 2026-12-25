# 파일 저장

## 현재 흐름

1. 공연 포스터 또는 배우 사진 upload request API를 호출한다.
2. 서버는 `PENDING` FileAsset과 만료 10분의 S3 presigned PUT URL을 반환한다.
3. 클라이언트가 원본 `File`을 `arrayBuffer()`로 읽어 같은 크기의 메모리 `Blob`을 만들고 반환받은 URL에 PUT한다.
4. 클라이언트가 completion API를 호출한다.
5. 서버는 S3 HEAD의 Content-Type과 크기를 요청 metadata와 비교하고 일치하면 `READY`로 바꾼다.

공연 포스터는 JPEG·PNG·WebP 최대 30MB, 배우 사진은 같은 형식 최대 20MB다.

iOS WebKit의 disk-backed `File` 접근 실패를 피하기 위해 지원서 사진·프로필 사진·공연 포스터 모두 원본 `File`을
네트워크 body로 직접 보내지 않는다. `NotFoundError`, `Failed to fetch` 계열 또는 completion의
`FILE_METADATA_MISMATCH`만 같은 presigned URL로 최대 한 번 덮어쓴다. completion은 0바이트를 포함해 기대한
Content-Type·크기와 다르면 `READY`로 전환하지 않는다.

## 이벤트 명함 사진

이벤트 명함 사진은 `createUploadIfAbsent`에서 `If-None-Match: *`를 서명한다. 기존 객체가 없을 때만 PUT을 허용하므로
별도의 존재 확인과 쓰기 사이에 다른 요청이 끼어들 수 없다. 브라우저 PUT을 위해 버킷 CORS에서 이 헤더를 허용해야 한다.
[신청 계약](api.md#이벤트-참가-신청)에 따라 재발급한 경우 확정하지 않은 이전 키는 기존 미사용 사진 정리 대상이다.
서명 전에 발급된 일반 URL의 조건은 바뀌지 않는다. 현재 객체가 삭제된 키의 재생성이나 별도 쓰기 권한까지 막는 정책은 아니다.

## 이벤트 프로필 점검 PDF

`private/event-profile-reviews/{UUID}.pdf`는 추출 입력 경로와 분리한다. 서명에 파일 길이와
`application/pdf`, `If-None-Match: *`를 포함한다. 최종 접수 전에 행사 잠금과 트랜잭션 밖에서 발급한 길이만큼
한 번 읽는다. 응답의 전체 길이·범위·형식이 일치하는지 확인한다. 처음 16바이트의 버전과 마지막 1KiB의
startxref 위치·EOF 표시를 검사하고 PDFBox로 자동 복구 없이 문서와 첫 페이지 구조를 연다.
비밀번호가 필요하거나 페이지가 없는 파일은 거절한다. 전체 렌더링과 내용 추출은 수행하지 않는다.

서버 한 대당 두 건을 동시에 검사하고 최대 여덟 건을 대기시킨다. 저장소 읽기 제한은 5초이며
접수 요청은 대기 시간을 포함해 최대 8초 동안 결과를 기다린다. 과부하·시간 초과·저장소 장애 시
접수를 확정하지 않는다. 장애 로그에는 검사 단계와 오류 분류만 남기고 파서 원문 로그는 끈다.

접수된 파일 크기는 `profile_review_registrations`와 `profile_review_uploads`를 `upload_key`로 연결한
행의 `size_bytes`로 집계한다. 발급·실패·재시도만 있는 파일은 집계에서 제외한다.

배우가 직접 가져오기를 요청하면 같은 비공개 버킷에서 `private/pdf-extractions/inputs/{jobId}/source.pdf`로
서버가 복사한다. 원본 크기·형식 확인 후 원본 ETag 일치와 대상 키 부재를 조건으로 건다. 배우 작업을 지울 때는
점검 원본 경로를 건드리지 않는다. 복사 실패로 취소하면 작업별 입력과 결과 경로의 객체를 즉시 삭제한다.
새 가져오기가 만료된 미확정 작업을 대체하면 그 작업의 정리 일정을 새 예약과 함께 저장하고 다음 정리 주기에 삭제한다.
첫 성공 후 2시간 동안 진행 중이던 추출기의 쓰기를 기다린다. 이 유예는 [Lambda 실행 시간 제한](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html)과
저장소 요청 지연을 고려해 정했다. 30분마다 기한이 된 작업을 예정 시각과 작업 ID 순서로 최대 100건 처리한다.
재확인 시 새 객체가 있으면 지우고 다시 2시간 뒤 확인한다. 비어 있는 것을 확인해야 정리를 끝낸다.
삭제 실패 시 30분 뒤로 미루고 첫 삭제부터 재개한다. 콜백이 오지 않거나 서버가 재시작해도 DB에 일정이 남는다.
[롤백 전 대기 조회와 재개 순서](operations/deployment.md#점검-pdf-가져오기-중단과-사본-정리)를 따른다.
버전 관리 버킷의 과거 버전 영구 삭제는 기존 버킷 수명 주기 설정을 별도로 확인한다.
운영 전 입력 경로의 S3 알림이 `s3:ObjectCreated:Copy`를 포함하는지 확인한다.

[관리자 다운로드](api.md#관리자-프로필-점검-신청--3개)는 접수와 업로드의 행사·회원 일치 및 확정 상태를 검사한다.
개별 접수 번호나 일괄 건수를 `EVENT_REGISTRATION_EXPORTED`로 기록한 후 트랜잭션 밖에서 원본을 읽는다.
개별 PDF와 ZIP은 일반 S3 클라이언트로 내려받는다. 회원 PDF와 일반 참가 사진을 접수할 때 사용하는
검증용 연결 풀과 분리하며, 두 경로 모두 범위 응답의 크기와 형식을 대조한다.
감사 기록은 다운로드 요청을 뜻하며 전송 완료를 보장하지 않는다. 파일마다 15초 안에 형식과 크기를 대조하고
ZIP은 한 번에 한 파일씩 무압축으로 쓴다. 하나라도 읽지 못하면 유효한 일부 파일 묶음을 만들지 않는다.

미확정 파일은 서명 만료 24시간 뒤부터 정리한다. 신청이 없는 비공개 점검 행사를 삭제해도 이 일정은 유지된다.
15분마다 최대 200건을 예약하고 저장소 삭제 뒤 기록을 지운다. 실패한 건은 한 시간 뒤 다시 처리한다.
접수된 원본은 정리 대상에서 빼며, 로컬 버킷 정책은 환경 접두사 아래 `public/`에만 익명 읽기를 허용한다.
LocalStack 3.8.1에서는 해당 정책을 적용해도 비공개 키의 익명 읽기가 성공했다. 로컬에서는 가상 자료만 쓰고
모집 전에는 대상 버킷에서 비서명 읽기 거절과 덮어쓰기 거절을 확인한다.

## 공개·비공개 경로

- 공연 포스터는 `public/files/{UTC yyyyMMdd}/{UUID}` 논리 키로 저장한다. CloudFront 원본 경로는
  `/yesulin/public`이며, 응답 URL에서는 `public/`을 제외한 `/files/...` 경로를 사용한다.
- 로컬 LocalStack의 공개 base URL은 버킷과 팀 prefix 뒤의 `/public`까지 포함한다. 따라서 운영 CDN과 동일하게
  `public/`을 제외한 `/files/...` 응답 URL로 실제 `yesulin/public/files/...` 객체를 읽는다.
- 로컬 LocalStack의 브라우저 업로드 CORS는 `http://localhost:3000`, `http://localhost:3001`과 실제 API 검증용
  `http://localhost:3200`을 허용한다.
- 배우 사진은 `private/actor-photos/{UTC yyyyMMdd}/{UUID}` 논리 키로 저장한다. private 키는 CloudFront
  URL로 변환하지 않는다.
- PDF로 프로필 채우기에서 보관함에 넣은 사진 후보는 서버가 추출 이미지를 읽어 같은 배우 사진 키로 새로 올린다.
  원본 PDF(`private/pdf-extractions/inputs/{jobId}/`)와 추출 결과·이미지(`private/pdf-extractions/results/{jobId}/`)는
  배우가 결과를 닫거나 결과가 나온 뒤 24시간이 지나면 접두사째 지우고, 추출 결과 DB 행도 함께 지운다. 공연사 PDF 심사의
  원본·결과는 이 규칙으로 지우지 않는다.
- S3 실제 키는 논리 키 앞에 `YESULIN_STORAGE_S3_KEY_PREFIX`를 붙인다. 현재 staging 기준으로 포스터는
  `yesulin/public/files/...`, 배우 사진은 `yesulin/private/actor-photos/...`이다.

배우 사진 내용은 `GET /api/v1/files/{fileId}/content`로만 제공한다. Spring이 S3 객체를 읽어
`Cache-Control: no-store, must-revalidate`와 원본 Content-Type으로 응답한다. 조회자는 파일 소유 배우이거나,
해당 파일이 `SUBMISSION_PHOTO → Submission → Audition.ownerId`로 연결된 공고의 공연사여야 한다. 그 밖의
회원과 존재하지 않는 파일에는 동일하게 `404`를 반환한다.

## 서버가 직접 올리는 파일

운영자가 OTR에서 가져온 공고의 본문 사진·첨부파일은 presigned URL 없이 서버가 `ObjectStorage.put`으로 올린다.
키는 공고 전용 `public/audition-posts/{UTC yyyyMMdd}/{UUID}`이며 공개 CDN 주소로 응답한다.
개발·운영 S3 실제 키는 각각 `yesulin/dev/public/audition-posts/...`, `yesulin/prod/public/audition-posts/...`다.
CloudFront의 `/dev/audition-posts/*`, `/prod/audition-posts/*` 동작을 각 환경의 기존 공개 S3 원본에 연결하고,
뷰어 요청 함수 `yesulin-public-path-rewrite`가 환경 접두사를 제거해 `/audition-posts/...`로 전달한다.
함수는 `files`와 `audition-posts`만 허용하고 빈 경로 조각·`.`·`..`는 거부한다.
공연 포스터와 이미 `public/files/`에 저장된 파일을 위해 기존 `/dev/files/*`, `/prod/files/*` 동작도 유지한다.
기존 공고는 객체 이동·재가져오기 없이 같은 주소로 제공한다. 키마다 내용이 바뀌지 않으므로
`Cache-Control: public, max-age=31536000, immutable`을 붙이고, 첨부는 `Content-Disposition: attachment`와
원래 파일 이름(RFC 6266 `filename*`)을 객체에 설정한다. 파일 이름은 한글 완성형(NFC)으로 맞춰 저장해, 맥에서 올린
자모 분리형(NFD) 이름이 윈도우에서 풀려 보이지 않게 한다. 내용은 원문 응답 길이만큼 스트림으로 보낸다.
이 파일은 `file_assets`·`file_references`에 기록하지 않고 `audition_post_files`가 키를 소유한다.
원문으로 다시 가져와 교체하면 커밋 뒤 이전 객체를 지운다.

운영자나 기획사가 공고를 쓰거나 고칠 때 더하는 사진·첨부도 같은 `public/audition-posts/` 키를 쓴다. 브라우저는 형식(`Content-Type`)만 서명한
presigned PUT으로 바로 올려서 버킷 CORS에 다른 헤더를 허용하지 않아도 된다. 공고를 저장할 때 서버가 HEAD로 형식·크기를 확인하고,
같은 키로 복사(`MetadataDirective=REPLACE`)해 서버가 올린 공고 파일과 같은 `Cache-Control`과 첨부의 `Content-Disposition`을 붙인다.
올릴 자리는 `audition_post_uploads`에 키·올린 회원(운영자 또는 기획사)·형식·크기로 기록하고, 저장하면서 공고 파일로 확정할 때 지운다. 하루가 지나도록
확정하지 않은 업로드는 매일 04:30(한국 시간) 정리 작업이 저장소 객체와 기록을 함께 지운다. 객체를 지우지 못하면 기록을 남겨 다음에 다시 시도한다.

## 공개 공고·공연 카드 썸네일

- 공연 포스터를 연결·교체하거나 다시 공개할 때, 공고 첫 사진을 저장·교체·가져오거나 공고를 공개할 때 원본 객체 키로 작업을 등록한다. 작업 등록은 게시물과 같은 DB 트랜잭션에 들어간다.
- 백그라운드 작업은 인스턴스 간 DB 잠금으로 한 번에 한 장을 처리한다. 원본이 최대 30 MiB, 4,800만 픽셀 이내인 JPEG·PNG·GIF·WebP를 읽고, 비율과 방향을 반영한 최대 640×1280 JPEG를 만든다. 가로의 두 배를 넘는 세로 이미지는 카드에 보이는 상단을 사용한다. GIF는 첫 프레임을 쓰며 축소본이 원본만큼 크면 원본 URL을 사용한다.
- 원본 뒤에 `/card-v1.jpg`를 붙인 키에 저장한다. 기존 `files`·`audition-posts` CloudFront 경로를 통해 제공한다. 공개 목록은 준비된 축소본을 우선하고 대기·실패·건너뜀 상태는 원본을 사용한다. 상세 및 확대 화면은 원본을 사용한다.
- 변환·저장 장애는 최대 세 번 시도한다. 기존 이미지 백필을 다시 제출할 때 `retryFailed`로 실패를 다시 예약할 수 있다. 원본을 삭제할 때 준비 상태를 제거하고 파생 파일 삭제를 예약한다. 삭제에 실패하면 다시 시도하고, 삭제된 썸네일은 CDN 무효화를 요청한다. 썸네일 캐시 기간은 10분이다.
- 기존 이미지 전환은 [홈 배치 운영 절차](../../ops/poster-thumbnails/README.md)를 따른다.

## 공연사 대표 사진

공연사 대표 사진도 서버를 거치지 않는 presigned PUT으로 올린다. 브라우저가 먼저 긴 변 1600px JPEG로 줄이고 방향을 바로잡아 다시
그리므로 휴대폰 원본(HEIC·수십 MB)을 거절하지 않고, 촬영 위치 같은 EXIF는 남지 않는다. 서버는 JPEG·PNG·WebP 10MB까지 받는다.

- 운영자 사진은 `public/files/companies/{UTC yyyyMMdd}/{UUID}`에 둔다. 공연 포스터와 같은 `/files/*` CDN 동작으로 제공하므로
  CloudFront 설정을 바꾸지 않는다. 확정할 때 공고 파일과 같은 `Cache-Control`을 붙인다.
- 정보 수정 요청 사진은 로그인 없이 누구나 올리므로 `private/company-photos/{UTC yyyyMMdd}/{UUID}`에 두고, 운영자는
  `GET /api/v1/admin/company-edit-requests/{id}/photo`로만 본다. 운영자가 그 사진을 쓰기로 하면 서버가 읽어 공개 경로로 복사한다.
- 올릴 자리는 `company_photo_uploads`에 키·올린 운영자(요청 사진은 없음)·형식·크기로 기록하고, 확정할 때 지운다. 확정할 때
  HEAD로 형식·크기를, 객체 앞 12바이트로 JPEG·PNG·WebP 서명을 확인한다. 하루가 지나도록 확정하지 않은 업로드는 매일 04:40(한국
  시간) 정리 작업이 객체와 기록을 함께 지운다.
- 대표 사진을 바꾸거나 지우면 이전 공개 객체를, 수정 요청을 적용하거나 반려하면 비공개 요청 사진을 커밋 뒤 지운다.

## 배우 페이지 공개 사진 사본

배우 사진 원본은 비공개 경로에 그대로 두고, 배우 페이지에는 공개용 사본을 CDN으로 준다. 화면이 원본
(`GET /api/v1/files/{fileId}/content`, 소유 배우 허용)을 받아 공연사 대표 사진과 같은 방법으로 긴 변 1600px JPEG로 줄이고
presigned PUT으로 올린다. 다시 그리므로 EXIF는 남지 않는다. 서버는 JPEG 10MB까지 받는다.

- 사본은 `public/files/actor-pages/{UTC yyyyMMdd}/{UUID}`에 둔다. 공연 포스터와 같은 `/files/*` CDN 동작으로 제공하므로
  CloudFront 설정을 바꾸지 않는다. 확정할 때 HEAD로 형식·크기를, 객체 앞 3바이트로 JPEG 서명을 확인하고
  `Cache-Control: public, max-age=600`을 붙인다. 지워지는 객체라 다른 공개 파일의 1년 `immutable`을 쓰지 않는다.
- 저장소 키는 `photo_library_items.public_copy_object_key`에 둔다. 공개 사진에만 붙이며 `file_assets`·`file_references`에는
  기록하지 않는다.
- 올릴 자리는 `photo_public_copy_uploads`에 키·배우·사진·형식·크기로 기록하고, 같은 배우가 같은 사진에 확정할 때 지운다.
  하루가 지나도록 확정하지 않은 업로드는 매일 05:00(한국 시간) 정리 작업이 객체와 기록을 함께 지운다.
- 사진을 비공개로 바꾸거나 지우거나 사본을 새로 붙이면 이전 사본을, 공개 중이던 페이지가 비공개 요청·자동 비공개·운영자 잠금으로
  내려가면 모든 사본을 정리 대상으로 삼는다. 사본 키의 연결을 제거하는 변경과 `photo_public_copy_deletions` 등록을 같은 DB
  트랜잭션에서 처리한다. 커밋 뒤 백그라운드 작업에 정리를 요청한다. 실행이 시작되기 전에 서버가 멈추거나 삭제에 실패하면
  매일 05:00(한국 시간) 정리 작업이 남은 기록을 처리한다. S3 삭제가 성공한 사본은 CDN 무효화를 요청한 뒤 대기 기록을 지운다.
  S3에서 이미 제거된 사본도 같은 키로 다시 정리할 수 있다.
- 무효화는 `YESULIN_STORAGE_CLOUDFRONT_DISTRIBUTION_ID`에 배포 ID를 넣은 환경에서만 요청한다. 서버 실행 역할에
  `cloudfront:CreateInvalidation` 권한이 있어야 하며, 비워 두면 요청하지 않고 지운 사본은 캐시 기간(10분) 안에 사라진다.
  보는 사람이 요청하는 경로(`/dev/files/...`)와 CDN 함수가 환경 접두사를 뗀 경로(`/files/...`)를 함께 무효화한다.
  요청이 실패해도 사용자 요청은 실패시키지 않고 WARN 로그만 남긴다.
- 지원서에 첨부된 사진과 원본의 비공개 접근 규칙은 바꾸지 않는다.

## 이벤트 이미지

이벤트 대표·상세 이미지와 PC·모바일 배너 이미지도 presigned PUT으로 올린다. 배너는 이미지 안에 글자가 있어 브라우저가 줄이거나 다시
그리지 않고 원본을 올리며, 서버는 JPEG·PNG·WebP 5MB까지 받는다.

- 운영자만 올리고 `public/files/events/{UTC yyyyMMdd}/{UUID}`에 둔다. 공연 포스터와 같은 `/files/*` CDN 동작으로 제공하므로
  CloudFront 설정을 바꾸지 않는다.
- 올릴 자리는 `event_image_uploads`에 키·올린 운영자·형식·크기로 기록하고, 이벤트를 저장하며 확정할 때 지운다. 확정할 때 HEAD로
  형식·크기를, 객체 앞 12바이트로 서명을 확인하고 공고 파일과 같은 `Cache-Control`을 붙인다. 다시 그리지 않으므로 EXIF는 지우지 않는다.
- 하루가 지나도록 확정하지 않은 업로드는 매일 04:50(한국 시간) 정리 작업이 객체와 기록을 함께 지운다. 이미지를 바꾸거나 지우면
  이전 객체를 커밋 뒤 지운다. 상세 이미지는 `event_detail_images`에 순서대로 저장하며, 같은 이벤트의 대표·배너·상세 중 다른 위치에서 계속 쓰는 객체는 지우지 않는다.

## 소유권과 참조

- 모든 파일 동작은 소유 member ID를 검증한다.
- READY 파일만 공연 포스터, 사진 보관함과 지원서에 연결할 수 있다.
- 사진 보관함 삭제는 보관함 항목의 soft delete다.
- 지원서가 참조하는 사진과 포스터는 별도 reference registry에 기록해 제출 스냅샷과 개인 보관함을 분리한다.
- 운영자가 베타 지원서를 삭제하면 지원서의 reference만 제거하고 `file_assets`와 S3 객체는 보존한다.
- 사진보관함과 지원서 상세의 사진 URL은 private 콘텐츠 API 상대 경로를 반환한다.

## 미사용 파일 관리자 조회

- 관리자가 `/api/v1/admin/files/unreferenced`를 호출하면 기간과 관계없이 미참조 `PENDING`·`READY` 파일을
  페이지별로 조회한다. 삭제 진행 중인 `DELETING` 파일도 재시도를 위해 표시한다. 자동 실행은 하지 않는다.
- `PENDING`의 미사용 시작 시각은 업로드 요청 시각, `READY`는 업로드 완료 또는 마지막 연결 해제 시각이다.
  생성 시각이 없던 기존 파일과 마지막 연결 해제 시각을 알 수 없는 기존 `READY` 파일은 각각 배포 시각부터
  보수적으로 계산한다.
- `file_references`와 공연·사진 보관함·지원서·공연 예매의 활성 참조를 모두 확인한다. 사진 보관함에서
  soft delete된 항목은 활성 참조로 보지 않는다.
- 조회 응답은 파일 ID, 소유자 ID, 상태, 공개·비공개 범위, 생성·미사용 시작·삭제 가능 시각 및 7일 경과 여부만 담는다.
  원본 파일명과 저장소 키는 보내지 않는다. 조회 과정에서 DB 행과 S3 객체는 변경하지 않는다.
- 목록은 조회 시점의 상태다. 삭제 시점에는 서버가 참조와 기간을 다시 검사한다.
- 수동 삭제는 지원서 삭제에서 이미 사용하는 관리자 2차 확인 비밀번호를 요구한다.
  선택한 파일 최대 100개를 한 요청으로 보내고 비밀번호는 한 번만 확인한다. 7일 이상 미사용인 파일만 `DELETING`으로 전환한 뒤
  S3 객체를 삭제하고 `DELETED`와 관리자 감사 기록을 남긴다. S3 삭제가 실패하면 `DELETING`을 유지하며
  관리자가 실패한 파일을 다시 선택해 재시도한다. 성공·실패 결과는 파일별로 반환한다.
  `file_assets` 행은 삭제 상태와 이력을 위해 남긴다.
- 공개 이미지의 S3 원본이 삭제되어도 CDN에 이미 캐시된 응답은 즉시 사라진다고 보장할 수 없다.

## 현재 하지 않는 것

공연사 대표 사진·이벤트 이미지·배우 페이지 사진 사본을 뺀 파일의 magic byte 검사, 공연사 대표 사진·배우 페이지 사진 사본을 뺀
파일의 EXIF 제거, 이미지 디코딩, 악성 파일 검사와
미참조 객체의 자동 정리는 아직 구현되지 않았다. 이벤트 이미지는 원본을 그대로 올리므로 EXIF가 남는다. 이 항목은
[미구현 사항](../../docs/implementation-gaps.md)에서만 관리한다.
