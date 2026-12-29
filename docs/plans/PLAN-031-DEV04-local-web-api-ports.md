# PLAN-031 — DEV04 로컬 API·웹 포트 변경

버전 **v1.0** · 작성일 **2026-12-01** · 작성자 orchestrator · 상태 **구현·push 완료 / PR 생성 완료**

승인 기록(2026-12-01): 직전 v1.0 API43121·웹43122·연관 설정/검증·BOOT01 보존/의존 분기 요청에 사용자가 **“승인합니다.”**라고 답했다. 이 범위의 backend→frontend→QA 직렬 실행을 승인받았다. 최종 push·외부 Console·계정/DB 변경·QA 초과 실행은 포함하지 않는다. 실제 메타데이터 도구가 DEV04 식별자를 지원하지 않아 이 승인 작업의 로컬 계측 식별자는 계획번호에 대응하는 OPS31로 명시하며, 기능/QA ID와 회차는 DEV04로 유지한다.

실행 배정: 이슈 [#52](https://github.com/cheolho37773/space-hub/issues/52), 작업 브랜치 `feat/52-local-web-api-ports`. BOOT01은 `fix/51-bootstrap-shared-db`의 로컬 커밋 `0aa04bc`로 보존했다(미push). 포트 브랜치는 원격dev `3fd68c0`+이 BOOT01 커밋 기준이며 승인된 의존 분기를 따른다. 기존 경로의 사용자 미추적 도구/skill 파일은 보존·미포함한다. backend `/root/backend`→frontend `/root/frontend`→QA `/root/qa`, 공통 문서와 통합은 `/root`가 담당한다.

## 1. 목표·제안·승인 범위

사용자 요청 “백엔드와 프론트엔드 포트를 변경해줘. 잘안쓰는 포트로 변경해줘.”에 따라 일반적인 개발 기본값과 겹치지 않는 로컬 포트 후보를 제안한다.

| 대상 | 현재 | 제안 |
| --- | --- | --- |
| 개발 API | `http://127.0.0.1:3100` | **`http://127.0.0.1:43121`** |
| 개발 웹·로컬 preview | `http://127.0.0.1:5173` | **`http://127.0.0.1:43122`** |
| QA 고정값·debugger·공용 DB | API3001/웹5174·9229·DB15432 | 이번 변경에서 유지 |

현재 `lsof` 전체/후보 조회에서43121·43122 LISTEN은 없었다. 이는 조회 시점의 상태이며 예약/향후 비사용 보장은 아니다. 승인 후 실제 기동 직전에 다시 조회·판정하고, 다른 소유 프로세스가 있으면 종료하거나 임의 포트로 이동하지 않는다. 127.0.0.1·strictPort와 단일 공용 DB 정책을 유지한다.

이번 계획은 코드·비추적 공개 포트 설정·관련 테스트/문서·소유 smoke 실행의 상세 승인 요청이다. 승인 전 소스·테스트·설정·프로세스는 변경하지 않는다. [계획 Workflow](../../workflows/plan-feature.md)·[공통 지침](../../AGENTS.md)·[기존 DEV02 이력](PLAN-025-DEV02-development-api-port.md)을 기준으로 한다.

## 2. 영향·현재 상태·제외 범위

- backend의 runtimeConfig가 dev API포트를 엄격 고정하고 frontend 프록시도 정확한 대상만 허용한다. `.env.app.dev`의 API_PORT만 바꾸면 실행되지 않으므로 서버/프록시/환경 검증을 함께 변경한다.
- 웹 포트는 auth-settings·AuthSecurity의 허용 Origin과 google-settings·GoogleProvider의 redirect URI 검증에도 들어 있다. 새 웹 Origin만 허용하며 CSRF·쿠키·MFA·권한 검증을 느슨하게 하지 않는다. 이전5173의 쓰기 Origin은 거절한다.
- 조회 시 `.env.google.dev`와 frontend `.env.development/.env.production/.env.local`은 없었다. 실제 존재 여부는 수정 직전 확인한다. Google이 비활성이면 그대로 두고 외부 Console·키를 만들지 않는다. 활성 Google OAuth가 발견되면 로컬 callback 공개값만 정합 처리하고, Console의 허용 URI 갱신 필요를 사용자에게 안내한다. 실제 Google 인증 성공으로 표시하지 않는다.
- 테스트에는 정상 dev 값뿐 아니라 잘못된 Origin·target 거절용3100/5173, timeout 숫자 등이 섞여 있다. 숫자 전체 치환을 하지 않고 정상 dev 입력·그에 직접 연결된 기대값만 바꾼다. QA target의 기존 허용값과 negative case 의미를 유지한다.
- 제외: QA/DB/debug 포트 변경, 별도 DB/스키마·migration·seed·계정/세션 변경, 키/비밀번호 재발급, Google Console/외부 전송·배포, 추가 의존성, 무관한 포맷 정리·전체 과거 문서/QA 재작성, 사용자/다른 프로젝트 프로세스 조작.

## 3. 역할·파일·작업 경계

예상 대상은 **약30~35개**(실제 dev 입력에 따라 일부 제외)이며 crosscutting 설정 변경이다. 한 오케스트레이션에서 **backend → frontend → QA**로 직렬 인계한다. 사용자 요청으로 구성한 기존 팀만 재사용하고 source/계약 결정을 병렬로 나누지 않는다. 모든 작업은 `/Users/jason/IdeaProjects/toy_project/space-hub`에서만 수행한다.

| 담당 | 예상 대상 | 변경 |
| --- | --- | --- |
| backend `/root/backend`, Sol high 지정 | `scripts/settings.mjs`, `auth-settings.mjs`, `google-settings.mjs`, `src/modules/auth/auth-security.ts`, `google-provider.ts`, `.env.app.example` | API43121·Origin43122·정확한 callback43122 검증/기본값 |
| backend | `tests/config.test.ts`, `f06-settings.test.mjs`, `f06.test.ts`, `csrf01.test.ts`, `dev01-policy.test.ts`, `dev01-boundaries.test.ts`, `dev03-fixture.ts`, `dev03-resource-rate.test.ts` 중 실제 의존분 | 정상 dev 설정/생성자 fixture와 새/구형 포트 거절 경계. 기존 test target negative는 보존 |
| backend | 비추적 `.env.app.dev`, 존재할 경우 `.env.google.dev` | 각각 API_PORT/GOOGLE_REDIRECT_URI 공개 필드만 수정. 나머지 바이트·비밀·0600 유지, 새 파일 생성/prepare 없음 |
| backend | `scripts/dev02-readonly-api.mjs` 또는 승인 목적의 최소 health-only smoke 도구, `docs/backend-development.md`, `docs/dev04-local-ports.md` | 기존 DB 쓰기 없는 harness 재사용·현재 IntelliJ 인계. old harness 사용 시 현재 포트 기준/disabled worker를 읽기로 확인 |
| frontend `/root/frontend`, Sol medium 지정 | `config/proxy.ts`, `tests/proxy.test.ts`, `.env.example`, `docs/local-development.md` | dev/로컬 preview 웹43122→API43121, QA는 그대로. 선택 프록시검사·현재 실행 안내 |
| frontend | 실제 존재하는 비추적 Vite env 파일 | API_PROXY_TARGET이 명시된 경우 그 공개값만 수정. 다른 설정 보존·DB/서버 비밀 주입 금지 |
| QA `/root/qa`, Sol high 지정 | `qa/reports/DEV04/runs.md`·안전 smoke 결과 필요분 | 회차/판정·선별검사 재사용·실제 health/proxy 소유 실행 결과·미검증 |
| orchestrator `/root` | 이 계획, `docs/10-local-development-and-deployment.md`, 완료 답변에서 직접 제공하는 IntelliJ 수동 확인, `docs/08-decisions-and-open-questions.md`, 검증된 개선 기록 필요한 절 | 현재 URL·승인/범위·수동 확인 인계. 과거 실행 증거는 보존 |

### 기존 BOOT01 변경 보존과 Git 순서

현재 `fix/51-bootstrap-shared-db`에는 승인·QA 완료한 BOOT01 변경9개가 미커밋 상태다. 사용자 미추적 `.agents/.claude/.windsurf/skills-lock.json`을 제외하고 BOOT01 변경만 별도 로컬 커밋으로 먼저 보존한다. 새 포트 태스크는 별도 이슈/브랜치·커밋으로 구분한다.

작업 경로를 늘리거나 stash/reset으로 변경을 숨기지 않는다. 이번 포트 브랜치의 기준은 **최신 dev + 미전송 BOOT01 로컬 커밋**인 의존 분기로 기록한다. 이는 일반 최신 dev 직접 분기 규칙에 대한 이번 계획의 명시적 의존 순서이며 사용자 승인 후에만 적용한다. 최종 push는 다시 별도 승인받고 미전송 BOOT01 포함 여부와 전체 커밋 범위를 제시한다. 현재 계획 승인은 두 작업의 원격 전송 승인이 아니다.

## 4. 구현·비밀/데이터·환경 보호

1. 승인된 기준과 브랜치/소유 파일을 확정하고 backend가 새 API/웹 Origin/callback 계약을 먼저 고정한다. 프론트엔드가 같은 계약을 소비한다.
2. 실제 `.env`는 owner가0600·regular/no-symlink·원래 필드/동시 변경을 확인한 뒤 포트/공개 URL의 최소 바이트만 바꾼다. 값 전체·해시·파일 복제본을 일반 로그/보고서에 출력하지 않는다. 키·DB URL·Bootstrap/MFA/사진 파일은 재발급하거나 수정하지 않는다.
3. 기존 DB·auth 세션·bootstrap·데이터는 초기화하지 않는다. 브라우저의 origin이 달라져 기존 탭/저장 상태가 다를 수 있으므로 새 URL을 안내하고 이전 탭에서의 쓰기는 허용하지 않는다. 세션 강제 철회·회원 비밀번호 변경은 하지 않는다.
4. frontend development와 production 로컬 preview의 기존 동일 설정을 함께 갱신하되 실제 배포 포트를 결정한 것으로 보지 않는다. QA 모드3001/5174는 검증 입력으로 보존할 뿐 QA DB/서버를 새로 띄우지 않는다.
5. 기존 IntelliJ 사용자 실행은 사용자가 Stop/Run한다. 승인된 smoke는 빈 포트 조회 gate를 먼저 회수·판정한 뒤 해당 owner만 기동하고 정확 PID/cwd·종료를 확인한다. 사용자3100/5173·다른 프로젝트 프로세스는 종료/변경하지 않는다.

## 5. 검증·회차·완료 기준

- backend: 설정·dev Origin·Google callback 생성/검증·구형3100/5173/다른host/QA와 혼용 거절을 기존 테스트에 연결한다. F06/CSRF 긍정 dev 생성자와 기존 dev01/dev03 fixture를 새 기준으로 맞추되 전체 서비스/DB QA를 반복하지 않는다. source가 바뀐 backend는 build1회 후 필요한 컴파일된 설정/보안 선별검사와 mjs 설정 검사만 묶어1회 실행한다.
- frontend: dev/preview43122+43121·QA5174+3001·구형proxy 거절·strict loopback을 `tests/proxy.test.ts`로 검사하고 typecheck/build 각1회 수행한다. 실제 데이터·로그인·사진 UI 전체 테스트는 반복하지 않는다.
- 통합 smoke: backend owner의 **비health 차단·DB/lifecycle 쓰기 없는** harness와 frontend owner의 새 dev 웹을 사용해43121 live/ready와43122 경유 `/api/health/live`·`/api/health/ready`의 최소 요청 묶음을 확인한다. 기존 harness가 worker/cleanup을 구동한다면 테스트 경계에서만 비활성화해 쓰기 없이 확인하며, 일반 앱 전체 기동/실제 로그인 PASS로 확대하지 않는다. 서버/DB가 준비되지 않으면 성공을 만들지 않고 정확히 보고한다.
- QA는 owner의 명령·결과·실제 포트/PID/cwd를 인계받아 동일 요청/테스트를 반복하지 않고 설정 정합·경계·한계와 사용자 확인 절차를 독립 검토한다. 원본은 `qa/reports/DEV04/runs.md`로 유지한다.
- 이번 포트/Origin 변경 검증 묶음은 최초1회부터 실제 시도·자동 retry0로 기록하고 같은 결함은 총3회 상한을 공유한다. 과거 build/fixture PASS를 이번 source의 PASS로 대신하지 않으며 의미 없는 전체 묶음 재실행도 하지 않는다. 실패 시 근거 있는 영향 수정/재검증만 하고4차부터 별도 사용자 승인을 받는다.
- 완료 기준: API43121·웹43122·프록시·허용 Origin·callback이 일치하고 기존 보안 거절/QA 설정·파일 권한·비밀이 보존되며 한정 검사/smoke·정리·IntelliJ 인계를 기록했다. 실제 사용자 로그인/Google/사진 저장 수용은 사용자가 확인하기 전 미검증으로 남긴다.

## 6. IntelliJ 인계·외부 설정

현재 프로젝트·개발 브랜치를 연다. backend Run은 `backend/package.json`/`start:dev`, frontend Run은 `frontend/package.json`/`dev`를 유지하고 작업 디렉터리도 역할 폴더 그대로다. IDE에 수동 API_PORT·API_PROXY_TARGET override가 있으면 새 값과 맞추거나 제거한다. 비밀을 IDE에 복사하지 않는다.

사용자는 backend→frontend 순으로 재실행하고 `http://127.0.0.1:43122/status`에서 API/DB 상태를 확인한 뒤 로그인·MFA와 기존 화면 이동을 확인한다. API의 직접 health 주소는 `http://127.0.0.1:43121/api/health/ready`다. 프론트엔드 Browser/Live Edit 자동 열기 URL이 있으면43122로 맞춘다. 디버그 attach9229는 유지하며 실제 기동/중단점 수용은 사용자 결과와 구분한다.

Google 로그인을 사용하는 환경의 새 로컬 callback은 `http://127.0.0.1:43122/api/auth/google/callback`이다. 제공자 Console의 허용 URI도 일치해야 하며 실제 Console 작업은 이번에 수행하지 않는다. 현재 Google이 비활성이면 재활성화하거나 키를 만들지 않는다.

## 7. 위험·복구·승인 상태

주요 위험은 source/비추적 값·Origin·callback 불일치, 기존 탭/IDE override, 테스트의 잘못된 숫자 일괄 치환이다. 소유자별 최소 수정·정확한 선택 검사·소유 기동 gate로 줄인다. 실패 시 이번 공개 포트/URL 필드와 source만 owner가 되돌리고 비밀·DB·BOOT01 사용자 변경은 보존한다. 임의 포트 추가·DB 생성/초기화·다른 프로세스 종료로 해결하지 않는다.

**v1.0 구현 승인 완료 / 최종 push 미승인.** 승인 범위는 v1.0의 API43121·웹43122 및 프록시/Origin/callback/공개 env·관련 선별검증/문서, BOOT01 로컬 보존과 명시적 의존 분기다. 최종 push·외부 Console·실제 계정/DB 작업·QA 초과 실행은 포함하지 않는다.

근거: [IANA 포트 범위](https://www.iana.org/assignments/service-names-port-numbers)에서 dynamic/private는49152~65535로 구분한다. 후보는 이 범위 밖에서 현재 미사용으로 조회한 값이며 미등록/충돌 없음 보장은 아니다. [Google 공식 OAuth 안내](https://developers.google.com/identity/protocols/oauth2/web-server)의 정확한 redirect URI 일치 조건을 유지한다.

## 8. 구현·검증 결과 (2026-12-01)

API43121·웹/로컬 preview43122·프록시·Origin·Google callback 정합을 반영했다. 실제 `.env.app.dev`는 공개 API_PORT만 바꾸고 나머지 바이트·0600·소유자·inode를 보존했다. Google/Vite 실제 env는 없어 새로 만들지 않았다. 사용자 미추적 도구/skill 파일은 보존했다.

- backend build1회 PASS, 설정/보안 선택검사 최초1회 **12/12 PASS**. 정확한 명령/시각은 [backend 인계](../../backend/docs/dev04-local-ports.md)에 기록했다.
- frontend 프록시검사 최초1회 **2/2 PASS**, typecheck/build 각1회 PASS. 기존 Node patch engine·bundle 크기 경고는 오류와 구분했다.
- source 계약을 backend에서 동결한 뒤 frontend 구현을 인계했다. backend 사용량 중단에서 재개할 때 기존 성공 build를 재실행하지 않았고 선택검사만 이어갔다.
- QA 최초 HTTP 묶음 **4/4 PASS**, 직접API·웹프록시의 live/ready 모두200·정확한 health JSON. auto retry/redirect0, 소유자 중복HTTP0. [회차·독립 검토·기동/종료 기록](../../qa/reports/DEV04/runs.md) · [안전 결과](../../qa/reports/DEV04/health-proxy-1.json).
- frontend 최초 sandbox listen은 EPERM으로 실패했고 같은 원인에 권한 승인 후 기동했다. 이 준비 실패를 숨기지 않고 QA 기록에 별도로 남겼다. 실제 HTTP 묶음은 최초1회다.
- DB/schema/migration·계정·키·외부 Console·사용자 프로세스는 변경하지 않았다. 실제 IntelliJ·로그인/MFA·Google·사진 저장·브라우저 UI 수용은 미검증이다.

실제 변경은 추적 대상29개와 비추적 API_PORT 공개필드1개다. 소유 API PID26125는 정상 exit0·43121 해제, 웹 PID26168은 SIGTERM exit143·43122 해제를 확인했다. 종료 결과는 QA 기록에 연결했다. 원격 전송은 하지 않았다. 향후 push 요청 시 선행 BOOT01 `0aa04bc`와 이번 포트 변경 전체를 함께 제시하고 별도 승인받는다. 현재 포트 변경은 로컬 작업 파일 상태다.

역할별 사용량: [DEV04 로컬 런타임 기록](../usage/DEV04-token-usage.md). 전 역할 잠정치이며 합계·청구량은 산출하지 않는다.

## 9. 원격 반영 승인 (2026-12-01)

사용자가 “네 확인하였습니다. 푸쉬, PR, 머지까지 진행해주세요.”라고 명시 요청했다. 대상은 `origin=https://github.com/cheolho37773/space-hub.git`, head `feat/52-local-web-api-ports`, base `dev`다. 선행 BOOT01 커밋 `0aa04bc`와 이번 DEV04 변경29개 파일·승인/결과 문서가 전송 범위다. 사용자 미추적 도구/skill 파일·실제 환경파일은 제외한다. 원격 dev 추가 변경 없음과 기존 동일 PR 없음 확인 후 범위 지정 커밋·push·PR·병합을 진행한다. 검증/사용량은 §8의 기록을 재사용하며 전체 테스트를 반복하지 않는다. 과거 미승인/미전송 문구는 이 승인 전의 이력이다.

원격 실행 기록: BOOT01 `0aa04bc`와 DEV04 `c52dd41`을 작업 브랜치로 push 완료했다. [PR #53](https://github.com/cheolho37773/space-hub/pull/53)을 생성했으며 base=dev·head=c52dd41·MERGEABLE/CLEAN을 확인했다. dev 보호 비활성·적용 rules0·필수 검사0·리뷰 변경요청0을 조회했다. 이 전송 기록 문서 커밋도 같은 승인 범위로 push한 뒤 최종 head SHA를 확인해 merge commit 방식으로 병합한다. 최종 병합 여부·merge SHA의 원격 증거는 위 PR에 유지하고 사용자 완료 보고에 기록한다. 코드 검증 대상은 바뀌지 않았다.
