# F01 로컬 PostgreSQL

## 현재 공용 DB 운영 (2026-12-01)

사용자 요청에 따라 모든 에이전트는 **공용 개발 DB 하나**인 `space-hub-local` / `127.0.0.1:15432` / `space_hub_dev`를 함께 사용한다. 역할별·QA용 별도 DB를 생성하지 않고 `test` DB를 자동 기동하지 않는다. 공용 DB의 파괴적 테스트·reset·데이터/볼륨 삭제는 금지한다. migration·seed·스키마/계정·데이터 변경은 오케스트레이터가 범위·순서·소유자를 조율한 뒤 승인된 범위에서 직렬 수행한다.

현재 운영에 사용하는 기존 명령은 다음과 같다.

```sh
node backend/scripts/local-db.mjs up dev
node backend/scripts/local-db.mjs status dev
```

기존 앱·QA 설정과 fixture에는 별도 test DB 전제가 남아 있다. 이를 임의로 dev로 치환하거나 공용 DB에서 기존 쓰기·파괴 검증을 실행하지 않는다. `local-db.mjs verify`는 과거 F01 표식·인증 검사를 포함하므로 이번 접속 확인에 사용하지 않았다. `init-env`가 생성하는 test 설정 변수는 기존 도구의 입력 계약이며 test DB 기동·생성을 뜻하지 않는다.

### 이번 준비·기동 결과

- 최초 `node backend/scripts/local-db.mjs status`는 `backend/.env` 부재로 `ENOENT` 1회 실패했다. Docker 소켓 접근은 샌드박스에서 거절되어 권한 승인 후 제한 필드로 확인했다. 로컬 `desktop-linux` / Engine `29.9.3` / Linux ARM64에서 기존 dev/test 컨테이너와 해당 프로젝트 볼륨이 없었다.
- 사용자의 공용 로컬 DB 준비 요청 범위에서 기존 `init-env`로 `backend/.env`를 배타적 생성했다(mode `0600`, 비밀 출력 없음). 기존 `check`는 설정·소유권·포트 검사를 통과했다(Node `24.22.3`, Compose `5.7.1`). 소스·Compose·실행 설정은 수정하지 않았다.
- `up dev` 1회로 고정 PostgreSQL `18.7`의 공용 dev 하나를 생성·기동했다. 후속 `status`는 `running` / `healthy`, loopback `127.0.0.1:15432`, 볼륨 `space-hub-local_postgres-data`, 네트워크 `space-hub-local_default`를 확인했다. test 컨테이너가 없어 정지 대상이 없었으며 test DB는 생성하지 않았다. 기존 삭제·초기화·볼륨 제거는 없었다.
- 확인한 dev 컨테이너에서 `POSTGRES_*` 값을 내부 환경변수로만 사용해 TCP `psql` 접속을 1회 실행했다. `default_transaction_read_only=on`에서 `SELECT 1, current_database(), current_user, current_setting('server_version_num'), current_setting('transaction_read_only')` 결과는 `1 | space_hub_dev | space_hub_dev_admin | 180007 | on`이었다. 자격정보 원문·URL·전체 inspect 출력은 없었다.
- 업무 스키마·migration·seed·추가 계정·앱 설정은 생성하지 않았다. `.env.app.dev`, `.env.app.test`, `.env.migrate.dev`, `.env.migrate.test`가 없어 앱/Prisma 연결은 미설정·미검증이다. 기본 이미지가 처음 만드는 초기 관리자 외 앱 계정은 없다. 호스트 앱의 SQL 접속·기존 기능 QA·업무 동작은 이번 검증에 포함하지 않았다.

### 기존 마이그레이션 적용 결과 (2026-12-01)

- 사용자 “마이그레이션도 진행해줘” 요청으로 같은 공용 dev에 저장소의 기존 migration **16개**를 적용했다. 사전 읽기 확인은 업무 테이블·app schema·이력·앱/migrator 역할·shadow DB 모두 없음이었다. SQL 전달용 최초 `docker exec`는 stdin 옵션 누락으로 출력·SQL 실행이 없었고, `-i`를 추가한 2회차 확인에서 통과했다. DB 쓰기 전 gate를 확인했다.
- 기존 의존성이 없어 고정 pnpm `10.34.9`를 backend 내부 Corepack 캐시에 준비하고 `pnpm install --frozen-lockfile --reporter append-only`를 backend 작업 경로·기존 캐시 경계에서 1회 성공했다. 최초 격리 pnpm 버전 조회 실패 후 Corepack 캐시·네트워크 권한을 준비한 2회차 조회가 성공했다. Node `24.22.3`과 선언 `24.22.2` 차이는 경고였으며 package·lockfile·기존 소스는 변경하지 않았다. 자동 설치 스크립트는 기존 `.npmrc`에 따라 비활성화했다.
- 기존 `infra/db/bootstrap.sql`로 같은 DB 내부 `app` schema와 `space_hub_app` / `space_hub_migrator`를 준비했다. 두 역할은 superuser·DB/역할 생성·replication·RLS 우회·권한 상속 없이 생성했다. `.env.app.dev`와 `.env.migrate.dev`만 배타적 `0600`으로 생성했고, migration 환경에는 `MIGRATION_DATABASE_URL`만 넣었다. 과거 `db.mjs prepare/deploy`는 shadow/F01 표식 전제 때문에 실행하지 않고, 기존 `prisma.config.ts`와 설치 CLI의 정식 `migrate deploy` / `migrate status` 경로에 환경값을 내부 주입했다. [Prisma deploy](https://www.prisma.io/docs/cli/v7/migrate/deploy)는 shadow DB를 사용하지 않는다.
- 적용·검증은 각각 **deploy 1회 PASS / status 1회 PASS / 실제 DB 읽기 검증 1회 PASS**다. `_prisma_migrations`는 완료 **16**, 미완료 **0**, rollback **0**, 실패 로그 **0**이며 적용 목록·SQL SHA-256이 저장소와 모두 일치했다. 최신 migration은 `20261126020000_ui03_resource_state`다.
- `app` 테이블 **35개**, 사용자·건물·층·공간 **각 0건**, migration 자체 기준값 amenities **4건**, 최초 운영자 미완료 표식 **1건**을 확인했다. 앱의 schema CREATE와 migration 이력 SELECT 권한은 모두 없었다. shadow/test DB 생성·reset/drop·seed·최초 운영자 생성·앱 실행·Git/원격 작업은 없었다. 앱 인증 설정·Prisma Client 생성·실제 API/업무 QA는 미수행이며, 앞 절의 앱/migration 환경 미설정 상태는 이 작업으로 위 dev DB 환경파일 두 개에 한해 해소했다.

## 과거 F01 구축·검증 기록

아래 dev/test 분리, test 기동·재생성, F01 표식 쓰기·QA 절차는 과거 구축·검증 기록이다. 현재의 공용 DB 운영 지시가 아니며, 위 공용 정책을 우선한다.

이 단계는 승인된 `PLAN-001`의 로컬 개발·QA DB만 준비한다. NestJS·Prisma·앱 계정·업무 테이블은 다음 계획의 범위다. 설치·패키지 의존성 없이 기존 Node.js와 Docker CLI를 사용한다.

## 환경과 이미지

2026-11-16 확인: Node.js 24.22.2, Docker CLI/Engine 29.9.2, Docker Desktop 4.97.0, Compose plugin 5.6.1, 로컬 `desktop-linux` Unix socket, Linux ARM64. Compose는 `docker compose` 방식이며 `--wait-timeout`·`--quiet-pull` 지원을 실제 도움말에서 확인했다. Engine 28 이상이 필요하다.

공식 `docker.io/library/postgres:18.7`의 registry manifest에서 18.7과 `linux/arm64/v8`을 확인했다. Compose는 `linux/arm64`를 명시하고 아래 index digest를 고정한다.

```text
docker.io/library/postgres:18.7@sha256:2ea8630df176ad090ec92136dee850397c5af8781e4bcf2e4162593691c61bbc
ARM64 manifest: sha256:ede0133b5b300f7609629c2bd8ac2cf8cbaf830527200ea2cbecf80f4481f2d3
```

| 대상 | Compose 파일 | 프로젝트 | 호스트 주소 | DB / 초기 관리자 |
| --- | --- | --- | --- | --- |
| dev | `infra/docker/local/compose.yaml` | `space-hub-local` | `127.0.0.1:15432` | `space_hub_dev` / `space_hub_dev_admin` |
| test | `infra/docker/local/compose.test.yaml` | `space-hub-qa` | `127.0.0.1:15433` | `space_hub_test` / `space_hub_test_admin` |

기존 호스트 5432·55432를 사용하지 않는다. 두 파일은 각각 단독 실행하며 override로 합치지 않는다. 볼륨은 각각 `<project>_postgres-data`, 네트워크는 `<project>_default`다. 고정 `container_name`·전역 볼륨 이름·external 공유는 없다. PostgreSQL 18의 볼륨은 `/var/lib/postgresql`, PGDATA는 `/var/lib/postgresql/18/docker`다.

## 시작과 설정

저장소 루트에서 다음과 같이 실행한다. 다른 작업 디렉터리에서도 스크립트는 자신의 위치를 기준으로 설정을 찾는다.

```sh
node backend/scripts/local-db.mjs help
node backend/scripts/local-db.mjs init-env
node backend/scripts/local-db.mjs check
node backend/scripts/local-db.mjs up dev
node backend/scripts/local-db.mjs up test
node backend/scripts/local-db.mjs status
```

`init-env`는 루트 `.gitignore`의 `.env` 제외를 먼저 확인하고 `backend/.env`를 mode 0600·배타적 생성으로 만든다. 환경별 32바이트 무작위 비밀번호를 생성하며 기존 파일·심볼릭 링크는 덮어쓰지 않는다. `.env.example`에는 변수 이름과 자리표시자만 있다. 실제 파일을 채팅·로그·문서에 붙여 넣지 않는다. F01은 이미지 빌드가 없으며 `.env`를 이미지로 복사하는 Dockerfile도 만들지 않는다.

환경 파일의 계약은 `POSTGRES_IMAGE` 및 `POSTGRES_{DEV,TEST}_{PORT,DB,USER,PASSWORD}`다. 비밀번호는 서로 달라야 하고 24자 이상이어야 한다. 공백 없는 무작위 값이 기본이며 직접 편집 시 Node 표준 `.env` 문법을 따른다. `$`·`#` 등을 포함하면 해당 값을 따옴표로 감싼다. 개행·NUL은 허용하지 않는다. DB·사용자 이름은 소문자 PostgreSQL 식별자여야 하고 환경별로 달라야 한다. 포트·이미지는 승인한 값으로 고정하며 중요한 변경은 계획 수정이 필요하다.

IntelliJ가 이미지 참조·포트 매핑을 환경 변수 해석 없이 검사할 수 있도록 Compose의 `image`와 `ports`에는 위의 승인된 비밀이 아닌 값을 직접 명시한다. `.env`의 이미지·포트 변수는 유지하며 `local-db.mjs`가 같은 고정값인지 검증한다. DB 비밀번호 등 인증정보는 계속 환경 변수로만 주입한다.

스크립트는 `node:util.parseEnv`로 `backend/.env`를 한 번 읽는다. `source`·`eval`·사용자 문자열 셸 보간을 사용하지 않는다. 같은 계약 변수가 부모 셸에 있고 파일과 다르면 변수 이름만 안내하고 중단한다. 상속된 `COMPOSE_*`, `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS_VERIFY`, `DOCKER_CERT_PATH`, `SPACE_HUB_DB_OWNER`가 있으면 제거 후 재실행한다. 실제 값은 출력하지 않는다.

Docker 자식 프로세스에는 검증한 계약 값·내부 소유자 ID와 실행에 필요한 PATH/HOME/USER/TMPDIR/LANG/LC_ALL/DOCKER_CONFIG만 전달한다. 각 컨테이너는 자기 환경의 DB·사용자·비밀번호와 초기화 설정만 받는다. Compose에는 명시한 프로젝트·파일·경로와 `--env-file /dev/null`을 전달하여 별도 `.env` 재해석과 셸 우선순위 혼선을 막는다. 비밀번호는 SQL 명령 인자에 넣지 않으며 `PGPASSWORD` 환경 주입으로 전달한다. Docker의 컨테이너 환경 메타데이터에 접근할 수 있는 사용자는 DB 비밀번호에 접근할 수 있다. 전체 `inspect`·전체 `compose config`·`config --environment`를 공유하지 않는다.

`check`는 로컬 Unix socket·엔진 조건·Compose 기능·명시 설정·quiet 구성·자원 소유권·필요한 포트를 검사한다. 포트 검사에서 EPERM/접근 실패를 미사용으로 간주하지 않는다. 원격 context는 중단한다. 컨테이너·볼륨·네트워크의 프로젝트/기능/현재 작업 경로 소유자 label이 불명확하거나 다른 서비스가 있으면 변경 없이 중단한다. 이미 실행 중인 소유 DB가 있으면 해당 포트를 새로 바인딩하지 않는다.

`up`은 필요한 고정 이미지를 다운로드할 수 있고, 준비 대기는 60초·전체 Docker 실행은 180초로 제한한다. 실패한 시작을 자동 재시도하지 않는다. `pg_isready`의 healthy는 인증·SQL 성공을 대신하지 않는다. `status`는 ID·상태·이미지·포트·볼륨·네트워크만 표시한다.

## 인증·합성 데이터·영속성 검증

아래 명령은 실제 검증이다. QA 담당자가 [QA 실행 기록](../../qa/reports/F01/runs.md)의 누적 회차를 관리한다. 동일 검증 범위는 최초 실행 포함 최대 3회이며 성공하면 종료한다. 오류가 있으면 근거 있는 수정 후 해당 범위만 재검증한다.

```sh
node backend/scripts/local-db.mjs verify dev
node backend/scripts/local-db.mjs verify test
```

각 명령은 다음을 한 번 검사한다.

- 승인한 image digest·ARM64·127.0.0.1 포트 바인딩.
- 컨테이너의 `psql`로 명시적 TCP 접속 후 DB/사용자/서버 버전 `180007` 확인.
- 별도 무작위 오답 비밀번호로 TCP 접속이 실패하고 password authentication failed 응답인지 확인.
- 호스트 15432 또는 15433에 TCP 연결. 호스트 앱에서 SQL 인증까지 했다는 의미는 아니다.
- 다른 사용자 테이블이 없을 때만 `public.f01_probe`에 합성 표식을 쓰고 읽음. 이미 표식이 있으면 덮어쓰지 않음.

실제 개인정보·업무 테이블이 발견되면 합성 쓰기를 중단한다. 현재 초기 계정은 공식 이미지의 `POSTGRES_USER`로 생성되는 로컬 superuser이며 향후 앱 계정으로 재사용하면 안 된다. 첫 빈 볼륨에서 host 인증은 SCRAM-SHA-256을 적용한다. 기존 볼륨은 `.env` 비밀번호를 편집해도 초기화되거나 인증정보가 바뀌지 않는다.

영속성 검증은 최초 두 표식을 만든 뒤 QA가 좁은 읽기 전용 observer를 실행하고, 요청한 시점에 backend 담당자가 수명주기 명령을 실행한다. observer는 컨테이너 ID 변경·볼륨 보존·환경별 네트워크·기존 표식을 확인하며 쓰기나 이미 통과한 오류 인증 검사를 반복하지 않는다.

```sh
node qa/scripts/f01-lifecycle-observe.mjs baseline
# backend: QA 요청 후 실행
node backend/scripts/local-db.mjs recreate dev
# QA: 기존 dev/test 표식 및 dev 컨테이너 교체 확인
node qa/scripts/f01-lifecycle-observe.mjs after-dev-recreate
# backend: QA 요청 후 실행
node backend/scripts/local-db.mjs stop test
# QA: test 중지 동안 dev 접근/표식 유지 확인
node qa/scripts/f01-lifecycle-observe.mjs test-stopped
# backend: QA 요청 후 실행
node backend/scripts/local-db.mjs recreate test
# QA: 기존 dev/test 표식·볼륨 및 test 컨테이너 교체 확인
node qa/scripts/f01-lifecycle-observe.mjs after-test-recreate
```

위 명령은 하나의 계획된 영속성·격리 시나리오다. 실패 후 다시 실행하는 회차와 구분하며 QA가 요청한 시점에만 수행한다. 일회성 전체 검증과 lifecycle observer를 무관하게 반복하지 않는다. 수동 진단용 `verify dev|test --read-only`는 표식을 생성하지 않지만 인증 검사까지 다시 실행하므로 같은 누적 QA 한도를 확인한 후 사용한다. 잘못된 대상 이름이나 명령은 Docker 동작 전에 거절한다.

## 중지·복구·미검증 경계

```sh
node backend/scripts/local-db.mjs stop dev
node backend/scripts/local-db.mjs stop test
node backend/scripts/local-db.mjs up dev
node backend/scripts/local-db.mjs up test
```

`stop`은 해당 프로젝트 서비스만 중지하며 볼륨을 보존한다. `up`은 기존 컨테이너를 임의로 재생성하지 않는다. `recreate`는 기존 소유 컨테이너가 있어야 하며 해당 프로젝트의 컨테이너만 교체한다. DB major 변경·초기화·볼륨 삭제·`down -v`·`docker prune`·기존 다른 프로젝트 조작 기능은 제공하지 않는다. 작업 경로 이동은 소유자 ID가 달라져 기존 자원을 중단할 수 있으므로 자동 복구하지 말고 소유권을 확인한다.

Docker 소켓 권한 거절 시 필요한 명령 권한을 확인하고, daemon 미기동이면 사용자에게 엔진 준비를 요청한다. 설치·업그레이드·GUI 실행을 자동 수행하지 않는다. Docker 실패 출력은 비밀 보호를 위해 숨기고 명령 종류·종료 상태만 보고한다. 무한 재시도 대신 [자기 개선 Workflow](../../workflows/self-improvement.md)와 누적 QA 한도를 따른다.

F01에는 호스트 psql·IntelliJ DB 플러그인·API/웹 실행·Prisma migration·앱 런타임 최소권한 계정·실제 OAuth/Slack 검증이 없다. Git 저장소가 아직 초기화되지 않은 상태면 `.gitignore` 규칙 확인만 가능하며 실제 Git 추적 검사는 미수행으로 표시한다. 실행 결과와 환경 차단 여부의 최종 근거는 QA 기록이다.

공식 참고: [PostgreSQL 이미지](https://hub.docker.com/_/postgres), [Compose up](https://docs.docker.com/reference/cli/docker/compose/up/), [Node 24 parseEnv](https://nodejs.org/docs/latest-v24.x/api/util.html#utilparseenvcontent).

F05는 기존 DB/표식을 보존한 새 migration과 영속 BootstrapState를 추가한다. [회원·최초 운영자 안내](f05-members-bootstrap.md)의 test QA → dev 순서로 진행하며 성공한 최초 계정/완료 표식을 지우거나 reset하지 않는다.
