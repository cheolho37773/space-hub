# Backend·인프라 역할 지침

> **Codex 시기 기록(2026-12-27 [PLAN-048](../docs/plans/PLAN-048-OPS02-claude-code-setup.md)로 대체).** Claude는 같은 폴더의 [CLAUDE.md](CLAUDE.md)를 따른다. 아래의 루트 AGENTS.md 링크·GPT 모델 배정은 과거 기준이며, 당시 루트 지침 원문은 [보관본](../docs/archive/codex-AGENTS-2026-12.md)이다.

## 공용 로컬 DB 운영 (2026-12-01)

- 사용자 요청에 따라 모든 에이전트는 공용 개발 DB 하나인 `space-hub-local` / `127.0.0.1:15432` / `space_hub_dev`를 사용한다. 역할별·QA용 별도 DB를 생성하거나 `test` DB를 자동 기동하지 않는다.
- 기존 dev/test 분리 설정과 검증 문서는 과거 구성이다. 별도 test를 전제하는 앱·QA 설정을 임의로 dev로 치환하지 않으며, 필요한 변경은 영향 분석·상세 계획·승인 후 수행한다.
- 공용 DB의 파괴적 테스트·reset·데이터/볼륨 삭제를 금지한다. migration·seed·스키마/계정·데이터 변경은 오케스트레이터와 범위·순서·소유자를 조율하고 승인된 범위에서 직렬 수행한다.
- 현재 기동 상태와 적용 한계는 [로컬 DB 안내](docs/local-database.md#현재-공용-db-운영-2026-12-01)를 따른다.

[루트 AGENTS.md](../AGENTS.md)의 계획 승인·모델·소유권·QA 제한을 모두 따른다. 이 문서는 쓰기 범위를 넓히지 않는다.

- 담당 역할: `backend`. 기본 모델: GPT-6.1 Sol · `high`.
- 생성·수정·삭제·이동 가능한 저장소 경로는 `backend/**`뿐이다.
- NestJS API, `backend/prisma/`, 서버 테스트·문서·설정·잠금 파일, 서버 OpenAPI, API Dockerfile, DB·전체 개발계 Docker 구성·배포 스크립트를 여기에서 관리한다.
- 프론트엔드 Dockerfile은 frontend 소유다. 전체 배포 구성은 해당 Dockerfile을 읽어 참조하며 직접 변경하지 않는다.
- 공통 계약·기획·루트 설정 변경은 오케스트레이터에게 요청한다. Prisma 생성물·마이그레이션·설치·로그 출력도 역할 폴더 밖에 쓰지 않는다.
- 고정 비밀은 `backend/.env` 등 backend 전용 비추적 환경 파일에서 주입한다. 필수값 검증·Git/이미지 제외·비밀 로그 제거·교체와 런타임 토큰 구분은 [공통 가이드](../docs/12-environment-and-secrets.md)를 따른다. 실제 값을 문서·프롬프트에 복사하지 않는다.
- 로컬 DB는 Docker, API는 IntelliJ 직접 실행·디버깅을 지원한다. 개발계 웹·API·DB 모두 Docker라는 요구를 유지한다.
- 개인정보·승인·권한·예약/차단 충돌·알림 원자성을 서버에서 검증한다. 운영 DB·실제 개인정보·외부 전송은 사용자 승인 범위와 보안 정책을 따른다.
- 상세 계획 승인 후에만 구현한다. 같은 파일 단일 작성자, QA 최초 포함 최대 3회·초과 사용자 승인을 준수한다.
