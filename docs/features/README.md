# 기능 폴더 규약 (`docs/features/<ID>/`)

PLAN-048(OPS02) 이후 기능별 계획·설계·검증 기록은 이 폴더 하나에 모은다. 기존 `docs/plans/PLAN-001~048`은 이력으로 보존한다. 진행 절차는 `/feature-workflow <ID>`(`.claude/skills/feature-workflow/SKILL.md`)를 따른다.

| 파일 | 작성자 | 내용 |
| --- | --- | --- |
| `README.md` | PM | 상태(Phase), 승인 요청 요약, **사용자 승인 발언·시점·범위**, 이슈·기준 SHA·브랜치·PR·merge SHA |
| `00_requirements.json` | PM | 요구 항목·AC 연결·`test_steps`·`passes`, 규모(S/M/L)·소집 역할, 미정 질문 ([스키마](../../.claude/skills/feature-workflow/requirements.schema.json)) |
| `01_design.md` | PM (M 규모 경량, D-91) | API·화면·DB 설계를 한 파일에. 아래 01~03 대신 사용 |
| `01_api_design.md` | api-designer (L 규모) | 엔드포인트·DTO·권한별 필드·오류 코드·CSRF·시간·페이지네이션 |
| `02_ui_design.md` | ui-designer (L 규모) | 화면 흐름·컴포넌트·상태 머신·폼 검증·접근성 |
| `03_db_design.md` | db-migrator (L 규모만) | 모델·제약·인덱스·마이그레이션 초안·공용 DB 영향 |
| `05_boundary_log.md` | boundary-verifier | 경계 판정 PASS/FIX/REDO 한 줄 기록 |
| `07_integration_summary.md` | PM | 요구 표(`passes`), 경계 결과, QA 링크, Codex 검수 5줄 요약, 사용량 1줄 |
| `attempts.json` | PM만 | 같은 문제의 누적 회차(3회 자율, 4회차부터 사용자 승인) ([스키마](../../.claude/skills/feature-workflow/attempts.schema.json)) |

- 확정 API 계약은 PM이 `docs/contracts/<ID>-<주제>-api.md`로 옮긴다.
- QA 실행 원본은 `qa/reports/<ID>/runs.md`, Codex 검수 원본은 `.cache/reviews/<ID>/`(Git 제외)에 둔다.
- 비밀·실제 개인정보를 쓰지 않는다.
