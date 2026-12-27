---
name: feature-workflow
description: space-hub 기능 하나를 Phase 0~5(요구 JSON → 설계 팬아웃 → 계획 승인 → mock-first 구현+경계 검증 → 독립 QA → Codex 검수 → push·PR·병합)로 진행하는 PM 절차. 체크리스트의 다음 기능을 시작하거나 재개할 때 사용.
argument-hint: "<기능ID 또는 묶음ID, 예 B1·F28>"
disable-model-invocation: true
---

# 기능 진행: $ARGUMENTS

PM(메인 세션)의 절차다. 기능(또는 묶음) 1개 = 세션 1개. 묶음 ID(B1~B8)는 체크리스트의 `2026-12-27 범위 축소` 표에서 포함 기능을 찾고, 폴더는 `docs/features/<묶음ID>/`를 쓴다.

**경량 진행(D-91)이 기본이다.** 아래 각 Phase의 `[경량]` 표시를 따른다. 재개 시 `docs/features/$ARGUMENTS/README.md`와 `git status`·`git log`만 먼저 읽는다.

## Phase 0 — 요구 분해 (PM 단독)
1. 체크리스트에서 `### $ARGUMENTS` 절만 검색해 읽고, 거기 연결된 요구 ID·AC·결정(Q/D)만 해당 문서에서 검색한다.
2. `docs/features/$ARGUMENTS/00_requirements.json`을 [requirements.schema.json](requirements.schema.json) 형식으로 작성(`passes:false`). 미정 정책은 `open_questions`로.
3. 규모를 판정해 `team` 필드에 근거와 함께 기록:
   - **S** UI만 또는 API 변경 없음·10파일 이하 → 설계 팀 없음, 구현자 1명
   - **M** API+UI → `[경량]` 설계 팀 없음(PM이 01·02·03을 한 파일 `01_design.md`로 작성), backend·frontend·verifier
   - **L** 스키마·권한·동시성 변경이 큼 → api·ui·db 설계 팀, backend·frontend·verifier
4. `open_questions`가 있으면 한 번에 사용자에게 묻고 멈춘다.

## Phase 1 — 설계 팬아웃
1. 설계 역할을 팀원(에이전트 팀 사용 가능 시) 또는 서브에이전트로 소집한다. 프롬프트에는 기능 ID·폴더 경로·담당 파일만 준다(대화 이력·문서 원문 전달 금지).
2. 산출물(01·02·03)을 PM이 읽고 `[NOTE. …]` 주석을 단다. 주석 사이클 최대 3회. 3회째에도 미흡하면 사용자에게 보고.
3. `README.md`에 승인 요청 요약(목표·범위·핵심 결정·위험·규모·예상 파일·검증 계획)을 쓰고 **사용자 명시 승인을 요청하고 멈춘다.** 승인 전 코드·설정·DB 변경 금지.
4. 승인 발언·시점·범위를 `README.md`에 기록. API 설계를 `docs/contracts/$ARGUMENTS-<주제>-api.md`로 확정. 설계 팀원 종료.

## Phase 2·3 — 구현 + 상주 검증
1. GitHub: 이슈 생성(또는 재사용) → `git fetch origin dev` → `git switch -c feat/<이슈>-<주제> origin/dev`. README에 이슈·기준 SHA·브랜치 기록.
2. backend-impl·frontend-impl·boundary-verifier 소집. 각자에게 계약 경로·설계 파일·현재 회차를 준다. frontend는 mock-first로 바로 시작.
3. PM은 **감독자 모드**: 구현 파일을 읽지 않고 verifier 판정·구현자 완료 보고만 받는다.
4. FIX는 해당 구현자만 수정. REDO는 설계자 재소집 → 계약 수정은 PM이 확정. 제품 정책·주요 API/DB·보안/개인정보·권한·외부 전송/비용·구현 범위가 바뀌면 영향 작업을 멈추고 사용자 재승인 후 재개(CLAUDE.md 승인 관문 4).
5. 모든 경계 PASS + 구현자 검사 통과 → 구현 팀원 종료.

## Phase 4 — 통합 + 독립 QA
1. test-suite 서브에이전트에 요구 JSON·계약·`05_boundary_log.md`·실행 명령·서비스 주소·회차를 준다. `[경량]` 범위는 실제 DB/API 통합 테스트 + 핵심 흐름 브라우저 확인 1회(1440 라이트)다. 390·다크 전체 점검은 B8에서 한다. 보고서는 `runs.md` 하나에 짧게.
2. PASS면 `passes:true` 갱신, `07_integration_summary.md` 작성(요구 표·경계 결과·QA 링크). `[경량]` 20줄 이내.

## Phase 5 — Codex 검수 → 마감
1. 커밋 후 `/codex-review $ARGUMENTS`. `[경량]` B1·B2·B4·B5·B6·B7만 실행하고, B3·B8·문서 작업은 생략한다(생략 사실을 요약에 기록).
2. 체크리스트 해당 기능 1줄 갱신, 작업 캐시 정리(`.cache/runs/$ARGUMENTS` 등). `[경량]` README 갱신과 사용자 수동 확인 요청은 B4·B6·B8이 끝날 때만 한다. 계획서·lessons·사용량 기록은 따로 쓰지 않는다.
3. push 전 확인(승인 질문 없음, 2026-12-27 사용자 지시): 비밀 검사, Codex P0·P1 없음, `git log origin/dev..HEAD`가 이번 기능 커밋만인지.
4. `git push -u origin <작업 브랜치>` → `gh pr create --base dev`(`Closes #n`, 본문은 임시 파일 `--body-file`) → `gh pr checks --watch`를 백그라운드로 → 통과 시 병합 → merge SHA·이슈 종료 확인.
5. `/handoff-report`로 완료 보고. 다음 기능은 자동 시작하지 않는다.

## 재시도 한도 (모든 Phase 공통)
- 같은 문제: 최초 실패 포함 3회까지 자율, 4회차부터 사용자 승인. 구현 테스트·FIX·QA·Codex 후속 재테스트가 하나의 누적 한도.
- PM만 `docs/features/$ARGUMENTS/attempts.json`([attempts.schema.json](attempts.schema.json))에 기록하고, 위임 시 `현재 n/3`을 알린다.
- 4회차 승인 요청 내용: 3회 결과·남은 원인·다음 조치·예상 비용/시간·추가 횟수·검증 범위.

## 토큰 규칙
폴링 금지, 메시지 10줄·파일 참조, 로그는 `.cache/runs/$ARGUMENTS/`, Phase 종료 시 팀원 종료, 맥락이 커지면 Phase 경계에서 `/compact`.
