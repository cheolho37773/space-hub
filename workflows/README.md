# Workflow 업무 매뉴얼

> **2026-12-27 [PLAN-048](../docs/plans/PLAN-048-OPS02-claude-code-setup.md)로 대체됨.** 개발은 Claude Code로 진행한다. 현재 규칙은 [CLAUDE.md](../CLAUDE.md), 구성은 [Claude 운영 요약](../docs/claude-operations.md)을 따른다. 이 문서는 Codex 시기 기록으로 보존한다.


Workflow는 특정 업무를 어떻게 수행할지 설명하는 쉬운 말의 지시서다. Agent는 목적·입력·승인·실패 조건을 확인하고 실제 Tool을 사용해 수행한다. 기존 [AGENTS.md](../AGENTS.md)의 구현 사전 승인·역할별 쓰기 경계·QA 3회 상한이 항상 적용된다.

## 업무별 선택

| 업무 | 매뉴얼 | 주요 산출물 |
| --- | --- | --- |
| 다음 한 기능의 상세 구현계획 작성 | [plan-feature.md](plan-feature.md) | 검토 가능한 계획서·승인 요청 |
| 승인된 기능 구현·통합 | [implement-feature.md](implement-feature.md) | 실제 코드·검증 증거·결과 보고 |
| GitHub 이슈·dev 기반 브랜치·PR·병합 | [github-task.md](github-task.md) | 태스크 이슈·작업 브랜치·dev 대상 PR·병합 결과 |
| 기능 시작/완료 사용량 기록·개선 | [record-usage.md](record-usage.md) | Git 제외 역할별 스냅샷·누락 상태·분석·검증된 교훈 |
| QA 설계·실행·결함 재검증 | [qa-feature.md](qa-feature.md) | 테스트·회차·결함·추가 승인 기록 |
| 오류 분석·수정·문서 학습 | [self-improvement.md](self-improvement.md) | 원인·검증·예방책·Workflow 갱신, QA와 공유하는 총 3회 한도 |
| 반복 업무 표준화 | [template.md](template.md) | 목적·입력·Tool·결과·실패 대응이 있는 새 매뉴얼 |

## 공통 원칙

- 매뉴얼은 재사용 절차, `docs/plans/`의 계획서는 이번 기능의 구체적 설계·승인 범위다. 서로 대체하지 않는다.
- 필요한 업무 매뉴얼만 읽고 관련 문서 경로·결정 ID·도구 증거를 연결한다.
- 사용자 요청이나 실행 환경과 맞지 않는 매뉴얼을 맹목적으로 실행하지 않는다. 차이와 영향에 따라 질문·수정·재승인을 진행한다.
- 반복 업무가 확인되면 기존 매뉴얼을 보완하거나 새 매뉴얼을 만든다. 같은 목적의 문서·도구를 불필요하게 복제하지 않는다.
- 오케스트레이터만 이 폴더를 수정한다. 각 역할은 수정안을 메시지 또는 자신의 폴더 문서로 전달한다.
- 현재 매뉴얼은 Markdown 지침이다. 자동 실행기·상주 에이전트·도구 스크립트가 설치된 상태가 아니다.

## 연결 자료

- [기능 체크리스트](../docs/11-implementation-checklist.md)
- [상세 구현계획서 양식](../docs/implementation-plan-template.md)
- [에이전트 팀 가이드](../docs/agent-teams-guide.md)
- [Tool 목록·설계 원칙](../tools/README.md)
