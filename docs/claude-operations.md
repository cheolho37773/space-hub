# Claude Code 운영 요약

2026-12-27 [PLAN-048](plans/PLAN-048-OPS02-claude-code-setup.md)로 개발 주체를 Codex에서 Claude Code로 옮겼다. 상시 규칙은 루트 [CLAUDE.md](../CLAUDE.md), 이 문서는 구성 지도다. Codex 시기 지침·팀 가이드·workflows는 이력으로 보존한다.

## 구성

| 위치 | 내용 |
| --- | --- |
| `CLAUDE.md`, `backend/`·`frontend/`·`qa/` `CLAUDE.md` | 상시 지침(루트) + 폴더 파일을 다룰 때만 로드되는 역할 지침 |
| `AGENTS.md` | Codex **읽기 전용 검수자** 지침(Claude는 CLAUDE.md가 있으면 읽지 않음) |
| `.claude/agents/` | api-designer·ui-designer·db-migrator(Opus), backend-impl·frontend-impl(Sonnet), boundary-verifier(Opus), test-suite(Sonnet) |
| `.claude/skills/` | `feature-workflow`(사용자 호출), `codex-review`(사용자 호출), `boundary-check`, `shared-db-guard`, `handoff-report` |
| `.claude/hooks/guard-write-scope.mjs` | 각 에이전트의 Edit/Write를 자기 폴더로 제한(에이전트 frontmatter hook) |
| `.claude/hooks/guard-bash.mjs` | 모든 Bash 실행 전 검사: 대소문자 무관 DB 파괴 명령(DROP·TRUNCATE·WHERE 없는 DELETE·prisma reset/db push)과 강제·삭제·보호 브랜치 push 차단. 명령 문자열에 그 단어가 들어가기만 해도 막힌다(예: 그 단어가 든 grep·heredoc·커밋 메시지). 이럴 땐 내용을 파일로 분리해 실행 |
| `.claude/settings.json` | 권한(읽기 허용, push·PR·설치·마이그레이션·psql 확인, `.env*`·`*.pem`·`*.key` 읽기·force push·DB 초기화·`git --output` 거부), Bash 검사 hook, 에이전트 팀 실험 기능 켬. `.env.example`도 Read로는 열리지 않으므로 변수 이름은 12 문서·코드에서 확인 |
| `.github/workflows/ci.yml` | PR 필수 검사: backend·frontend 설치·typecheck·build |
| `docs/features/<ID>/` | 기능별 계획·설계·경계·회차·통합 기록([규약](features/README.md)) |

## 기능 진행

`/feature-workflow F28` → Phase 0 요구 JSON → 1 설계 팬아웃 → **사용자 계획 승인** → 2·3 mock-first 구현 + 상주 경계 검증 → 4 독립 QA → 5 `/codex-review F28` → push → PR → CI → `dev` 병합(2026-12-27부터 push 승인 없음) → `/handoff-report`.

규모별 소집: S(UI만) 설계 팀 없음 / M(API+UI) api·ui / L(스키마) api·ui·db. 구현 단계는 backend·frontend·verifier, QA는 test-suite.

## 경량 진행 (D-90·D-91, 2026-12-27)

남은 범위는 B1~B8 묶음([체크리스트](11-implementation-checklist.md)). 설계 팀은 L 규모만, 기능별 QA는 통합 테스트+브라우저 1회, Codex는 B1·B2·B4~B7만 1회, 수동 확인·README는 B4·B6·B8 끝. 근거: [결정 기록](08-decisions-and-open-questions.md#d-90d-91-범위-축소와-절차-경량화-2026-12-27).

## 토큰 효율 원칙 (Codex 분석 근거)

Codex는 오케스트레이터 세션 하나를 6일간 유지해 호출당 맥락이 약 20만 토큰이었고, 1,790회 호출 중 약 19%가 대기·상태 확인이었다(전체 사용량의 66%가 그 세션). 그래서 다음을 지킨다.

- 기능 1개 = 세션 1개. 단계가 끝나면 팀원을 종료하고 다음 팀에는 파일 경로만 넘긴다.
- 폴링 금지, 메시지 10줄·파일 참조, 로그는 파일로 저장하고 실패만 읽는다.
- PM은 구현 단계에서 감독자 모드(구현 파일을 읽지 않음).

## 확인된 플랫폼 사실 (Claude Code 2.1.352 공식 문서, 2026-12-27)

- 에이전트 팀: `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. 세션당 팀 하나, 팀원끼리 직접 메시지, 팀원 모델은 서브에이전트 정의의 `model`을 따름. `TeamCreate`/`TeamDelete` 단계는 없고 팀원은 필요할 때 띄우고 끝나면 종료한다. 프로젝트 settings의 `env`는 폴더 신뢰 후 적용된다.
- 서브에이전트 `tools`는 경로 제한을 못 한다. 그래서 frontmatter `hooks`로 쓰기 경로를 막는다(Bash를 통한 쓰기는 막지 못함, 지침으로 통제).
- `CLAUDE.md`가 있으면 `AGENTS.md`는 자동 로드되지 않는다. 하위 폴더 `CLAUDE.md`는 그 폴더 파일을 다룰 때 로드된다.

## 알려진 상태 (2026-12-27)

- `dev` `d8fdfd5` 기준 기존 테스트 실패: backend 12/114(대부분 테스트 대역에 `$transaction` 없음, 1건은 shadow DB 연결 기대), frontend 2/204(UI02 고정 색, F18 폼). 수정 전까지 CI는 typecheck·build만 필수다.
- backend 인자 없는 `pnpm test`는 실제 DB 테스트를 포함한다. 파일을 지정해 실행한다.
