# 프론트 API와 MSW

실제 HTTP 계약은 [백엔드 API](../../backend/docs/api.md)가 정본이다. 이 문서는 프론트가 그 계약을 어떻게 소비하고
MSW 전용 경로를 어떻게 구분하는지만 설명한다.

## 환경 변수

| 변수 | 역할 |
| --- | --- |
| `API_ORIGIN` | Next.js 서버 조회와 rewrite 대상 백엔드 origin |
| `NEXT_PUBLIC_API_MOCKING` | `enabled`일 때 MSW 시작 |
| `NEXT_PUBLIC_PRODUCER_LOGIN` | MSW 중에도 기획사 가입·세션을 실제 API로 전달 |
| `NEXT_PUBLIC_PRODUCER_API` | MSW 중에도 기획사 공연·공고·심사를 실제 API로 전달 |
| `NEXT_PUBLIC_APPLICANT_PROFILE_API` | MSW 중에도 배우 프로필·보관함을 실제 API로 전달 |
| `NEXT_PUBLIC_SOCIAL_LOGIN` | 배우 OAuth를 실제 백엔드로 전달 |
| `NEXT_PUBLIC_KAKAO_MAP_APP_KEY` | 카카오 지도 브라우저 키 |

플래그가 없고 MSW도 비활성인 기본 모드는 모든 구현된 경계를 실제 API로 호출한다.

## 실제 API 사용 영역

Slack URL 버튼의 `/pdf-ai/retry`는 로그인 확인과 명시적 실행 버튼만 제공한다.
페이지 진입·미리보기·세션 GET에서 쓰기 요청을 보내지 않는다. 버튼 클릭은
`POST /api/v1/pdf-extractions/{jobId}/ai-retry`에 기존 CSRF 헤더·세션 쿠키를 붙인다.
해당 경로는 MSW에서도 실제 서버로 통과하며 가짜 성공으로 대체하지 않는다.
운영자는 공개 AuthSessionContext에서 제외되므로 이 화면은 세션 API에서 역할을 직접 확인한다.

OTR 공유 링크 `/otr?vid={번호}`는 `app/otr` 페이지가 받아 `/api/v1/otr?vid={번호}`로 이동시키고,
이 요청은 Next.js rewrite로 백엔드에 전달되어 302 응답으로 예술in 상세나 원문을 연다. 이동 자체는 DTO·MSW handler 없이
실제 백엔드를 사용한다. `src=kakao_openchat`이 있으면 이동 전에 오픈채팅방 링크 방문 POST를 보내며, 이 POST는 MSW handler가 있다.
DEV 공고 알림도 기본 공유 링크는 `https://yesulin.art`로 발급한다. 각 프론트의 rewrite는 여전히
자기 환경의 백엔드를 가리키므로 실제 이동 기록은 링크를 연 환경에 남는다.
관리자 개요의 `GET /api/v1/admin/otr-redirects?days={1~14}`는 현재 환경의 집계만 조회한다.
`totalClicks`·`links` 외에 `environment`, `available`, `truncated`, 한국 날짜 범위와 조회 시각을 표시한다.
조회 실패·로그 없음은 0건으로 대체하지 않는다. MSW에는 화면 확인용 DEV 집계 fixture를 제공한다.

오픈채팅방 관리의 `GET /api/v1/admin/openchat/visits`는 `page`와 선택한 게시일 범위의 `startDate`·`endDate`를 함께 보낸다.
전체는 날짜를 생략한다. 서버가 누적 링크 방문 수순으로 페이지를 나누며 `totalVisits`는 선택한 범위의 전체 페이지 합계다.
MSW도 한국 시간의 게시일 필터·정렬·합계를 동일하게 적용한다.

- `/api/v1/sessions`, `/api/v1/auth/email-verifications`, `/api/v1/auth/password-resets`
- `/api/v1/producers`, `/api/v1/producers/me`
- `/api/v1/performances`, `/api/v1/performance-posters`
- `/api/v1/auditions`, `/api/v1/public/auditions`
- `/api/v1/otr-auditions` (공연사별 OTR 공고 생성·목록), `/api/v1/public/otr-auditions/{id}` (공개 조회)
- `/api/v1/otr-auditions/{id}/submissions` (OTR 지원서 제출)
- `/api/v1/otr-auditions/{id}/roles/{roleOrder}/screening-rounds/1/**` (OTR 배역별 심사)
- `/api/v1/applicants/me/profile`, 사진·영상 보관함
- `/api/v1/files/{fileId}/content` (소유권과 지원서–공연사 관계를 검증하는 비공개 사진 조회)
- `/api/v1/auditions/{auditionId}/submissions`, 내 지원서 목록·상세
- `/api/v1/audition-roles/{roleId}/screening-rounds/**`
- `/api/v1/upload-diagnostics` (업로드 실패·재시도 성공의 개인정보 없는 진단)
- `/api/v1/admin/**` (운영 대시보드 전용. MSW의 관리자 목 세션으로는 로그 화면과 대기 기획사 인증 메일 재전송을 확인할 수 있다.)
- `/api/v1/timetables/**` (오디션 일정표. 관리·배우 열쇠를 `X-Timetable-Key` 헤더로 보낸다.)
- `/api/v1/public/audition-posts/**` (메인·분야별 공고 목록·상세). 분야별 목록은 `category=뮤지컬` 또는 `category=연극`을
  보내며 서버가 분야를 적용한 뒤 페이지를 나눈다. `openCount`·`allCount`도 선택한 분야의 수다.
  분류를 생략하면 기존 전체 분야 목록이며, 지원하지 않는 값은 `400 INVALID_REQUEST`다.
  최신순은 `sort`를 생략한다. 마감 임박순은 `sort=deadline`, 인기순은 `sort=popular`를 보낸다. 서버가 전체 결과를 정렬한 뒤 페이지를 나누며,
  분야·모집 상태·페이지 이동에서도 선택한 정렬을 주소에 유지한다. MSW도 같은 정렬과 분야별 목록·개수를 응답한다.
  상세의 인기·마감 임박 목록은 `GET /api/v1/public/audition-posts/{postId}/recommendations`로 한 번 읽는다.
  `hasMoreDeadlinePosts`가 `true`이면 마감 임박 목록에 더보기를 표시한다. 이 값이 없는 이전 응답도 추천은 유지한다.
  추천과 별도로 원문 상세를 서버 렌더링한다. 추천 API가 늦거나 실패해도 원문을 볼 수 있다.
- `/api/v1/public/companies/**` (공연사 화면과 그 공연사의 공개 공고). 공고 상세 응답의 `company`도 같은 요약이다. MSW가 공연사
  3곳과 고정 연결을 응답하고, 운영자 공연사 관리(`/api/v1/admin/companies/**`)도 같은 메모리로 응답한다.
- `/api/v1/events/{eventId}/profile-review-registrations`는 회원 전용 [점검 신청 API](../../backend/docs/api.md#회원-프로필-점검-신청--3개)다.
  `features/events/profile-review.ts`에서 25MB PDF를 확인하고 새 키로 한 번까지 재전송한다. 최종 신청과
  본인 조회를 분리한다. [회원 프로필 점검 신청](#회원-프로필-점검-신청)은 공개 전이며 기본 목도 비공개 상태를 유지한다.
  목은 PDF 헤더와 참조 위치 등 대표적인 형식 오류만 재현한다. 실제 문서와 첫 페이지 검증은 서버가 담당한다.
  회원 인증을 실제 서버로 넘기는 환경에서는 이 요청도 실제 서버로 보낸다. 기존 심사·추출 분석에는 기록하지 않는다.
- `/api/v1/public/events/**` (이벤트 목록·상세와 메인 이벤트 배너)와 `/api/v1/admin/events/**`, `/api/v1/admin/event-images/uploads`
  (운영자 이벤트 관리·이미지 업로드). `body`는 자유 형식 개요로 유지하며, 하단 상세 설명 `detailBody`와 순서가 있는
  `detailImageUrls`는 별도로 저장한다. 운영자 폼에서 `registrationConfirmationEnabled`·`registrationConfirmationMessage`로
  신청 전 안내 팝업을 설정한다. 팝업을 켜면 입력 검사를 통과한 뒤 안내를 열고, 최종 확인 시에만 참가 신청을 보낸다.
  팝업 안내는 2000자까지이며 켜면 필수다. MSW도 같은 설정·검증을 따른다.
  SNS는 `snsPlatform`(`INSTAGRAM`·`THREADS`·`YOUTUBE`)과 20자 이하의 계정명·채널명 `snsHandle`을 함께 보내거나 둘 다 null로 보낸다.
  URL은 거절하며 관리자 신청자 목록에도 유형을 표시한다. MSW는 같은 검증을 따른다.
  MSW는 서포터즈 모집과 참가 신청 행사로 시작하는 메모리 목을 응답한다.
- `/api/v1/admin/audition-posts/**` (OTR 공고 가져오기·직접 쓰기·수정·사진과 첨부 업로드·공개 상태·기획사 연결·공연사 연결)와 `/api/v1/producers/me/audition-posts/**` (기획사 공고 올리기·수정·업로드). OTR·저장소에 실제로 접속해야 하므로 MSW가 켜져 있어도 서버로 넘긴다.

`/admin/files`의 미사용 파일 조회·최대 100개 일괄 삭제도 실제 API를 사용한다. MSW가 켜져 있어도 해당 경로는 서버로 전달하며,
삭제 확인 비밀번호나 S3 삭제 성공을 목 응답으로 대체하지 않는다.

심사 상태는 `PENDING`, `PASS`, `FAIL`, `ETC`만 사용한다. 현재 차수는 `PENDING`이 남아 있어도 마감할 수 있고,
`PASS`만 다음 차수로 승격된다. 마감된 차수의 결과는 수정할 수 없다.

## 오디션 안내 문자

`features/auditions/notice-api.ts`가 배역·합격 기준 차수의 `/sms-*` 계약을 호출한다.
보드의 ScreeningSource를 전달해 일반 배역은 `/audition-roles/{roleId}`, OTR은
`/otr-auditions/{공개 UUID}/roles/{roleOrder}`로 구분한다. OTR 원문 번호나 배역 순번을 일반 배역 ID로 보내지 않는다.
발송 중복 방지용 sessionStorage 키도 OTR 공고와 배역을 포함한다.
보드에서 명시적으로 선택한 현재 목록의 합격자만 준비 대상으로 전달한다. 이름·전화번호는 서버 스냅샷 조회 결과를 사용한다.
서버 미리보기의 개인별 문구·경고·발송 유형과 건수를 확인한다. 입력 수정은 기존 미리보기를 폐기한다.
비용 응답 필드와 내부 계산은 유지하지만 작성·확인·발송 내역 UI에 금액을 노출하지 않는다.
새 문자는 이름·일시를 포함하는 고정 문구와 추가 안내사항으로 구성한다. 초안 조회·저장 UI는 제공하지 않는다.
1명은 개인 일시만 입력하고 여러 명은 전체 적용 후 개인별 수정한다. 기존 달력과 시·분 선택을 사용한다.
서버가 제공하는 제작사·공고명 header의 `{이름}`을 치환하고 문의 footer를 포함한 본문을 즉시 렌더링한다.
완성된 입력은 300ms 후 서버에서 검증하며 서버의 최종 본문을 미리보기·저장·발송에 사용한다.
이전 입력의 늦은 응답은 폐기하고 현재 입력과 일치하는 서버 미리보기 토큰이 있을 때만 발송할 수 있다.
발송 내역은 이름·유형·상태별 인원을 즉시 표시하며 선택한 항목 바로 아래에 상세를 표시한다.
수동 새로고침 버튼 없이 자동 갱신한다. 미확정 결과가 있으면 3초, 그 외에는 10초마다 목록과 선택한 상세를
조회하고 마지막 확인 시각을 표시한다. 조회 실패도 다음 주기에 재시도한다. 숨긴 탭·닫힌 화면에서는 조회하지 않는다.
내역 조회에 성공한 경우에만 집계와 빈 상태를 표시한다. 빈 배열은 정상 0건이고, 401·403·404 및 통신/서버 오류는
각각 로그인·권한·공고/내역 없음·조회 실패로 구분한다.
전달 완료는 서버의 DELIVERED에만 표시하며 접수 성공으로 추정하지 않는다.
발송 시도는 본문 해시별 UUID를 sessionStorage에 저장해
같은 탭의 응답 유실 재시도에 재사용한다. 원문과 연락처는 이 저장소에 기록하지 않는다.
탭을 닫은 뒤에는 발송 내역을 먼저 확인한다. 마감 잠금은 심사 변경에만 적용하며 문자 기능을 막지 않는다.

## PDF 추출 확인

제목·배역으로 심사를 생성해 지원서를 연결하는 후속 흐름은 [PDF 지원서 심사](pdf-reviews.md)를 따른다.

Spring AI 작업으로 이전해도 기존 `result.applicantInfo`의 이름·배역·프로필 응답 형식은 유지한다.
심사 진행률의 `waiting`은 PDF 콜백 대기와 AI 작업의 대기·실행을 포함하므로 기존 폴링을 그대로 사용한다.
AI 실패가 PDF 추출 실패를 뜻하지 않으며 원본 PDF와 추출 결과는 계속 조회할 수 있다.
진행률 응답에는 PDF 단계 `pdf`와 AI 단계 `ai` 건수가 함께 오며, 지원서 항목의 선택적 `processingStatus`
(`UPLOADING`→`EXTRACTING`→`ENRICHING`→`READY`/`NEEDS_REVIEW`, 추출 실패는 `FAILED`)는 판정·배역 일치와 별개로 표시한다.
이전 응답에는 이 필드들이 없을 수 있어 타입이 선택값이다.

심사 생성의 모집 배역은 선택이다. 비워 두면 `roles: []`로 보내며 서버는 이를 배역 구분이 없는 자유 배역 심사로 저장한다.
심사 화면은 `roles.length === 0`일 때 카드의 배역 태그와 사이드바의 배역 필터를 표시하지 않는다. 서버의 미배정 상태는 유지한다.
배역이 있는 심사는 서버의 중복·개수(50)·이름(100자) 검증 오류를 그대로 보여 준다.

서버 추출 모드에서 PUT 뒤 completion 호출이 사라져도 서버가 업로드 URL 만료 후 60초까지만 원본을 찾아 확정한다.
그 뒤에는 화면이 completion을 다시 호출해야 하며(`UPLOAD_EXPIRED` 행의 "업로드 완료 확인"), 300건 규모의 업로드 부하는 검증하지 않았다.

`features/pdf-extractions`가 `/api/v1/pdf-extractions/**`를 호출하고 `components/pdf-extractions`가 다중 파일 선택과
파일별 상태·원본 viewer·추출 텍스트·이미지를 표시한다. `/producers/pdf-extractions`는 기존 공연사 세션을 사용한다.
파일은 하나씩 URL을 발급받아 동시에 2개만 읽고 PUT한다. 전체 선택 파일을 미리 arrayBuffer로 읽지 않는다.
상태는 SSE 연결·재연결·완료 알림에 DB 목록을 병합해 갱신한다. 정기 폴링은 하지 않으며, 상세 텍스트와 이미지 URL은 선택한 파일만 보관한다.
업로드 재시도는 기존 작업의 completion을 먼저 호출해 PUT 응답 유실을 복구한다. 원본이 없다는 409이고 저장된
업로드 주소의 `expiresAt`이 지났으며 File이 남아 있을 때만 새 URL을 발급한다. 인증·서버·네트워크 오류에서는 새 작업을 만들지 않는다.
새로고침한 `UPLOAD_EXPIRED` 행도 "업로드 완료 확인"으로 completion을 다시 호출할 수 있고, 원본이 없으면 파일 재선택을 안내한다.
새로고침하면 본인의 최근 800개 메타데이터를 읽는다. 원본·추출 내용·presigned URL을 localStorage에 저장하지 않는다.

이 기능은 MSW 활성 중에도 실제 백엔드로 전달하며 가짜 추출 성공을 반환하지 않는다.
쓰기·상태·상세 계약은 [백엔드 API의 PDF 추출 확인](../../backend/docs/api.md#pdf-추출-확인)을 따른다.
S3 PUT에는 서버가 반환한 헤더만 전달하고 세션 Cookie나 CSRF 토큰을 보내지 않는다.

별도 로컬 확인은 `API_ORIGIN=http://127.0.0.1:8093 PDF_EXTRACTION_LOCAL=true npm run dev -- --hostname 127.0.0.1 --port 3201`로
실행한 `/dev/pdf-extractions`다. Vercel 또는 로컬 플래그가 없는 빌드에서는 이 경로가 404다.
이 화면의 테스트 계정 버튼은 별도 H2 DB의 가상 계정으로 정상 세션 로그인을 수행한다. 운영 인증을 우회하지 않는다.
LocalStack·Lambda·Spring 실행 방법은 [로컬 추출 실행 안내](../../ops/pdf-extraction-lambda/README.md)를 따른다.

## MSW 전용 계약

다음 경로는 `seed_*` 화면과 목 시나리오에서만 사용하며 백엔드 API로 간주하지 않는다.

- `/api/public/postings/**`, `/api/public/recommended-postings`
- `/api/public/submissions`, `/api/public/submissions/lookup`
- `/api/me/profile`, `/api/me/profile/prefill`, `/api/me/submissions/**`
- `/api/performances/**`, `/api/postings/**`, `/api/screenings/**`

실제 공고 전용 prefill API는 없다. 프론트가 현재 프로필과 공개 공고 양식의 교집합을 만든다.

## 어댑터 주의사항

- 오디션 일정표 API adapter(`features/timetables/api.ts`)는 서버의 `HH:mm:ss`를 화면의 `HH:mm`으로 줄이고, 요청에는
  `HH:mm`을 보낸다. 관리·배우 열쇠는 주소(`/timetable/manage/{열쇠}`, `/t/{열쇠}`)에서 읽어 헤더로만 보낸다.
  보드의 배정·시간대 변경은 `board-draft.ts` 편집본에서 고치고 저장할 때 옮긴 배우와 이전 시간만 보낸다. 배우 등록·삭제처럼
  편집 중 새 보드를 받으면 기획사가 손대지 않은 값만 새 서버 값으로 맞춘다. 자동 배정도 저장 전 편집 기능이다.

- OTR 생성·목록 응답의 `applicationPath`를 공연사 화면에서 지원 링크로 보여 준다. 지원 링크는
  `/apply/standard/{id}`로 바로 고정 폼을 열고, 서버의 `open` 및 제출 결과가 마감 여부의 정본이다.
- OTR 지원 사진은 기존 배우 사진 업로드 API를 사용하지만 보관함에는 자동 등록하지 않는다.
  제출 요청에는 `type=OTR`, 공개 조회의 `postingSnapshotVersion`, 선택 배역 1개, 기본 정보 전부,
  선택 추가 정보·READY 파일 ID 최대 3개·YouTube URL 최대 3개와 두 필수 동의를 보낸다.
  공연사명이 변경되어 버전이 달라지면 재확인한다.

- 지원서 생성 백엔드는 `submissionId`와 서버가 기록한 `submittedAt`을 반환한다. 완료 화면은 응답의 제출 시각을 그대로 사용한다.
- 실제 공개 공고의 `postingSnapshotVersion`을 지원서 제출 본문에 그대로 포함한다. 기획사·제작사명이 바뀌어
  `SUBMISSION_STALE_POSTING_SNAPSHOT`이 반환되면 서버 메시지로 최신 공고 확인과 재동의를 안내한다. MSW 전용
  공고와 제출 계약도 같은 버전 왕복과 오래된 버전 거절을 재현한다.
- 실제 지원서 제출은 최종 요청 본문과 UUID `Idempotency-Key`를 IndexedDB에 함께 저장한 뒤 전송한다. 응답이 유실되거나
  새로고침한 뒤 같은 내용을 재시도하면 사진을 다시 업로드하지 않고 저장된 키와 본문을 재사용한다. 입력 내용이 바뀌면
  새 키와 본문을 만든다. 제출 성공으로 Draft를 지울 때 저장된 제출 시도도 함께 지운다.
- 공고 수정은 기본 정보와 일정 저장을 나눠 호출한다. 두 저장이 서로를 검증하므로 기본 정보를 먼저 보내고, `AUDITION_INVALID_SCHEDULE`이면 일정을 먼저 저장한 뒤 다시 시도한다.
- 지원서 사진은 보관함에서 고르면 보관함 항목의 `fileId`를 그대로 제출하고, 새로 고른 파일만 업로드한다.
- 지원서 사진·프로필 사진·공연 포스터는 `File`을 네트워크 body로 직접 보내지 않는다. 먼저 메모리 `Blob`으로
  복사하고 크기를 검증한 뒤 PUT하며, WebKit 파일 접근 실패와 completion metadata mismatch만 같은 URL로 한 번
  재시도한다. 세부 계약과 실기기 기준은 [WebKit 업로드 신뢰성](../../docs/upload-reliability.md)을 따른다.
- 업로드 진단은 최종 실패와 재시도 성공만 보낸다. MSW 모드에서는 `204`로 소비하며 실제 운영 로그로 전달하지 않는다.
- 공개 공고는 백엔드에서 공연 포스터 URL을 반환한다. MSW의 공고 전용 이미지 필드는 실제 계약이 아니다.
- API 응답 URL은 그대로 사용하며 CloudFront 경로를 프론트에서 조합하지 않는다.
- `401`이면 프론트 인증 상태를 초기화하고 안전한 내부 `returnTo`를 보존한 채 로그인으로 이동한다.
- 관리자 로그는 `entries`를 우선 사용한다. 구조화 응답 배포 전 서버처럼 `entries`가 없으면 `lines`를 실행하거나
  HTML로 해석하지 않고 `LEGACY` 항목으로 변환한다. 키워드·조회 건수는 서버에 보내고, 선택한 로그 레벨·느린 요청·request ID는
  현재 조회 결과에서 추가로 거른다. 운영자 변경 기록은 서버가 최신순으로 10건씩 페이지를 나눠 반환한다.
- 기획사/제작사 이메일 인증은 로그인한 세션으로 `{ code }`를 PATCH하고 성공 응답으로 같은 회원의 현재 인증 상태를 갱신한다.
  인증번호는 선행 0이 있는 문자열이며 인증 대기 화면에서 입력한다. 이전 링크만 기존 만료까지 GET으로 호환한다.
- 비밀번호 재설정 메일은 Frontend `/forgot-password?token=...` 링크를 열고, 프론트가 토큰 확인 후 새 비밀번호를
  PATCH한다. 메일 요청 응답만으로 계정 존재 여부를 판단하지 않는다.

공연 공개 목록은 숨기지 않은 `OPEN`·`CLOSED`를 모두 반환하고 항목에 `status`가 있다. 관리 목록·상세와 운영 대시보드에는
`hidden`이 있으며 기획사·관리자 `PATCH .../shows/{id}/visibility`에 `{ hidden: boolean }`을 보내 숨김·해제한다.
숨김 해제는 기존 예매 상태를 유지한다. 숨긴 공연의 공개 상세·예매·외부 이동 기록은 404다.


## 회원 프로필 점검 신청

- 화면은 공개 상세가 `PROFILE_REVIEW`이고 `registrationOpen=true`, `registrationStatus=OPEN`일 때 신청을 받는다.
  현재 DB·서버·관리자·기본 목에서 공개가 차단된다. 공개 시 서버·목의 일반 행사 전용 상태 계산도 점검 유형에 맞춰야 한다.
  [운영 고지와 보유 기간](../../docs/pending-decisions.md)은 공개 전에 확정한다.
- 먼저 `/me`로 접수 여부를 확인한다. 이미 신청한 회원은 마감 뒤에도 공개 글에서 접수 번호와 시각을 볼 수 있다.
  배우는 기본 프로필, 공연사는 담당자 정보 중 연락처만 사용한다. [프로필 조회](../../backend/docs/api.md#프로필-조회-회원-확인)에도
  신청서 진입 당시 회원 번호를 `X-Expected-Member-Id`로 보내고 `X-Verified-Member-Id`가 일치할 때만 자동 입력한다.
  응답에 확인 헤더가 없거나 일시적인 조회 오류가 나면 수동 변경을 보존하고 직접 입력할 수 있다.
  `409 AUTH_MEMBER_CHANGED` 또는 다른 회원 번호가 반환되면 계정 전환으로 처리해 신청서를 초기화한다.
- 본인 조회(응답 유실 후 재확인 포함)·PDF 발급·최종 신청에는 신청서를 연 회원 번호를 `X-Expected-Member-Id`로 보낸다.
  서버는 세션 회원과 일치하는지 확인한다. 저장소 PUT·업로드 진단에는 이 헤더를 보내지 않는다.
  세션 전환을 감지하거나 `409 EVENT_MEMBER_CHANGED`를 받으면 이전 연락처·파일·동의를 폐기하고 변경 사실을 안내한다.
- 두 동의와 연락처를 확인한 뒤 선택한 PDF 한 개를 전송한다. 최종 신청의 201 응답 또는 본인 접수 조회로만 완료를 표시한다.
  원본 읽기를 포함한 업로드가 180초를 넘으면 입력을 유지한 채 다시 시도하거나 파일을 바꿀 수 있다. 늦게 끝난 읽기는 접수로 이어지지 않는다.
  중복·최종 응답 유실 시 본인 조회를 먼저 하고 조회 실패 중에는 재전송을 막는다.
  `EVENT_PDF_UNAVAILABLE`은 동일 파일의 키를 재사용한다. 파일 교체·입력 검증 실패 시 키를 폐기한다.
  자동 배우 프로필 등록이나 캐스팅 동의는 포함하지 않는다.

## 이벤트 정원과 입금 관리

- `registrationEnabled`는 일반 참가 신청에서만 true다. 점검 글 작성과 점검 유형 저장은 [이벤트 API](../../backend/docs/api.md#이벤트--19개)의 전용 경로를 사용한다.
  구버전 서버가 경로를 지원하지 않아도 일반 경로로 재전송하지 않는다. 요청한 신청 방식과 응답이 다르면 저장 성공을 표시하지 않는다.
- 관리자 조회 응답에 유형이 없으면 설정 변경과 공개를 막는다. 저장 중에는 이후의 편집이 사라지지 않도록 폼을 잠근다.
  점검 글은 설정으로 연결하고 취소 시 목록으로 이동한다. 공개 상태로 남은 점검 글은 숨길 수 있고 기존 신청이 있으면 참가자를 확인할 수 있다.
  MSW도 경로와 신청 방식이 다른 경우와 필수 불리언 누락을 구별한다.
- 이벤트 쓰기는 registrationCapacity(number|null)를 보낸다. 공개 목록은 registrationStatus, 상세와 관리자 글은 총정원·신청 수·수동 마감 여부를 함께 받는다.
- 모집 마감은 PATCH /api/v1/admin/events/{id}/registration-status의 closed로 바꾼다. 신청서를 끄는 동작과 분리해 안내와 기존 명단을 유지한다.
- 참가 구분은 ACTOR·PRODUCER 두 가지이며 PRODUCER는 관계자로 표시한다. 일반 참가자는 안내에 따라 ACTOR를 선택하고 관리자에서도 배우로 집계한다. 명함 제작은 선택 사항이다.
- 운영 명단의 paymentStatus는 PENDING·CONFIRMED다. payment-status PATCH가 성공한 결과로만 상태와 확인 시각을 갱신하고 실패 시 이전 값을 유지한다.
- MSW도 합산 정원·수동 마감·입금 변경과 재조회, 일반인 신청을 같은 계약으로 재현한다. 최종 정원 판정은 서버가 한다.

## 이벤트 신청 응답 유실과 수동 재전송

[참가 신청 계약](../../backend/docs/api.md#이벤트-참가-신청)에 따라 `EventRegistrationForm`은 입력 검증과 행사별 최종 확인을 마친 뒤
전송 직전에 UUID v4를 만든다. `requestId`는 최종 신청 본문에만 넣는다. 화면에서 제출하거나 직접 재시도할 때마다 새 추적 헤더를 발급하고 CSRF를 다시 확인한다.
네트워크 경로에서 하나의 전송이 반복되면 같은 추적 헤더가 여러 번 관측될 수 있다.
신청 본문과 키는 열린 화면의 메모리에서만 유지한다. 새로고침·이탈·행사 전환 후 복구는 지원하지 않는다.

- `registerForEvent`는 CSRF 준비부터 응답 본문 확인까지 15초를 기다린다. 201과 유효한 양의 정수 ID를 모두 받아야 완료한다.
  시간 초과나 화면 이탈로 브라우저에서 요청을 중단해도 서버가 이미 접수했을 수 있다.
- 응답 유실·불완전한 성공 응답·408·429·원인 불명 5xx에는 입력을 잠그고 수동 재전송과 카카오톡 문의를 안내한다.
  화면은 자동 재시도하지 않는다. 사용자가 ‘같은 내용으로 다시 신청’을 누르면 처음 보낸 본문과 요청 번호를 그대로 보낸다. 사진 PUT을 반복하지 않는다.
  기존 신청이 없으면 그 시점에 새 접수를 시도한다. 모집·명함 마감 정보가 갱신돼도 이전 전송 내용을 바꾸지 않는다.
- `502 EVENT_PHOTO_UNAVAILABLE` 또는 `500 EVENT_REGISTRATION_SAVE_FAILED`는 해당 전송에서 저장하지 못한 경우다.
  앞서 결과를 받지 못한 시도가 있으면 확인되지 않은 상태를 유지한다. 명시적 거절은 성공으로 바꾸지 않는다.
- 수정하면 이전 접수 내용을 변경할 수 없다는 안내를 제공한다. 수정 재개 뒤 다시 제출할 때 새 번호를 발급한다.
  명함 제작이 마감됐다면 명함 없이 수정할 수 있다. 제출 전에 명함 편집 중 마감되면 편집창을 닫고 진행 중인 업로드를 취소해 일반 신청을 계속할 수 있다. 전송 중 편집·중복 제출은 차단한다.
- MSW는 공개 여부·동의·행사별 요청 번호와 저장한 입력을 확인한 뒤 신규 접수에만 마감·휴대폰 중복·명함 기한·사진 검사를 적용한다.
  무키 신청은 기존 마감 우선순위를 유지한다. 신청·행사 삭제 시 내부 요청 번호도 지우며 삭제한 신청 ID는 재사용하지 않는다.

## 이벤트 명함과 계좌 안내

‘무료 명함 만들기’는 명함 정보 입력창을 바로 연다. 일반 참가 신청의 `registerForEvent`는 로그인 여부와 관계없이 공개 참가 신청 API를 쓴다.
이벤트에서 프로필 등록·공개·자동 채움으로 이동하지 않으며, 기존 독립 프로필 편집과 PDF 가져오기는 그대로 사용한다.
계좌는 이벤트의 `registrationBankAccount`를 확인 팝업에 표시하고 숫자만 복사한다. 복사 실패는 재시도를 안내한다.
운영 신청 목록은 `businessCard`의 고정 URL로 QR SVG를 만들며 목적지 변경·회원 연결·날짜별 통계는 운영 API로 처리한다.
신규 API와 은행 필드는 MSW에도 같은 동작을 제공한다. 실제 기획사 로그인·소셜 로그인·배우 프로필 API 중 하나라도 켜면
이벤트 목록·사진 업로드·신청·QR·운영 관리와 회원 연결 코드 요청을 모두 실제 서버로 넘긴다. 목 신청 ID와 실제 코드를 섞지 않는다.
모두 꺼진 순수 목에서는 이벤트 삭제 시 신청·QR·방문 기록도 함께 지운다.
회원 연결 코드는 서버의 `expiresInSeconds`·`reissueAfterSeconds`를 받아 응답 수신 후 `performance.now()`의 경과 시간으로
계산한다. 기기의 날짜·시각이 틀리거나 바뀌어도 유효시간과 재발급 대기를 절대 시각으로 재계산하지 않는다.
PDF 심사 피드백 UI는 기존 PATCH 계약을 유지하며, 보류 버튼은 decision=HOLD와 현재 메모를 보낸다.
대기/합격/보류/불합격 탭은 각각 PENDING/PASS/HOLD/FAIL을 따로 표시한다. SNS·영상은 기존 추출 pages[].text의
명시된 Instagram/YouTube 웹 주소를 표시하는 화면 변환이며 응답 필드나 모델 출력 계약은 추가하지 않는다.
PDF 심사 API의 MSW passthrough는 유지한다. 자세한 업로드·화면 동작은 [PDF 심사 화면](pdf-reviews.md)을 따른다.
## 익명 커뮤니티

`/community`, `/community/new`, `/community/{postId}`는 공개 라우트다. 목록은 본문을 최대 3줄 미리 보는 피드이며, 선택한 주제는 목록 요청과 더보기 커서에 함께 보낸다. 오른쪽은 공개 인기 글 API와 공개 공고 목록 API(`sort=deadline`, 5개)를 독립적으로 조회한다. 목록에서 좋아요를 변경하면 인기 순위를 다시 조회하며, 빈 응답 또는 실패 시 해당 카드만 숨긴다.
글의 댓글 버튼은 상세의 댓글 영역으로 이동한다. `features/community`가
공통 `request`의 CSRF 처리를 그대로 사용해 공개 커뮤니티 API를 호출한다. 회원 전용 요청 함수를 사용하지 않는다.
읽기만 하는 새 브라우저에는 키를 발급하지 않는다. 첫 쓰기 전 identity API에서 서버 발급 HttpOnly 쿠키를
받고 다시 조회해 저장을 확인한다. 일반 API는 공통 request의 credentials=include로 쿠키를 전송하고 관리 키 헤더는 붙이지 않는다.
기존 `localStorage`의 `yesulin.community.owner`는 이전 전용 헤더로만 보내고, 서버가 동일한 쿠키를 확인한 후 제거한다.
이전 실패·쿠키 차단·충돌 때는 기존 키를 보존한다. 이전 실패로 공개 열람을 막지 않지만 쓰기는 이전·확인 성공이 필요하다.
저장 공간을 읽지 못하고 쿠키도 없으면 기존 권한을 덮을 수 있는 새 키를 만들지 않는다.
Web Locks 지원 시 여러 탭, 그 밖에는 현재 탭의 준비 요청을 직렬화한다. 신규 키를 JS 저장소에 쓰지 않는다.
쿠키는 로그인 세션·사용자 집계 식별자가 아니다. 서버가 제시한 400일 수명은 확인할 때 갱신되며,
브라우저 자체 삭제·만료 정책으로 더 일찍 없어질 수 있다. 쿠키를 잃으면 관리 권한을 복구하지 못한다.

생성 폼은 같은 내용의 재시도에 같은 UUID를 사용하고 성공 후 새 요청으로 바꾼다. 입력을 바꾸면 새 요청이 된다.
진행 중 입력·중복 제출을 막고 실패 시 입력을 유지한다. 화면을 새로 열면 미전송 폼·요청 번호는 복구하지 않는다.
작성 중 새로고침·일반 링크 이동·취소에 확인을 제공한다. 브라우저의 SPA 뒤로/앞으로 이동도 확인하고 취소 시 원래 주소와 초안을 보존한다.
목록은 진입 시 최신 5개를 읽는다. 비회원의 더보기는 로그인 복귀 후 다음 5개를 이어 읽는다.
작성 성공 후 상세로 이동하고, 댓글 성공 후 새 댓글이 있는 위치부터 조회한다. `댓글 처음부터 보기`로 처음부터 읽을 수 있다.
신고 댓글 링크의 `#comment-{id}`는 해당 댓글 위치부터 읽고 스크롤을 맞춘다.

목록·상세의 `LikeButton`은 좋아요를 PUT, 취소를 DELETE로 보내고 성공 응답의 수·선택 상태를 반영한다.
요청 중 중복 클릭을 막으며 실패 시 기존 상태를 유지하고 같은 동작의 재시도를 제공한다. 선택은 `aria-pressed`와 채운 하트로 표시한다.
익명 글의 목록 작성자 표시는 `익명`이다. 상세·댓글·대댓글은 서버의 글별 번호(`익명1`, `익명2` 등)를 그대로 표시한다. 공개 프로필은 모든 화면에서 서버의 `author`를 사용한다.

`mocks/community-handlers.ts`는 공개 조회, 익명 소유 확인, 글별 익명 번호, 좋아요·취소, 생성 요청 재시도, 댓글 수, 삭제·신고 규칙을 모사한다.
빈 게시판에서 시작하며 새로고침 시 메모리 상태가 초기화된다. 목 신고는 실제 Slack으로 전송되지 않는다.

MSW의 identity API는 쿠키 발급·이전·충돌·확인 계약을 모사한다. MSW 가상 쿠키는 실제 HttpOnly 보안 검증이 아니며, 보호 속성은 실제 서버·브라우저로 확인한다.
