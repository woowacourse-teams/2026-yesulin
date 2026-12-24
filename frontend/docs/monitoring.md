# 프론트엔드 모니터링

사용자가 실제로 한 행동은 GA4/GTM에서 보고, 화면이 왜 깨졌는지는 Sentry에서 본다. 백엔드 처리 결과는
Logback 로그로 확인한다. 세 도구의 역할을 섞지 않는 게 기본이다.

## Sentry가 수집하는 오류

- 처리되지 않은 브라우저 예외와 Promise rejection은 SDK가 자동으로 수집한다.
- React가 잡아 버리는 렌더링 오류는 `app/global-error.tsx`에서 직접 수집한다.
- 코드가 `catch`한 뒤 사용자 메시지로 바꾸는 오류는 해당 `catch` 지점에서 `reportError`를 호출한다.
- API 4xx는 로그인 만료나 입력 검증처럼 예상 가능한 흐름이므로 이슈로 만들지 않는다. 네트워크 실패와 5xx만
  공통 API 클라이언트에서 수집한다.
- 관리자 인증 메일 재전송과 회원 상태 변경도 네트워크 실패와 5xx를 수집한다. `feature=admin`과
  `operation=resend_member_verification` 또는 `change_member_status`로 찾을 수 있다. 요청에 보낸 ID와
  HTTP 상태가 있는 경우 그 상태만 전달하며, 서버 응답과 브라우저 예외 원문은 담지 않는다.
- 관리자 점검 명단의 JSON 파싱 실패는 `operation=parse_profile_review_list`, PDF·ZIP 전송 검증 실패는
  `operation=validate_profile_review_download`로 찾을 수 있다. 두 경우 모두 `feature=admin`과 고정된 오류 문구를
  사용하며 명단·응답 원문, 파일명, 원인 예외는 보내지 않는다.

iOS WebKit의 `NotFoundError: The object can not be found here`처럼 HTTP 응답이 없는 오류도 수집 대상이다.
지원 사진, 프로필 사진, 공연 포스터 업로드가 이 오류를 잡아 재시도한 뒤 최종 실패하면
`error_code=WEBKIT_FILE_NOT_FOUND`, 원인 예외 이름, 업로드 단계, 시도 횟수와 오류 ID를 Sentry 태그로 보낸다.
파일명, 사진 내용, 지원서 입력값은 보내지 않는다.
재시도로 복구된 WebKit 오류도 `operation=retry_recovered`로 남긴다. 반면 복구된 일반 네트워크 재시도는
Sentry 이슈 수를 불필요하게 늘리지 않도록 보내지 않는다.

## 백엔드 로그와 연결하기

공통 API 클라이언트는 모든 요청에 `X-Request-Id`를 넣는다. 이미 업로드 오류 ID가 있으면 그 값을 그대로 쓰고,
없으면 브라우저에서 UUID를 만든다. 백엔드는 같은 값을 응답 헤더와 Logback MDC의 `requestId`로 남긴다.
Sentry 실패 이벤트에는 검색 가능한 `request_id` 태그로 붙는다.

따라서 Sentry에서 오류를 연 뒤 `request_id`를 복사해 운영 로그에서 검색하면 같은 요청의 백엔드 로그를 바로
찾을 수 있다. 이는 Sentry 분산 트레이싱과는 별개인 우리 서비스의 로그 상관관계다.

## 수집 범위와 비용

- 오류 이벤트는 샘플링하지 않는다.
- 성능 trace는 개발 환경 100%, production 5%다.
- Session Replay와 Sentry Logs는 현재 사용하지 않는다.
- 사용자 정보, 쿠키, HTTP 헤더·본문, URL query, 로컬 변수는 수집하지 않는다.
- 브라우저에서 S3 서명 URL과 `/private/` 경로는 요청 성능 추적과 breadcrumb에서 제외한다.
  전송 직전에도 해당 URL이 남은 하위 span을 제외하고 오류 메시지에 포함된 주소를 가린다.
- console 및 클릭 breadcrumb도 입력값 노출 가능성을 줄이기 위해 제외한다.

## 연결 확인

로컬 `.env.local`에서 `SENTRY_EXAMPLE_ENABLED=true`일 때만 `/sentry-example-page`가 열린다. 버튼을 누르면
브라우저와 Next.js 서버에서 각각 테스트 오류가 발생한다. 확인 후에는 플래그를 지우거나 `false`로 바꾼다.
Production과 Preview에는 이 플래그를 설정하지 않는다.

## 공개 명함 사진 처리 진단

명함 사진은 서버 요청 전에 브라우저에서 변환되므로 백엔드 로그만으로 준비 실패를 볼 수 없다.
`features/events/photo-upload-task.ts`가 준비와 전송을 구분하고, 각 단계 15초에 지연 안내를 표시한다.
준비는 60초, 전송은 120초에 시간 초과로 처리해 사진 재선택·닫기를 복구한다. 처리 중에는 사진 취소 버튼을 제공한다.
이 값은 초기 운영 기준이며 실제 모바일 소요 시간을 보고 조정한다. 원본 50MiB 제한과 1600px JPEG 축소는 유지한다.

- Sentry에서 `feature=event_photo`, `operation=photo_workflow`로 찾는다. Sentry Logs 기능이 아닌 이벤트 수집이다.
- `photo_stage`는 `PREPARING` 또는 `UPLOADING`, `photo_result`는 `SLOW`, `FAILED`, `TIMED_OUT`이다.
  지연은 단계마다 한 번만 기록하며, 이후 실패/시간 초과는 별도 결과다. 정상적인 빠른 성공은 새 이벤트를 만들지 않는다.
- 사진 열기·JPEG 변환·크기 제한 등은 정해진 `error_code`로 구분한다. 전송 실패는 공용 업로더의 오류 코드를 사용한다.
- `photo_format`, `coarse_platform`, `coarse_browser`는 허용된 분류값만 기록한다. 삼성 인터넷과 카카오·네이버 인앱을 구분한다.
  `photo` context에는 원본 용량(MiB 단위 올림), 변환 결과 용량(KiB 단위 올림, 생성된 경우), 해당 단계 소요 시간(ms)만 남긴다.
  파일명·사진·신청 입력·원본 MIME/UA·원본 예외 메시지는 이 진단 이벤트에 넣지 않는다.
- 화면 오류 ID와 이벤트의 `request_id`, 사진 업로드 준비 API의 `X-Request-Id`를 일치시킨다.
  준비 단계에서 실패하면 서버 요청 자체가 없을 수 있다. 저장소 PUT에는 임의 헤더를 추가하지 않는다.
- 기존 API/공용 업로더의 기술 오류 이벤트는 유지한다. 명함 작업 진단과 동일 ID로 연결할 수 있지만,
  두 계층의 이벤트 수를 사용자 실패 건수로 합산하지 않는다. 작업 실패 집계는 `photo_workflow`의 최종 결과를 기준으로 한다.
- 사용자 취소·화면 이탈은 실패로 수집하지 않는다. 취소 전 이미 발생한 지연 이벤트는 유지한다.
  요청은 AbortSignal로 중단하고, 즉시 중단할 수 없는 네이티브 사진 해독은 완료 후 자원을 해제하며 후속 업로드를 막는다.
  취소/시간 초과 뒤 늦은 결과가 새 사진이나 상태를 덮어쓰지 않게 현재 작업을 확인한다. 기존 사진과 입력은 보존한다.

Sentry DSN이 설정된 배포에서만 이벤트가 전달되며 네트워크 차단이나 브라우저 종료 시 전달을 보장하지 않는다.
브라우저 메인 스레드가 멈추거나 앱이 백그라운드에서 정지되면 타이머도 지연될 수 있다.
이 복구 처리가 HEIC 호환성이나 기기 메모리 부족의 원인 자체를 해결한다는 뜻은 아니다.
배포 후 실제 모바일에서 지연·취소·시간 초과·변환 실패를 확인하고 화면 ID와 Sentry 이벤트를 대조한다.
