# B7 설계 — 운영 전환(S1~S9) + 만료 임시 데이터 정리

v0.5 (2026-12-28, Codex 계획 검수 1·2라운드와 관리자 답변 [A-3]·[A-4] 반영) · PM 단일 설계(D-91) · 결정 D-94 · 플랫폼 기준: `1_infra/docs/comms/space-hub.md` [A-2], `1_infra/docs/06` §2·§5·§7 T-S

범위는 이 저장소 안의 코드·이미지·CI 정의까지다. 클러스터 온보딩, 비밀값 생성, 배포 태그, `main` 병합은 포함하지 않는다.

## 1. 현황 (dev 2d0ea45)

| # | 상태 | 근거 | 남은 일 |
| --- | --- | --- | --- |
| S1 | 없음 | `backend/scripts/settings.mjs`(dev·test만, `127.0.0.1`, `postgresql:`만 허용), `{auth,mfa,google,photo,slack}-settings.mjs`(0600 파일 필수) | `prod` 대상, 환경변수 로더 |
| S2 | 없음 | `auth-security.ts`(loopback·`secure=false` 강제), `google-provider.ts`, `auth-browser-context.ts:56`·`google.service.ts:47`(`secure: false` 고정) | HTTPS origin, 모든 쿠키 Secure, 개발 예외 거부 |
| S3 | 부분 | `/api/health/live`·`/ready` 있음. `PrismaService.isReady`가 `prisma/seed.ts`의 `F02-<target>` 행에 의존 | 운영 marker를 migration으로 생성 |
| S4 | 부분 | migration 27개, `space_hub_migrator` 참조 없음, 필요한 GRANT 포함. `prisma.config.ts`는 `MIGRATION_DATABASE_URL`만 읽고 `prisma`는 devDependency | 운영에서 `DATABASE_URL` 사용, CLI를 이미지에 포함 |
| S5 | 부분 | `photo-storage.service.ts`: AES-256-GCM, UUID 키, 재시도·고아 정리 있음. 저장은 로컬 파일 | Garage S3 저장, 운영 AAD, 옛 키 읽기 |
| S6 | 부분 | `bootstrap.ts`: 중복 실행 거부·잠금·만료 있음. CLI가 로컬 Docker와 `@space-hub.invalid` 이메일 전제 | 운영 Job 진입점, 최초 비밀번호 변경 강제 |
| S7 | 없음 | `configure.ts:30` `trust proxy false`, `request.ip` 사용 19곳 | `X-Real-IP` 적용 |
| S8 | 없음 | Dockerfile 없음. CI는 verify 2개뿐이고 태그 트리거 없음 | Dockerfile 2개, 이미지 검사·deploy job |
| S9 | 부분 | 변수 이름은 있음 | 5절 목록으로 확정 |

## 2. 설정·인증 (S1·S2·S3·S7)

- `NODE_ENV=production`이면 `prod` 대상이다. 모든 값은 환경변수로만 읽고 `.env*`·`.private` 파일은 열지 않는다. dev·test 경로는 바꾸지 않는다.
- 서버 주소는 `0.0.0.0:8080`으로 고정하고 차트의 `PORT`가 8080이 아니면 시작을 거부한다.
- DB URL은 `postgres:`·`postgresql:` 모두 허용하되 호스트·포트·DB·계정·`schema=app`이 확정값과 정확히 같아야 한다.
- 시작 실패 시 변수 **이름만** 로그에 남긴다. 값은 남기지 않는다.
- 공개 주소는 `APP_ORIGIN` 하나로 받고 `https://space-hub.jsnspace.com`과 같아야 한다. Google redirect URI와 Slack 링크는 여기서 만든다. `X-Forwarded-Proto`는 쓰지 않는다.
- 운영 쿠키는 모두 `Secure`·`HttpOnly`·`SameSite=Lax`다. 고정된 `secure: false` 2곳을 설정값으로 바꾼다.
- `DEV_MFA_SESSION_FRESHNESS`·`DEV_DISABLE_RESOURCE_RATE_LIMIT`이 운영에 있으면 값과 관계없이 시작을 거부한다.
- **실제 IP:** `clientIp(request)` 하나로 모은다. 운영은 형식이 올바른 `X-Real-IP` 하나만 쓰고 `X-Forwarded-For`와 소켓 주소로 대신하지 않는다. 헤더가 없거나 형식이 틀리면 상태 확인 경로를 뺀 `/api` 요청을 400으로 거부한다. dev·test는 지금과 같다. NGINX만 backend에 접근할 수 있고 헤더를 덮어쓴다는 것을 관리자가 확인했다([A-3] 3). 노드·`port-forward` 접근은 관리자가 수용한 예외다.
- **readiness:** 새 migration이 `foundation_probe`에 대상과 무관한 행 하나를 넣는다. 운영은 이 행을 확인한다. dev 행과 dev·test 동작은 그대로다. Slack·Google·S3 장애는 ready에 영향을 주지 않는다.
- Slack: `SLACK_ENV_LABEL=PROD`를 허용하고 이때 메시지에는 환경 표시를 붙이지 않는다.

### 2-1. 요청 제한 (같은 사무실 IP)

직원들은 같은 공인 IP로 접속할 수 있다. 현재 값은 IP와 회원에 같은 한도를 써서 몇 명만 써도 막힌다. dev에서는 `DEV_DISABLE_RESOURCE_RATE_LIMIT`으로 꺼져 있어 드러나지 않았다.

화면을 처음 열 때의 `/api` 호출 수(합성 응답으로 측정, 2026-12-28): 공간 예약 6, 내 계정 5, 가입 상태·로그인 수단 4, 내 예약·건물 안내·운영자 목록 3, 로그인·가입·홈 2. 화면 안에서 이동하면 공통 2건은 빠진다.

- **Cloudflare(10초 100회, 전 서비스 공유):** 같은 IP에서 10초 안에 공간 예약을 새로 여는 사람이 16명이면 96회로 한도에 닿는다. 계산식은 `N명 × 6회`다. 다른 서비스 호출도 합산된다. 조정 여부는 공개 단계에서 사용자가 정한다([A-3] 1).
- **앱 제한(15분):** 공간 예약을 한 번 열면 조회 한도를 4회 쓴다. 현재 IP당 100회이므로 사무실 전체가 25번 열면 막힌다.

원칙은 **회원·계정 단위를 주 제한으로, IP 단위는 비정상 대량 요청을 막는 넉넉한 상한으로** 쓰는 것이다. 아래 값을 모든 환경에 적용한다.

| 대상(15분) | 현재 회원 / IP | 변경 회원 / IP |
| --- | --- | --- |
| 건물·공간·예약 조회 | 100 / 100 | 600 / 6000 |
| 건물·공간·예약 쓰기 | 20 / 20 | 60 / 600 |
| 참석자 검색 | 60 / 60 | 120 / 1200 |
| 내 계정 조회 / 쓰기 | 100 / 100, 20 / 20 | 100 / 1000, 20 / 200 |
| 로그인 수단 변경 | 용도별 같은 값 | 회원 그대로 / IP 10배 |
| 로그인 | 계정 5 / 100 | 계정 5 / 300 |
| MFA | 계정 5 / 100 | 계정 5 / 300 |
| 가입 | 이메일 3 / 10 | 이메일 3 / 30 |
| Google 시작 / 콜백·완료 | 없음 / 10, 30 | 브라우저 문맥 10 / 200, 300 |
| 새 브라우저 문맥 | 없음 / 100 | 없음 / 1000 |
| 비밀번호 재설정 요청·처리, 가입 재신청 | 그대로 / 30 | 그대로 / 100 |

계정 단위 한도(로그인·MFA 5회)는 늘리지 않으므로 한 계정을 노린 대입 공격 방어는 그대로다. 여러 계정을 노리는 공격은 IP당 100회에서 300회로 늘어난다. 이 위험은 계정별 한도, 운영자 MFA, Cloudflare 제한으로 줄인다.

## 3. 사진 (S5)

- 저장소 인터페이스를 두고 dev·test는 현재 파일 방식, 운영은 S3 방식을 쓴다. DB 상태(`STAGED`·재시도·삭제 대기)는 그대로 쓴다.
- 객체 키는 `photos/<UUID>`다. **한 UUID에는 PUT을 한 번만 보낸다.** DB 행 잠금만으로는 PUT 성공 뒤 롤백된 경우를 알 수 없으므로 다음과 같이 한다.
  1. PUT 전에 별도 트랜잭션으로 `publishStartedAt`을 기록하고 커밋한다. 이미 기록된 행에는 PUT하지 않는다.
  2. PUT은 DB 트랜잭션 밖에서 10초 제한으로 한 번만 보낸다. SDK 자동 재시도는 끈다.
  3. 성공하면 행을 다시 잠그고 lease를 확인한 뒤 SHA-256·크기를 기록한다.
  4. 응답 유실·시간 초과·DB 실패면 그 UUID를 버리고 삭제 대기로 넘긴다. 늦게 도착한 PUT까지 지우도록 삭제는 lease(5분)가 끝난 뒤에 한다. 다시 올리면 새 UUID를 쓴다.
- AAD는 `['space-photo-v1','prod',keyId,id]`다. 저장·조회 시 SHA-256과 크기를 확인한다.
- 조회는 읽기 전용 키, 저장·삭제·목록은 쓰기 키를 쓴다. 인증·복호화가 필요하므로 backend가 응답하고 `no-store`를 유지한다.
- 저장 성공 후 DB 기록이 실패하면 보상 삭제한다. 실패하면 기존 재시도로 넘기고 객체 ID만 로그에 남긴다. 고아 정리는 목록을 나눠 읽고, 10분보다 오래됐으며 DB에 없는 객체만 지운다.
- 용량 초과·장애는 503 `PHOTO_STORAGE_UNAVAILABLE`이다. 현재는 정리 작업이 5번 연속 실패하면 재시작 전까지 사진 기능이 멈춘다. 운영에서는 1분마다 다시 확인해 스스로 복구하게 한다.
- 삭제가 5번 실패해 `DELETE_FAILED`가 된 객체는 지금은 영구히 남는다. 저장소가 정상일 때 1시간마다 10건씩, 행을 잠그고 참조가 없음을 확인한 뒤 다시 지운다.
- **키 교체:** 새 사진은 `PHOTO_KEY_ID`·`PHOTO_ENCRYPTION_KEY`로 쓴다. 읽기 전용 키는 `PHOTO_READ_KEYS`(`keyId:key`, 쉼표 구분)에 둔다. 롤링 중 옛 backend가 새 키 사진을 못 읽는 일을 막기 위해 두 번에 나눠 배포한다.
  1. 새 키를 `PHOTO_READ_KEYS`에만 추가하고 모든 파드가 바뀐 것을 확인한다. 쓰기 키는 그대로 둔다.
  2. 쓰기 키를 새 키로 바꾸고 옛 키는 `PHOTO_READ_KEYS`에 남긴다. 롤백은 1단계 설정으로 한다.
  옛 `keyId`를 쓰는 행이 0건이 되기 전에는 옛 키를 지우지 않는다.
- 새 의존성은 `@aws-sdk/client-s3` 하나다.

## 4. migration·최초 운영자·정리 (S4·S6·F42)

- `prisma.config.ts`는 `MIGRATION_DATABASE_URL`이 없고 `NODE_ENV=production`일 때만 `DATABASE_URL`을 쓴다. Job 명령 제안: `["node","dist/scripts/prod-migrate.js"]`. owner URL을 검사한 뒤 `prisma migrate deploy`만 실행한다. 기존 migration 파일은 고치지 않는다.
- migration은 1개 추가한다. 모두 추가·완화 방향이라 이전 backend가 새 DB에서 동작한다.
  - 운영 readiness 행, 정리 작업용 최소 DELETE 권한, `bootstrap_state` SELECT 권한
  - `password_credentials.bootstrapTemporary`와 임시 비밀번호 제약·트리거 갱신
  - `offline_mfa_recovery_requests.target`에 `prod` 허용
  - `photo_storage_objects.publishStartedAt`과 해당 열 UPDATE 권한
- **함수 권한:** app 계정은 owner 함수의 실행 권한을 받지 않는다. 트리거와 제약 검사에는 필요하지 않고, app이 SQL에서 직접 부르는 함수만 새 migration에서 GRANT한다([A-3] 6). 현재 함수는 모두 트리거용이다. 차트 초기화 SQL을 적용한 DB에서 app 계정으로 확인한다.
- **최초 운영자 Job:** `node dist/scripts/prod-bootstrap.js`. owner `DATABASE_URL`과 `BOOTSTRAP_EMAIL`·`BOOTSTRAP_NAME`·`BOOTSTRAP_PASSWORD`·`BOOTSTRAP_EXPIRES_AT`(1시간 이내)을 받는다.
  - 현재 DB는 임시 비밀번호에 다른 운영자가 승인한 재설정 요청을 요구한다. 첫 운영자에게는 승인할 사람이 없으므로 `bootstrapTemporary`로 구분한다. 제약은 "임시 비밀번호는 만료 시각이 있고, 재설정 요청과 `bootstrapTemporary` 중 정확히 하나를 가진다"로 바꾼다. 로그인·권한 판정(`auth.service.ts:112`, `auth-capability.ts:8`)도 함께 고친다.
  - 비밀번호를 바꾸기 전에는 변경 화면만 쓸 수 있다. 바꾸면 표시가 지워지고 MFA 등록으로 이어진다.
  - 회원이 있거나 이미 실행했으면 거부한다. **단, 만료 전에 비밀번호를 바꾸지 못하면 아무도 로그인할 수 없으므로** `BOOTSTRAP_REISSUE=true`를 따로 둔다. `bootstrap_state.initialUserId`인 회원이 **비밀번호 변경과 MFA 등록을 아직 모두 마치지 않았고**(MFA를 한 번이라도 등록했으면 거부, [A-4] 2) 활성 `SUPER_ADMIN`이 그 회원뿐일 때만 비밀번호를 다시 발급하고, 기존 세션을 끊고 기록을 남긴다. 승인 대기 회원이 있어도 재발급할 수 있다.
  - 운영에서는 최초 운영자가 만들어지기 전까지 직접 가입과 Google 가입을 모두 503으로 막는다. 먼저 가입한 사람이 있으면 최초 생성이 거부되기 때문이다. 앱 계정에는 `bootstrap_state` 조회 권한만 준다.
- **운영자 MFA 분실 Job:** `node dist/scripts/prod-mfa-recovery.js`. 현재 도구는 dev·test 대상과 로컬 파일 전달을 전제로 하므로 새로 만든다.
  - 관리자가 만든 일회용 Secret으로 대상 회원 ID(`OFFLINE_MFA_USER_ID`, 이메일은 쓰지 않음)와 `OFFLINE_MFA_GRANT`(키43)를 받는다. `MFA_*` 비밀값도 필요하다.
  - 한 트랜잭션에서 대상 확인·요청 생성·승인·세션 폐기를 한다. 로그에는 요청 ID와 만료 시각만 남기고 grant는 남기지 않는다.
  - 관리자가 grant를 본인 확인 후 운영자에게 직접 전달한다. 운영자는 기존 화면에서 비밀번호와 grant를 입력해 10분 안에 한 번만 쓴다. 사용자 본인 승인 절차(D-48)는 유지한다.
- **Job 공통 계약([A-3] 4·5):** backend 이미지에 명령만 바꿔 실행한다. 읽기 전용 루트, `/tmp`만 쓰기, 인터넷 차단에서 동작한다. Prisma 엔진은 이미지에 넣고 홈·캐시는 `/tmp`로 지정한다.

| Job | 입력 | 종료 코드 | stdout | DB 기록 |
| --- | --- | --- | --- | --- |
| migration | `DATABASE_URL` | 0 성공·변경 없음, 1 실패, 2 설정 오류 | 단계·migration 이름 | `_prisma_migrations` |
| 최초 운영자 | `DATABASE_URL`, `BOOTSTRAP_*` | 0 성공, 2 입력 오류·만료, 3 거부(이미 실행·회원 있음·재발급 조건 불충족), 1 그 밖의 실패 | 결과 코드만 | `member_security_events` |
| MFA 복구 | `DATABASE_URL`, `MFA_*`, `OFFLINE_MFA_*` | 0 성공, 2 입력 오류, 3 거부(대상 없음·운영자 아님·MFA 미등록), 1 그 밖의 실패 | 결과 코드·요청 ID·만료 시각 | `offline_mfa_recovery_requests`, `mfa_security_events` |

  비밀값·이메일·이름은 어떤 경우에도 출력하지 않는다.
- **정리 작업:** backend 안에서 1시간마다, 만료 후 24시간이 지난 세션·시도 제한·브라우저 문맥·Google 흐름·로그인 수단 변경 흐름·Slack 확인 코드를 500건씩 지운다. 다른 기록이 참조하는 행은 지우지 않는다. 로그에는 종류별 건수만 남긴다. 세션을 법정 접속기록으로 써야 하는지는 Q-19에서 정하고, 그때까지는 dev에서만 켜고 운영은 기본으로 끈다.

## 5. 운영 환경변수 (S9, 값은 관리자가 생성)

`키43`은 32바이트 난수의 패딩 없는 base64url 43자다. 키끼리 같은 값을 쓰면 시작을 거부한다.

| 이름 | 구분 | 형식·용도 |
| --- | --- | --- |
| `NODE_ENV` | env | `production` |
| `APP_ORIGIN` | env | `https://space-hub.jsnspace.com` |
| `AUTH_SECRET` | 비밀 | 키43. 세션·CSRF 서명 |
| `MFA_KEY_ID` | env | `prod-v1` |
| `MFA_ENCRYPTION_KEY`, `MFA_RECOVERY_SECRET` | 비밀 | 각각 키43 |
| `GOOGLE_OAUTH_ENABLED` | env | `true`·`false` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | 비밀 | Google 콘솔 발급값 |
| `GOOGLE_FLOW_ENCRYPTION_KEY` | 비밀 | 키43 |
| `PHOTO_KEY_ID` | env | `photos-prod-v1` |
| `PHOTO_ENCRYPTION_KEY` | 비밀 | 키43. 복구 키트 필수 |
| `PHOTO_READ_KEYS` | 비밀 | 키 교체 때만. `keyId:키43` 목록 |
| `SLACK_ENABLED`, `SLACK_ENV_LABEL`, `SLACK_TEAM_ID` | env | `true`·`false`, `PROD`, `T…` |
| `SLACK_BOT_TOKEN` | 비밀 | `xoxb-…` |
| `RETENTION_CLEANUP_ENABLED` | env | `true`·`false`(기본). Q-19 확정 전에는 넣지 않는다 |
| `BOOTSTRAP_*`, `OFFLINE_MFA_*` | 1회용 비밀 | 해당 Job에만. backend에 넣지 않음. 실행 후 삭제 |
| `DATABASE_URL`, `S3_*`, `PORT` | 차트 주입 | 직접 넣지 않음 |

`MFA_ENCRYPTION_KEY`를 잃으면 모든 운영자의 MFA를 다시 등록해야 하므로 복구 키트에 함께 넣는다.

## 6. 이미지·CI (S8)

- backend: Node 24.22.2 다단계 빌드, `USER 10001`, 8080, 운영 의존성과 Prisma CLI·엔진·설정·migration만 포함. QA·개발용 스크립트와 `.env*`는 넣지 않는다.
- frontend: `nginx-unprivileged`, 이미지 자체에 `USER 10001`과 맞는 파일 권한, 8080, SPA fallback, `/api`는 프록시하지 않는다. `index.html`은 `no-cache`, 해시 자산은 장기 캐시, CSP·`nosniff`·`frame-ancestors 'none'`을 붙인다.
- `.dockerignore`로 비밀·로컬 자료를 뺀다. 이미지 안에 `.env*`·`.private`가 없는지, 두 이미지의 `Config.User`가 10001인지 CI에서 검사한다. `--user` 없이도 한 번 실행해 확인한다.
- CI: 기존 verify 2개에 이미지 빌드·컨테이너 시험(빈 DB → migration → ready) job을 더한다. `v*.*.*` 태그 트리거와 `deploy` job은 관리자 지정 SHA로 추가하고 `needs`에 모든 검사를 넣는다. `deploy`에는 `if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')`를 반드시 붙인다. PR과 `dev`·`main` push에서는 검사가 모두 통과해도 실행되지 않아야 하며, 이 조건을 검사하는 테스트를 CI에 넣는다. 태그가 `main` 커밋인지는 플랫폼 워크플로가 확인한다. **이번 작업에서는 태그를 만들지 않는다.** GitHub 시크릿·ruleset은 관리자가 설정한다.
- `main`에는 `dev`에 없는 README 관련 커밋이 있다. 첫 릴리스 PR 전에 `dev`로 합쳐 충돌을 없앤다.

## 7. 검증 (T-S 증명 방법)

로컬에서 운영 조건을 재현한다: `docker run --read-only --tmpfs /tmp --user 10001`, 플랫폼 초기화 SQL과 같은 역할·권한의 **일회용 PostgreSQL 18.7**, 일회용 Garage, HTTPS NGINX. 합성 데이터만 쓴다. migration·Job은 DB만 연결된 `--internal` Docker 네트워크에서 실행해 인터넷 없이 DB에만 닿는 조건을 만든다.

이후 관리자 단계는 운영 namespace에서 합성 데이터로 비공개 온보딩·시험 → DB 재초기화 → 실데이터·공개 순서다([A-3]).

| T-S | 이 저장소에서 증명 | 관리자 수용 시험에 남는 것 |
| --- | --- | --- |
| 1 | 빈 DB → migration → ready, 재실행 시 변경 없음, 인터넷 없는 내부망에서 실행 | 실제 Job 조건 |
| 2 | 앱 계정으로 가입·심사·예약 성공, 겹치는 예약 거부, DDL·`_prisma_migrations` 거부 | — |
| 3 | read 계정에 의존하지 않음을 확인 | DB 인증 거부 |
| 4 | HTTPS 경유 로그인·CSRF·MFA, 모든 `Set-Cookie`에 Secure. Google은 가짜 제공자 | 실제 Google 왕복 |
| 5 | DB 중지·재시작 중 live 200, ready 503 → 200, 프로세스 유지 | 파드 재시작 없음 |
| 6 | 필요한 외부 주소 목록 제출(Google 2곳, `slack.com`) | NetworkPolicy |
| 7 | 업로드·조회·컨테이너 교체 후 조회, 객체에 평문 없음, PUT 성공 뒤 롤백·응답 유실·늦은 완료, 용량 초과, 5회 넘는 장애 뒤 삭제 복구, 키 교체 중 신구 backend 교차 조회 | 실제 Garage |
| 8 | bootstrap 성공 → 비밀번호 변경 → MFA 등록, 재실행 거부, 운영자 생성 전 가입 차단, 승인 대기 회원이 있는 상태의 만료 뒤 재발급, 재발급 거부 조건, MFA 복구 성공·재사용·만료 거부 | Job·Secret 삭제 |
| 9 | 다른 `X-Real-IP`는 따로 제한, 위조 XFF 무시, 헤더 없음 거부, 같은 IP의 회원 30명이 15분간 정상 사용해도 막히지 않음 | Cloudflare 경유 |

기존 dev 기능은 단위 테스트와 B5·B6 통합 재실행으로 회귀를 확인한다. Codex 검수는 단계마다가 아니라 전체 diff에 1회 한다(D-91).

## 8. 작업 순서

1. **B7-a** 설정·인증·IP·요청 제한 (S1·S2·S7)
2. **B7-b** 사진 S3 (S5)
3. **B7-c** migration·readiness·최초 운영자·MFA 복구 Job·정리 작업 (S3·S4·S6·F42)
4. **B7-d** 이미지·CI·컨테이너 시험 (S8·S9·T-S) → Codex 검수 → comms 완료 보고

단계별로 PR을 나눠 `dev`에 병합한다. b와 c는 같은 migration을 쓰므로 한 PR로 묶는다.

완료 보고([A-4])에는 다음을 넣는다: T-S 1~9 증거와 클러스터에서만 확인할 항목 구분, backend·migration·Job별 환경변수 이름 전체와 형식, port-forward 시험 때 `X-Real-IP`를 직접 넣는 방법, 최초 운영자 재발급 거부(종료 코드 3) 증거.
