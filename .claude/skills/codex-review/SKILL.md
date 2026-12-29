---
name: codex-review
description: space-hub Phase 5 최종 검수. 기능 브랜치 diff를 Codex CLI(읽기 전용·일회성)로 검수받고, 지적을 수용/기각/질문으로 분류해 반영한다. QA 통과 후 push 전에 사용.
argument-hint: "<기능ID> [r1|r2]"
disable-model-invocation: true
---

# Codex 최종 검수: $ARGUMENTS

대상(D-91): 묶음 B1·B2·B4·B5·B6·B7만. B3·B8·문서 작업은 생략한다.

## 1. 준비 (PM)
- 모든 변경이 커밋됐는지 `git status`, 범위 `git diff --stat origin/dev...HEAD` 확인.
- `.cache/reviews/<ID>/prompt.md`를 [review-prompt.md](review-prompt.md)에서 만든다: `{{FEATURE}}`, `{{BASE}}`(r1: `origin/dev`, r2: r1 시점 커밋), `{{AC}}`, `{{FOCUS}}`(기능별 추가 위험) 치환.

## 2. 실행 (백그라운드, 폴링 금지)
```bash
mkdir -p .cache/reviews/<ID>
codex exec -s read-only --ephemeral -m gpt-6.1-sol -c model_reasoning_effort=high \
  --output-schema .claude/skills/codex-review/findings.schema.json \
  -o .cache/reviews/<ID>/codex-<r>.json - < .cache/reviews/<ID>/prompt.md \
  > .cache/reviews/<ID>/codex-<r>.log 2>&1
```
- 실패 시 대체: `codex review --base origin/dev - < .cache/reviews/<ID>/prompt.md > .cache/reviews/<ID>/codex-<r>.md`.
- 로그인·실행 오류는 통과로 처리하지 않는다. 사용자에게 `! codex login` 안내 후 진행 여부를 묻는다.

## 3. 분류 (PM)
각 finding을 `.cache/reviews/<ID>/triage-<r>.md`에 한 줄씩: `id | severity | 수용/기각/질문 | 근거`.
- 기각은 코드·테스트·계약 근거 필수. 질문은 사용자에게 한 번에 묻는다.
- 수용한 P0·P1과 합리적인 P2를 해당 구현 에이전트(backend-impl/frontend-impl)에 `파일:줄`로 맡긴다. 영향 범위만 재테스트(누적 3회 한도 포함, `attempts.json` 기록).

## 4. 2라운드 (P0·P1이 있을 때만 1회)
- 수정 커밋만 대상(`{{BASE}}` = r1 시점 HEAD). 2라운드 후에도 P0·P1이 남으면 push하지 않고 사용자에게 보고.

## 5. 기록
- 원본은 `.cache/reviews/<ID>/`(Git 제외). `07_integration_summary.md`에 5줄 요약: 라운드, 지적 수(P0~P3), 수용/기각, 남은 사항.
- PR 본문과 완료 보고에 이 요약을 포함한다(공개 저장소라 원본 JSON은 올리지 않는다).
