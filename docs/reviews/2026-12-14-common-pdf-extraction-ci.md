# PDF 추출 워커 CI 작업 평가

작업 ID `2026-12-14-common-pdf-extraction-ci` / 평가표 v1 / 2026-12-14 (Asia/Seoul)

공연사 지원서와 배우 프로필의 PDF 추출 구현은 바꾸지 않는다. 이 평가의 범위는 해당 워커의 변경이 GitHub의 필수 체크를 통과하기 전에 테스트되는지다. 정책과 진입점은 [CI 경로 선택](../git-workflow.md#변경-경로로-ci-선택)과 [PDF 처리 흐름](../../backend/src/main/java/art/yesulin/pdfextraction/docs/flows/pdf-extraction.md)을 따른다.

| ID | 흐름 단계 | 실패 경계 | 기대 결과 | 검증 방법 | 필수 |
| --- | --- | --- | --- | --- | --- |
| CI-01 | 경로 분류 | 추출 코드·테스트·빌드 입력만 변경 | 추출만 선택하고 추출 README와 공통 문서만 바꾸면 생략한다 | 경로 단위 및 Git 비교 테스트 | 예 |
| CI-02 | 경로 조합 | 프론트·서버·문서 변환과 함께 변경 | 선택을 합치고, 공통 CI 경로 또는 full 모드에서는 모두 실행한다 | 선택기 테스트와 PR 체크 | 예 |
| CI-03 | 변경 비교 | 이동·삭제·누락된 비교 기준·미분류 입력 | 추출 경로 이동·삭제도 감지하고 실패를 건너뛰지 않는다 | 임시 Git 커밋 및 출력 검증 | 예 |
| CI-04 | 추출 실행 | 추출 워커에 의도적 실패가 있는 경우 | Backend가 실패하고 Java·프론트 빌드와 미리보기 워커 테스트는 실행하지 않는다 | GitHub selective 실패 대조 | 예 |
| CI-05 | 추출 실행 | 정상 코드와 배포 버전 의존성으로 실행 | Linux Python 3.12에서 기존 전체 테스트가 통과하고 미리보기·Java·프론트 검사는 필요할 때만 실행한다 | GitHub selective 정상 대조와 PR 체크 | 예 |
| CI-06 | 변경 범위 | 테스트 전용 변경이 배포·상품 계약까지 바꾸는 경우 | 필수 체크 이름과 배포·프론트·PDF 상품 동작을 유지하고 검증용 테스트를 커밋에서 제외한다 | 변경 목록 및 독립 평가 | 예 |

AWS 런타임, IAM, 데이터 상태나 HTTP 계약은 바꾸지 않아 해당 통합·데이터 검증은 범위 밖이다.

## 검증 근거

- 변경 전 [선택 모드 실행](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49252303634)에서 워커 테스트 파일 하나만 변경했다. 실행되면 실패하는 테스트를 넣었지만 기존 수동 실행의 Benchmark Backend·Frontend가 모두 성공했고 추출 스위트는 실행되지 않았다.
- 변경 후 [실패 대조](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49258009885)에서 같은 합성 테스트를 사용했다. 준비와 의존성 설치는 성공했고, 총 22개 중 의도한 `AssertionError` 한 건으로만 Benchmark Backend가 실패했다.
- 같은 기준 커밋의 [정상 대조](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49258010034)는 Linux Python 3.12에서 기존 21개와 정상 대조 1개가 모두 통과했다. 두 대조 모두 Java, 문서 미리보기 워커, 프론트 린트·빌드를 생략했다. 수동 실행은 PR과 같은 선택·테스트 단계를 사용하지만 브랜치 보호의 필수 체크와 혼동하지 않도록 이름에 `Benchmark`가 붙는다.
- 로컬에서 `python3 -B -m unittest discover -s scripts/ci -v` 20개 통과. macOS의 임시 Python 3.12.16 환경에 기존 lock 의존성 9개를 설치하고 `PYTHONPATH=src python -B -m unittest discover -s tests/application -v` 21개 통과. PR 브랜치에는 두 대조에만 쓰인 파일을 넣지 않았다.

## 문제와 조치

| 문제 ID | 심각도·유형·유입 | 발견 경로 | 최초 확정 / 최초 기록 PR | 해결 시각 | 조치·상태 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-14-common-pdf-extraction-ci-F01 | P2·TEST·EXISTING | PRECHECK | 2026-12-14T18:16:09+09:00 / [#680](https://github.com/woowacourse-teams/2026-yesulin/pull/680) | 2026-12-14T18:48:24+09:00 | 추출 전용 선택과 Backend 테스트 단계 연결. 같은 의도적 실패를 CI가 잡고 정상 스위트는 통과함. FIXED |

### 상태 사건 이력

| 사건 ID | 문제 ID | 사건 | 발생 시각 | 근거·관련 PR |
| --- | --- | --- | --- | --- |
| E01 | 2026-12-14-common-pdf-extraction-ci-F01 | CONFIRMED | 2026-12-14T18:16:09+09:00 | 변경 전 대조에서 의도적 실패가 실행되지 않음 |
| E02 | 2026-12-14-common-pdf-extraction-ci-F01 | FIXED | 2026-12-14T18:48:24+09:00 | 변경 후 실패·정상 대조에서 예상한 결과 확인 |

## 판정 집계

| ID | 결과 | 확인 |
| --- | --- | --- |
| CI-01 | PASS | 워커·테스트·fixture·잠금 파일·빌드 입력과 문서 예외 확인 |
| CI-02 | PASS | 로컬 조합·공통 CI·full 검증. [정식 PR 실행](https://github.com/woowacourse-teams/2026-yesulin/actions/runs/49258424226)에서 두 필수 체크와 추출·미리보기·프론트·서버 단계가 선택된 것을 확인 |
| CI-03 | PASS | 작업 디렉터리 이동·삭제, 비교 기준 및 미분류 오류에서 출력 없음 확인 |
| CI-04 | PASS | GitHub 실패 대조 22개 중 1개 의도적 실패, 무관 단계 생략 |
| CI-05 | PASS | GitHub 정상 대조 22개 통과, 로컬 기존 21개 통과 |
| CI-06 | PASS | 워커·배포·HTTP·프론트 변경 없음. 두 필수 체크 이름과 기존 경로 유지, 실험 파일 제외 |

필수 PASS 6 / FAIL 0 / UNVERIFIED 0 / N/A 0. 신규 기록 발견 1 / 해결 1 / 미해결 0 (P0 0 / P1 0 / P2 1 / P3 0). PRECHECK 1 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0 / REJECTED 0.

읽기 전용 독립 평가 1회. 외부 평가 도구로 비공개 저장소 diff를 전송하는 실행은 승인 검토에서 차단돼, 같은 작업 환경의 별도 평가로 대체했다. 평가자가 Python 3.12.16에서 기존 테스트 21개를 다시 실행했다. 변경 범위의 미사용 파일·의존성·설정, 옛 문서·깨진 링크, 빠진 경로 없음. 실제 AWS ARM64 패키징은 검사하지 않았다.

## 최초 PR 연결

[#680](https://github.com/woowacourse-teams/2026-yesulin/pull/680), 대상 브랜치 `dev`.
