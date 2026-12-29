# F05 회원·권한·최초 운영자 기반

승인 범위: [PLAN-006 v1.0](../../docs/plans/PLAN-006-F05-members-bootstrap.md). 이 기능은 내부 도메인/DB·오프라인 CLI다. 신규 HTTP 경로·로그인·세션·MFA·OAuth·메일 발송은 제공하지 않는다. F06 이후 세션과 Guard에 연결한다.

## 내부 사용

- `MembersService.createPendingMember`는 `email/name/department`만 받고 PENDING/MEMBER 및 생성 이력을 한 트랜잭션에 저장한다. role/status/hash/actor 등 추가 필드는 거절한다.
- 이메일은 trim/lowercase·254자 이하·local-part 64자 이하·기본 문법을 검사한다. 정규화 이메일 UNIQUE와 canonical CHECK를 DB에도 둔다. Google 계정과 자동 병합하지 않는다.
- `findPublicMember`는 명시적인 allowlist를 사용한다. credential/event/해시는 포함하지 않는다. 반환 email/name/department도 개인정보이므로 후속 API가 자신의 공개 범위를 별도 검증해야 한다.
- `PasswordCredentialsService.create`는 별도 내부 capability다. upsert/reset을 제공하지 않으며 현재 비밀번호 저장을 덮어쓰지 않는다. `verify`는 boolean만 반환한다. 일반 가입 비밀번호 정책은 후속 결정이다.
- `canUseService`는 ACTIVE 회원, `canManageMembers`는 ACTIVE+SUPER_ADMIN을 허용한다. 서버에서 조회한 신뢰 가능한 회원을 입력으로 사용한다. request body의 역할·상태를 신원으로 사용하지 않는다.

## 해시·DB

Node 24.22.2의 비동기 `node:crypto.argon2`를 사용한다. Argon2id v19, memory19456KiB/passes2/parallelism1, salt16byte, tag32byte. PHC는 이 매개변수만 허용하며 과도한 비용·잘못된 base64·알고리즘·버전·형식은 KDF 전에 거절한다. 파생 키는 `timingSafeEqual`로 비교한다. 비밀번호 입력 1024 UTF-8 byte 상한은 자원 한도이며 가입 정책이 아니다. 신규 의존성은 없다.

새 migration은 명시적인 `app` search_path와 트랜잭션을 사용한다. 기존 F01 public marker·F02 foundation_probe·기존 migration을 변경하지 않는다. runtime 역할은 users/credentials SELECT·INSERT·UPDATE, security_events INSERT와 RETURNING에 필요한 id SELECT만 받는다. 이력 payload 조회·수정·삭제, BootstrapState와 migration metadata 접근은 거절한다. runtime의 credential DB 읽기 권한은 공개 API에 해시를 노출할 권한이 아니다.

공식 참고: [Node24 Argon2](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

## 실행·초기 비밀

모든 명령의 작업 디렉터리는 `backend/`다. 기존 환경·DB·프로세스를 보존하며 reset/db push/down-v는 사용하지 않는다.

### 공용 dev 최초 운영자 CLI (BOOT01)

[PLAN-030](../../docs/plans/PLAN-030-BOOT01-shared-db-bootstrap.md)에 따라 현재 공용 DB는 `127.0.0.1:15432 / space_hub_dev` 하나다. 아래 점검은 계정·표식·스키마를 만들거나 파일을 덮어쓰지 않는다.

```sh
node scripts/bootstrap-admin.mjs check dev
```

`check dev`는 기존 `.env.bootstrap.dev` 입력의0600·대상·정확한 키·최대60분 유효기간과 `.env.migrate.dev`의 엄격한 migrator URL을 검사한다. shadow URL은 없어도 되며, 기존 파일에 있으면 기존 대상 계약과 부모 환경 충돌만 검증하고 연결하지 않는다. Docker 소유 label·고정 이미지·loopback 포트·볼륨/네트워크 확인은 기존 읽기 전용 status 도구를 재사용한다. 별도 DB나 캐시·보고서 파일을 생성하지 않는다.

DB에서는 실제 dev/migrator/세션 역할·PG18.7·내부5432·app 소유권/필수 테이블·최소권한·성공한 F05 이력·정상 F02-dev·미완료 bootstrap singleton·빈 회원 상태를 확인한다. 과거 F01 표식 테이블이 있으면 정상값을 요구하고, 없으면 위 강화된 조건을 모두 통과해야 한다. 가짜 표식이나 seed를 추가하지 않는다. migrator와 F01 조회용 관리자 연결은 각각 **BEGIN READ ONLY → SELECT → ROLLBACK**으로 제한하며 `check`는 `bootstrapAdmin`을 호출하지 않는다. DB 관리자 자격은 읽기 식별에만 사용한다.

출력은 기존 JSON envelope에 안전한 `phase`와 고정 `code`를 추가한다. 준비 성공은 `BOOTSTRAP_CHECK_PASSED` / `ready: true`다. 주요 실패 대응은 다음과 같다.

| phase / 대표 code | 의미·사용자 조치 |
| --- | --- |
| `input` / `BOOTSTRAP_INPUT_MISSING`, `BOOTSTRAP_INPUT_FILE_INVALID`, `BOOTSTRAP_INPUT_INVALID` | 입력 파일 부재·권한/형식 오류. IntelliJ에서 로컬 파일만 확인하며 값은 공유하지 않는다. 파일이 아예 없을 때에만 사용자가 `pnpm bootstrap:prepare -- dev`를 최초1회 실행하고 다시 check한다. 기존 파일을 자동 재발급·덮어쓰지 않는다. |
| `input` / `BOOTSTRAP_INPUT_EXPIRED` | 입력 유효기간 만료. 실행을 멈추고 새 입력 준비에 필요한 사용자 조치를 별도로 결정한다. 기존 파일을 지우거나 덮어쓰는 자동 복구는 없다. |
| `migration-environment` / `BOOTSTRAP_MIGRATION_ENV_*` | migration 파일·URL 대상/역할/스키마·허용 키·상속값 충돌 확인. bootstrap을 위해 shadow DB를 생성하지 않는다. |
| `docker-ownership`, `database-connection`, `database-identity`, `schema-permissions`, `migration-history`, `foundation-marker`, `legacy-marker` | 소유권·연결·실제 대상·권한·이력·표식 문제. 원문 DB 예외/접속 URL 없이 단계와 고정 코드만 보고한다. |
| `bootstrap-state` / `BOOTSTRAP_COMPLETE`, `EXISTING_MEMBERS`, `BOOTSTRAP_STATE_INVALID` | 초기화 완료·기존 회원·잘못된 singleton 상태. 재초기화·승격·비밀번호 교체를 시도하지 않는다. |

기존 파일이 유효하고 check가 성공하면 **사용자가** 다음 명령을 실행한다. 이번 BOOT01 구현·검증은 실제 계정 생성 명령을 대신 실행하지 않는다.

```sh
pnpm bootstrap:admin -- dev
```

점검 이후 입력 만료나 DB 상태 변화가 생길 수 있다. 실제 run은 원래의 해시·singleton/회원 테이블 잠금·빈 회원 확인·쓰기 직전 만료 검사·원자적 commit/rollback을 그대로 사용한다. check 성공을 계정 생성·MFA 등록·로그인 성공으로 간주하지 않는다. 공통 migration 설정의 shadow 보호와 기존 test CLI/fixture 경로는 변경하지 않는다.

BOOT01 backend 검증(2026-12-01): 사용자 실제 CLI 실패를1회차로 이어받아, 승인된2회차 묶음의 `node --test --test-concurrency=1 tests/bootstrap-local-settings.test.mjs`를 최초1회 실행해 **15/15 PASS**했다. 새 helper/admin/test의 `node --check`도 통과했다. DB·Docker·입력 파일은 모두 대역이며 실제 계정 생성·환경파일 변경·추가 설치·build는 없었다. 실DB `check dev` 1회는 독립 QA에 인계했고 이 단위 결과로 대체하지 않는다. 실제 결과·누적 회차의 원본은 [BOOT01 QA 기록](../../qa/reports/BOOT01/runs.md)이다.

### 과거 F05 구축·독립 QA 절차

아래 dev/test 분리·migration·QA 명령은 당시 구축 이력이다. 현재 공용 DB에서 자동 실행할 절차가 아니며 위 BOOT01 안내와 공용 DB 정책을 우선한다.

```sh
pnpm db:migrate:create -- f05_members # 이미 작성된 migration을 다시 생성하지 않음
pnpm db:generate
pnpm typecheck
pnpm build
pnpm test:f05
pnpm db:migrate -- test
pnpm bootstrap:prepare -- test
# 독립 QA가 첫 bootstrap 동시성을 단 한 번 수행한다.
# QA 성공 후 소유자가 dev를 진행한다.
pnpm db:migrate -- dev
pnpm bootstrap:prepare -- dev
pnpm bootstrap:admin -- dev
```

`bootstrap:prepare`는 `.env.bootstrap.dev` 또는 `.env.bootstrap.test`를 0600·배타 생성한다. 이미 존재하는 파일·symlink를 덮어쓰지 않는다. 역할별 파일은 Git 제외이고 예시는 placeholder만 담는다. runtime 앱 시작은 bootstrap/migration 파일을 로드하지 않는다.

입력은 환경별 `.invalid` 합성 운영자 이메일/이름과 서로 다른 무작위32byte 비밀번호, 생성/만료 시각이다. 준비부터 최대60분 내 CLI를 실행한다. 실제 개인 이메일·SMTP는 필요 없고 이메일 인증 완료로 간주하지 않는다. 파일에는 공백이 있는 이름을 포함할 수 있어 shell `source` 대신 제공 loader를 사용한다.

기존 CLI는 `prepare|run dev|test`를 받으며 BOOT01에서 읽기 전용 `check dev`를 추가했다. 임의 경로/추가 옵션/환경 덮어쓰기를 거절한다. 파일 크기·0600 regular-file·정확한 키·대상·시간 창을 검증한다. 검증한 만료 시각은 해시 준비 결과에 전달하고 DB의 모든 잠금을 획득한 뒤 실제 회원 INSERT 직전에도 다시 검사한다. 해시/신원 확인/잠금 대기 중 60분 창이 끝나면 쓰기 없이 rollback한다. 기존 F01 관리 자격은 marker 읽기에만 사용한다. Docker 소유권·버전·포트·F01/F02 marker를 확인한 후 기존 migrator로만 bootstrap을 쓴다. 사용자 프로세스를 종료하지 않는다.

BootstrapState의 고정 행과 users 테이블 잠금을 같은 트랜잭션에서 얻어 미초기화·빈 회원 상태를 확인하고 ACTIVE/SUPER_ADMIN·credential·초기 이력·완료 표식을 함께 생성한다. 기존 회원이 있으면 승격/비밀번호 교체하지 않고 거절한다. 완료 표식은 영속 보존하며 운영자 상태/역할 변화로 초기화되지 않는다. reset/reinitialize 옵션은 없다.

실패 시 CLI는 허용된 고정 코드만 출력하고 원문 DB 예외·URL·이메일·비밀번호·PHC를 출력하지 않는다. 유효기간 만료·기존 파일·이미 완료된 DB는 자동 재생성/복구하지 않는다. 기록과 로컬 파일을 확인하고 필요하면 승인된 다음 조치를 결정한다.

## IntelliJ·F06 인계

초기 운영자 식별자와 비밀번호는 사용자가 IntelliJ에서 **자기 로컬** `backend/.env.bootstrap.dev` 또는 `.test`를 열어 확인한다. 채팅·로그·보고서에 복사하지 않는다. F06 로그인 테스트에서 해당 환경의 `BOOTSTRAP_EMAIL`/`BOOTSTRAP_PASSWORD`를 사용한다. dev/test는 다른 비밀을 사용한다. 이 파일은 일회 CLI 입력이자 로컬 F06 인계 자료다. 이후 삭제/보존 결정은 비밀 관리 정책과 후속 작업에서 처리하며 DB 완료 표식은 삭제하지 않는다.

## QA 인계

`node scripts/f05-qa-driver.mjs <command> test`는 사전 빌드 결과만 읽고 backend 파일·캐시·로그를 쓰지 않는다. stdout JSON의 boolean/건수/고정 코드만 출력한다. 다른 대상과 임의 명령을 거절하며 자동 재시도는 없다. Docker/loopback 접근 권한이 필요하다. root/backend의 typecheck/build/단위 결과를 재사용한다.

| 순서/명령 | 실제 DB 검사·부작용 |
| --- | --- |
| `snapshot test` | 소유권·F01/F02 marker·회원/자격/이력 건수·초기화 여부만 조회 |
| `rollback test` | 첫 초기화 전만 허용. 전체 생성 rollback·기존 회원 거절·이력 쓰기 실패 이후 rollback을 실제 transaction에서 확인. 영속 변경 없음 |
| `members test` | 앱의 bootstrap/metadata/public/이력 경계, DB 기본값·중복·canonical CHECK, 실제 Prisma 회원/credential 서비스. 모든 합성 회원/이력/자격은 transaction rollback |
| `race test` | **최초 한 번만 실행**. 동시에 두 bootstrap을 실행해 하나만 성공하고 단일 운영자/자격/이력·표식을 영속 보존 |
| `postconditions test` | 저장 해시 실제 검증·이력·반복 거절·운영자 상태 변경 후 거절(상태 변경은 rollback), 완료 표식 보존 |

첫 초기화 성공 후 `rollback/race`를 재실행하지 않는다. 성공 표식·계정을 지우거나 테스트 DB를 reset하지 않는다. 독립 QA는 `qa/reports/F05/runs.md`를 회차 원본으로 사용한다. 새 검증은 최대3회 규칙을 공유하며 성공한 범위를 이유 없이 반복하지 않는다.
