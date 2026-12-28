# PDF 추출 Lambda의 Pillow 13.0.0 적용

작업 ID `2026-12-28-pdf-pillow-upgrade` · 2026-12-28 (Asia/Seoul) · PDF 의존성 평가표 v1

[공용 추출 흐름](../flows/pdf-extraction.md)과 [저장·콜백 정책](../policies/pdf-processing.md)에 따라 PDFium에서 렌더링한 이미지와 텍스트, 저장 형식, 재시도 동작을 유지한다.

| ID | 필수 | 실패 조건과 확인 방법 | 판정 |
| --- | --- | --- | --- |
| U1 | 예 | 의존성 변경이 번지지 않도록 잠금 파일과 패키지 목록 비교 | PASS |
| U2 | 예 | 텍스트·이미지·콜백·재시도 회귀를 기존 추출기 테스트로 확인 | PASS |
| U3 | 예 | 심사 번호 유무별로 합성 PDF의 추출 텍스트·이미지·크기 비교 | PASS |
| U4 | 예 | Linux ARM64 빌드 및 ZIP 무결성, 모듈과 바이너리 아키텍처 확인 | PASS |
| U5 | 예 | 미사용 파일·코드·의존성·설정·문서 변경 확인 | PASS |

## 검증 근거

- U1 · [잠금 파일](../../../../../../../../../ops/pdf-extraction-lambda/requirements-lock-linux-arm64.txt)과 빌드 설치 목록을 대조했다. 9개 중 Pillow만 12.3.0에서 13.0.0으로 변경했다. Python 3.12 격리 환경에서 `pip check`를 통과했다.
- U2 · macOS ARM64의 추출기 폴더에서 `PYTHONPATH=src python -B -m unittest discover -s tests/application -v`로 25건이 통과했다. 원본과 이미지 분리, 콜백 재전송, 캐시 재사용, 입력 버전 처리도 포함한다.
- U3 · `process_job`에 메모리 저장소와 대체 콜백을 연결했다. 텍스트 전용, 한글과 그림, Flate 압축 그림, JPEG 포함 PDF를 각각 심사 번호가 있는 경우와 없는 경우로 처리했다. 8건 모두 12.3.0 기준 결과와 페이지 수, 텍스트 해시, 이미지 크기, PNG 해시가 같았다. JPEG를 포함한 자료는 1600×1200 PNG로 저장됐다.
- U4 · `python scripts/build.py`로 Python 3.12용 Linux ARM64 ZIP을 생성했다. ZIP 무결성 검사와 소스 대조가 통과했고, 네이티브 라이브러리 27개 모두 AArch64였다. Pillow 배포 메타데이터는 13.0.0 한 건이다.
- U5 · `application/extraction.py`의 `write_image`가 PDFium 비트맵을 Pillow로 받아 PNG를 저장한다. 새 패키지나 런타임 설정을 추가하지 않았다. ZIP·가상 자료·임시 검증 파일은 커밋에서 제외했다.

## 평가 집계

- 독립 평가 1회. 상대 CLI가 없어 별도 평가자가 변경 범위와 빌드 결과를 확인했다.
- 필수 PASS 5 / FAIL 0 / UNVERIFIED 0 / N/A 0. 검증률 5/5.
- 신규 확정 문제 발견 0 / 해결 0 / 미해결 0. P0 0 / P1 0 / P2 0 / P3 0.
- PRECHECK 0 / INDEPENDENT_REVIEW 0 / POST_FIX_CHECK 0 / EXTERNAL 0. 오탐 0. 신규 사건 없음.
- Linux ARM64 ZIP의 실제 Lambda 실행과 배포 후 S3·콜백 검증은 별도다. 이번 변경은 배포하지 않았다.

## 관련 선행 평가

2026-12-28에 별도로 수행한 PDF 검토를 연결한다. 각 행은 독립 평가를 거쳤다. 미확인과 기존 운영 과제를 이번 패키지 변경의 통과 건수에 포함하지 않았다.

| 작업 ID | 평가표 | 필수 PASS / FAIL / UNVERIFIED / N/A | 결과 및 한계 |
| --- | --- | --- | --- |
| 2026-12-28-pdf-pillow-impact | 의존성 v1 | 5 / 0 / 0 / 0 | 기존 5건의 수정 버전 확인. 해당 형식의 직접 처리 경로는 찾지 못했다. A6 실환경은 미확인 |
| 2026-12-28-pdf-dev-release | DEV 배포 v1 | 5 / 0 / 1 / 0 | 이전 빌드의 정상 추출·콜백 확인. D5 실제 복사·취소 후 정리는 미확인 |
| 2026-12-28-pdf-production-settings | 운영 v1 | 4 / 2 / 1 / 0 | P7 실제 운영 처리와 정리 결과 미확인. 기존 후속 조치 두 건은 아래 이력 참조 |

## 사건 이력

| 사건 | 문제 ID | 확인 시각 (+09:00) | 심각도·유형·유입 | 경로·상태 | 후속 확인 |
| --- | --- | --- | --- | --- | --- |
| E01 CONFIRMED | 2026-12-28-pdf-production-settings-F01 | 2026-12-28T13:24:34+09:00 | P1 FLOW EXISTING | PRECHECK OPEN | 입력 버전 검사 적용과 전환 후 재처리 확인 |
| E02 CONFIRMED | 2026-12-28-pdf-production-settings-F02 | 2026-12-28T13:24:51+09:00 | P1 POLICY EXISTING | PRECHECK OPEN | 저장소 보관 기한과 정리 절차 대조 |

선행 운영 확인에서 발견 2 / 해결 0 / 미해결 2. P0 0 / P1 2 / P2 0 / P3 0. PRECHECK 2, 나머지 경로 0. 최초 기록 PR은 이 문서를 추가한 PR이며 해결 시각은 없다. 나머지 선행 평가의 신규 문제와 전체 오탐은 0건이다.
