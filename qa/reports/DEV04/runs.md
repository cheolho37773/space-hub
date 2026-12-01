# DEV04 로컬 API·웹 포트 QA 기록

기준: [PLAN-031 v1.0](../../../docs/plans/PLAN-031-DEV04-local-web-api-ports.md) §4~6, [QA 역할 지침](../../AGENTS.md), [QA Workflow](../../../workflows/qa-feature.md). 이슈 [#52](https://github.com/cheolho37773/space-hub/issues/52), 배정 브랜치 `feat/52-local-web-api-ports`. 기존 경로 `/Users/jason/IdeaProjects/toy_project/space-hub`에서 backend→frontend→QA로 직렬 수행한다. `.git/HEAD` 파일 읽기로 배정 브랜치와 일치함을 확인했으며 Git 명령은 실행하지 않았다.

## 현재 판정·승인 범위

**DEV04 한정 자동 검증·독립 검토·소유 정리 PASS / 묶음1회차 완료.** root가 회수한 두 서버 gate 뒤 QA가 GET4건을 각1회 실행해 모두HTTP200·정확한 health JSON을 확인했고 두 owner의 소유 종료·포트 해제 증거도 회수했다. 자동retry0·redirect0이며 owner 검사를 반복하지 않았다. 실제 로그인·Google·사진·일반 앱/UI 사용자 수용으로 확대하지 않는다. QA의 직접DB·계정/DB쓰기·프로세스 조작·서버 기동/종료·설치·Git 작업은0이다.

- PLAN-031 v1.0 요청에 대한 사용자 **“승인합니다.”** 응답(2026-12-01)에 따라 로컬 포트·프록시·Origin·callback 정합과 한정 검증만 수행한다. 원격 전송·외부 Console·계정/DB 변경·QA 초과 실행은 제외한다.
- 계약: dev API `127.0.0.1:43121`, dev 및 로컬 preview 웹 `127.0.0.1:43122`. QA 설정3001/5174·debug9229·공용 DB15432는 유지한다. 별도 QA DB/스키마/컨테이너를 생성하거나 사용하지 않는다.
- 기존 BOOT01은 계획에 기록된 로컬 커밋 `0aa04bc`로 보존됐으며 이번 의존 분기와 포트 변경의 승인 범위를 원격 전송 승인으로 해석하지 않는다. 사용자 미추적 도구/skill 파일은 읽거나 수정하지 않는다.
- backend 소유 구현·build·설정/보안 선별검사와 frontend 소유 프록시 선별검사·typecheck/build를 인계받아 재사용한다. QA가 대신 반복하거나 새로운 전체 F05/F21·로그인/사진 검증을 추가하지 않는다.
- 이번 새 포트/Origin 검증 묶음은 **최초1회차부터** 기록한다. 아래 준비는 미실행이며 회차를 소진하지 않는다. 자동retry0, 같은 결함은 담당자·명령을 바꾸어 초기화하지 않고 최초 포함 총3회 상한을 공유한다. 실패 후에는 근거 있는 수정/재검증만 하고4회차 전 사용자 추가 승인을 확인한다.

## 실행 원본·회차

| 묶음 회차 | 담당·범위 | 명령/시각 | 상태 |
| ---: | --- | --- | --- |
| 1 | backend·build | `node scripts/backend.mjs build`, 2026-12-01T06:20:54Z ~ 완료관측06:20:59Z | PASS exit0·최초1회, root 인계 |
| 1 (같은 묶음) | backend·설정/Origin/callback 선별검사 | 아래 실제 명령 참조, 2026-12-01T12:42:54Z ~ 완료관측12:43:01Z | PASS12/12·실패/재실행0, runner1090.653ms·backend 인계 |
| 1 (같은 묶음) | frontend·프록시 선별검사 | `node --disable-warning=ExperimentalWarning --test tests/proxy.test.ts`, 2026-12-01T12:43:24.678Z ~ 완료회수12:43:24.864Z | PASS2/2 exit0·최초1회, frontend 인계 |
| 1 (같은 묶음) | frontend·typecheck | `pnpm typecheck`, 2026-12-01T12:43:29.770Z ~ 완료회수12:43:33.671Z | PASS exit0·최초1회, frontend 인계 |
| 1 (같은 묶음) | frontend·build | `pnpm build`, 시작2026-12-01T12:43:37.742Z·실행 약0.403초, 정확종료미수집 | PASS exit0·최초1회, Node engine/기존bundle>500kB 경고 |
| 1 (같은 묶음) | QA·독립 source 검토 및 최소 health/proxy 요청4건 | inline Python3 urllib.request 고정GET4건, 2026-12-01T12:46:49.278039Z ~ 12:46:49.386869Z | PASS4/4 exit0·각1회·retry0·redirect0 |

owner 검사 결과가 먼저 도착하면 실제 명령·시각·대상·결과를 이 표에 연결한다. 이미 실행된 owner 검사를 QA 준비 상태 때문에 NOT_RUN으로 유지하지 않는다. 환경 실패/기동 실패는 실제 시도와 원인·누적 범위를 구분해 숨기지 않는다.

backend cwd에서 실제 실행된 선별검사 명령은 다음과 같다. QA는 실행하지 않고 [backend 인계](../../../backend/docs/dev04-local-ports.md)의 결과를 재사용했다.

```sh
node scripts/backend.mjs test \
  '--test-name-pattern=^(configuration:|private environment contract:|DEV02 configuration|DEV04 |F06 auth settings|F06 CSRF binds|CSRF01 missing malformed|CSRF01 strict mismatch|DEV01 configuration|DEV01 AuthService DI|DEV03 configuration|DEV03 manual config)' \
  dist/tests/config.test.js tests/f06-settings.test.mjs \
  dist/tests/f06.test.js dist/tests/csrf01.test.js \
  dist/tests/dev01-policy.test.js dist/tests/dev03-resource-rate.test.js
```

## backend 인계·독립 읽기 검토

- 인계 문서: [DEV04 backend 로컬 포트](../../../backend/docs/dev04-local-ports.md). 위 build/선별 PASS·시각과 실제 명령은 root/backend 인계를 대조했으며 QA가 재실행하지 않았다. 완료관측 시각은 정확 프로세스 종료시각으로 해석하지 않는다.
- 공개 env 변경은 backend가 `.env.app.dev`의 API_PORT 한 필드만 바꾸고 나머지 바이트·0600·regular/no-symlink·owner·inode 보존을 확인했다고 인계했다. Google env는 없어 생성하지 않았다. QA는 실제 env를 읽거나 해시/원문·비밀을 수집하지 않았다.
- `scripts/settings.mjs`는 dev API43121·host127.0.0.1을 정확히 검사하고 QA API3001·기존 DB target 계약을 유지한다. `runtime.ts`의 dev 정책 포트도 TARGETS를 소비한다. auth settings/AuthSecurity는 dev43122·test5174 Origin을 일치시키며 요청 Origin을 정확 비교한다. Google settings/provider는 같은 웹 포트의 정확 callback을 검사하고 외부 인증은 실행하지 않는다. config/F06 설정 테스트의 새 정상값·구형3100/5173·다른host/QA혼용 거절 사례를 읽기로 대조했다. 남은5173의 F09 test 요청은 거절용 사례이며 정상 dev URL로 간주하지 않는다.
- `scripts/dev02-readonly-api.mjs`는 검증된 dev app 설정만 읽고 API43121로 기동한다. auth/MFA 설정은 합성값·Google 비활성 설정을 명시 전달하므로 실제 auth/MFA/Google/photo 키 loader를 호출하지 않는다. GoogleAuthService와 PhotoStorageService를 이 harness에서만 빈 대역으로 교체하여 startup cleanup·주기 worker·사진 파일 작업을 제거한다. 읽기로 확인한 다른 shutdown hook은 Prisma disconnect뿐이며 일반 제품 lifecycle을 바꾸지 않았다.
- harness middleware는 정확한 GET `/api/health/live`, `/api/health/ready`만 다음 단계로 보내고 다른 경로/메서드는404로 차단한다. 현재 검토에서는 차단 확인을 위한 추가 HTTP를 보내지 않았다. live 계약은 HTTP200 `{status:'ok'}`, ready 성공 계약은 HTTP200 `{status:'ready'}`이며 ready는 기존 앱 권한의 `foundationProbe.findUnique`로 F02 표식을 읽는다. readiness가 실패하면503이고 성공으로 처리하지 않는다.
- 코드 검토상 이 한정 health 경로의 계정/세션/DB·파일 쓰기 호출과 lifecycle worker가 없다. 이 단계는 실행 전 읽기 판정이며 backend source 수정 요청이 필요한 차단 사항을 발견하지 못했다. 후속 frontend 검토·실제 요청 결과·소유 종료는 다음 절에 구분해 기록한다.

## 최종 frontend 검토·소유 gate·통합 요청 결과

- frontend `config/proxy.ts`·`vite.config.ts`·proxy 테스트·공개 예시·[인계 문서](../../../frontend/docs/local-development.md)의 DEV04절을 독립 읽기 대조했다. development/production 로컬 preview43122→43121·QA5174→3001·host127.0.0.1·strictPort true·`/api` prefix 보존·다른모드/구형target 거절을 확인했다. Vite는 같은 검증값을 server/preview에 적용하고 `envPrefix: []`로 브라우저 env 주입을 비활성화한다. 실제 Vite env가 없어 생성0이라는 owner 인계를 재사용했고 비공개 env를 읽지 않았다. 차단 사항을 발견하지 못했다.
- backend 소유 사전43121 LISTEN 조회는 출력0/exit1, 별도 기동 `node scripts/dev02-readonly-api.mjs` PID26125/session76079/cwd기존backend. 시작로그 `DEV02_READONLY_BOUND`의 Googlecleanup/photoLifecycle 대체true·비health차단true·actualAuthKeysLoaded false를 root/backend가 인계했다. backend HTTP0.
- frontend 소유 사전43122 LISTEN 없음(exit1) 회수 후 `pnpm dev --host 127.0.0.1 --port 43122 --strictPort`로 기동했다. 최초 sandbox listen EPERM 실패는 보존하며 권한 승인으로 환경을 바꾼 뒤 Vite8.3.8 ready99ms, PID26168/session24728/cwd기존frontend·2026-12-01T12:45:38Z `127.0.0.1:43122` LISTEN을 owner/root가 확인했다. 실제 HTTP 전 준비 환경실패1→승격기동성공2이며 QA 요청 retry로 숨기지 않는다. frontend HTTP/browser0.
- 위 소유 gate와 root 최종 실행 신호를 받은 뒤 QA는 프로세스 조회/조작을 반복하지 않고 고정 요청4건만 단일묶음1회 실행했다. Python urllib의 inherited proxy를 비활성화하고 redirect handler를 거절하도록 고정했으며 각 요청timeout5초·추가retry0·쿠키/자격 주입0이다. 원문 응답은 메모리에서 정확한 `{status:...}` 여부만 비교하고 허용 status/boolean·HTTP상태·시각만 기록했다.

| 고정 GET 대상 | HTTP | Content-Type JSON | 정확 health body | 시각(UTC) |
| --- | ---: | --- | --- | --- |
| API43121 `/api/health/live` | 200 | true | `{status:'ok'}` 일치 | 12:46:49.278165 ~ .294080 |
| API43121 `/api/health/ready` | 200 | true | `{status:'ready'}` 일치 | 12:46:49.294089 ~ .375989 |
| 웹43122 `/api/health/live` | 200 | true | `{status:'ok'}` 일치 | 12:46:49.376001 ~ .383406 |
| 웹43122 `/api/health/ready` | 200 | true | `{status:'ready'}` 일치 | 12:46:49.383418 ~ .386858 |

안전 실행 원본은 [health-proxy-1.json](health-proxy-1.json)이며 실행 시 source hash4개·gate PID/session·정확 요청시각·각1회 결과를 포함한다. 실제 ready는 공용 dev DB의 F02 표식 읽기에 도달했고 proxy 정합도 확인했다. 직접 DB 연결·계정/쓰기·비health 테스트·브라우저/UI·설치·다른역할폴더 파일쓰기·사용자 프로세스 조작0. owner의 source/build 결과를 실제 로그인/사진 수용으로 확대하지 않는다. 서버 종료는 root가 각 owner에게 요청하며 QA는 소유 서버를 중지하지 않는다.

- frontend 종료 인계: owner가 PID26168/cwd를 재확인하고 권한 승인으로 `kill -TERM 26168` exit0, session24728 exit143(SIGTERM)을 회수했다. 2026-12-01T12:47:29.028Z 43122 LISTEN 없음(`lsof` exit1)을 확인했다. 추가 HTTP/검사0.
- backend 종료 인계: owner가 PID26125 command/cwd를 재확인하고 해당 소유 PID만 SIGTERM으로 정리했다. session76079의 `DEV02_READONLY_STOPPED`/exit0을 회수했고 2026-12-01T12:48:32Z 43121 LISTEN 출력0/exit1을 확인했다. 추가HTTP/DB 검증0. QA는 두 소유자의 조회·종료 검사를 반복하지 않았다.

## 독립 검토·실행 gate

1. 최종 backend/frontend source 인계 후 고정 loopback·strict ports·dev API43121·웹/Origin/callback43122·구형 dev Origin/프록시 거절·QA3001/5174 보존을 읽기로 대조한다. 민감 env 원문/해시·키·쿠키·계정은 수집하지 않고 공개 필드 최소 변경·0600/regular/no-symlink 보존은 owner의 안전한 증거를 인계받는다.
2. backend health-only harness의 비health 전송 차단·DB/lifecycle 쓰기 부재·worker/cleanup 비활성 경계를 읽기로 확인한다. 일반 앱 기동·로그인·DB 쓰기로 한계를 확대하지 않는다. source가 gate 이후 바뀌면 변경 근거와 검사 대상 정합을 root와 먼저 대조한다.
3. 각 owner의 **기동 전** 포트 비점유 조회·판정, 기동 명령·모드·실제 PID/cwd·세션·소유/종료 책임·로그 위치를 인계받는다. 두 서버가 실제 소유 프로세스와 일치한다는 gate와 root 신호 전에는 QA가 포트/PID 조회·서버/HTTP 요청을 실행하지 않는다. 타 소유 프로세스를 종료하거나 임의 포트로 대체하지 않는다.
4. gate와 root 신호를 받은 뒤 아래 **최소 요청4건을 한 묶음으로 단1회** 실행한다. 자동retry/redirect 추종0이며 owner가 같은 요청을 이미 수행했다면 근거를 재사용하고 중복 실행 여부를 root와 먼저 조율한다. 실제 상태/body 판정 기준은 health controller·기존 성공 계약을 읽은 뒤 확정하며 임의 응답을 성공으로 처리하지 않는다.

| 요청 | 고정 대상 |
| --- | --- |
| API live | `http://127.0.0.1:43121/api/health/live` |
| API ready | `http://127.0.0.1:43121/api/health/ready` |
| 웹 프록시 live | `http://127.0.0.1:43122/api/health/live` |
| 웹 프록시 ready | `http://127.0.0.1:43122/api/health/ready` |

5. HTTP 상태·허용된 health boolean/고정 상태·오류 분류·정확 시각과 도달 범위만 `qa/**`의 안전 결과로 기록한다. 입력/응답 원문·환경/비밀·실계정 데이터는 복사하지 않는다. 직접로그인/사진·계정/DB쓰기·별도SQL·새DB·설치·사용자 프로세스 조작은0을 유지한다.
6. 성공 시 동일 검증을 반복하지 않는다. 실패면 정확한 경계/미검증·원인 증거와 다음 조치를 owner/root에게 전달하고 임의 수정·재실행하지 않는다. 서비스 종료는 각 owner만 수행하며 최종 PID/port 종료 확인·정리 결과를 인계받는다. QA가 다른 역할 폴더의 캐시/로그를 생성하는 명령은 실행하지 않는다.

## 완료·미검증·사용자 인계

포트/프록시/Origin/callback 정합·기존 보안 거절/QA 계약 보존·선별검사·한정 smoke·소유 종료 증거가 갖춰져 승인된 DEV04 검증을 완료로 판정한다. health-only 결과를 실제 사용자 로그인·Google 인증·MFA·사진 저장·일반 앱 lifecycle·배포 수용으로 확대하지 않는다. 실 frontend 브라우저/UI 수용은 사용자가 확인하기 전 미검증이다.

최종 root 보고에는 기존 IntelliJ backend `start:dev`→frontend `dev` Run 설정/역할 cwd·필요한 공개 override 정합·`http://127.0.0.1:43122/status`·직접API ready43121·종료 책임을 실제 소유자 안내와 대조해 포함한다. Google callback은 `http://127.0.0.1:43122/api/auth/google/callback`이며 외부 Console 갱신/실제 OAuth는 미실행으로 남긴다. QA가 사용자 Run 설정이나 Console을 변경하지 않는다.

사용량 메타데이터는 root가 승인 작업의 OPS31 식별자로 등록했다. 기능/QA ID는 DEV04로 유지하며 QA가 별도 계측하거나 수치를 추정하지 않는다.
