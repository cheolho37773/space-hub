# PLAN-048 · OPS02 Claude Code 풀스택 기능 구현 팀(.claude) 구성

## 1. 계획 정보·승인 상태

| 항목 | 내용 |
| --- | --- |
| 계획 ID·제목 | PLAN-048 · OPS02 Claude Code 전환과 풀스택 기능 구현 팀 구성 |
| 버전·작성일 | v2.2 · 2026-12-27 (v2.0: v1.0의 "메인 단독 구현" 구성을 대체. v2.1: 재시도 상한 A안 반영 §5.6. v2.2: D9 GitHub 보호·CI 추가) |
| 작성자 | 오케스트레이터(Claude Code 2.1.352, Opus 5.5) |
| 상태 | COMPLETED (2026-12-27, PR #96 병합 `cb9630a`, H단계 적용) |
| 기준 | `dev` `d8fdfd5`, [Codex 시기 AGENTS.md 원문](../archive/codex-AGENTS-2026-12.md), 참고 문서 `harness_engine/풀스택_기능_구현_팀.md`(12장 정리 노트), Codex 토큰 분석(§2) |
| 승인 요청 범위 | §8 작업 A~F·H, §7 결정 D1~D9 |
| 사용자 승인 참조·시점 | 2026-12-27 사용자 "네 진행해주세요." — v2.2 전체(D1~D9 권장안, §8 A~F·H) 승인. 재시도 A안은 "A 안으로 해주세요.", D9는 "네, 권장안대로 D9 추가해주세요." |
| GitHub | 이슈 [#94](https://github.com/cheolho37773/space-hub/issues/94), 기준 `dev` `d8fdfd5`, 브랜치 `chore/94-claude-team`, 경로 `/Users/jason/IdeaProjects/toy_project/space-hub` |

### v2.0 변경 이유

사용자가 참고 문서를 기준으로 팀 구성을 다시 잡으라고 요청했다. v1.0은 인계 비용을 없애려고 메인 세션이 backend·frontend를 모두 구현하는 구조였다. 참고 문서의 구조는 이와 다르다.

- 설계를 팬아웃하고, mock-first로 병렬 구현한다.
- 검증자가 구현 단계에 상주한다.
- Phase가 바뀔 때마다 팀을 다시 짠다.

v2.0은 이 구조를 채택하되, Codex에서 확인한 토큰 낭비 원인과 space-hub의 고정 규칙에 맞게 조정한다.

## 2. 출발점: Codex 토큰 낭비 원인(요약)

| 관측 | 수치 | v2.0에서 막는 방법 |
| --- | --- | --- |
| 오케스트레이터 세션 하나로 6일·여러 기능 처리 | 호출 1,790회, 호출당 맥락 중앙값 약 20.8만, 전체 사용량의 66% | 기능 1개 = 세션 1개, Phase마다 팀 해체(§5.4) |
| 대기·상태 확인 호출 | 310회(약 19%) | 폴링 금지, 완료 메시지·알림으로만 진행 |
| 오케스트레이터 경유 중계 | `send_message` 124, `followup_task` 53 | 필요한 짝끼리 직접 소통하고 PM은 판정만 받음 |
| 서브에이전트도 큰 맥락으로 시작 | 17~24만 | 기능 폴더 파일 경로만 전달하고 대화 이력은 넘기지 않음 |
| 큰 도구 출력이 맥락에 잔류 | p90 1.2만 자, 최대 42만 자 | 로그는 파일로 저장하고 실패 부분만 읽음 |
| 상시 지침 41KB | AGENTS.md 자동 로드 | 루트 8KB 이하 + 필요할 때만 로드되는 하위 지침·스킬 |
| 뒤늦게 드러난 경계 불일치·QA 재시도 | F23 5회, F22 4회 | 상주 boundary-verifier가 엔드포인트마다 바로 대조 |

## 3. 참고 문서 수용·조정 내역

| 참고 문서 | 판단 | space-hub 적용 |
| --- | --- | --- |
| 에이전트 8개, Phase별 3~5개만 활성 | 채택 | §4 역할표. 기능 규모(S/M/L)에 따라 필요한 역할만 소집(§5.1) |
| Phase 0 요구사항 JSON + `passes` 플래그 | 채택 | `docs/features/<ID>/00_requirements.json`. 기존 AC ID를 항목에 연결 |
| Phase 1 설계 삼각형(api·ui·db) 직접 소통 | 채택·조정 | DB 변경이 없으면 db-migrator를 소집하지 않음. 메시지는 10줄 이내, 내용은 파일 경로로 참조 |
| PM 주석 사이클 최대 3회 | 채택 + **사용자 승인 관문 추가** | PM 검토를 통과한 설계 묶음이 곧 상세 구현계획이며, 사용자가 명시적으로 승인해야 Phase 2에 들어감(AGENTS.md 규칙 유지) |
| Mock-first 병렬 구현(MSW) | 채택·조정 | 확정 계약으로 frontend를 먼저 연결. MSW는 미설치라 도입 여부는 D5 |
| 상주 boundary-verifier(Opus) | 채택 | 7가지 패턴 + space-hub 전용 6가지(§6) |
| PASS / FIX / REDO | 채택 | 판정 기록은 `05_boundary_log.md` |
| REDO 2회 후 **강제 PASS** + 플래그 | **변경** | 프로젝트 규칙상 실패를 통과로 표시할 수 없음. 2회 초과 시 해당 경계 작업을 멈추고 `[MANUAL_INTERVENTION_REQUIRED]`로 사용자에게 보고 |
| Phase 4 test-suite 서브에이전트 | 채택 | `qa/**`에만 쓰는 독립 QA. QA 3회 상한 유지 |
| `TeamDelete → TeamCreate` | 채택(지원 확인 필요) | 현재 세션에 팀 생성 도구가 노출되어 있지 않음. A단계에서 설치 버전 공식 문서로 활성화 방법을 확인하고, 미지원이면 대체 실행 방식을 씀(§5.5) |
| (참고 문서에 없음) 최종 외부 검수 | **추가** | Phase 5 Codex 검수(§5.3) |

## 4. 팀 구성

PM은 메인 세션이다. 나머지는 `.claude/agents/*.md`로 정의한다.

| 에이전트 | 역할 | 모델 | 활성 Phase | 쓰기 범위 | 직접 소통 상대 |
| --- | --- | --- | --- | --- | --- |
| **feature-pm**(메인 세션) | 요구 분해, 팀 소집·해체, 설계 주석·승인 요청, 통합 보고, GitHub, Codex 검수 대응 | Opus 5.5 | 0~5 | `docs/**`, 루트, `docs/features/<ID>/` | 사용자, 각 팀 |
| **api-designer** | 엔드포인트·DTO·오류 코드·권한·CSRF/Origin·페이지네이션 정의 | Opus 5.5 | 1 (REDO 시 재소집) | `docs/features/<ID>/01_api_design.md` | ui-designer, db-migrator |
| **ui-designer** | 화면 흐름·컴포넌트 트리·상태 머신·폼 검증·로딩·빈 상태·오류·접근성 | Opus 5.5 | 1 | `docs/features/<ID>/02_ui_design.md` | api-designer |
| **db-migrator** | Prisma 모델·제약·인덱스·마이그레이션 초안, 공용 DB 영향 | Opus 5.5 | 1 (스키마 변경 시만) | `docs/features/<ID>/03_db_design.md` | api-designer |
| **backend-impl** | NestJS 모듈·Prisma·마이그레이션 실행(공용 DB 직렬)·단위 테스트 | Sonnet 5.5 | 2·3 | `backend/**` | frontend-impl, boundary-verifier |
| **frontend-impl** | 화면·훅·상태·합성 응답(mock)·컴포넌트 테스트 | Sonnet 5.5 | 2·3 | `frontend/**` | backend-impl, boundary-verifier |
| **boundary-verifier** | API ↔ 훅·DTO·라우팅·상태 전이 교차 검증, PASS/FIX/REDO 판정 | Opus 5.5 | 2·3 | `docs/features/<ID>/05_boundary_log.md` | backend-impl, frontend-impl, api-designer(REDO) |
| **test-suite**(서브에이전트) | E2E·보안·경계·회귀 시나리오, 실제 PostgreSQL/API·브라우저 검증, `runs.md` | Sonnet 5.5 | 4 | `qa/**` | PM에게만 보고 |
| (외부) **Codex 검수자** | diff 독립 검수, 읽기 전용 | gpt-6.1-sol · high | 5 | 없음(`.cache/reviews/`) | PM |

모델 배치는 참고 문서를 따른다. 설계와 경계 검증은 두 파일을 함께 읽고 추론해야 해서 Opus, 구현과 테스트는 Sonnet이다. PM은 Phase 2·3에서 감독자 모드로 구현 파일을 직접 읽지 않고 판정과 보고만 받는다. 이렇게 해야 PM의 맥락이 커지지 않는다.

## 5. 워크플로

```
Phase 0 요구 분해(PM 단독)
  → Phase 1 설계 팬아웃(api·ui·[db]) → PM 주석 ≤3회 → ★사용자 계획 승인
  → Phase 2 Mock-first 구현 + 상주 검증(backend·frontend·verifier)
  → Phase 3 생성–검증 루프(PASS/FIX/REDO, REDO ≤2)
  → Phase 4 통합 + 독립 QA(test-suite, ≤3회)
  → Phase 5 Codex 검수(≤2라운드) → 문서·캐시 정리 → ★사용자 push 승인 → PR·dev 병합
```

### 5.1 기능 규모별 소집(토큰 절약의 핵심)

8개 역할을 항상 쓰면 비용이 커진다. PM이 Phase 0에서 규모를 판정하고 근거를 `00_requirements.json`의 `team` 필드에 기록한다.

| 규모 | 기준(예상 수정 파일·경계) | Phase 1 | Phase 2·3 | Phase 4 |
| --- | --- | --- | --- | --- |
| **S** | UI만 바뀌거나 API 변경 없음, 10개 이하 | PM이 직접 설계(팀 없음) | frontend-impl 또는 backend-impl 1명 + verifier(경계 변경 시) | test-suite |
| **M** | API+UI, 스키마 변경 없음 | api + ui | backend + frontend + verifier | test-suite |
| **L** | 스키마·권한·동시성 포함 | api + ui + db | backend + frontend + verifier | test-suite |

예상: F28 직접 입력 참석자는 L(참석자 테이블 확장·개인정보), F30 본인 예약 취소는 M, UI 보정 작업은 S.

### 5.2 Phase별 상세

**Phase 0: 요구사항 JSON (PM 단독)**
- 체크리스트 해당 절, 02 요구사항의 관련 ID, 07 AC, 08 결정 기록만 검색해서 읽는다.
- `docs/features/<ID>/00_requirements.json`을 만든다. 항목마다 `id`, `category(backend|frontend|db|qa)`, `description`, `ac_refs`, `test_steps`, `passes:false`를 둔다.
- 미정 정책(Q-xx)은 `open_questions`에 분리한다. 답변이 필요한 항목은 Phase 1 전에 사용자에게 한 번에 묻는다.
- `passes`는 PM만 바꾼다. 근거는 verifier PASS와 test-suite PASS다. JSON 구조는 스키마 파일로 검증한다.

**Phase 1: 설계 팬아웃**
- 설계 팀을 소집하고 각자 자기 파일만 쓴다. 의존 질문은 상대에게 직접 메시지로 보낸다(예: 응답 래핑, 오류 코드, 컬럼 ↔ 필드).
- 산출물이 다 나오면 PM이 `[NOTE. …]` 주석으로 검토한다. 최대 3회이며, 3회째에도 납득하지 못하면 사용자에게 보고한다.
- PM이 01~03을 묶어 승인 요청 요약(목표·범위·핵심 결정·위험·규모·예상 파일)을 만든다. 이 묶음이 AGENTS.md의 "상세 구현계획"이다(D3).
- **사용자 명시적 승인 전에는 Phase 2에 들어가지 않는다.** 승인 발언·시점·범위는 `docs/features/<ID>/README.md`에 기록한다.
- 승인 후 PM이 API 설계를 `docs/contracts/<ID>-*.md`로 확정하고 설계 팀을 해체한다.

**Phase 2: Mock-first 구현 + 상주 검증**
- 시작 전 PM이 GitHub 이슈를 만들고, 최신 `dev`에서 `feat/<이슈>-<주제>` 브랜치를 만든다.
- frontend-impl은 확정 계약으로 합성 응답을 만들어 화면·훅·상태를 먼저 연결한다.
- backend-impl은 엔드포인트 하나가 끝날 때마다 verifier에게 "엔드포인트·파일·테스트 결과 경로"를 3줄로 알린다.
- verifier는 mock과 실제 DTO·컨트롤러·훅을 대조해 판정한다.
- 공용 DB 마이그레이션은 backend-impl만, 한 번에 하나씩 실행한다. 초기화성 명령은 금지다.
- 두 구현자는 같은 파일을 수정하지 않는다. 폴더 경계가 곧 충돌 방지 장치다.

**Phase 3: 생성–검증 루프**
- PASS: 다음 단계로 진행한다.
- FIX: 해당 구현자 한 명만 수정한다. 같은 경계의 FIX 재검증은 §5.6 누적 3회 한도에 포함한다.
- REDO: api-designer(또는 db-migrator)를 다시 불러 설계를 수정하고, 수정 계약은 PM이 확정한다. 중요한 설계 변경(권한·개인정보·DB 구조)이면 사용자 재승인을 받는다.
- 같은 경계에서 REDO가 2회를 넘으면 그 경계 작업을 멈추고 `[MANUAL_INTERVENTION_REQUIRED]`로 사용자에게 보고한다. 강제 PASS는 하지 않는다.
- 모든 경계가 PASS이고 구현자의 typecheck·build·단위 테스트가 통과하면 구현 팀을 해체한다.

**Phase 4: 통합 + 독립 QA**
- test-suite는 `00_requirements.json`의 `test_steps`·AC, `05_boundary_log.md`의 FIX 이력(회귀 대상), 실행 명령만 받는다.
- 검증 범위:
  - 실제 PostgreSQL/API
  - 권한·CSRF·개인정보 노출
  - 동시성
  - 브라우저(1440 라이트 / 390 다크)
- 기록은 `qa/reports/<ID>/runs.md`에 남긴다. 회차는 3회 상한이고, 4회차부터는 사용자 승인이 필요하다.
- PM은 `07_integration_summary.md`를 작성하고 `passes`를 갱신한다.

**Phase 5: Codex 검수 → 마감**: §5.3 참고. 검수가 끝나면 다음 순서로 마감한다.
1. 체크리스트 1줄 갱신, README 영향 확인
2. 캐시 정리
3. IntelliJ 실행·수동 확인 안내
4. push 승인 요청
5. PR 생성, `dev` 병합

### 5.3 최종 Codex 검수

1. PM이 커밋을 마치고 `git diff --stat origin/dev...HEAD`를 확인한다.
2. 고정 프롬프트(`.claude/skills/codex-review/review-prompt.md`)에 기능 폴더 경로, AC, 집중 영역을 채운다.
3. 백그라운드로 실행하고 완료 알림을 받는다(폴링 금지).
   ```bash
   codex exec -s read-only --ephemeral -m gpt-6.1-sol -c model_reasoning_effort=high \
     --output-schema .claude/skills/codex-review/findings.schema.json \
     -o .cache/reviews/<ID>/codex-r1.json - < .cache/reviews/<ID>/prompt.md
   ```
   - 대체 경로: `codex review --base origin/dev "<지침>"`의 stdout을 같은 경로에 저장한다.
4. 집중 영역:
   - 서버 측 권한·승인·MFA·CSRF
   - 예약 충돌·트랜잭션
   - `Asia/Seoul`·30분/2시간/30일 정책
   - 개인정보 최소 노출·상담실 비공개, 비밀 노출
   - 공용 DB 초기화성 코드
   - 계약 ↔ DTO 불일치, 테스트 약화
   - 스타일 지적은 제외한다.
5. 결과 JSON은 지적마다 `severity P0~P3`, `file:line`, 근거, 실패 시나리오, 수정 제안을 담는다.
6. PM이 각 지적을 `수용`, `기각(근거)`, `사용자 질문`으로 분류한다. 수용한 수정은 해당 구현 에이전트(Sonnet)에게 맡긴다. 영향 범위만 다시 테스트하고, 이 재테스트는 QA 3회 누적에 포함한다.
7. 2라운드는 수정 커밋만 대상으로 한다. 2라운드 후에도 P0·P1이 남으면 push 승인을 요청하지 않고 사용자에게 보고한다.
8. 원본은 `.cache/reviews/<ID>/`(Git 제외)에 두고, 요약 5줄은 `07_integration_summary.md`에 남긴다. push 승인 요청에도 포함한다.
9. Codex 로그인·실행 오류가 나도 통과로 처리하지 않는다. `! codex login`을 안내하고 진행 여부는 사용자가 정한다.

### 5.4 토큰 효율 운영 규칙(CLAUDE.md·에이전트 정의에 반영)

1. **기능 1개 = 세션 1개.** Phase 1 승인 대기처럼 세션을 끊는 지점에서는 `docs/features/<ID>/README.md`에 상태를 남긴다. 재개할 때는 그 파일과 Git만 읽는다.
2. **Phase마다 팀을 해체한다.** 다음 팀에는 대화 이력이 아니라 기능 폴더 파일 경로만 전달한다.
3. **메시지 규칙:** 10줄 이내로 쓰고, 설계·코드 내용은 붙여넣지 않고 `파일:절` 또는 `파일:줄`로 참조한다. 진행 상황 공유·인사·확인 응답은 금지한다. 완료·판정·차단·질문이 있을 때만 보낸다.
4. **PM 감독자 모드:** Phase 2·3에서 PM은 구현 파일을 읽지 않는다. verifier 판정과 구현자의 완료 보고 3줄만 받는다.
5. **폴링 금지:** `sleep`이나 상태 조회를 반복하지 않는다. 팀원 메시지와 백그라운드 완료 알림으로만 다음 단계로 간다. 사용자 승인을 기다리는 동안에는 도구를 호출하지 않고 턴을 끝낸다.
6. **출력 위생:** 테스트·빌드 로그는 `.cache/runs/<ID>/<명령>.log`에 저장하고 종료 코드와 실패 부분만 `tail`/`grep`으로 본다. 큰 문서(체크리스트 79KB, lessons 75KB)는 검색해서 필요한 절만 읽는다.
7. **검증 재사용:** 통과한 검사는 관련 변경이 없으면 다시 돌리지 않는다. 실패 후에는 영향 범위만 재검증한다.
8. **규모별 소집**(§5.1): S 규모에 설계 팀을 소집하지 않는다.
9. **측정:** 기능을 마칠 때 Claude 세션 메타데이터에서 역할별 호출 수·맥락 중앙값·입력 합계만 집계해 `07_integration_summary.md`에 1줄로 남긴다. 본문은 읽지 않고 외부로 보내지 않는다.

### 5.5 팀 기능 지원 확인과 대체 실행

- 참고 문서는 `TeamCreate`/`TeamDelete`/피어 간 `SendMessage`를 전제한다. 현재 세션에서는 `SendMessage`·`ListAgents`만 확인했고 팀 생성 도구는 보이지 않는다.
- A단계에서 Claude Code 공식 문서로 다음을 확인한다:
  - 에이전트 팀 기능의 존재 여부와 활성화 설정(실험 플래그 등)
  - 팀원 간 직접 메시지 지원 여부
  - 팀원별 모델 지정 가능 여부
- 확인되면 `.claude/settings.json`에 활성화 설정을 넣는다(D7).
- **미지원 시 대체:** 각 역할을 서브에이전트로 띄우고 계속 이어갈 작업은 `SendMessage`로 이어서 맡긴다. 피어 간 직접 소통이 안 되면 교환은 기능 폴더 파일로 하고, PM은 "누가 어떤 파일을 읽을지"만 1줄로 알린다. 내용은 중계하지 않는다.

### 5.6 테스트·수정 재시도 상한(A안, 2026-12-27 사용자 확정)

사용자 답변 "A 안으로 해주세요."(2026-12-27)에 따라 기존 AGENTS.md 기준을 모든 Phase에 똑같이 적용한다.

- **같은 문제마다 최초 실패를 포함해 3회까지는 자율로 진행하고, 4회차부터는 사용자 명시 승인 후에만 진행한다.** 1회에 통과하면 바로 끝낸다.
- 횟수는 구현자 테스트(typecheck·build·단위 테스트) 실패 수정, Phase 3 FIX, Phase 4 QA, Phase 5 Codex 지적 후속 재테스트를 **모두 합친 하나의 누적 한도**다. Phase나 담당자가 바뀌어도 새로 세지 않는다.
- 담당자·모델·명령·테스트 이름·커밋이 바뀌어도 회차는 초기화하지 않는다. 같은 원인을 새 문제 ID로 쪼개지 않는다. 테스트 러너·CI의 자동 재시도는 0으로 두고, 켜는 경우 내부 재시도도 회차에 포함한다.
- 별도 상한은 그대로 둔다: 설계 주석 사이클 3회, REDO 2회, Codex 검수 2라운드. 이 루프 안에서 일어나는 재테스트는 위 누적 한도에도 포함한다.
- **기록:** PM만 `docs/features/<ID>/attempts.json`에 기록한다. 항목은 `problem_id`, `scope`, `attempt`, `result`, `cause`, `fix_basis`, `at`이다. 재시도를 맡기기 전에 이 파일로 남은 횟수를 확인하고, 위임 프롬프트에 "현재 n/3회"를 적는다. QA 상세 원본은 기존대로 `qa/reports/<ID>/runs.md`에 두고, attempts.json에는 회차 요약과 링크만 남긴다(중복 집계 금지).
- **에이전트 행동 규칙(모든 구현·검증 에이전트 정의에 명시):** 같은 실패를 고친 뒤에도 실패하면 근거 있는 수정을 다시 하되, 받은 회차가 3/3에 도달하면 더 시도하지 않는다. 원인·시도 내역·다음 조치안을 PM에게 보고하고 멈춘다. 근거 없는 같은 명령 반복은 금지한다.
- **4회차 승인 요청 내용:** 3회 결과, 남은 원인, 다음 조치, 예상 비용·시간, 요청할 추가 횟수, 검증 범위. 승인 발언과 허용 횟수는 attempts.json에 기록하고, 추가 횟수를 다 쓰면 다시 승인을 받는다.
- 상한에 도달한 뒤에도 로그 읽기·원인 분석·보고와 무관한 독립 작업은 계속할 수 있다. 실패·미검증 항목을 통과로 표시하거나 테스트를 약화하지 않는다.
- **한계:** 이 상한은 지침·기록으로 지키는 운영 통제이며 도구가 기술적으로 강제하지 않는다. F28 시범 운영에서 위반이 확인되면 hook 같은 강제 장치를 별도로 계획한다.

## 6. boundary-verifier 검증 기준(`.claude/skills/boundary-check`)

참고 문서의 7가지 패턴:

1. 응답 래핑
2. 케이스 변환
3. 파일 경로 ↔ 라우트
4. 상태 전이 ↔ 갱신 코드
5. API ↔ 훅 매핑 누락
6. 즉시 응답 ↔ 비동기 결과
7. 옵셔널·null 필드

space-hub 전용 추가 6가지:

8. **권한별 DTO 필드:** 일반 회원·예약자·참석자·운영자별 응답 필드가 계약과 일치하는지, 상담실·비공개 필드가 새지 않는지
9. **오류 코드 ↔ UI 처리:** 401·403·404·409·429와 공개 오류 코드의 UI 분기, 충돌 시 입력 유지
10. **CSRF·Origin·쿠키:** 상태 변경 요청 헤더와 자격 증명 포함 여부
11. **날짜·시간대:** `Asia/Seoul`, 30분 경계, ISO 직렬화, 날짜 경계
12. **목록·페이지네이션:** 정렬·커서·빈 결과·중복 제거
13. **버전·동시성:** 버전 필드와 409 재조회 흐름

판정은 `05_boundary_log.md`에 남긴다. 형식: `시각 | 경계(엔드포인트↔훅) | 패턴# | PASS/FIX/REDO | 근거 파일:줄 | 조치 대상`.

## 7. 결정 사항(사용자 답변 필요)

| ID | 항목 | 권장안 | 기존 규칙 영향 |
| --- | --- | --- | --- |
| D1 | 팀 구조 | §4의 8역할 + Codex, 규모별 소집(§5.1) | AGENTS.md 팀 구성·역할별 모델표 교체 |
| D2 | AGENTS.md | 원문을 `docs/archive/codex-AGENTS-2026-12.md`로 보존하고, 루트 AGENTS.md는 Codex 검수용 짧은 지침(약 2KB)으로 교체. 상시 규칙은 루트 `CLAUDE.md`(8KB 이하) + 하위 `backend/`·`frontend/`·`qa/` `CLAUDE.md` | 41KB 상시 로드 제거 |
| D3 | 계획서 위치 | 기능별 `docs/features/<ID>/`(00 JSON, 01~03 설계, 05 경계 기록, 07 통합 보고, `attempts.json` 회차 기록, README 승인·상태)가 `docs/plans/PLAN-xxx`를 대체. 기존 PLAN-001~048은 보존 | 계획 템플릿·위치 규칙 변경 |
| D4 | 설계 파일 쓰기 권한 | 설계 에이전트는 자기 기능 폴더 파일에만 쓴다. 계약 확정(`docs/contracts`)은 PM만 한다 | `docs/**`는 오케스트레이터만 수정한다는 규칙에 예외 추가 |
| D5 | Mock 방식 | 1차는 기존 합성 응답 방식을 쓴다. MSW 도입은 F28 계획에서 별도로 판단한다(의존성 추가라 승인 필요) | 없음 |
| D6 | Codex 검수 | `gpt-6.1-sol`·high, 읽기 전용, 최대 2라운드, P0·P1이 남으면 push 요청 불가 | 신규 관문 |
| D7 | 팀 기능 | 지원이 확인되면 실험 기능 활성화 설정을 커밋 대상 `settings.json`에 넣는다. 미지원이면 §5.5 대체 방식 | 신규 설정 |
| D9 | GitHub 서버 측 보호·CI (2026-12-27 사용자 "네, 권장안대로 D9 추가해주세요."로 계획 포함 결정, 실행은 §8 승인 시) | **D9-a** `main`·`dev` 브랜치 보호: PR 병합만 허용, force push·삭제 금지, 관리자에게도 적용, 리뷰 승인 필수는 걸지 않음(혼자 작업이라 막힘). **D9-b** secret scanning·push protection 활성화. **D9-c** 최소 CI(`.github/workflows/ci.yml`): PR에서 backend·frontend 각각 잠금 파일 고정 설치·typecheck·build·DB 없이 도는 단위 테스트, Node 24.22.2·pnpm 10.34.9 고정, 자동 재시도 0, 비밀 미사용, 통과 시에만 병합. 실제 PostgreSQL 통합·브라우저 E2E·배포는 제외(F43 때 판단) | 문서 규칙만 있던 "검사 확인 후 병합"을 GitHub가 강제. 사용자도 `main`·`dev`에 직접 push 불가(필요 시 설정에서 잠시 해제) |
| D8 | 사용량 기록 | Codex 전용 `tools/usage`·`docs/usage`는 보존·중단하고 §5.4-9의 1줄 측정으로 대체(집계 스크립트는 별도 승인) | 13 문서 정책 축소 |

유지하는 규칙(변경 없음):

- 제품 불변 기준
- 사용자 계획 승인과 push 승인
- 테스트·수정 누적 3회 상한과 4회차 승인(§5.6 A안 확정, 모든 Phase에 확대 적용)
- 공용 DB 금지 사항
- 비밀 관리
- 작업 경로 고정(worktree 금지)
- 완료 보고(IntelliJ 안내·README 확인·캐시 정리)

## 8. 구성 파일과 작업 순서

### 생성·수정 대상(약 24개)

```text
CLAUDE.md                              # 루트 상시 지침 ≤8KB
backend/CLAUDE.md  frontend/CLAUDE.md  qa/CLAUDE.md   # 폴더 진입 시만 로드, 각 ≤3KB
AGENTS.md                              # Codex 검수용 축소본 (원문은 docs/archive/)
.claude/settings.json                  # 권한 allow/ask/deny, 팀 기능 설정(D7)
.claude/agents/
  api-designer.md  ui-designer.md  db-migrator.md
  backend-impl.md  frontend-impl.md  boundary-verifier.md  test-suite.md
.claude/skills/
  feature-workflow/SKILL.md            # Phase 0~5 진행표, 규모 판정, 승인 관문, 해체 규칙
  feature-workflow/requirements.schema.json
  feature-workflow/attempts.schema.json  # §5.6 회차 기록 형식
  boundary-check/SKILL.md              # §6 13개 패턴 점검표·판정 형식
  codex-review/SKILL.md  review-prompt.md  findings.schema.json
  shared-db-guard/SKILL.md             # 공용 DB 사전 점검·금지 명령·합성 데이터 접두어
  handoff-report/SKILL.md              # IntelliJ 실행·수동 확인·완료 보고 형식
docs/features/README.md                # 기능 폴더 규약
docs/claude-operations.md              # 1~2쪽 운영 요약 (팀 가이드·workflows는 "Codex 시기 기록" 표시)
docs/archive/codex-AGENTS-2026-12.md
.gitignore                             # .claude/settings.local.json 추가
.github/workflows/ci.yml               # D9-c 최소 CI (backend·frontend typecheck·build·DB 없는 단위 테스트)
```

- CI 구성 전 backend·frontend의 실제 `test` 스크립트가 DB·환경 변수를 요구하는지 확인한다. DB가 필요한 검사는 필수 검사에서 빼고, 그 사실을 `docs/claude-operations.md`에 적는다.
- GitHub 설정(D9-a·b)은 파일이 아니라 원격 설정 변경이다. H단계에서만 실행하고 결과를 조회로 검증한다.

- 에이전트 정의마다 다음을 명시한다:
  - 쓰기 범위
  - 허용 도구(설계·verifier는 Edit 범위 제한, 구현자는 자기 폴더)
  - 모델
  - 반환 형식(최대 줄 수)
  - 메시지 규칙(§5.4-3)
  - "승인 전 구현 금지"
  - 재시도 규칙(§5.6): 받은 회차가 3/3이면 더 시도하지 말고 PM에게 보고하고 멈춤
- `settings.json` 권한:
  - allow: 읽기·검증 명령(git 조회, 각 폴더 typecheck/build/test, `docker ps`, `gh … view`)
  - ask: `git push`, `gh pr create|merge`, `pnpm install`, `prisma migrate deploy`
  - deny: `.env` 읽기, force push, `prisma migrate reset`, `docker volume rm`, `DROP`/`TRUNCATE`를 포함한 `psql`
  - 정확한 문법은 설치 버전 문서로 확인한다.
- `backend/.claude/skills`의 로컬 Prisma 스킬 11개 중 미사용 계열(MongoDB·Compute·Upgrade) 정리는 사용자 확인 후 한다.

### 작업 순서(PM 단독, 직렬)

이 작업 자체는 설정 파일 작성이다. 경계면 소통이 필요 없으므로 팀을 쓰지 않는다(§5.1 S 규모).

| 단계 | 작업 | 검증 |
| --- | --- | --- |
| A | 이슈·`chore/<이슈>-claude-team` 브랜치 생성. 팀 기능·서브에이전트 frontmatter·스킬·settings 문법을 설치 버전 공식 문서로 확인 | 확인 결과를 §5.5에 반영 |
| B | AGENTS.md 보관·축소, CLAUDE.md 4종 작성 | 크기 측정, 불변 규칙 1:1 대조표, 새 세션 `/context` 고정 맥락 측정 |
| C | `settings.json`, `.gitignore` | `.env` 읽기 거부, `git push` 확인 요청이 실제로 동작하는지 |
| D | agents 7종, skills 5종, 스키마 2종 | `/agents`·스킬 인식, 요구사항 스키마 검증, `codex exec` 읽기 전용 스모크 |
| E | `docs/features/README.md`, `docs/claude-operations.md`, 기존 운영 문서 표시, README 영향 확인 | 링크·표 검사 |
| F | 커밋 → Codex 검수 1회 → push 승인 요청 → PR 생성 → CI 통과 확인 → `dev` 병합 | 검수 요약, CI 결과 |
| H(D9) | F 병합 후: CI 파일(F의 PR에 포함)로 첫 실행 성공을 확인한 뒤 GitHub 설정을 적용한다. ① `dev`·`main` 브랜치 보호 + CI를 필수 검사로 지정 ② secret scanning·push protection 활성화 | `gh api`로 보호·필수 검사·push protection 상태를 다시 조회. 보호가 걸린 상태에서 force push가 거부되는지는 원격을 바꾸지 않는 범위에서 설정 조회로만 확인 |
| G(후속) | F28을 새 구조로 진행(Phase 0부터), §2 지표 측정 후 조정 | F28 기능 폴더에서 별도 승인 |

같은 문제의 수정 시도는 최대 3회까지만 하고 그 뒤에는 보고한다.

## 9. 성공 기준(F28 시범 측정)

| 지표 | Codex 실측 | 목표 |
| --- | --- | --- |
| 세션 시작 고정 맥락 | AGENTS.md만 41KB | 루트 지침 8KB 이하 |
| PM 호출당 맥락 중앙값 | 약 20만 | 8만 이하 (감독자 모드) |
| 팀원 호출당 맥락 중앙값 | 17~24만 | 6만 이하 (기능 폴더 파일만 전달) |
| 폴링 호출 | 310 | 0 |
| PM 경유 중계 메시지 | 177 | 0 (직접 소통 또는 파일 참조) |
| 경계 불일치 발견 시점 | QA 단계에서 재시도 4~5회 | Phase 2·3에서 차단, QA 1~2회 통과 |

수치는 목표이며 보장이 아니다. 병렬 팀은 단일 세션보다 총 호출 수가 늘 수 있다. F28 측정 결과 규모별 소집 기준이나 메시지 규칙이 비효율적이면 근거를 붙여 조정안을 제시한다.

## 10. 위험·복구

| 위험 | 대응 |
| --- | --- |
| 팀 기능 미지원·불안정 | §5.5 대체 실행. 설계·검증 산출물은 파일 기반이라 실행 방식과 무관하게 유지 |
| 병렬 팀으로 비용 증가 | 규모별 소집, Phase 해체, 메시지 10줄 규칙. F28 측정 후 기준 조정 |
| 설계 팀 Opus 3개 동시 비용 | M 규모는 2개, S 규모는 0개. db-migrator는 스키마 변경 시만 |
| 두 구현자의 공용 DB 경합 | DB 쓰기·마이그레이션은 backend-impl만. frontend는 합성 응답을 쓰고, 실제 연결 검증은 verifier·test-suite가 직렬로 |
| 지침 축소로 규칙 누락 | 원문 보관, 불변 규칙 대조표 |
| Codex 오탐·지연 | 근거 있는 기각 기록, diff 범위 일회성 실행, 최대 2라운드 |
| CI 실패·지연으로 병합 막힘 | 원인이 CI 구성이면 §5.6 3회 한도 안에서 수정. 계속 실패하면 필수 검사 지정 해제 여부를 사용자에게 확인 |
| 브랜치 보호로 긴급 작업 불가 | 사용자가 GitHub 설정에서 잠시 해제하고 작업 후 복원. 에이전트는 보호를 해제하거나 우회하지 않음 |
| 복구 | 브랜치 단위 변경이라 PR revert로 원복. GitHub 보호·push protection은 설정 해제로 원복. AGENTS.md 원문 보관본으로 즉시 복원 가능 |

## 11. 사용자 검토 요청

1. D1~D8 각각(D9는 포함 결정됨) 권장안대로 할지, 수정할지
2. §8 A~F·H 실행 승인(G는 F28 Phase 1 승인 때 별도)
3. 규모 기준(§5.1)과 boundary-verifier 추가 패턴(§6)에 빠진 것이 있는지

승인 전에는 `.claude`·CLAUDE.md·AGENTS.md를 변경하지 않는다.

## 12. 실행 기록 (2026-12-27)

### A단계 확인 결과 (Claude Code 2.1.352 공식 문서)

- 에이전트 팀은 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`로 켠다(`.claude/settings.json` `env`). 문서에 `TeamCreate`/`TeamDelete` 단계는 없다. 세션당 팀 하나이고, 팀원끼리 직접 메시지를 보내며, 팀원 모델은 서브에이전트 정의의 `model`을 따른다. 따라서 §5.4의 "Phase마다 해체"는 **Phase가 끝난 팀원을 종료하고 다음 Phase 팀원을 새로 띄우는 방식**으로 운영한다.
- 서브에이전트 `tools`로는 쓰기 경로를 제한할 수 없다. 그래서 에이전트 frontmatter `hooks`에 `.claude/hooks/guard-write-scope.mjs`를 넣어 Edit/Write를 자기 폴더로 막는다(계획 대비 추가). Bash를 통한 쓰기는 막지 못하므로 지침으로 통제한다.
- `CLAUDE.md`가 있으면 `AGENTS.md`는 자동 로드되지 않는다. 그래서 루트 `AGENTS.md`는 Codex 검수자 지침으로만 쓴다.

### 계획 대비 변경

| 항목 | 계획 | 실제 | 이유 |
| --- | --- | --- | --- |
| D9-c CI 범위 | typecheck·build·DB 없는 단위 테스트 | **typecheck·build만** 필수 | `dev` `d8fdfd5`에서 기존 테스트가 이미 실패(backend 12/114: 테스트 대역에 `$transaction` 없음 11건, shadow DB 연결 기대 1건 / frontend 2/204: UI02 고정 색, F18 폼). 일부 backend 테스트는 로컬 env·DB가 필요. 기존 테스트 수정은 이 계획 범위 밖이라 후속 과제로 분리 |
| 쓰기 경로 통제 | 지침 | 지침 + 에이전트별 hook | 위 플랫폼 제약 |
| 체크리스트 | GitHub 절 문구 정리 | 같은 작업에서 F26 완료 체크, F27 병합 상태도 실제와 맞춤 | 앞서 보고한 문서 불일치 해소 |

### 검증

| 범위 | 회차 | 결과 |
| --- | --- | --- |
| 로컬 backend·frontend typecheck·build (CI 명령 사전 확인) | 1/3 | 4개 모두 PASS |
| 로컬 단위 테스트 (CI 포함 여부 판단용) | 1회 | backend 102/114, frontend 202/204, 기존 실패. 인자 없는 backend test는 `database.test`가 공용 dev DB에 자기 합성 행 1개를 만들고 지웠다(정리 확인, 초기화성 동작 없음) |
| 스킬 frontmatter YAML | 2/3 | 1회차 `argument-hint`의 `: ` 파싱 오류 → 따옴표로 수정 → 2회차 12개 모두 PASS |
| JSON(settings·스키마 3종) | 1/3 | PASS |
| 쓰기 범위 hook | 1/3 | 허용 경로 0, 다른 폴더·프로젝트 밖·절대 경로 다른 폴더 2(차단) — PASS |
| `.env` 읽기 거부 | 1/3 | 가짜 값만 넣은 시험 `.env`가 권한 설정으로 거부됨 — PASS(시험 파일 삭제) |
| 변경 문서 로컬 링크 | 1/3 | 17개 파일, 깨진 링크 0 |
| 상시 지침 크기 | — | 루트 `CLAUDE.md` 5.2KB(목표 8KB 이하), 하위 3종 각 1.0~1.3KB, `AGENTS.md` 1.4KB(기존 41KB) |

### Codex 검수 1라운드 (`4d3ec2b`, gpt-6.1-sol·high, 읽기 전용)

지적 8건(P1 1, P2 7). 원본은 `.cache/reviews/OPS02/`(Git 제외).

| ID | 내용 | 판정·조치 |
| --- | --- | --- |
| 01 P1 | `.env.local` 등 일부 비밀 파일 이름이 읽기 차단에서 빠짐 | 수용: `Read(.env*)`, `Read(**/.env*)`, `*.pem`, `*.key` 거부. 그 결과 `.env.example`도 Read 도구로는 열 수 없음(변수 이름은 12 문서·코드로 확인) |
| 02 P2 | `HEAD:dev`, 뒤쪽 `-f`, `+refspec`, `--mirror`, 삭제 형태의 push | 수용: 해당 패턴 거부 추가. 근본 방어는 H단계 원격 브랜치 보호 |
| 03 P2 | 소문자 SQL과 조건 없는 DELETE | 부분 수용: 소문자·혼합 대소문자 DROP/TRUNCATE 거부. DELETE는 글로브로 조건 유무를 판별할 수 없어 `psql`·`docker exec`를 확인 대상으로 둠(잔여 위험: 확인 시 사람이 판단) |
| 04 P2 | `git diff --output=`으로 쓰기 우회 | 수용: `Bash(git *--output*)` 거부(실제 거부 확인) |
| 05 P2 | 잘못된 입력에서 hook이 열린 채 통과 | 수용: 입력·대상·프로젝트 경로·예외를 모두 차단(exit 2)으로 처리. 회귀 17건 통과 |
| 06 P2 | 설계자가 다른 설계 파일·`attempts.json`에 쓸 수 있음 | 부분 수용: 설계자는 자기 파일명만, verifier는 `05_boundary_log.md`만 허용. 기능 ID 단위 제한은 정적 hook으로 불가(잔여 위험, 프롬프트로 기능 지정) |
| 07 P2 | CI에서 단위 테스트를 뺀 것은 승인 범위와 다름 | **사용자 결정 필요**: push 승인 요청 때 선택지 제시 |
| 08 P2 | 중요 변경 재승인 조건이 기존보다 좁아짐 | 수용: CLAUDE.md 승인 관문 4와 feature-workflow REDO 절에 기존 범위(제품 정책·주요 API/DB·보안/개인정보·권한·외부 전송/비용·구현 범위) 복원 |

재검증: hook 범위(같은 문제 누적 3/3 — 1회 최초 PASS, 2회 테스트 스크립트의 zsh 인자 분리 오류로 판정 무효, 3회 17건 PASS), settings JSON·frontmatter YAML PASS, `git --output`·`truncate` 거부 실제 확인.

### Codex 검수 2라운드 (`09e5ce7`, 수정 커밋만)

01·04·05·06·08 수정은 적절하다고 판정. 남은 지적은 P2 2건, P0·P1 없음.

| ID | 내용 | 조치 |
| --- | --- | --- |
| 02 P2 | 맨 앞·맨 뒤 `-d` push가 거부 규칙을 피해 감 | 수용: 글로브 2개 추가. 근본 대책으로 `.claude/hooks/guard-bash.mjs`(인자를 해석하는 push 검사)를 등록 |
| 03 P2 | 대소문자를 섞은 SQL이 빠짐 | 수용: 같은 hook으로 대소문자 무관 DB 파괴 명령·WHERE 없는 DELETE·prisma reset/db push 차단 |

재검증(같은 문제 누적 2/3): hook 회귀 22/22 PASS, 라이브 세션에서 대소문자 혼합 문자열 차단 확인. Codex는 계획된 최대 2라운드를 사용해 3라운드는 실행하지 않았다. 알려진 부작용: 해당 단어가 든 무해한 명령도 차단된다(운영 요약에 회피 방법 기재).

### 사용자 결정 (2026-12-27)

- 사용자 답변 "권장안으로 해줘."
  - Codex 지적 07(CI 단위 테스트)은 **A안**으로 처리한다. 이번 PR의 CI는 typecheck·build만 필수로 걸고 병합한다.
  - 기존 실패 테스트(backend 12, frontend 2) 수정과 DB 없이 도는 테스트를 CI에 넣는 일은 후속 이슈로 분리한다.
- 같은 답변의 "PUSH 승인 앞으로 받지 않고 그냥 push 해도 됩니다. 지침서를 수정해줘."
  - 2026-12-06의 기능별 push 승인 규칙을 폐지한다. 이번 브랜치부터 적용한다.
  - 검증, Codex P0·P1 없음, 비밀 검사를 마치면 작업 브랜치 push → PR → CI 통과 → `dev` 병합까지 묻지 않고 진행하고 결과만 보고한다.
  - 계속 금지하는 것: force push, `main`·`dev` 직접 push, `main` 반영, 브랜치 삭제, 배포, 보호 규칙 변경(H단계 최초 설정은 이번 승인 범위).
  - 반영한 곳: `CLAUDE.md` 승인 관문 2, `feature-workflow`·`codex-review`·`handoff-report` 스킬, 운영 요약, 체크리스트, `settings.json`(push·PR 생성·병합·이슈 작업을 allow로 이동).

### 완료 (2026-12-27)

- PR [#96](https://github.com/cheolho37773/space-hub/pull/96)을 `dev`에 병합했다(merge `cb9630a`, head `de066e9`). CI `verify (backend)` 29초, `verify (frontend)` 19초, 모두 PASS. 이슈 #94 종료.
- H단계: `dev`·`main`에 브랜치 보호를 적용했다.
  - PR을 통한 병합만 허용, 승인 리뷰 0개
  - 필수 검사 `verify (backend)`·`verify (frontend)`
  - 관리자에게도 적용, force push·삭제 금지
  - secret scanning·push protection 활성화
  - 모두 `gh api`로 다시 조회해 적용을 확인했다.
- 이 완료 기록도 보호 규칙에 따라 PR로 반영했다.
- 후속: [#95](https://github.com/cheolho37773/space-hub/issues/95)(기존 실패 테스트 정상화와 CI 단위 테스트), F28부터 새 구조 시범 적용·토큰 지표 측정(G단계).
