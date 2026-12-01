# F02 백엔드 실행·DB·IntelliJ

기준은 승인된 [PLAN-002 v1.0](../../docs/plans/PLAN-002-F02-backend-foundation.md)과 [API 계약](../../docs/contracts/F02-foundation-api.md)이다. F02는 기술 기반만 제공한다. 인증·예약·회원·프론트엔드·배포는 포함하지 않는다.

## 실행 환경과 설치 경계

Node **24.22.2**, pnpm **10.34.9**, NestJS **12.5.1**, Nest CLI **12.0.13**, TypeScript **6.0.3**, Prisma/client/adapter-pg **7.10.1**을 고정한다. Prisma 8 RC가 `latest`에 있으므로 버전 없는 prisma 설치·npx 실행을 사용하지 않는다. 기존 Docker PostgreSQL 18.7·개발 15432·QA 15433과 F01 설정은 유지한다.

아래 명령은 별도 표시가 없으면 `/Users/jason/IdeaProjects/toy_project/space-hub/backend`에서 실행한다. 루트에서 실행하려면 `pnpm --dir backend <script>` 또는 `node backend/scripts/<도구>.mjs`를 사용한다. IDE도 backend를 작업 디렉터리로 지정한다.

```sh
node scripts/backend.mjs install
node scripts/backend.mjs engines
```

첫 명령은 lockfile과 backend 내부 store/cache/state를 사용하며 설치 스크립트를 자동 실행하지 않는다. 두 번째는 검토한 `@prisma/engines` 설치 스크립트만 실행한다. `.npmrc`는 fetch 자동 재시도를 0으로 둔다. 도구는 TMPDIR/TMP/TEMP·XDG·npm cache·pnpm home을 backend/.cache 아래로 제한한다. 전역 설치·설정·공유 루트 lockfile을 만들지 않는다. `pnpm install`을 별도로 직접 실행하면 임시 경계가 달라질 수 있으므로 위 진입점을 사용한다.

## 비밀 파일과 DB 준비

| 파일 | 소비자 |
| --- | --- |
| 기존 `.env` | F01 DB 도구·F02 bootstrap/표식 보존 확인만. 기존 값 보존 |
| `.env.app.dev`, `.env.app.test` | API·앱 계정 seed/검사 |
| `.env.migrate.dev`, `.env.migrate.test` | 해당 환경 Prisma CLI만 |
| `.env.app.example`, `.env.migrate.example` | 공유할 변수 이름·자리표시자 |

실제 파일은 0600·비추적이며 값은 화면에 출력하지 않는다. 기존 파일은 덮어쓰지 않는다. API 자식 프로세스에는 선택한 앱 값과 실행에 필요한 최소 시스템 설정만 전달한다. 부모 셸의 같은 변수 값이 파일과 충돌하면 변수 이름만 알리고 중단한다. 관리자·migrator·shadow 자격 정보를 앱에 전달하지 않는다. 비밀번호는 URI 인코딩하고 URL은 로그·명령 인자로 전달하지 않는다.

F01 DB가 중지된 경우 저장소 루트에서 `node backend/scripts/local-db.mjs up dev` 또는 `up test`로 지정 프로젝트만 시작한다. F02 도구는 기존 container label·이미지·loopback 포트·볼륨·네트워크와 PostgreSQL DB/버전·F01 표식을 확인한다.

```sh
pnpm db:prepare -- dev
pnpm db:prepare -- test
```

최초 준비 전용이다. 알 수 없는 기존 역할·app schema·사용자 테이블·shadow가 있으면 변경 없이 중단한다. 앱 `space_hub_app`과 DDL용 `space_hub_migrator`는 두 독립 서버에 같은 이름으로 만들되 각각 다른 무작위 비밀번호를 사용한다. 모두 NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS/NOINHERIT다. 앱은 migrator 멤버가 아니다.

migrator가 app을 소유한다. 앱에는 app USAGE와 migration에 명시한 기술 테이블 CRUD만 준다. public schema의 PUBLIC 권한과 해당 DB의 PUBLIC CREATE/TEMPORARY 권한을 제한한다. 앱은 public.f01_probe·app._prisma_migrations에 접근하거나 schema/table을 만들 수 없다. 원래 ACL은 비추적 `backend/.cache/f02/acl-before-<target>.json`에 저장한다. 다른 DB·프로젝트 ACL을 바꾸지 않는다.

개발 서버의 `space_hub_shadow`만 migrator 소유로 만들고 PUBLIC 접속을 제한한다. main과 같은 URL 또는 잘못된 DB/호스트/포트는 거절한다. `migrate dev`가 reset할 수 있는 대상은 이 전용 shadow뿐이다. dev/test DB의 reset, db push, 볼륨 삭제를 사용하지 않는다.

일부 파일·역할만 준비된 실패는 그대로 보존하고 보고한다. 자동 덮어쓰기·비밀번호 회전·불명확한 역할 재사용·상태 초기화를 하지 않는다. 기존 준비 환경에서 `db:prepare`를 반복할 필요가 없다.

## Prisma와 합성 데이터

Prisma datasource/model은 app schema만 관리한다. F01 public 표식은 포함하지 않는다. Prisma config는 wrapper가 전달한 migration URL만 읽고 dotenv 자동 로딩을 사용하지 않는다. generator는 ESM TypeScript를 src/generated/prisma에 출력하며 TypeScript가 일반 앱과 함께 컴파일한다.

```sh
# 새 migration 작성 시 개발 전용 환경/shadow만 사용
pnpm db:migrate:create
# 생성 SQL 검토 후 같은 이력을 두 환경에 적용
pnpm db:migrate -- dev
pnpm db:migrate -- test
pnpm db:status -- dev
pnpm db:status -- test
pnpm db:generate
pnpm typecheck
pnpm build
pnpm db:seed -- dev
pnpm db:seed -- test
```

F02 첫 이력은 `20261117011945_foundation`이다. `app.foundation_probe(id VARCHAR(64) PRIMARY KEY, marker VARCHAR(64))`와 앱에 대한 명시적 CRUD grant만 포함한다. `_prisma_migrations`·default/all-table grant는 없다. `db:migrate:create`는 F02 최초 foundation 작성을 위한 이름이며 이후 기능의 migration 이름은 해당 계획에서 확장한다. 이미 적용한 SQL을 수정하지 않는다.

seed는 Prisma CLI config를 읽지 않는 독립 Node 진입점이다. 앱 권한으로 `id=F02`와 환경별 `F02-dev`/`F02-test` 합성 표식만 upsert한다. 업무 사용자·관리자를 만들지 않는다. 테스트는 자체 무작위 ID만 정리한다.

F02 이후 F01 전체 `verify`가 새 app 테이블 때문에 거절하는 것은 예상된 보호 동작이다. 보호를 약화하거나 전체 F01 검증을 재실행하지 않는다. F02 migration 후 기존 public 표식은 관리자 도구로 읽어 보존을 확인한다.

## API 실행·종료와 로그

```sh
pnpm start:dev
# 다른 터미널: 고정 빌드의 QA 서버
pnpm start:test
# 고정 빌드의 개발 서버
pnpm start
```

개발 주소는 `http://127.0.0.1:43121`, 개발 웹의 허용 Origin은 `http://127.0.0.1:43122`다([DEV04 인계](dev04-local-ports.md)). QA API3001/웹5174와 debugger9229·공용 DB15432는 유지한다. Google dev callback은 `http://127.0.0.1:43122/api/auth/google/callback`이며 기존5173 Origin/callback은 거절한다. `.env.google.dev`가 없으면 비활성 상태를 유지하고 새 파일·키를 준비하지 않는다. `start:dev`는 Nest CLI/tsc watch, 나머지는 빌드한 `dist/src/main.js`를 직접 실행한다. watch 시작도 TypeScript 컴파일을 하므로 검증 목적으로 무관하게 반복하지 않는다. 다른 프로세스가 포트를 쓰면 종료하거나 포트를 바꾸지 말고 충돌을 확인한다.

- `GET /api/health/live`: 프로세스 생존이면 200 `{"status":"ok"}`.
- `GET /api/health/ready`: 앱 Prisma 계정으로 기술 표식을 읽으면 200 `{"status":"ready"}`. DB/권한/표식 문제는 503 `SERVICE_NOT_READY`이며 원본 오류를 감춘다.
- 공통 오류·서버 UUID·Helmet·32KiB JSON 한도·로그 필드는 공통 API 계약을 따른다. 제품 앱에는 `/api/__test/validation`, `/api/__test/failure`를 등록하지 않는다.

Prisma pool은 최대 5, connect/query/statement timeout은 각각 2초다. DB 접속 실패가 앱 부팅을 강제로 종료하지 않아 liveness는 유지된다. 정상 부팅 시 `API_STARTED`와 비밀 없는 loopback 주소만 표시한다. 요청 로그는 JSON 허용 필드만 남기며 원문 URL/query/body/header·예외·DB URL은 남기지 않는다. CORS는 기본 비활성이며 인증 수단이 아니다.

터미널 Ctrl+C 또는 자신이 시작한 wrapper에 SIGTERM을 보낸다. wrapper는 자기 자식 프로세스 그룹에만 신호를 전달하여 watch API까지 종료한다. Nest shutdown hook이 HTTP·DB pool을 닫는다. 전체 node 프로세스 종료·다른 작업 프로세스 종료·DB 중지는 필요하지 않다.

## IntelliJ 실제 Run/Debug 확인

현재 IntelliJ UI에서 실행·중단점 적중을 자동 확인하지 않았다. 설치된 2026.2.4의 NodeJS 플러그인 활성화·기능 사용 가능 여부를 사용자가 확인해야 한다. 공유 .idea나 비밀을 담은 Run configuration은 만들지 않는다.

1. 프로젝트를 IntelliJ에서 열고 Node interpreter를 기존 Node 24.22.2로 지정한다. Node/pnpm 경로는 터미널 `command -v node`, `command -v pnpm`으로 확인한다.
2. NPM/pnpm Run configuration의 package.json을 `/Users/jason/IdeaProjects/toy_project/space-hub/backend/package.json`, 작업 디렉터리를 `/Users/jason/IdeaProjects/toy_project/space-hub/backend`, script를 `start:dev`로 지정해 **Run**한다. 환경 파일 값은 IDE에 복사하지 않는다. wrapper가 `.env.app.dev`와 기존 auth/MFA/선택 Google 설정을 loader로 읽는다.
3. 개발 live/ready URL을 확인하고 `backend/src/modules/health/health.controller.ts`의 `live()` 본문에 중단점을 둔다.
4. watch Run을 먼저 중지한 뒤 별도 Run configuration에서 script `start:debug`를 실행한다. 이 명령은 빌드 JS를 `--inspect=127.0.0.1:9229`로 연다. 최신 소스가 필요하면 먼저 빌드한다.
5. IntelliJ의 **Attach to Node.js/Chrome** 유형에서 host `127.0.0.1`, port `9229`로 붙인다. source map은 `dist/src/**/*.js.map`이며 TypeScript 소스가 연결되는지 확인한다. wrapper가 NODE_OPTIONS를 상속하지 않으므로 NPM의 Debug 버튼이 자식 API에 자동으로 붙는다고 전제하지 않는다.
6. live URL을 다시 요청해 TypeScript 중단점 적중·step/continue를 확인한다. 자신의 Run을 중지하고 43121/9229가 해제되는지, Run을 다시 시작할 수 있는지 확인한다.

기록할 증거: 확인 시점, Run 성공·live/ready 결과, TS 중단점 적중·continue, stop/재시작 결과. 안내 문서·CLI smoke만으로 IntelliJ 확인 완료를 표시하지 않는다. 이 수동 확인이 남으면 F02의 IntelliJ AC는 미검증이다.

## 테스트·검증 회차

```sh
pnpm test
# 실패한 범위만 재실행하는 경우 예시
node scripts/backend.mjs test dist/tests/http.test.js
```

Node 내장 test는 자동 실패 재시도 없이 컴파일된 파일을 순차 실행한다. config는 합성 입력·파일 권한, HTTP는 테스트 전용 fixture와 대역 DB provider, database는 실제 두 PostgreSQL의 앱 CRUD·권한 거절·별도 잘못된 암호의 실제 readiness 실패를 확인한다. 테스트 앱의 임시 loopback 포트를 사용하며 기존 DB나 서비스는 중지하지 않는다. 대역 통과를 실제 DB 통과로 표시하지 않는다.

개발·QA·오케스트레이터가 실행한 같은 검증 범위는 최초 포함 최대 3회다. 통과 후 불필요하게 반복하지 않는다. 실행·실패·수정·회차와 독립 QA 결과는 [F02 QA 보고서](../../qa/reports/F02/runs.md)에 연결한다. F03·Git commit/push는 별도 승인 범위다.

## F05 회원·권한·최초 운영자

내부 서비스·Argon2id·일회성 CLI·실제 QA driver와 F06 로컬 계정 확인은 [F05 실행 안내](f05-members-bootstrap.md)를 따른다. 신규 HTTP/세션 인증은 후속 F06 범위다. F05 자체 검사는 `pnpm test:f05`이며 이전 F02 전체 검사를 이유 없이 재실행하지 않는다.
