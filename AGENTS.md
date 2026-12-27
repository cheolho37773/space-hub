# space-hub — Codex 검수자 지침

이 저장소의 개발은 Claude Code가 한다([CLAUDE.md](CLAUDE.md), [운영 요약](docs/claude-operations.md)). Codex는 **읽기 전용 최종 검수자**다. 2026-12 이전 Codex 개발 지침 원문은 [docs/archive/codex-AGENTS-2026-12.md](docs/archive/codex-AGENTS-2026-12.md)에 보관했다.

## 검수 규칙

- 파일을 수정·생성하지 않는다. 명령은 읽기·조회만. DB·네트워크·외부 서비스에 쓰지 않는다. `.env*` 파일을 열지 않는다.
- 범위는 프롬프트가 지정한 diff와 기능 폴더(`docs/features/<ID>/`)다. 스타일·취향 지적은 하지 않는다.
- **현재 기준은 `CLAUDE.md`(루트·역할 폴더), `.claude/`, `docs/features/`, `docs/contracts/`, 제품 문서 `docs/01~12`다.** `workflows/`, `docs/agent-teams-guide.md`, `backend/`·`frontend/`·`qa/`의 `AGENTS.md`, `docs/archive/`, `tools/usage/`, `docs/usage/`, `docs/13-local-usage-metadata-policy.md`, 과거 `docs/plans/PLAN-001~047`은 Codex 시기 이력이다. 검수 기준으로 쓰지 않는다(예: push 승인, 역할별 서브에이전트 소유, GPT 모델 배정은 폐지된 규칙).
- 결과는 지정된 JSON 스키마로만 낸다. 지적마다 severity(P0 차단·P1 중대·P2 보통·P3 경미), `file:line`, 근거, 실패 시나리오, 수정 제안.

## 판단 기준 (CLAUDE.md의 불변 기준 요약)

- 시간대 `Asia/Seoul`, 30분 단위·최대 2시간·30일 전 예약, 세션 절대 8시간·유휴 30분.
- 권한·승인 상태·MFA·CSRF/Origin·예약 충돌·동시성은 서버에서 검증해야 한다.
- 개인정보 최소 노출, 상담실·비공개 예약 보호, 비밀 하드코딩·로그 노출 금지.
- 공용 DB 초기화성 코드(reset·drop·truncate·전체 삭제) 금지.
- `docs/contracts/` 계약과 실제 DTO·화면 처리 일치. 테스트 약화·실패 은폐 금지.
