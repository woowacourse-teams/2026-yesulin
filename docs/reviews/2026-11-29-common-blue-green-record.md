# PROD Blue/Green 전환 기록 평가

- 작업 ID: `2026-11-29-common-blue-green-record`
- 평가일: 2026-11-29 (Asia/Seoul)
- 도메인 / 평가표 버전: 공통 운영 문서 / v1
- 범위: `design/prod-blue-green-record.md` 신규, `design/zero-downtime-deployment-plan.md`·`design/zero-downtime-deployment-record.md`·
  `backend/docs/operations/deployment.md`·`backend/docs/operations/cost.md`·`README.md`·README 아키텍처 그림 2개에
  전환 안내 추가. AWS·코드·설정 변경 없음.

## 평가표

| ID | 흐름 / 실패 조건 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- |
| R01 | 날짜·시각·수치·PR 번호가 근거와 다름 | 11-16 단계별 시각, 245초, 3분 56초, 5,401건·p95 28.7ms, 2,290건, 1,834·396건, v4 생성 시각이 근거와 일치 | #588~#591 본문, 당일 작업 기록, 2026-11-29 콘솔 시작 템플릿 버전 화면과 대조 | 예 |
| R02 | 이전 방식과 전환의 작업자를 섞음 | 2대 In-place `OneAtATime`은 `mvg01`(#333·#336), Blue/Green 전환은 `jihwankim128`으로 구분하고 근거·미확인(CloudTrail)을 적음 | 문서 본문과 Git·PR 작성자 대조 | 예 |
| R03 | 문서마다 현재 PROD 방식이 다르게 읽힘 | 계획·검증 기록·배포 문서·README 모두 "10-21~11-16 In-place 2대, 11-16 이후 Blue/Green 1대"로 일관 | 변경 4곳과 deployment.md 기존 표 대조 | 예 |
| R04 | 민감정보 노출 | 새 문장에 인스턴스 ID·IP·ARN·계정 ID·웹훅·비밀값 없음 | diff 검색 | 예 |
| R05 | 깨진 링크·앵커 | 새 링크와 앵커가 실제 파일·제목과 일치 | 경로 존재, 제목 슬러그 확인 | 예 |
| R06 | 현재 설정을 기록 문서에 중복해 정본과 어긋남 | 현재 설정 값은 deployment.md 링크로만 두고 기록 문서는 경위·근거만 둠 | 본문 확인 | 예 |
| R07 | 측정 범위를 넘는 주장 | 이전 방식 결과를 Blue/Green 결과로 쓰지 않고, 같은 조건 비교·원본 CSV 부재를 명시 | 본문 확인 | 예 |
| R08 | AI 도구 이름이 저장소·PR에 들어감 | 변경 파일과 PR 본문에 도구 이름 없음 | diff 검색 | 예 |
| R09 | CI 경로 미분류 | 변경 경로가 모두 `.github/ci-paths.json`의 문서 규칙(`none`)에 속함 | 규칙 대조 | 예 |

제외: 실행 흐름·권한·중단/복구 동작은 코드·설정 변경이 없어 N/A.

## 결과

- 독립 평가 1회(2026-11-29). 최초 판정: PASS 8 / FAIL 1(R03) / UNVERIFIED 0 / N/A 0.
- 수정 후 표적 검증(POST_FIX_CHECK): R03을 다시 확인해 PASS. 최종 필수 PASS 9 / FAIL 0 / UNVERIFIED 0 / N/A 0.
- 신규 확정 문제 5건(P2 1, P3 4) 모두 해결. 오탐 3건.

| 문제 ID | 신규/기존 | 심각도·유형·유입 | 발견 경로 | 최초 확정(+09:00) / 최초 기록 PR | 해결 시각(+09:00) | 문제·근거 | 조치·상태·수정 후 검증 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-29-common-blue-green-record-F02 | 신규 확정(기존 문서) | P2·DOC·EXISTING | INDEPENDENT_REVIEW | 2026-11-29T06:05:00+09:00 / PENDING | 2026-11-29T06:18:00+09:00 | README 아키텍처 alt와 그림이 "앱 서버 2대", CodeDeploy "한 대씩 교체"로 남아 현재 PROD가 2대로 읽힘 | FIXED. alt·두 SVG의 묶음 라벨·서버 설명·CodeDeploy 설명을 평소 1대·Blue/Green으로 수정, 미리보기 렌더링 확인 |
| 2026-11-29-common-blue-green-record-F03 | 신규 확정(기존 문서) | P3·DOC·EXISTING | INDEPENDENT_REVIEW | 2026-11-29T06:05:00+09:00 / PENDING | 2026-11-29T06:15:00+09:00 | cost.md가 11-18에 2대→small 1대로 바뀐 것처럼 읽힘. 실제로는 11-16에 1대로 축소 | FIXED. 상단 변경 이력과 PROD 앱 행에 11-16 Blue/Green 전환·1대 축소 추가. 4주 관측 표의 "PROD 앱 2대"는 관측 기간 대부분의 구성이라 유지 |
| 2026-11-29-common-blue-green-record-F06 | 신규 | P3·DOC·INTRODUCED | INDEPENDENT_REVIEW | 2026-11-29T06:05:00+09:00 / PENDING | 2026-11-29T06:15:00+09:00 | 진행표 시각 일부가 시작 시각이 아닌 확인 시각이고, 헬스 2,290건이 Blue 복귀 구간까지 포함 | FIXED. 열 이름을 "확인 시각"으로 바꾸고 2,290건을 13:43 복귀 행으로 이동 |
| 2026-11-29-common-blue-green-record-F07 | 신규 | P3·DOC·INTRODUCED | INDEPENDENT_REVIEW | 2026-11-29T06:05:00+09:00 / PENDING | 2026-11-29T06:15:00+09:00 | 문서만 바꾼 main 병합을 11-19로 적음. #615 병합은 11-18 23:55, 중지는 11-19 01:04 | FIXED. 날짜·시각과 #615 표기 |
| 2026-11-29-common-blue-green-record-F08 | 신규 | P3·DOC·INTRODUCED | INDEPENDENT_REVIEW | 2026-11-29T06:05:00+09:00 / PENDING | 2026-11-29T06:15:00+09:00 | README의 5,401건(목록만)과 2,230건(헬스+목록, 축소 구간 포함)이 같은 "요청"으로 나란히 쓰임 | FIXED. 요청 종류와 구간을 밝힘 |

오탐(REJECTED):

- F01: "콘솔 권한 오류 문구에 작업 계정 표시"가 근거 묶음에 없다는 지적. 당일 원본 기록에 11:17 `iam:GetRole`, 13:08 `compute-optimizer:GetEnrollmentStatus` 거부 문구와 계정이 있다. 문장에 시각·동작을 명시했다.
- F04: DEV 복구 이유가 근거에 없다는 지적. 당일 13:07 사용자 요청에 "dev는 무중단 배포가 필요 없어 보임"이 있다. 문장에 출처를 붙였다.
- F05: 전환 전 상태(2대 모두 2a, 경보 미연결)가 근거에 없다는 지적. 당일 11:03 원본 보고에 같은 내용이 있고 근거 묶음에서 잘렸다. 확인 시각을 명시했다.

### 추가 전용 상태 이력

| 사건 ID | 문제 ID | 사건 | 시각(+09:00) | 근거 |
| --- | --- | --- | --- | --- |
| E01 | F02·F03·F06·F07·F08 | CONFIRMED | 2026-11-29T06:05:00+09:00 | 독립 평가 보고 |
| E02 | F01·F04·F05 | REJECTED | 2026-11-29T06:12:00+09:00 | 당일 원본 기록 재확인 |
| E03 | F03·F06·F07·F08 | FIXED | 2026-11-29T06:15:00+09:00 | 수정 diff |
| E04 | F02 | FIXED | 2026-11-29T06:18:00+09:00 | 수정 diff, SVG 미리보기 |

### 미확인 범위

- 배포 그룹 설정 변경의 CloudTrail 주체: 작업 계정에 `cloudtrail:LookupEvents` 권한이 없다.
- 당일 측정 원본 CSV는 저장소에 없다. 수치는 당일 기록과 #589·#590 본문에서 옮겼다.
