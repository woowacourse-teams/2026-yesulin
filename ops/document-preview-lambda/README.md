# 공연사 지원서 PDF 미리보기

Spring이 심사 소유권과 원본 정보를 확인해 서명한 파일만 비공개 S3에 올린다.
PDF는 기존 추출기가 직접 받는다. 비PDF의 접수 완료를 DB에 기록한 서버는 아웃박스를 통해 SQS에 변환 작업을 보낸다. 환경별 전환 전에는 기존 S3 생성 알림이 변환을 시작한다.
변환기는 LibreOffice(DOCX·PPTX) 또는 ahwp(HWP·HWPX)로 PDF를 만든다. Spring에 파생본 정보를 먼저 확정한 뒤 동일한 바이트를 기존 추출기의 입력에 게시한다.
공연사 원본과 미리보기는 각각 권한 확인 후 열람한다.

## 기존 개발·운영 변환기를 서버 발행 큐에 연결하기

Spring 배포 환경 파일에서 `YESULIN_DOCUMENT_CONVERSION_QUEUE_URL`에는 실제 대상 큐의 전체 URL을 적는다. 워커·권한 확인을 마친 환경만 `YESULIN_DOCUMENT_CONVERSION_RELAY_ENABLED=true`로 발행을 켠다. 기본값은 `false`다.

첫 메시지는 작업 UUID와 변환 명령을 담는다. 공연사가 다시 변환을 요청하면 같은 UUID에 양수인 `generation`을 더한다. 생략된 시도 번호는 0이다.

```json
{"jobId":"00000000-0000-4000-a000-000000000002","operation":"CONVERT"}
```

1. 원본 접수 복구와 서버 아웃박스·작업 조회·`PREVIEW_FIND` 전송 API를 먼저 배포한다. 서버 발행은 꺼 두고 기존 `originals/` 생성 알림을 유지한다. 개발에서 먼저 전환한 후 운영 환경에도 같은 순서를 적용한다.
2. 큐를 새로 만들 때는 `conversion-queue.yaml`을 **별도 스택**으로 배포한다. 이 스택이 기존 큐를 소유한다면 같은 스택을 업데이트한다. 기존 변환 함수와 실행 역할, 서버의 큐 발행 역할, Spring이 실제 S3 조회에 쓰는 역할(`StorageRoleName`), 버킷과 환경별 실제 prefix, 운영자가 구독한 같은 리전 SNS 주제 ARN을 지정한다. Spring의 두 동작이 같은 역할을 쓰면 두 역할 파라미터에 같은 값을 준다. 서버의 S3 역할에는 `previews/{reviewId}/{jobId}/preview.pdf` 키를 접두사로 한 `max-keys=1` 목록 조회가 필요하다. 공유 버킷의 명시적 거부 규칙도 확인한다. 변환 함수에는 해당 큐의 소비 권한만 추가한다. 스택은 환경별 Standard 큐·DLQ, Lambda 매핑 및 경보를 만든다. 함수 타임아웃 180초 이하, 동시 실행 여유 2개 이상, 경보 SNS의 수신 여부를 확인한다. 매핑은 메시지 1건씩 받고 개별 실패를 보고한다.
   - 운영 기본값(`RetryProfile=prod`)은 큐 가시성 제한 1,080초, 최대 수신 5회다. 배치 대기 시간이 0초일 때 AWS는 함수 실행 제한의 6배 이상과 최대 수신 횟수 5회 이상을 권장한다. [AWS Lambda와 SQS 설정](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html)
   - dev 스택은 `RetryProfile=dev`로 배포한다. 함수 실행 제한은 180초, 큐 가시성 제한은 300초, 최대 수신은 첫 수신을 포함해 3회다. 복구 실험은 빨라지지만 일시적인 호출 제한이나 장애가 이어지면 메시지가 더 일찍 DLQ로 넘어갈 수 있다.
   - 수동으로 만든 기존 큐는 원본 큐의 가시성 제한과 최대 수신 횟수만 해당 환경 값으로 변경한다. 변경 후 두 값과 기존 DLQ ARN, Lambda 매핑을 확인한다.
3. 새 ZIP을 올리기 전에 합성 지원서로 서버의 `PREVIEW_FIND`가 빈 키에 204, 저장된 PDF에 200과 GET 서명을 주는지 확인한다. 기존 변환 함수에 이번 ZIP을 배포하고 핸들러를 `worker.direct_handler`로 유지한다. 개발과 운영 모두 `DOCUMENT_PREVIEW_STORAGE_MODE=presigned`와 환경별 전송 토큰을 준비한다. 완료 콜백용 토큰은 별도다. 전환 기간의 S3 직접 호출과 서버 명령 모두 저장된 PDF부터 찾는다.
4. 서버의 `yesulin.pdf-extraction.conversion-queue-url`에 연결한 원본 큐의 URL(스택 배포 시 `QueueUrl`)을 지정한다. 해당 환경의 Spring 인스턴스가 모두 새 버전인지 확인한 뒤 `yesulin.pdf-extraction.conversion-relay-enabled=true`로 발행기를 켠다. 합성 DOCX로 발행 기록, 매핑의 소비, 심사함의 미리보기, PDF 원본 업로드의 변환 요청 0건을 확인한다. 배포 전 대기 건의 재발행 상태도 확인한다.
5. 소비와 미처리 작업 복구를 확인한 뒤 공유 버킷의 현재 알림 설정을 백업한다. **이 환경의 변환 Lambda ARN과 이 환경의 `originals/` 접두사가 모두 일치하는** 생성 알림 하나만 제거한다. 다른 운영자와 동시에 알림을 수정하지 않는다. 적용 직전과 적용 직후의 설정을 비교해 `inputs/` 추출기, 다른 환경과 다른 서비스의 규칙을 보존한다. 전환 기간 두 경로가 같은 작업을 처리해도 조건부 PUT과 서버 해시 검증으로 같은 PDF를 사용한다.
6. 롤백하려면 해당 환경의 예전 원본 알림 한 건을 현재 설정에 병합해 복구하고 합성 문서로 동작을 확인한다. 그 뒤 서버 발행을 멈춘다. 이미 발행한 메시지는 큐와 소비기를 유지해 처리하고, 미발행 아웃박스도 점검한다.

시도 추적을 도입하는 환경에서는 **새 워커 ZIP → 서버와 마이그레이션 → 프론트** 순서로 배포한다. 새 워커는 기존 서버와 통신할 때 추가 신호를 보내지 않는다. 새 서버가 작업 조회 응답에 `trackingVersion: 1`을 주면 워커는 같은 전송 인증으로 `INTERRUPTED` 또는 `INPUT_PUBLISHED`를 통보한다. 새 시도 번호가 들어간 메시지는 구버전 워커가 읽을 수 없으므로 진행 중인 재시도를 확인한 후 롤백한다.

Lambda는 전송 인증으로 `POST /internal/v1/pdf-extractions/preview-transfers/jobs`에 작업 ID를 보낸다. 서버가 접수된 지원서 원본 키·ETag·크기를 확인하면 기존 전송 API로 원본 하나의 짧은 GET 주소를 받는다. 확인된 삭제나 변환 불가 확정은 재전달을 끝낸다. READY로 저장된 작업은 기존 PDF로 후속 입력 게시까지 완료한다. 지원하지 않는 문서 구조나 허용 페이지 수 초과처럼 파일에서 확인한 제한은 변환 불가로 저장한다. 엔진 시간 초과·강제 종료·원인을 알 수 없는 종료 코드·파일 시스템 오류는 재시도한다. S3나 서버가 응답하지 않으면 실패한 메시지 ID를 반환한다. 함수 자체가 종료돼 응답이 없으면 메시지는 가시성 시간이 지난 뒤 다시 전달될 수 있다.

**운영 확인.** 원본 큐에서 가장 오래된 메시지가 10분을 넘거나 DLQ에 1건 이상 보이면 지정한 SNS로 알린다. 원본 큐는 4일, DLQ는 14일 보관한다. 소비가 재개되지 않으면 원본 큐의 메시지도 만료될 수 있으므로 적체 경보를 먼저 확인한다. Lambda 매핑 상태·권한·서버 응답을 복구한 뒤 DLQ에서 원래 큐로 redrive한다. 이미 보낸 작업도 같은 UUID를 사용하므로 원본을 다시 업로드할 필요가 없다. Standard 큐의 DLQ 보관 기한은 최초 발행 시각에서 계산한다. [AWS DLQ 보관 및 redrive](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)

## 패키지와 검증

이 디렉터리에서 Linux AMD64 Lambda 이미지를 만든다. 코드, 변환기 버전, 글꼴 묶음까지 포함한 이미지를 검증 후 ECR digest로 고정한다.

```sh
docker build --platform linux/amd64 --provenance=false -t yesulin-review-preview .
docker run --rm --platform linux/amd64 --network none --entrypoint python -v "$PWD/tests:/tests:ro" -v "$PWD/queue_notification.py:/var/task/queue_notification.py:ro" yesulin-review-preview -m unittest discover -s /tests
cfn-lint stack.yaml conversion-queue.yaml
```

### 개발 계정의 기존 엔진 레이어로 ZIP 만들기

서울 개발 계정에 게시된 `yesulin-office-bench-20261126-part1`부터 `part4`까지 각각 버전 1을 함께 사용한다.
네 레이어는 LibreOffice 엔진 조각이다. 함수 ZIP에는 서비스 핸들러, ahwp 2.1.1, 글꼴, 입력 형식 검사기와 PDF 페이지 수 검사기가 들어간다.
AWS 런타임은 Python 3.12, x86_64다. `stack.yaml`은 ECR 이미지와 SQS 핸들러 `worker.handler`를 사용한다.

```sh
python -m pip download --no-deps --only-binary=:all: --platform manylinux_2_17_x86_64 \
  --dest wheels olefile==0.47 pypdfium2==5.14.0
python3 zip/build.py yesulin-office-ahwp-combined.zip wheels review-documents.zip
```

빌드에 Python 3.11 이상이 필요하다. 첫 인자는 개발 실험에서 검증한 통합 엔진 ZIP이다. 빌드 시 입력과 두 wheel의 SHA-256을 확인하고
실험용 지원서 및 벤치 핸들러를 제외한다. DOCX·PPTX 처리 시 같은 실행 환경을 이전 문서가 사용했을 수 있으므로
매 작업마다 읽기 전용 레이어에서 엔진을 복원하고 검증한다. 배포한 네 레이어와 함수 ZIP을 합쳐 250MiB 이하여야 한다.
개발용 직접 알림은 `worker.direct_handler`에 연결한다. S3의 호출 권한은 해당 버킷 ARN과 소유 계정으로 제한하고,
`s3:ObjectCreated:*`에는 `yesulin/dev/private/pdf-extractions/originals/` 접두사를 지정한다.
이 경로에는 하나의 알림 대상만 둔다. 다른 환경과 기존 PDF 알림은 보존한다.
핸들러는 S3 테스트 이벤트를 수락하고, 잘못된 경로·일시적 실패에는 예외를 반환해 Lambda의 비동기 재시도를 유도한다.
같은 원본을 다시 받으면 이미 저장한 미리보기와 체크섬을 재사용한다. dev 전용 스토리지 권한과 인증된 Spring 콜백이 필요하다.

### 운영 변환기의 작업별 S3 접근

`worker.direct_handler`는 S3 원본 생성 이벤트를 받는다. 운영 함수에 `DOCUMENT_PREVIEW_STORAGE_MODE=presigned`와
`DOCUMENT_PREVIEW_TRANSFER_TOKEN`을 설정한다. Spring의 전송 API에도 같은 토큰을 설정하고, 기존 완료 콜백 토큰은 별도로 유지한다.
`PDF_BUCKET`과 세 경로는 해당 버킷의 실제 키를 기준으로 설정한다. 서명 URL에는 Lambda와 같은 리전의 S3 엔드포인트를 사용한다.

1. 함수가 완료 콜백과 같은 서버의 `/internal/v1/pdf-extractions/preview-transfers`에 작업 ID, 원본 키, 생성 이벤트의 ETag를 보낸다.
2. Spring이 DB의 지원서와 원본 객체를 확인하고, 해당 파일 하나와 요청 동작에만 유효한 URL을 발급한다. 함수가 원본을 내려받아 크기와 SHA-256을 확인한다.
3. `PREVIEW_FIND`로 저장된 PDF를 먼저 찾는다. PENDING 중에도 PDF가 있으면 재변환 없이 같은 바이트로 READY 콜백을 재개한다. 서버는 목록 조회로 부재를 확인한 경우에만 빈 결과를 준다. 일시 장애와 권한 오류는 재시도한다. 새 PDF의 조건부 PUT이 412이면 `PREVIEW_RECOVER`로 먼저 저장된 PDF를 사용한다.
4. READY 콜백에 성공하면 같은 PDF 바이트를 `inputs/`에 게시한다. 재시도에서 이미 게시된 입력은 해시와 크기가 일치하는지 확인한다.

이 모드에서는 Spring의 서명 역할이 파일별 접근을 발급하므로 변환 함수의 실행 역할에 S3 객체 권한을 추가할 필요가 없다.
인증 실패, 잘못된 파일 메타데이터, 전송 장애는 호출 실패로 반환된다. 삭제된 지원서는 서버의 전용 404 코드로 확인한 후 종료한다.

## 기존 S3 → SQS 방식의 이미지 스택

1. 기존 추출기가 사용하는 리전·계정의 비공개 버킷, 환경별 실제 prefix, Spring 콜백 URL과 같은 인증 값을 담은 Secrets Manager 문자열을 준비한다. DB 마이그레이션과 서버·프론트 버전을 배포한다. 새 형식의 발급은 환경별 설정으로 연다.
2. `stack.yaml`을 64자 이내 이름으로 배포한다. 파라미터는 `Bucket`, `StorageRoot`(예: `yesulin/dev/private/pdf-extractions/`), ECR `ImageUri`, `CallbackUrl`, `CallbackSecret`이다. 같은 환경의 작업만 처리하도록 스택당 역할 한 개와 SQS/DLQ를 만든다. 콜백 비밀을 변경하면 함수 환경도 새 버전으로 갱신한다.
3. 기존 공유 버킷의 명시적 거부 정책이 적용된 경우, 이 역할과 환경 경로에 한해 읽기·파생본 쓰기를 허용한다. Spring 서명 역할에는 원본 PUT·GET 및 파생 PDF GET이 필요하다. `presigned` 모드에서는 같은 역할에 해당 환경의 `previews/`와 `inputs/` 객체에 대한 `s3:PutObject` 권한도 필요하다. SSE-KMS 버킷에서는 해당 키 권한도 맞춘다. 브라우저 PUT은 기존 심사 업로드 CORS(서명된 Content-Type·체크섬·If-None-Match 헤더)를 사용한다.
4. 버킷 알림은 전체 교체 API다. 다른 운영자와 동시에 편집하지 않는 시점에 현재 설정을 읽어 원본 경로 하나만 병합한다. `queue_notification.py`는 표준입출력만 사용하며 버킷을 직접 수정하지 않는다.

```sh
aws s3api get-bucket-notification-configuration --bucket "$REVIEW_BUCKET" > current.json
python3 queue_notification.py "$REVIEW_QUEUE_ARN" "$REVIEW_ORIGINAL_PREFIX" < current.json > merged.json
diff -u current.json merged.json
aws s3api put-bucket-notification-configuration --bucket "$REVIEW_BUCKET" --notification-configuration file://merged.json
```

기존 `inputs/.../source.pdf` 리스너와 다른 버킷 알림을 유지한다. 새 큐에는 `originals/` 하위의 생성만 보낸다. `previews/`와 `inputs/`를 같은 큐에 연결하면 안 된다. 버킷 목록, 버킷 정책, 서명 URL, 콜백 비밀을 저장소에 넣지 않는다.

5. 개발 환경에서 실제 브라우저 PUT → 큐 수신 → 파생 PDF 및 원본 다운로드 → 기존 추출 순서를 확인한 형식부터 `YESULIN_REVIEW_DOCUMENT_EXTENSIONS`로 연다. 예: `docx,pptx`. 한글은 `hwp,hwpx`를 명시한 환경에서만 시범 제공한다. 암호화·손상 파일 등 변환 불가 서류도 공연사가 원본을 받을 수 있는지 확인한다.
6. 처리 실패가 반복된 메시지는 DLQ에 남는다. 큐의 가장 오래된 메시지, DLQ 적체, Lambda 오류와 첫 열람 전 준비율을 확인한다. 일시 장애를 해소한 뒤 DLQ 메시지를 원래 큐로 redrive하면 불변 파생본을 재사용한다. 형식 설정을 닫으면 신규 접수만 제한한다. 이미 접수한 파일이 끝날 때까지 큐·워커를 유지한다.
