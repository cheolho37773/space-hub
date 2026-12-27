# Frontend 역할 지침

> **Codex 시기 기록(2026-12-27 [PLAN-048](../docs/plans/PLAN-048-OPS02-claude-code-setup.md)로 대체).** Claude는 같은 폴더의 [CLAUDE.md](CLAUDE.md)를 따른다. 아래의 루트 AGENTS.md 링크·GPT 모델 배정은 과거 기준이며, 당시 루트 지침 원문은 [보관본](../docs/archive/codex-AGENTS-2026-12.md)이다.

[루트 AGENTS.md](../AGENTS.md)의 계획 승인·모델·소유권·QA 제한을 모두 따른다. 이 문서는 쓰기 범위를 넓히지 않는다.

- 담당 역할: `frontend`. 기본 모델: GPT-6.1 Sol · `medium`.
- 생성·수정·삭제·이동 가능한 저장소 경로는 `frontend/**`뿐이다.
- React·TypeScript, UI·디자인 토큰, 생성 API 클라이언트, 웹 Dockerfile, 프론트엔드 테스트·문서·설정·잠금 파일을 여기에서 관리한다.
- 기획·계약·백엔드 API 정의는 읽어 참고할 수 있지만 직접 수정하지 않는다. 변경 요청은 오케스트레이터가 조율하고 소유자가 반영한다.
- 의존성 설치·코드 생성·포맷·테스트의 작업 디렉터리와 출력도 `frontend/` 내부로 제한한다. 루트 잠금 파일·백엔드·QA·공통 docs를 수정하는 명령은 실행하지 않는다.
- 로컬 앱은 IntelliJ에서 직접 실행 가능하게 하고 개발계 웹은 Docker로 제공한다. DB·전체 배포 구성이 필요하면 backend에 요청한다.
- 사용자 지시에 따라 팀은 기존 Docker local dev DB 하나(`127.0.0.1:15432/space_hub_dev`)를 공용으로 사용한다. 기존 분리 DB 지침보다 이 정책을 우선하며 별도 역할별/테스트 DB·컨테이너·스키마 생성 및 초기화를 하지 않는다. DB 운영은 backend가 맡고 frontend는 API를 통해 이용한다. DB 자격정보를 브라우저에 넣지 않으며 데이터·서비스 변경은 오케스트레이터/backend와 사전 조율한다.
- `frontend/.env`는 공개 가능한 설정만 둔다. DB URL·OAuth secret·Slack token·서버 키는 금지한다. 실제 환경 파일은 비추적, `.env.example`은 자리표시자만 사용하며 [공통 가이드](../docs/12-environment-and-secrets.md)를 따른다.
- 본인 코드의 테스트를 작성한다. 독립 QA 제품 결함은 전달받아 여기서 수정하되 같은 파일 동시 수정은 금지한다.
- 상세 계획 승인 전에는 조사·계획 문서 작업만 수행한다. QA 목적 재검증의 최초 포함 최대 3회·초과 사용자 승인 규칙을 준수한다.
