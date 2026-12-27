# backend 지침 (backend-impl 담당)

- 쓰기 범위: `backend/**`만. 계약·기획·루트는 PM에게 요청.
- 실행(작업 디렉터리 `backend/`): `pnpm run typecheck` · `pnpm run build` · `node scripts/backend.mjs test dist/tests/<파일>.test.js`(build 후). 인자 없는 `pnpm test`는 실제 DB 테스트를 포함하므로 쓰지 않는다.
- API 실행: `pnpm run start:dev`(watch), 디버그 `pnpm run start:debug`(127.0.0.1:9229). env는 `scripts/settings.mjs`가 역할별 `.env.*.dev`에서 읽는다. 값을 출력하지 않는다.
- Prisma: 스키마 `prisma/schema.prisma`, 생성물 `src/generated/prisma`(Git 제외). 공용 DB 마이그레이션은 `pnpm run db:migrate`(shadow 없는 deploy), 상태 `pnpm run db:status`, 생성 `pnpm run db:generate`. 새 마이그레이션 작성은 `pnpm run db:migrate:create -- <name>`.
- 모든 쓰기는 서버 측 권한·승인 상태·CSRF/Origin·버전/잠금 검증을 유지한다. 오류 응답은 고정 공개 코드, 로그에 개인정보·비밀 금지.
- `pnpm run test:unit`(build 후): 실DB·비공개 `.env.*` 없이 도는 테스트만(CI용). 인자 없는 `pnpm test`와 구분한다.
  - 제외: `database.test`(실DB 접속), F21 `f21-*.test.mjs`(실DB·API 기동), `f06-settings`(API 런처 실행).
  - 포함 `.mjs`: `bootstrap-local-settings`, `f05-settings`, `f17-settings`(메모리 내 설정 검증), `f22-db`, `f26-service`, `f27-query-context`(DB 연결 없음). `.mjs`는 `scripts/backend.mjs`의 `UNIT_MJS`에 명시해야 포함된다. 실DB·`.env.*`를 쓰는 새 테스트는 넣지 않는다.
- 테스트 대역은 실제 서비스가 쓰는 메서드(`$transaction` 등)를 모두 갖춰야 한다.
- 로그는 `../.cache/runs/<ID>/`에 저장하고 실패만 읽는다.
- 상세: [로컬 DB](docs/local-database.md), [12 env](../docs/12-environment-and-secrets.md).
