# PROD 배포 방식 전환 기록: 2대 In-place → Blue/Green (2026-11-16)

PROD 무중단 배포를 **두 대를 상시 띄워 한 대씩 교체하는 In-place 방식**에서 **배포 때만 새 서버를 띄워 트래픽을 넘기는
CodeDeploy Blue/Green 방식**으로 바꾼 기록이다. 정본이 아니며 현재 설정은
[배포 문서](../backend/docs/operations/deployment.md#prod-bluegreen-배포와-dev-인플레이스-배포)를 따른다.
인스턴스 ID·IP·ARN·계정 ID는 적지 않는다. 시각은 KST다.

## 무엇이 바뀌었나

| 항목 | 이전 (2026-10-21 ~ 11-16) | 이후 (2026-11-16 ~) |
| --- | --- | --- |
| 배포 그룹 `yesulin-backend-prod` | In-place, `CodeDeployDefault.OneAtATime` + 로드 밸런서 | EC2 Blue/Green, ASG 자동 복사 |
| 평소 앱 서버 | 2대 상시 | 1대 |
| 배포 중 동작 | 기존 서버 두 대를 한 대씩 대상 그룹에서 빼고 같은 서버에 새 버전을 설치·재시작 | 복제 ASG에 새 서버를 띄워 설치·readiness 확인 뒤 대상 그룹 트래픽을 새 서버로 전환 |
| 롤백 | 직전 리비전을 다시 한 대씩 설치 | 원본 서버가 남아 있는 동안은 트래픽을 원본으로 되돌림. 원본 종료 뒤에는 직전 리비전 재배포 |
| 배포 롤백 경보 | 연결 없음 | 정상 대상 수·타깃 5xx 경보 2개 연결 |
| 적용 | 팀원 `mvg01` ([계획](zero-downtime-deployment-plan.md), [검증 기록](zero-downtime-deployment-record.md), #333·#336) | `jihwankim128` (이 문서, #588~#591) |

팀에서는 이전 방식을 "무중단 배포"라고 불러 왔다. 이전 방식의 측정(배포·롤백 6번 실패 0건)은
[검증 기록](zero-downtime-deployment-record.md)의 결과이며, Blue/Green에서 같은 조건으로 다시 잰 값이 아니다.

## 왜 바꿨나

- 이전 방식은 무중단을 위해 평소에도 서버 두 대를 띄워야 했다.
  [계획 문서 3.1](zero-downtime-deployment-plan.md#31-prod-앱-대수-평소-두-대-채택)에서 후보 C로 남겨 둔 Blue/Green은
  배포할 때만 새 서버를 띄우고 트래픽 전환으로 교체·되돌리기를 한다.
- 전환 당일 11:03 콘솔에서 확인한 상태: 배포 그룹은 `OneAtATime` In-place, 운영 대상 2대가 모두 2a, 배포 그룹에 연결된
  CloudWatch 경보 없음.
- 받아들인 제약: 평소 1대이므로 그 서버가 죽으면 ASG가 대체 서버를 띄우는 동안 요청이 끊길 수 있다.
  배포 중에는 옛 버전과 새 버전이 같은 DB를 쓰므로 DB 변경 규칙은 그대로 적용한다.

## 2026-11-16 진행

DEV에서 먼저 검증하고 PROD에 적용했다. 운영 최근 7일 피크(분당 872건)를 기준으로 DEV 측정 부하를 정했다.

| 확인 시각 | 단계 | 결과 |
| --- | --- | --- |
| 11:19 | DEV 배포 그룹을 Blue/Green으로 전환. 원본 보존, 수동 트래픽 전환 | - |
| 13:07 | DEV 첫 Blue/Green 실행 결과 확인 | 실패. 새 EC2의 앱 준비에 245초가 걸려 `ValidateService`가 먼저 포기(HTTP 000). 그동안 기존 DEV 헬스 요청 831건 모두 성공 |
| - | readiness 재시도 420초·훅 제한 450초로 수정 | [#588](https://github.com/woowacourse-teams/2026-yesulin/issues/588), [#589](https://github.com/woowacourse-teams/2026-yesulin/pull/589) |
| 13:29 | 수정본으로 DEV 재실행 | 새 서버 readiness가 3분 56초 만에 통과 |
| 13:36 | DEV Green 전환 | 전환 전후 6분 동안 공고 목록 15 RPS 요청 5,401건 모두 성공, p95 28.7ms |
| 13:43 | 트래픽을 Blue로 되돌린 뒤 DEV를 In-place `AllAtOnce`로 복구. PROD 배포 그룹에 롤백 경보 2개 연결 | Blue→Green→Blue 전체 구간 헬스 요청 2,290건 실패 0. DEV 복구는 사용자 판단(13:07, "dev는 무중단 배포가 필요 없어 보임") |
| - | readiness 변경만 main에 반영 | [#590](https://github.com/woowacourse-teams/2026-yesulin/pull/590) |
| - | PROD 배포 그룹을 Blue/Green으로 전환. 첫 실행 `d-BXKAEF8YL` | 새 서버 두 대가 readiness를 통과했지만 전환 대기 시간이 지나 기존 두 대가 계속 서비스 |
| 16:16 | 새 서버에 PDF 분석용 Bedrock 인스턴스 프로필이 빠진 것을 발견해 운영 시작 템플릿 v4로 보완 | v4 설명 "Carry forward the production Bedrock instance profile for CodeDeploy blue/green" |
| 16:26 | PROD 재실행 후 Green 두 대 점검 | readiness·인스턴스 프로필·헬스·목록 응답·경보 정상 |
| 16:32 | 트래픽을 새 ASG로 전환하고 상시 용량을 1대로 축소 | 전환·축소 동안 헬스 요청 1,834건, 공고 목록 요청 396건 실패 0 |

당일에는 자동 전환·원본 자동 종료를 저장하지 않아 이전 서버 두 대가 트래픽 없이 남았고, 확인 뒤 정리 대상으로 분류했다.
DEV·PROD 테스트로 생긴 빈 복제 ASG도 정리 대상으로 분류했다.

## 이후 운영에서 확인한 것

- 11-18: 같은 Blue/Green 경로(`d-9XOU1EPZL`)로 PROD 앱을 t4g.small로 교체했다. 원본 종료 대기를 조정했고 현재 값은
  배포 문서를 따른다.
- 11-18 23:55: 문서만 바꾼 main 병합(#615)도 운영 Blue/Green 배포를 시작했다. 1시간 안에 수동 트래픽 전환을 하지 않아
  11-19 01:04에 배포가 중지되고 새 서버가 남았다.

## 근거와 한계

- PR·이슈: #588(이슈), #589(DEV readiness 수정·DEV 측정), #590(main 반영), #591(운영 문서). 모두 `jihwankim128` 작성.
- 콘솔: 운영 시작 템플릿 `yesulin-backend-prod-lt`의 v4는 2026-11-16 16:16:50에 IAM 사용자 `jihwankim128`이 만들었다.
  v1·v2는 `mvg01`, v3·v5·v6은 `jihwankim128`이 만들었다(2026-11-29 콘솔 확인).
- 당일 작업 대화 기록(개인 보관, 저장소 미포함)에 요청·단계별 결과가 시간순으로 남아 있다. 같은 기록의 11:17 `iam:GetRole`,
  13:08 `compute-optimizer:GetEnrollmentStatus` 콘솔 권한 거부 문구에 작업 계정 `jihwankim128`이 표시된다.
- 미확인: 배포 그룹 설정 변경(`UpdateDeploymentGroup`)의 CloudTrail 주체. 2026-11-29 조회 시 작업 계정에
  `cloudtrail:LookupEvents` 권한이 없어 거부됐다. 이벤트 기록은 90일 보관이다.
- 측정 원본 CSV는 저장소에 없다. 수치는 당일 작업 기록과 #589·#590 본문에서 옮겼다. 이전 방식과 Blue/Green을 같은 부하로
  비교한 측정은 없다.
