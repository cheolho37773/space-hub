# 기능별 로컬 사용량 도구

Node.js24.22.2의 표준 모듈만 사용한다. 설치가 필요 없으며 저장소 루트에서 실행한다. [정책](../../docs/13-local-usage-metadata-policy.md) · [승인 계획](../../docs/plans/PLAN-005-OPS01-local-usage-tool.md)

```sh
node tools/usage/cli.mjs start --feature F05 --root-thread-id <확인된-루트-ID>
node tools/usage/cli.mjs register --feature F05 --thread-id <실제-담당-ID> --role backend
node tools/usage/cli.mjs finish --feature F05
node tools/usage/cli.mjs report --feature F05
```

예시는 셸에 그대로 실행하지 말고 실제 기능·스레드 ID를 사용한다. 루트 ID는 실행 환경이 제공하는 `CODEX_THREAD_ID` 등 확인된 식별자와 일치해야 하며 제목/최근 시각으로 추측하지 않는다. 역할은 명시적으로 배정한 담당을 register한다. 역할 경로 이름만으로 자동 배정하지 않는다. 현재 도구는 한 루트의 겹치는 활성 기능을 거절한다.

원본은 현재 사용자 `~/.codex/state_5.sqlite` 및 그 DB에 연결된 sessions JSONL만 읽는다. 상태 DB는 readOnly/query-only, 본문/인증/계정 필드는 SELECT하지 않는다. 원본 변경·복제·서버 시작/종료·네트워크 호출은 하지 않는다. 스키마·파일·프로젝트/부모 관계가 맞지 않으면 차단한다. 다른 Codex 스키마 버전은 임의로 추측하지 않는다.

기록은 Git 제외 `.cache/usage/<ID>/`의 start.json, registrations/, finish.json, report.json, analysis.md다. 디렉터리0700·파일0600, 새 파일만 배타 생성한다. 시작·등록·종료는 한 번씩이며 같은 기능의 finish 재시도는 거절한다. 프로젝트 단위 `.cache/usage/.lock`으로 쓰기·활성 소유권 검사를 직렬화하고 기능별 잠금도 유지한다. 활성 기능끼리 동일 스레드를 중복 배정하지 않는다. 중간 오류로 부분 파일이 남으면 성공으로 간주하지 말고 원인을 분석한다. 기록을 자동 삭제하거나 덮어쓰지 않는다. `.lock`이 남아 있으면 다른 프로세스 종료나 강제 잠금 제거 대신 먼저 원인을 확인한다.

report는 원본을 다시 스캔하지 않고 저장된 파생 기록만 읽는다. 표시는 역할·모델·경계·지표·상태 위주이며 thread ID/원본 경로는 출력하지 않는다. 원본 ID는 등록 연결 파일에만 로컬 저장한다. 기록 디렉터리 전체를 프롬프트/공통 문서에 복사하지 않는다.

## 결과 해석

- 수치는 등록 시점부터 종료 시점까지 **기록된 누적 이벤트의 차이**다. 등록 전 bootstrap/초기 작업은 포함되지 않거나 경계 부족으로 집계 불가다. 뒤늦은 등록을 기능 전체값으로 해석하지 않는다.
- 입력/캐시/출력/추론/total 필드는 서로 독립적으로 표시한다. 부분집합을 다시 더하지 않는다. 전체 총합은 부모·자식 포함 관계가 검증되지 않아 null이다.
- `measured`는 유효한 두 스냅샷 차이, `provisional`은 완료 미확인/일부 지표/부분 행, `unavailable`은 기준 없음·리셋·유효값 부재다. 청구상 정확도나 구독 한도 소모율을 뜻하지 않는다. context 정규화 가능성은 항상 주의사항으로 남긴다.
- 진행 중 마지막 턴은 아직 로그에 없을 수 있다. 보고서 자체의 토큰까지 포함하려고 finish를 반복하지 않는다.
- 시각은 허용된 RFC3339 형식만 받아 UTC ISO로 정규화한다. 잘못된 usage 시각이 있으면 완전한 집계로 표시하지 않는다. 모델은 등록 당시 메타데이터이며 턴별 모델 사용량/요금 분석이 아니다.
- 자동 문맥/보안 판단은 하지 않는다. 오케스트레이터가 analysis.md에 **측정 범위·누락 → 실제 낭비 원인/근거 → 최소 개선 → 다음 확인 방법**을 짧게 작성한다. 다음 기능과 난도가 다르면 비교 한계를 밝힌다.

## 검증

```sh
node --disable-warning=ExperimentalWarning --test tools/usage/tests/usage.test.mjs
```

테스트는 오케스트레이터가 실행한다. 합성 DB/JSONL과 출력은 오케스트레이터 소유 `.cache/usage-tests/` 및 고유 테스트 기능 디렉터리에서만 만들고 해당 테스트가 만든 자료만 정리한다. 실제 원본·서비스를 변경하지 않는다. QA는 별도 QA 내부 fixture/출력으로 검증하며 이 테스트를 중복 실행하지 않는다. 동일 실패 범위는 최초 포함 최대3회, 자동 재시도 없음.

CLI 기능 ID는 `F` 또는 `OPS` 뒤2~6자리 숫자 형식만 허용한다. UI 같은 다른 작업 ID는 미사용 OPS ID에 대응시키고 계획·사용량 요약에 매핑을 명시한다(예: UI10 → OPS41). 제품/QA ID나 누적 검증 회차는 바꾸지 않는다.
