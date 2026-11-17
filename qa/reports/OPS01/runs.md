# OPS01 실행·독립 QA 기록

- 승인: PLAN-005 v1.0, 사용자 “PLAN-005 v1.0 OPS01 승인합니다” (오케스트레이터 인계).
- QA 소유자: `/root/qa_ops01`, `qa/**`만 작성. 실제 Codex 원본·사용량 수집은 오케스트레이터만 수행한다.
- 환경: Node.js v24.22.2. 추가 설치·서비스 실행·실제 DB 쓰기·commit/push 없음.
- 자동 재시도: 0. 동일 문제/검증 범위 최초 포함 최대 3회. 통과 범위는 관련 변경 없으면 재실행하지 않는다.
- 대상: `tools/usage/{core,paths,source,service,cli}.mjs` 미커밋 승인 구현. 독립 fixture·SQLite·파생 출력은 `qa/artifacts/OPS01/<고유-ID>/`에 한정하고 테스트가 만든 자료만 종료 시 정리한다.

## 인계받은 선행 실행

| 범위 | 누적 회차 | 명령/대상 | 결과 | 비고 |
| --- | --- | --- | --- | --- |
| 개발자 단위 8개 | 1 | `node --disable-warning=ExperimentalWarning --test tools/usage/tests/usage.test.mjs` | 8/8 통과 | 오케스트레이터 실행. QA 중복 실행 없음 |
| 개발자 path guards | 2 | 위 단위 중 해당 시나리오만 선택 | 1/1 통과 | `git ls-files` 비정상 종료 차단·lock Git 제외 검사 보강 후. 기타 7개 재실행 없음 |
| 개발자 수정 영향 단위 5개 | 2 | 기존 단위 중 counter/source/JSONL/start-register/missing-baseline 선택 | 5/5 통과 | 시간 정규화·invalid time 판정·프로젝트 잠금·소유권 보강 후. 독립 QA 신규 실패 시나리오의 재현 테스트를 대신하지 않음 |
| 실제 OPS01 start | 1 | 실제 runtime root 식별자를 사용한 CLI start | 통과 | 원본·식별자·수치 미복사. 정확한 전체 시작 경계 없음 |
| 실제 OPS01 QA register | 1 | 부모/역할 경로 유일 매칭 후 CLI register | 통과 | 원본·식별자·수치 미복사. 완료 수집은 오케스트레이터 담당 |

선행 시각·세부 명령은 오케스트레이터 로컬 실행 증거로 관리하며 이 파일에는 민감 식별자와 사용량을 복제하지 않는다.

## 독립 실행 1

- 일자: 2026-11-17 KST.
- 명령: `node --disable-warning=ExperimentalWarning --test qa/tests/security/usage-metadata.test.mjs`.
- 종료 상태: 1. 6개 중 2개 통과, 4개 실패. 이 파일의 시나리오는 개발 단위의 정상 경로를 반복하지 않고 추가 보안·동시성·불완전성 경계를 검증한다.
- 관련 AC: OPS01-AC02/03/04/05.

| 문제/범위 | 이번 회차 | 결과·원인 | 다음 조치 |
| --- | --- | --- | --- |
| OPS01-QA-TIME-01 | 1 | 실패. `publicReport`의 `Date.parse` 검사 후 원문 time 문자열을 그대로 반환해 날짜 뒤 임의 텍스트가 출력될 수 있음. JSONL time 처리도 같은 원문 복사 패턴 | 허용 time 스키마 검증 또는 UTC ISO 정규화, 원문 문자열 저장·출력 방지 |
| OPS01-QA-TIME-02 | 1 | 실패. invalid timestamp token_count를 버리고 `invalid_event_time` 경고만 남기며 결과는 `measured`가 됨 | 누락된 usage event가 있으면 `provisional` 또는 `unavailable` |
| OPS01-QA-OWNERSHIP-01 | 1 | 실패. 동일 root의 서로 다른 feature start를 동시 실행하면 두 개 모두 성공 | 프로젝트 단위 배타 구간에서 소유권 확인·등록 직렬화 |
| OPS01-QA-OWNERSHIP-02 | 1 | 실패. 별도 활성 feature의 root thread를 상위 feature의 child로 다시 등록 가능 | start/register 양쪽에서 기존 활성 등록 전체의 동일 thread 소유권 검사 |
| source 경로·그래프 추가 경계 | 1 | 통과. sessions symlink와 다른 프로젝트를 경유하는 그래프 연결 차단 | 종료 |
| final evidence 사전 보호 | 1 | 통과. analysis.md가 이미 있으면 finish/report 생성 전 거절, 기존 내용·lock 정리 보존 | 종료 |

TIME-01 첫 fixture는 로컬 시간대에 의해 snapshot 단계에서는 역행 이벤트로 제외되었지만 publicReport 원문 time 노출을 재현했다. 이후 fixture 날짜를 다음 날로 정하고 assertion 예외 처리 범위를 좁혔으며, 이 수정은 아래 2회차 검증에 포함했다. 원문/sentinel의 실제 값은 결과 보고에 복사하지 않는다.

## 독립 실행 2

- 일자: 2026-11-17 KST.
- 명령: `node --disable-warning=ExperimentalWarning --test --test-name-pattern='QA time|QA skipped|QA concurrent|QA overlapping|QA finish' qa/tests/security/usage-metadata.test.mjs`.
- 수정 근거: `canonicalTime`으로 엄격한 timestamp 문법 검사·UTC ISO 변환, publicReport의 부적절 time 거절, invalid_event_time의 unavailable 처리, 모든 mutation에 공통 프로젝트 잠금, start/register 시 활성 root/등록 전체의 thread 소유권 검사.
- 종료 상태: 0. 선택한 5개 모두 통과. source symlink·graph bridge 통과 범위는 관련 변경이 없어 재실행하지 않았다. final evidence는 프로젝트 잠금 도입 영향 확인을 위해 선택했고 프로젝트/기능 잠금 정리 모두 확인했다.

| 문제/범위 | 독립 QA 누적 회차 | 최종 결과 |
| --- | --- | --- |
| OPS01-QA-TIME-01 | 2 | 통과. JSONL snapshot에 날짜 외 텍스트를 보관하지 않으며 publicReport도 부적절 time 거절 |
| OPS01-QA-TIME-02 | 2 | 통과. invalid timestamp usage를 누락한 결과는 measured가 아님 |
| OPS01-QA-OWNERSHIP-01 | 2 | 통과. 동시 두 start 중 하나만 성공 |
| OPS01-QA-OWNERSHIP-02 | 2 | 통과. 다른 활성 기능 root의 중복 role 등록 거절 |
| source 경로·그래프 추가 경계 | 1 | 통과 유지 |
| final evidence 사전 보호·잠금 정리 | 2 | 통과. 기존 증거 보존 및 두 단계 잠금 정리 |

동일한 원인에서 개발자가 시행한 수정 영향 회귀는 위 선행 실행에 이어 기록했다. 개발 단위와 QA 신규 경계는 시나리오가 다르며, 실패한 네 신규 경계의 실제 재현 실행은 각각 최초·수정 후 총 2회다. 최초 포함 최대 3회 한도 내에서 성공했으므로 종료한다.

## 실제 검증 인계·최종 완료

오케스트레이터의 실제 실행 결과를 인계받아 기록했다. QA는 실제 원본·파생 사용량 파일을 별도 조회하지 않았으며 추가 테스트·수집도 실행하지 않았다.

| 범위 | 실제 누적 회차 | 명령/확인 | 결과 |
| --- | --- | --- | --- |
| 실제 OPS01 finish | 1 | `node tools/usage/cli.mjs finish --feature OPS01` | exit 0. orchestrator는 진행 중으로 provisional, QA는 등록 이후 유효 누적 차이로 measured. 전체 total은 부모·자식 포함 관계 미확인으로 null |
| 실제 OPS01 report | 1 | `node tools/usage/cli.mjs report --feature OPS01` | exit 0. stdout에 원본 thread ID가 없음을 오케스트레이터 확인 |
| 실제 출력 경로·권한 | 1 | 오케스트레이터의 mode/lock 및 `git check-ignore` 검사 | 기능 디렉터리 0700, start/finish/report/analysis 파일 0600, 프로젝트·기능 lock 없음, report Git 제외 확인 |
| 실제 분석 | 1 | 오케스트레이터의 로컬 analysis.md 작성 | 측정 범위·누락, 원인 가설, 최소 개선, 다음 기능 확인 방법 작성 완료. 수치·원본 ID 공통 문서 미복사 |

- AC06: 통과. 실제 root/QA 역할 연결·스키마/카운터·저장·표시·미완전 사유를 제한된 실제 start/register/finish/report로 확인했다. OPS01 도구 도입 전체의 시작 경계는 확보하지 못했으므로 이번 결과는 등록 이후 구간에 한정하며 전체 기능 사용량으로 해석하지 않는다.
- AC07: 통과. 로컬 분석의 원인 가설·개선·다음 확인과 계측 한계를 기록했다. 실제 수치 및 식별자는 Git 제외 로컬 기록에만 유지한다. 현재 턴 이후 사용량을 채우기 위한 finish/수집 반복은 하지 않는다.

## 최종 판정

독립 보안·계산/동시성 추가 QA 통과. 관련 AC02/03/04/05의 추가 경계를 확인했고, AC01의 원본 SELECT/query_only/readOnly·무네트워크·무인증 접근 경로를 정적 검토했다. 개발 단위 8개 및 수정 영향 선택 검증을 인계받아 재사용했다. unresolved 독립 QA 결함은 없다.

AC06/07 실제 검증·분석 인계까지 반영하여 OPS01 QA 완료. 개발 단위는 기존 범위별 1~2회, 독립 보안은 범위별 1~2회, 실제 start/register/finish/report는 각각 1회로 종료했다. 자동 재시도 0이며 동일 범위 최초 포함 최대 3회 한도를 초과하지 않았다.

기능 구현·QA 완료와 전체 시작 경계 미확보/진행 중 결과의 계측 한계를 구분한다. 역할별 실제 사용량·원본 식별자·본문은 이 QA 기록에 수집/복사하지 않았다. 실행 fixture는 QA가 생성한 고유 디렉터리만 정리했다. QA의 Git staging/commit/push 미실행.
