# 백엔드 도메인 구현

공통 제품 규칙은 [공통 도메인](../../docs/domain.md)을 따른다. 이 문서는 aggregate와 영속 경계를 설명한다.

## 회원과 프로필

- `Member`는 `APPLICANT` 또는 `PRODUCER` 유형을 가지며 기획사 회원은 `PENDING` 또는 `ACTIVE` 상태를 가진다.
- `SocialAccount`는 `(issuer, subject)`를 고유 연결 키로 사용한다.
- `Producer`는 회사명, 담당자명·역할과 설명을 관리한다.
- `ApplicantProfile`은 기본 정보와 추가 정보를 부분 갱신한다. 사진·영상 보관함은 별도 aggregate다.

## 공연과 공고

- `Performance`는 owner, 포스터 파일, 제목, 구조화된 장소와 공연 배역을 소유한다.
- `Performance` 수정·삭제는 공연 행을 잠근 뒤 연결된 `Audition`이 없는지 확인한다. 전체 수정은 기존 배역을
  제거한 뒤 요청 배역으로 교체하며, 연결된 공고가 있으면 `PERFORMANCE_HAS_AUDITIONS`로 거부한다.
- `Audition`은 공연과 owner를 참조하고 UUID 공개 ID, 제목, 공연 기간, `DRAFT/PUBLISHED/CLOSED`를 소유한다.
- 공고의 배역, 일정, 지원 폼은 각각 `AuditionRoleSection`, `AuditionSchedule`, `AuditionForm` aggregate로 저장한다.
- 기본 정보 수정 메서드는 현재 상태별 잠금 검사를 하지 않는다.
- 게시 정책은 세 섹션 존재, 모집 종료가 미래인지, 전형이 공연 종료일 안에 있는지를 확인한다.
- 게시 요청은 이미 PUBLISHED이면 현재 값을 그대로 반환한다.

## OTR 공고

- `OtrAudition`은 기존 `Audition`과 별개로 owner, OTR 번호, 제목, 배역명 목록, 마감일만 저장한다.
- `(owner_id, otr_id)` 고유 제약으로 같은 공연사의 중복 등록을 막고 원문 링크는 번호에서 계산한다.
- 공개 조회는 공연사명과 한국 시간 기준 마감 여부를 반환한다. 생성·목록 응답은 지원 경로를 발급한다.
- `OtrSubmission`은 `type=OTR`로 기존 `Submission`과 별도로 OTR 공고, 지원자, 선택 배역, 필수 기본 정보,
  선택 추가 정보·사진 최대 3장·YouTube 영상 최대 3개, 동의 문서 버전·제공받는 공연사명, 제출 시각을 저장한다.
- 서버가 제출 시 한국 시간 기준 마감일과 배역, 중복 지원, 사진 소유권·READY 상태, 영상 URL과 두 동의를 검증한다.
  제출은 OTR 공고 행을 잠근 상태에서 마감일을 확인하고 커밋해 배역별 심사 종료와 순서를 보장한다.
  공개 조회와 제출 시의 공연사명이 달라지면 스냅샷 버전 불일치로 재동의를 요구한다.
  기존 공연·공고 심사 aggregate와 데이터 저장은 분리한다. OTR 전용 심사 결과와 배역별 완료 기록을 저장하고,
  기본 1차 서류 심사의 목록·상세·결정·마감 응답은 기존 심사 화면 계약과 같은 형태로 제공한다.
  새 지원서가 접수될 수 있는 동안 심사를 종료하지 않도록 지원 마감 다음 날부터 배역별 종료를 허용한다.

## 무료 공연과 예매

- `Show`는 소유 기획사, UUID 공개 ID, 제목, 장르(`MUSICAL`·`PLAY`), 소개, 장소(`PerformanceVenue` 재사용), 러닝타임,
  관람 연령, 문의 전화, 포스터와 상세 이미지 파일 ID(최대 3개), `DRAFT/OPEN/CLOSED`와 별도 숨김 여부(`hidden`)를 소유한다. 오디션 `Performance`와 연결하지 않는다.
  관객 안내로 주최 이름(`host_name`, 빈 값이면 기획사 회사명), `ShowLink`(버튼 이름·http/https 주소, 최대 3개, `show_links`),
  `ShowGuide`(제목·내용, 최대 5개, `show_guides`), 잔여석 공개 여부를 갖고 `updateAudienceGuide`로 함께 바꾼다.
  주최 이름은 `Show.hostNameOr`로 정하며 회사명은 응답을 만들 때 `Producer`에서 읽는다(공연에 복사하지 않는다).
  잔여석 숨김은 `PublicShowService`가 응답에서 `remainingSeats`를 비우는 방식이다.
  외부 예매 주소(`external_reservation_url`)는 운영자 공연에만 있다. `AdminShowManagementService`가 등록한 운영자를 소유자로
  공연을 만들고 `updateExternalReservationUrl`(빈 값 불가)로 주소를 정하며, 공연을 찾은 뒤의 동작은 `ShowManagementService`의
  `Show`를 받는 메서드(`Propagation.MANDATORY`)를 같은 트랜잭션에서 재사용한다. 운영자 API는 주소가 있는 공연만 찾는다.
  기획사 `SaveShowCommand`는 이 값을 건드리지 않고, `ReservationService.reserve`가 `Show.ensureReservableHere`로 거절한다.
  예매하기 이동 기록은 `ExternalReservationVisit`(공연 ID·시각, `show_external_reservation_visits`)으로 쌓고 공연 삭제 때 함께 지운다.
- `ShowSession`은 공연 ID, 시작 시각, 정원만 저장하는 별도 aggregate다. 잔여석은 저장하지 않고 확정 예매 매수로 계산한다.
  외부 링크 공연의 회차는 `ShowSession.withoutCapacity`로 정원 0인 채 만들고 `reschedule`로 시작 시각만 바꾼다.
- `Reservation`은 회차 ID, 8자리 예매번호, `Booker`(이름·휴대폰), 매수(1~10), 동의 문서 버전, `CONFIRMED/CANCELED`,
  기획사 메모(300자 이하)를 저장한다. 생성·취소·매수 변경 때 `ReservationConfirmedEvent`, `ReservationCanceledEvent`,
  `ReservationTicketCountChangedEvent`를 등록한다. 매수 변경은 확정 예매만 가능하다.
- 숨김·숨김 해제, 새 예매, 외부 예매 이동 기록은 같은 공연 행을 `PESSIMISTIC_WRITE`로 잠근다.
  새 예매·이동 기록은 잠금을 얻은 뒤 공개 여부를 검사한다.
  먼저 잠근 작업이 커밋될 때까지 다음 작업이 기다린다. 숨김이 먼저 완료되면 새 예매·이동 기록은 숨김 상태를 읽고 거절한다.
  같은 공연의 서로 다른 회차 예매도 공연 행 잠금을 공유한다. 공연 삭제도 공연 → 회차 순서로 잠근다.
- `ReservationService.reserve`는 공연 행 다음에 회차 행을 `PESSIMISTIC_WRITE`로 잠근 뒤 같은 번호의 확정 예매와 확정 매수를 다시 읽는다.
  같은 회차의 예매는 모두 이 잠금을 거치므로 중복 번호와 정원 초과를 DB 제약 없이 막는다.
  정원 수정·회차 삭제·공연 삭제·매수 변경도 같은 잠금을 잡는다. 매수 변경은 회차 → 예매 순서로 잠그고,
  그사이 취소된 예매는 `RESERVATION_NOT_CHANGEABLE`로 거절한다. 취소는 권한을 확인한 뒤 해당 예매 행만
  잠가 읽는다. 이미 취소된 상태면 그대로 반환하고 취소 이벤트를 다시 발행하지 않는다.
  MySQL 기본 REPEATABLE READ에서는 잠금 전 첫 조회의 스냅샷을 계속 읽어 먼저 확정된 예매를 놓치므로, 잠금에 기대는
  예매·정원 수정·회차 삭제·공연 삭제·매수 변경 트랜잭션은 `READ_COMMITTED`로 실행한다. H2 테스트는 이 차이를 재현하지 못한다.
- 포스터·상세 이미지는 `SHOW_POSTER`, `SHOW_IMAGE` 파일 참조로 연결하고 공연 수정 시 모두 다시 연결한다.

## 오디션 일정표

계정 명단 경로는 `ProducerTimetableService`가 담당한다. owner_id/creation_key가 있는 일정은 관리 키 없이
생성하고 빈 시간 칸/0분/0명인 준비 상태다. 공통 모델을 사용하되 익명 API에서 계정 일정을 차단한다.
배우의 출처 심사/지원자 ID와 배역·이메일을 저장하고 전화 누락을 허용한다. 회원 행 잠금으로 생성 재시도,
일정 행/지원자 행 잠금과 유일 제약으로 가져오기 재시도를 보호한다. 기존 생성자·연락처 검증은 유지한다.
상세는 [명단 정책](../src/main/java/art/yesulin/timetable/docs/policies/producer-roster.md)을 따른다.
공연사 자유 배정은 `ProducerTimetableService.assign`에서 소유 일정 잠금 후 변경 행의 기존 slot을 비교하고
`TimetableActor.assign`으로 저장한다. 익명 `TimetableBoard`의 시간 칸·정원 규칙은 별도 경로에 유지한다.
아래는 기존 독립 일정의 구조다.

- `Timetable`은 관리 열쇠, 안내 정보(`TimetableProfile`), 소요 시간·정원과 정렬된 `TimetableWindow` 목록
  (`timetable_windows` element collection), `DRAFT/PUBLISHED`를 저장한다. 시간 칸(`TimeSlot`)은 저장하지
  않고 시간대에서 계산한다. 공연·공고·회원과 연결하지 않는다. `updateSetting`은 새 시간 칸이 기존 시간 칸을 모두 포함하고
  진행 시간이 같으며 정원이 줄지 않을 때만 바꾼다(늘리기만 허용). 처음 만들 때는 이 검사를 하지 않는다.
- `TimetableActor`는 일정표 ID, 개인 열쇠, 이름·휴대폰, 배정 칸(날짜·시작 시각, 미배정이면 null), 안내 시각을 가진
  별도 엔티티다. `(timetable_id, phone)` 고유 제약으로 같은 번호를 막는다.
- 정원·바운더리처럼 여러 배우에 걸친 규칙은 `TimetableBoard`가 일정표와 그 일정표의 배우 전체로 검사한다. 배정을 바꾸는
  기획사 저장·확정·등록·삭제와 배우 문의는 모두 일정표 행을 `PESSIMISTIC_WRITE`로 잠근 뒤 배우를 새로 읽고,
  잠금 뒤 최신 커밋 값을 읽도록 `READ_COMMITTED`로 실행한다. 배우 경로는 열쇠로 일정표 ID만 먼저 읽고 잠근다.
- `TimetableRequest`는 배우의 시간 변경 문의(`OPEN/RESOLVED`)이고, `TimetableMessage`는 받는 이름·번호·본문을 고정한
  문자 대기열 행(`PENDING/SENT`, 발송 표시 운영자)이다. 문자 본문과 중복 억제는 `TimetableMessenger`가 맡는다.
- 한 작업에서 넣은 문자는 `TimetableMessagesQueuedEvent` 하나로 묶고 커밋 뒤 `TimetableMessageRelay`에 전달한다. 현재 구현
  `SlackTimetableMessageRelay`는 개인정보 없는 신호를 가상 스레드로 스케줄 알림 Slack에 보내며 실패해도 대기열은 남는다.
  문자 업체로 보내려면 이 포트의 구현만 바꾸고 보낸 문자를 `SENT`로 표시한다. Slack 전송은 OTR 공고 알림과 같은
  `SlackWebhookClient`를 쓰고, 로컬·DEV가 채널을 같이 쓰므로 메시지 앞에 `[LOCAL]`·`[DEV]`·`[PROD]`를 붙인다.

## 서버 오류 알림

- `RequestLoggingFilter`가 요청 밖으로 나온 예외를 `UNEXPECTED_ERROR`로 남길 때 `ErrorAlert`에도 요청 방식·요청 패턴·
  예외 종류·요청 ID를 넘긴다. 예외 메시지와 요청 값은 개인정보가 섞일 수 있어 넘기지 않는다.
- `SlackErrorAlert`는 버그 알림 Slack에 가상 스레드로 보내고, 같은 요청 패턴·예외는 10분에 한 번만 보낸다. 웹훅이 비어
  있으면 아무것도 하지 않고, 전송 실패는 로그로만 남긴다.

## 공고 알림

- `auditionpost/domain/notice`는 지원 접수용 `OtrAudition`과 별개인 외부 공고 알림 이력을 정의한다.
  `Notice`는 JPA 엔티티이며 `NoticeRepository`는 같은 domain 패키지에서 `JpaRepository`를 직접 확장한다.
  `notices` 테이블과 `(source, external_id)` 유니크 제약은 Flyway migration으로 생성한다.
- `Notice`는 출처와 외부 공고 ID를 별도 필드로 저장하고 두 컬럼의 유니크 제약으로 중복을 판별한다.
  OTR adapter는 `source=OTR`, `externalId=vid`로 매핑한다. DB에는 기술 식별자와 두 값, 알림 상태만 보관한다.
  알림 상태는 `NoticeStatusConverter`로 문자열 컬럼에 매핑한다.
  이전 스키마에 저장하던 내용·시각 컬럼은 후속 migration에서 제거한다.
- `auditionpost/application/notice`의 `AuditionContent`는 외부 공고 ID, 분류, 제목, 보수, 마감, 원문 URL을 담지만
  DB에는 저장하지 않는다. 보수·마감은 `협의`, `상시` 등의 표현을 보존한다.
  업로드 시각은 읽지 않으며 신규 판별에는 외부 공고 ID를 사용한다. ID·제목·링크는 필수다.
- 목록에서 읽은 공고 중 `AuditionCategory`가 지원하는 분류만 등록한다. 그 밖의 분류는 알림 이력도 만들지 않는다.
- 최초 실행을 포함해 처음 발견한 공고는 `PENDING`으로 저장하고 알림을 시도한다.
  수집한 공고마다 기존 출처·외부 ID를 확인하고 새 공고만 같은 트랜잭션에 등록한다.
  빈 응답이나 수집 실패는 새 공고를 만들지 않는다.
  같은 출처·외부 ID의 기존 상태는 덮어쓰지 않고 수정 알림은 보내지 않는다.
  이미 카카오 오픈채팅방에 올린 공고를 다시 게시할지는 Slack 알림을 받은 운영자가 판단한다.
- 전송 성공을 확인한 뒤 `SENT`로 바꾼다. 실패하면 `PENDING`을 유지하여 다음 실행에 재시도한다.
  재시도 대상이 현재 목록에 있으면 목록의 데이터를 사용하고, 없으면 상세 페이지를 다시 조회한다.
  최근 목록에 없는 미전송 공고는 `AuditionSource.fetchById`로 원문을 다시 조회한다.
  원문 조회도 실패하거나 OTR에서 삭제되어 조회 불가능하면 대기 상태로 남는다.
  수집 실패 시에도 기존 대기 공고 전송을 시도한다.
  목록·상세 조회 실패는 해당 위치에서 `AuditionNoticeNotifier.sendError`로 별도 알림을 보낸다.
  공고가 없어도 조회 실패 자체를 알린다.
- 한 실행에서 최대 100개를 DB ID 순으로 조회하고, 5개씩 나누어 알림을 전송한다.
  내용 조회에 실패한 공고는 대기 상태로 남기고 나머지를 전송한다. 묶음 전송 성공 후 해당 공고를
  하나의 트랜잭션에서 `SENT`로 바꾼다. 한 묶음의 전송 실패는 뒤 묶음의 전송을 막지 않는다.
  등록 실패는 해당 실행을 중단하고 다음 실행에서 재시도한다.
- `auditionpost/application/notice`의 `AuditionSource`는 공고 수집 port이며 `getSource()`로 출처를 제공한다.
  `AuditionNoticeNotifier`는 공고 알림과 수집 오류 알림을 각각 전송하는 port다.
  `auditionpost/infrastructure/crawler`의 `OtrAuditionSource`는 Jsoup으로 목록 첫 페이지만 요청하고 상단 고정 공지를 제외한다.
  목록 행 번호가 아닌 상세 링크의 `vid`를 식별자로 사용하며, 보수·마감 원문을 그대로 읽는다.
  `fetchById`는 해당 `vid`의 상세 페이지에서 다시 읽는다. HTTP 또는 HTML 구조 오류는 예외로 전달한다.
  `AuditionNoticeService`가 `NoticeRepository`를 직접 사용한다. 전체 실행을 트랜잭션으로 묶지 않고
  수집 결과 저장과 묶음 전송 완료 기록에만 짧은 트랜잭션을 적용한다. DB 트랜잭션을 잡은 채 외부 요청을 수행하지 않는다.
  동시 수집의 삽입 충돌은 유니크 제약으로 거절되고 해당 수집 트랜잭션은 롤백된다. 다음 실행에서 재수집한다.
- 묶음마다 Slack 전송 전에 공고마다 `AuditionImporter.importIfAbsent`로 검토 전 상태로 가져온다. 가져오기 실패는
  `sendError`로 따로 알리고 해당 공고의 알림은 경유 링크 `/otr?vid=`로 그대로 보낸다. 가져온 공고 알림은 상태와 관계없이 `/posts/{id}`를 쓴다.
  전송이 실패해 다음 실행에서 다시 보낼 때는 이미 가져온 번호라 다시 가져오지 않는다.
- `AuditionNoticeService`는 Spring bean으로 등록한다. `@EnableScheduling`은 전체 환경에서 활성화한다.
  `auditionpost/presentation/scheduler/notice`의 `AuditionImportScheduler`가 PROD에서만 `importAndNotifyAuditions`(가져온 뒤 알림)를
  실행한다. DEV·LOCAL에는 공고 스케줄러가 없다. PROD 스케줄러는 `yesulin.notice.scheduler-enabled=false`로 끌 수 있고,
  매일 한국 시간 09:00~20:00에 10분 간격이다. OTR 수집기와 Slack Incoming Webhook 전송 adapter를 사용한다.
- 현재 목록 여러 페이지 탐색과 분산 실행 잠금은 미구현이다. 별도 DB adapter는 두지 않는다.
  중복 저장 방지와 중복 전송 방지는 별개다. 배포 중 동시 실행 및 전송 성공 후 상태 저장 전 종료로 인한 재전송은
  아직 허용하며 exactly-once 전달을 보장하지 않는다. 수집 누락 방지를 위한 페이지 탐색 범위는 추후 adapter에서 정한다.

## 가져온 공고

- `auditionpost/domain`의 `AuditionPost`는 출처(`source`)·원문 번호(`external_id`)·원문 주소, 내용 `AuditionPostContent`(embeddable),
  태그(`audition_post_tags`)와 파일 `AuditionPostFile`(`audition_post_files`, 사진·첨부 구분과 저장소 키·원래 이름·형식·크기),
  `PENDING/PUBLISHED/HIDDEN`(가져오기·운영자 작성은 `PENDING`, 기획사 작성은 `PUBLISHED`로 시작), 처음 만든 경로 `created_via`
  (`AuditionPostCreation`, 수정 불가), 조회수·원문 이동 수, 마지막으로 가져온 운영자(자동 가져오기면 null), 생성·갱신 시각을 저장한다.
  `changeStatus`는 공개하거나 내린 공고를 `PENDING`으로 되돌리지 않는다.
  두 수는 저장소의 원자적 update로만 늘린다. 엔티티는 바뀐 컬럼만 갱신해 상태 변경·다시 가져오기가 두 수를 덮어쓰지 않는다.
  조회수는 `PUBLISHED`일 때만, 원문 이동 수는 `PUBLISHED`가 아닐 때만 늘어난다. `(source, external_id)`는 유니크이고 공개 주소에는 숫자 ID를 쓴다.
- 분류는 `AuditionCategory`(연극·퍼포먼스·뮤지컬·단원·기획사)만 받는다. `AuditionPostContent`가 생성 시 검사하므로
  가져오기는 파일을 받기 전에 거절된다. 공개 목록의 모집 중 조건은 `deadline`이 없거나 오늘 이후인 공고다.
- 공개 목록의 `allCount`·`openCount`만 한국 날짜·분류별 로컬 Caffeine 캐시로 재사용한다. 페이지·마감 포함 여부는
  키에 넣지 않으며 목록·상세·엔티티는 캐싱하지 않는다. 같은 키의 첫 조회는 한 번만 집계하고 실패는 저장하지 않는다.
  기본 만료는 저장 후 5초, 최대 32개이며 `YESULIN_AUDITION_COUNT_CACHE_ENABLED=false`로 DB 집계와 비교할 수 있다.
  `YESULIN_AUDITION_COUNT_CACHE_TTL`은 양수 Duration(기본 `PT5S`)이다. 자정에는 다른 날짜 키를 사용한다.
  추가·가져오기·수정·공개 상태 변경은 커밋 뒤 세대를 바꾼다. 이전 세대의 로딩이 늦게 끝나도 재사용하지 않으며
  이전 항목은 만료·크기 제한으로 제거한다. 롤백은 무효화하지 않고 쓰기 트랜잭션 안의 조회는 캐시를 우회한다.
  다른 인스턴스나 직접 SQL로 바꾼 집계는 만료 전까지 다를 수 있어 목록과 집계의 동시점 일치를 보장하지 않는다.
- 마감은 원문 문자열(`deadline_text`)과 `yyyy-MM-dd`일 때만 채우는 `deadline`을 함께 둔다. 원문 작성 시각은 한국 시간 `LocalDateTime`이다.
- `refresh`는 내용·태그·파일을 교체하고 이전 파일 목록을 돌려준다. 공개 상태와 공개 ID는 유지하고 수정 표시(`edited_at`, `edited_by`)는 지운다.
- `AuditionPost.write`는 원문 없이 직접 쓴 공고를 만든다. 출처는 `YESULIN`, 원문 번호·주소는 null이고 `hasOrigin()`이 false다.
  `imported_by`에 쓴 운영자를 두며, 자동 가져오기 여부는 원문이 있고 운영자가 없을 때만 참이다. 원문이 없으면 `refresh`를 거부한다.
- `AuditionPost.publishByOwner`는 기획사가 올린 공고를 만든다. 출처는 `YESULIN`, 처음 상태는 `PUBLISHED`, `owner_id`는 올린 기획사
  회원, `imported_by`는 null이다. `isWrittenByOwner()`는 원문과 운영자가 없는 공고다. `owner_id`는 이 공고를 고칠 수 있는
  기획사이며 운영자가 `changeOwner`로 연결하거나 끊는다. 작성자 이름은 `AuditionPostWriteService`가 `producers.company_name`으로 정하고
  기획사가 고칠 때는 바꾸지 않는다. 기획사 화면의 다른 기획사 공고 조회·수정은 `NOT_FOUND`다.
  공개 목록·상세의 작성자는 `AuditionPostOwners.authorOf`가 정한다. 연결된 기획사 이름이 있으면 그 이름, 없으면 저장된
  `author_name`이다. 저장값은 바꾸지 않으므로 다시 가져오기가 원문 닉네임을 갱신해도 연결된 동안 보이는 이름은 그대로다.
- `source_author_id`는 원문 작성자 회원 번호다. 가져올 때 `recordSourceAuthor`로 남기고, 원문에 번호가 없으면 이전 값을 지우지 않는다.
  `auditionpost/domain/authorlink`의 `AuditionPostAuthorLink`(`audition_post_author_links`, `(source, source_author_id)` 유니크)는
  원문 작성자를 기획사에 자동 연결하는 규칙이다. `AuditionPostImportService`가 저장 트랜잭션에서 기획사가 없는 공고에 규칙의
  기획사를 붙이고, `AuditionPostAuthorLinkService`가 규칙을 만들 때 기존 공고를 `ownerId is null` 조건의 일괄 update로 연결한다.
  일괄 update는 `owner_id`만 바꾸므로 잠근 수정과 겹쳐도 수정 내용을 덮어쓰지 않는다. 번호 채우기는 원문을 읽는 동안 트랜잭션을
  잡지 않고 `source_author_id is null` 조건의 update로 채운다. 업체별 보기는 `countByOwner`·`countUnownedBySourceAuthor` JPQL 집계를 쓴다.
- 기획사가 올리거나 바뀐 항목(`AuditionPostChange`)이 있게 고치면 `ProducerAuditionPost*Event`를 발행한다.
  `presentation/event`의 핸들러가 커밋 뒤 `ProducerAuditionPostNotifier` port를 부르고, `infrastructure/slack`의 구현이
  공고 알림 웹훅으로 가상 스레드에서 보낸다. OTR 공고 알림과 같은 형식을 쓰며 공고 내용의 `& < >`는 Slack 해석을 막도록 바꿔 쓴다.
- `auditionpost/domain/upload`의 `AuditionPostUpload`는 브라우저가 공고 사진·첨부를 올릴 자리(키·올린 회원·종류·형식·크기)다.
  운영자와 기획사가 같은 `members` ID를 쓰므로 올린 회원만 확인하면 서로의 업로드를 확정하지 못한다.
  `AuditionPostUploadService.claim`이 저장 트랜잭션 안에서 키로 행을 잠그고 올린 사람·종류를 확인해 공고 파일로 바꾼 뒤 지운다.
- `edit`는 운영자나 소유 기획사가 고친 내용·태그·파일로 바꾸고 빠진 파일을 돌려준다. 출처·공개 상태·가져온 운영자·소유자·원문
  작성 시각은 유지한다. 수정과 다시 가져오기는 공고 행을 `PESSIMISTIC_WRITE`로 잠근 첫 조회로 시작해 순서대로 처리한다.
  `AuditionPostWriteService`가 편집기 본문을 `AuditionPostEditorBody`로 걸러 이 공고의 사진(기존 사진과 이번에 확정한 업로드)만
  남기고, 빠진 파일은 커밋 뒤 지운다.
- 본문은 사진 자리를 `post-file:{순번}`으로 저장하고 `AuditionPostBody.render`가 응답할 때 공개 저장소 주소로 바꾼다.
  저장소 주소가 환경·LocalStack 포트마다 달라 본문에 주소를 고정하지 않는다. 순번에 파일이 없으면 사진 태그를 지운다.
- `auditionpost/application`의 `AuditionPostSource` port를 `auditionpost/infrastructure/crawler/OtrAuditionPostSource`가 구현한다.
  상세 페이지 canonical의 `vid`를 확인하고, 본문은 Jsoup으로 허용 태그만 남긴다. `otr.co.kr`의 `/wp-content/uploads/` https 사진만
  옮기고 그 밖의 사진은 지운다. 첨부는 상세 페이지의 망보드 nonce로 `admin-ajax.php`에 경로를 받은 뒤 `?mb_ext=file`로 내려받는다.
  파일 요청은 OTR 호스트로만 보내고 리다이렉트를 따르지 않는다. 길이를 알려 주면 스트림 그대로, 모르면 상한까지만 읽는다.
- `AuditionPostImportService`는 원문과 파일을 받는 동안 트랜잭션을 잡지 않고 마지막 저장만 짧은 트랜잭션으로 처리한다.
  실패하면 이번에 올린 객체를 지우고, 다시 가져와 교체했으면 커밋 뒤 이전 객체를 지운다. 객체 삭제 실패는 경고 로그만 남긴다.
  같은 번호의 동시 삽입은 유니크 제약으로 거절해 `IMPORT_CONFLICT`로 바꾼다.
- 자동 가져오기는 `auditionpost/application/notice`의 `AuditionImporter` port를 `AuditionPostImportService.importIfAbsent`가 구현한다.
  같은 출처·번호가 이미 있으면 상태와 관계없이 그 ID만 돌려주고, 운영자 작업이 아니므로 감사 기록을 남기지 않는다.
  원문을 받는 사이 운영자가 같은 번호를 가져왔어도 저장 트랜잭션에서 다시 확인해 내용을 바꾸지 않고 이번에 올린 파일을 지운다.
- 공개 상세는 `AuditionPostService.findPublicPost`가 `PublicAuditionPostView`(`Published` 또는 원문 주소를 담은 `Hidden`)로
  돌려주고, Controller가 `Hidden`을 302로 바꾼다.
- 가져온 파일은 `file_assets`에 등록하지 않는다. 회원 소유 업로드가 아니며 미사용 파일 관리 대상에도 포함하지 않는다.

## 공연사

- `company/domain`의 `Company`(`companies`)는 공연사 이름·대표자(공개 동의 `representative_name_public`)·링크(`company_links`, 최대 3개)·설립일·주소 `CompanyAddress`(embeddable)와 상세 주소 공개 여부(`address_public`)·지역·연락처·소개·연혁·운영자용 정보 출처 메모와
  공개 상태 `CompanyStatus`, 만든 운영자, 생성·갱신 시각을 저장한다. 기획사 계정(`producers`)과 연결하지 않는다.
- 정보는 `CompanyProfile`로 통째로 바꾸고, `Company`가 공백 정리·길이·홈페이지 형식·설립일 범위·연락처 형식을 검사한다.
  공고 카드 위치는 `Company.locationSummary`(주소의 앞 두 단어, 없으면 지역)가 정한다.
  공개 응답은 `publicRepresentativeName`·`publicAddress`로 동의하지 않은 대표자 이름과 상세 주소를 뺀다.
- 공고는 `audition_posts.company_id`로 공연사를 가리킨다. `company`가 `auditionpost`를 모르도록 공고 상세 요약과 공연사 공고 목록은
  `AuditionPostService`가 `CompanyService`를 불러 만든다. 공개 중인 공연사만 요약을 붙이고, 공연사 공고 목록도 공개 중인 공연사만 준다.
- `auditionpost/domain/companylink`의 `AuditionPostCompanyLink`(`audition_post_company_links`, `(source, source_author_id)` 유니크)는
  원문 작성자를 공연사로 묶는 규칙이다. `AuditionPostCompanyLinkService`가 규칙을 만들거나 옮길 때 `company_id is null` 조건의 일괄
  update로 기존 공고를 연결하고, 옮길 때는 예전 공연사에 연결됐던 그 작성자의 공고만 옮긴다. `AuditionPostImportService`와 작성자 번호
  채우기(`AuditionPostAuthorLinkService.fill`)가 공연사 없는 공고에 규칙의 공연사를 붙인다. 작성자로 공연사를 만들 때는
  `CompanyService.create`를 같은 트랜잭션에서 불러 묶기에 실패하면 공연사도 남기지 않는다.
- 대표 사진은 `Company.photoKey`(공개 저장소 키)로 정보와 따로 바꾼다(`changePhoto`). `company/application/photo`의
  `CompanyPhotoService`가 `company_photo_uploads`로 올릴 자리를 기록하고 확정·정리하며, `CompanyPhotoStorage`가 공개·비공개 키와
  확인(HEAD·서명), 요청 사진의 공개 복사를 맡는다. `CompanyService`는 사진 확정을 정보 저장과 같은 트랜잭션에서 하고 이전 사진을
  커밋 뒤 지운다. 수정 요청의 사진은 `CompanyEditRequest.photoKey`(비공개 키)이고 처리하면 비운다.
- `company/application/kopis`의 `KopisCompanyService`는 이름에서 회사 형태 표시를 떼고 `KopisCompanySearch` 포트로 KOPIS
  기획제작사를 찾는다. 구현 `company/infrastructure/kopis/KopisOpenApiClient`는 `https://kopis.or.kr/openApi/restful/mnfct`를 Java
  `HttpClient`로 부르고 jsoup XML 파서로 읽으며, 성공한 결과만 Caffeine에 12시간 둔다. 인증키(`yesulin.kopis.api-key`)가 없거나
  실패하면 `KopisUnavailableException`을 던지고 서비스가 `available=false`로 바꾼다. 인증키가 든 주소는 로그에 남기지 않는다.
- `company/domain/editrequest`의 `CompanyEditRequest`(`company_edit_requests`, 링크는 `company_edit_request_links`)는 공개 화면의 정보 수정
  요청이다. 요청 정보 전체를 `Company.normalize`(공연사 정보와 같은 검사)로 정리해 담고, 요청자가 바꾼 항목 `CompanyField`를
  `changed_fields`에 쉼표로 저장한다. `PENDING`에서만 `APPLIED`·`REJECTED`로 끝나며 끝나면 연락처를 지운다. `CompanyEditRequestService`는
  공개 중인 공연사에만 요청을 받고, 커밋 뒤 `CompanyEditRequestedEvent`로 `CompanyEditRequestNotifier`(Slack)를 부른다. 적용은
  `CompanyService.update`를 같은 트랜잭션에서 부른다.

## 지원서

- 일반 지원서는 `type=STANDARD`로 저장한다. 이전 요청처럼 `type`이 없으면 서버가 `STANDARD`로 간주한다.
- `SubmissionService`가 공고 조회, 중복 제출, 모집 기간, 배역, form 답변, 사진 파일과 동의를 순서대로 검증한다.
- 공개 공고가 발급한 스냅샷 버전과 제출 시점의 공고 ID·기획사명을 비교해, 지원자가 확인한 제3자 제공 대상이
  바뀐 오래된 제출은 저장 전에 거절한다.
- DB unique constraint도 `(applicantId, auditionId)` 중복 제출을 방지한다.
- `Submission`은 `AuditionSnapshot`, `ApplicantSnapshot`, `SelectedRoles`, `SubmissionFormAnswers`를 소유한다.
- 동의 문서 버전과 제출 시점의 제공받는 기획사·제작사명, 제출 사진·포스터 파일 참조는 지원서 저장과 같은 트랜잭션에서 기록한다.
- 제출 목록·상세는 저장된 스냅샷을 읽고 파일 서비스가 읽기 URL을 붙인다.

## 심사

- `AuditionScreening`이 대상 승계, 결과 변경, 집계와 종료 조건을 계산한다.
- 결과를 저장하지 않은 대상은 `PENDING`으로 계산한다.
- 마감된 이전 모든 차수의 결과가 `PASS`인 지원서만 현재 차수에 포함한다.
- 결과는 `PENDING`, `PASS`, `FAIL`, `ETC`다.
- `ScreeningCompletion`은 `(auditionRoleId, screeningStageId)` unique 레코드다. 현재 차수는 `PENDING`이
  남아 있어도 한 번 마감할 수 있고, 다음 차수 대상이 없으면 이후 빈 차수도 함께 마감한다.
- 마감 후 해당 차수 review 변경은 `INVALID_SCREENING_REVIEW`다. 현재 진행 중인 차수가 아닌 차수를 마감하면
  `SCREENING_ROUND_NOT_READY`다.


## 이벤트 선착순 모집

- 일반 참가와 외부 링크는 이전 서버도 쓰는 `registration_enabled` 하나로 구분한다. 두 유형은 `registration_type`에 NULL을 저장하고 응답에서 유형을 복원한다.
  점검 행사만 `registration_type=PROFILE_REVIEW`로 표시한다. 구버전에서도 일반 접수가 열리지 않도록 `registration_enabled=false`로 저장한다.
- `V20261223143500`은 점검 글의 기존 신청을 보존하고 공개 상태를 숨김으로 바꿨다.
  `V20261224153000`은 일반 접수 겸용을 금지하는 제약을 먼저 추가하고 공개 차단 제약을 해제한다.
  기존 초안이나 숨김 글은 자동 공개하지 않는다. [삭제 보호와 롤백 조건](operations/deployment.md#프로필-점검-행사-공개와-롤백)을
  확인한 뒤 관리자가 직접 공개한다.
  공개 중이거나 신청 내역 또는 분리 보관한 개선용 PDF가 있으면 점검과 다른 방식 사이에서 전환할 수 없다.

- 배우가 접수한 PDF를 사용하면 서버가 행사·회원·확정 업로드를 대조한다. 기존 배우 가져오기와 같은 회원 잠금으로
  작업을 먼저 커밋한 뒤 트랜잭션 밖에서 사본을 만든다. 콜백이 먼저 완료된 경우에는 그 결과를 유지한다.
  복사·확인 실패 시 작업을 다시 잠그고 확정 여부를 확인한다. 미확정이면 예약을 취소하고 삭제 시각과
  `copy_cleanup_pending`을 함께 커밋한다. `V20261224214500`이 이 열과 재정리 인덱스를 추가한다.
  `V20261225110600`은 다음 정리 시각과 재확인 여부를 추가한다. 삭제 작업은 트랜잭션 밖에서 수행한다.
  읽은 예정 시각과 현재 값이 같은 경우에만 다음 일정을 반영한다. 일정이 없는 기존 대기 행도 처리한다.
  [사본 정리](storage.md#이벤트-프로필-점검-pdf)가 늦어져도 새 가져오기가 가능하다.
- 점검 PDF 발급은 행사와 파일을 검증한 뒤 `READ_COMMITTED` 트랜잭션에서 회원 행을 잠근다. 같은 회원의 다른
  행사 발급도 앞선 발급의 커밋을 기다린다. `(member_id, cleanup_at)` 인덱스로 정리 시각이 있는 미확정 키 수를
  확인한 뒤에만 서명하고 키를 저장한다. 잠금은 발급 트랜잭션에서 끝나며 PDF 전송과 내용 검사는 포함하지 않는다.
- Event 행이 총정원과 수동 마감을 소유한다. `EventRegistrationCounts`는 일반 신청을 `EventRegistration`에서
  집계하며 점검 행사에는 `ProfileReviewRegistration` 건수를 더한다. 관리 화면과 정원 검사에 같은 기준을 적용한다.
  목록은 일반 신청을 행사 ID별로 한 번에 조회하고 점검 행사가 있으면 해당 ID의 점검 신청만 추가로 일괄 조회한다.
- 접수·이벤트 변경/마감·삭제·신청 삭제·입금 변경은 같은 Event 행을 PESSIMISTIC_WRITE로 잠근다. 정원 검사와 접수는
  READ_COMMITTED 트랜잭션에서 잠금 후 최신 신청 수를 읽고 저장한다. MySQL REPEATABLE READ의 이전 스냅샷을 피한다.
- 공개·숨김·삭제는 잠금 후 관리자가 확인한 수정 시각과 대조한다. `updated_at`은 DB와 같은 마이크로초 단위로
  기록하며 같은 시각에 연속 수정해도 증가시킨다. 접수가 수정 시각을 바꾸지는 않으므로 점검 행사를 삭제할 때는
  공개 여부와 두 신청 유형의 합계를 확인한 뒤 분리 보관 중인 개선용 PDF가 없는지 확인한다.
  이 순서로 검사하면 접수에서 분리 파일로 전환하는 트랜잭션의 앞뒤에 걸쳐 읽어도 보호가 유지된다.
  관리자 목록에서는 별도 일괄 조회로 보관 여부만 표시한다. 거절은 감사 기록과 파일 정리 전에 이루어진다.
- 최종 신청의 선택적 `requestId`는 `event_registrations.idempotency_key`에 소문자 UUID로 함께 저장한다.
  기존·무키 신청은 NULL을 유지하며 조회를 생략한다. 행사·요청 번호와 행사·휴대폰 번호는 각각 고유하다.
  행사 잠금 뒤 공개 여부·동의와 기존 요청을 먼저 확인한다. 일치하면 기존 ID만 돌려주며 추가 알림을 발행하지 않는다.
  입력 대조는 저장과 같은 정규화 규칙을 적용하고 지연 로딩되는 활동·경력을 트랜잭션 안에서 읽는다.
- 명함 사진은 HEAD로 업로드 당시 크기와 형식을 확인한 뒤 Range GET으로 앞 12바이트까지 읽어 파일 서명을 검사한다.
  범위 응답의 전체 크기와 형식을 다시 확인한다. 명함 자료 내려받기는 원본 전체를 읽는다.
- 명함 검증은 HEAD와 Range GET에 총 5초를 배정하고 각 요청을 잔여 시간 내 최대 2초로 제한한다.
  일시적인 통신 오류·429·500·502·503·504는 두 단계 합산 한 번만 0~300ms 분산 대기 후 같은 조회를 재시도한다.
  검증용 연결 풀에서 연결을 얻지 못해 시간이 초과되면 저장소를 더 읽지 않는다. 요청 번호가 있으면 새 DB 읽기에서
  같은 요청의 커밋 여부를 대조한다. 기존 신청이 없거나 요청 번호가 없으면 `502 EVENT_PHOTO_UNAVAILABLE`로 종료한다.
  사진 누락·권한 오류·서명 불일치, 신청 저장과 원본 다운로드에는 이 재시도를 적용하지 않는다.
- 명함 사진이 있으면 읽기 전용 REPEATABLE READ에서 기존 요청·접수 가능 여부·임시 사진 정보를 확인한다.
  기존 성공이 없으면 트랜잭션 밖에서 파일을 검증한다. 사전 마감·중복·명함 기한·미확정 사진·저장소 오류 시
  요청 번호가 있으면 별도 읽기에서 공개 여부·동의와 기존 신청을 한 번 확인한다. 없으면 원래 오류를 유지한다.
  사진 검증 중 자리를 예약하지 않는다. 확정 시 Event 행을 먼저 잠그고 기존 요청을 다시 확인한다.
  신규 접수만 정원·마감·중복·명함 기한을 검사한다.
  통과한 사진 신청만 임시 업로드 행을 잠근다.
  임시 키 소비와 신청 저장은 함께 커밋한다. 만료 정리도 임시 행을 잠그고 삭제 대기 목록으로 옮긴 뒤 커밋한다.
- 저장 시 Hibernate가 식별한 고유 제약이 `uk_event_registrations_phone` 또는 `uk_event_registrations_idempotency`이고
  요청 번호가 있으면 쓰기 롤백 후 새 읽기에서 같은 요청을 대조한다. 기존 요청이 없으면 전화 제약은 중복,
  요청 번호 제약은 저장 실패다. 다른 무결성 오류·원인 불명은 저장 실패로 롤백한다. 실패 시 접수 알림을 발행하지 않는다.
- 관리자가 신청 한 건 또는 행사 전체를 지울 때 명함 사진 키를 같은 트랜잭션의 삭제 대기 목록에 남긴다.
  롤백되면 신청·사진을 유지한다. 커밋 후 기존 작업 실행기에 삭제를 맡긴다. 관리자 응답 시점에 사진 삭제가 진행 중일 수 있다.
  저장소 삭제는 트랜잭션 밖에서 실행하고 성공한 항목만 별도 트랜잭션으로 대기 목록에서 지운다.
  실행 거절, 재시작, 삭제 실패, 완료 기록 실패 시 매일 04:55(KST) 정리 작업이 남은 건을 처리한다.
  즉시 삭제와 정리가 겹치면 같은 키에 삭제가 두 번 전달될 수 있다. 완료 처리는 대기 ID로 한 번만 반영한다.
- 정리 1회에 대기와 만료를 합쳐 최대 200건을 처리한다. 각 목록에 최대 100건씩 우선 배정하고 남는 몫을 다른 목록에 쓴다.
  대기는 queued_at과 ID 순으로 읽고 저장소 삭제 실패 시 대기 시각을 갱신해 뒤의 항목도 처리한다.
  구버전도 대기 중인 사진을 신규 신청에서 찾지 못한다. 기존 실험의 `cleanup_started` 표시 행도 마이그레이션에서 이동한다.
  최초 전환 시에는 04:55(KST) 구버전 정리기가 미리 읽어 둔 키를 삭제할 수 있어 기존 정리 종료를 확인한다.
  구버전으로 롤백한 동안 대기 목록 처리는 멈추며 다시 신버전을 시작하면 다음 정리 때 재개한다.
- 명함 방문·연결 변경도 Event → EventRegistration 순서로 잠근다. 방문 기록의 이벤트 외래 키 검사와 삭제의 잠금 순서를 맞춘다.
- 관리자 참가자 목록은 독립된 읽기 전용 REPEATABLE READ 트랜잭션에서 접수 순서로 조회한다. 분야와 경력은 각각
  최대 100명 단위로 조회한다. 조회 중 접수·변경은 다음 조회에 반영된다. 명함 신청의 QR 키가 누락된 경우에만
  읽기를 끝내고 새 트랜잭션에서 Event를 잠근 뒤 명단을 다시 조회한다. 명함 미신청은 누락으로 보지 않는다.
- 최초 마이그레이션 뒤 구버전이 접수해 QR 키가 비어 있을 수 있다. 관리자 목록·입금 변경·명함 연결 변경은 Event 잠금 안에서
  빠진 UUID v4만 발급해 저장하며 이미 발급된 키·목적지·회원 연결은 유지한다.
- 수동 모집 마감은 registrationClosed만 바꾸며 신청서 안내와 기존 신청을 지우지 않는다. 입금 상태는 정원과 별개다.
