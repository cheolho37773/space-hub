# DEV02 개발 API3100 — backend 인계

기준: [PLAN-025 v1.0](../../docs/plans/PLAN-025-DEV02-development-api-port.md), 사용자 “PLAN-025 v1.0 DEV02 승인 (3100)”. 개발 API만 **http://127.0.0.1:3100**으로 변경했다. QA API3001/웹5174, 브라우저5173, debugger9229, DB15432/15433, Auth Origin/Google redirect5173은 그대로다. 다른 프로젝트3000에는 조회/요청·기동/종료를 하지 않았다.

F20 business source는 변경하지 않았다. F20 build1 뒤 포트 설정을 묶은 **누적 build2**가 최종 source/dist다. F20 단위/HTTP/migration의 최초 PASS는 재사용하고 전체 auth/Google/F20/CSRF01 suite를 반복하지 않았다.

## 실제 변경 파일

- `scripts/settings.mjs`: TARGETS.dev.apiPort=3100, test=3001 유지. strict host/target/상속값 충돌 검증을 유지한다.
- `src/modules/auth/auth.service.ts`: DEV_SESSION constructor의 포트 검증도 같은 TARGETS.dev.apiPort를 참조한다. 개발 MFA 정책/기한/Origin은 바꾸지 않았다.
- `.env.app.example`: 공개 예시3100/3001. **비추적 `.env.app.dev`는 API_PORT 숫자4바이트만3000→3100**으로 변경했다. 정규0600 파일 확인·동시 변경 확인 후 원본 prefix/suffix byte 동일성·writeback·0600을 검증했다. 다른 값/주석/줄바꿈/quotes를 보존했고 실제 비밀·hash는 출력/파일 복제하지 않았다. prepare는 재실행하지 않았다. `.env.google.*`/MFA/Auth 비밀 파일은 수정하지 않았다.
- `tests/config.test.ts`:3100 정상/옛3000·잘못된 host/target 거부·QA3001·상속 충돌·0600 유지 및 DB 없이 실제 AuthService DI constructor의 DEV_SESSION3100/옛3000 거절을 확인한다.
- `tests/dev01-policy.test.ts`, `dev01-boundaries.test.ts`: 정상 dev fixture만3100으로 맞추고3000 negative·밀리초3000/300000·Unicode 공백은 무차별 치환하지 않았다. DEV01 전체 경계 suite는 다시 실행하지 않았다.
- `scripts/lifecycle-check.mjs`: 기존 사용자용 lifecycle 도구도 TARGETS의 새 포트를 참조하도록 수정했다. **이번에 실행하지 않았다**(watch/debug 추가 compile·일반 startup DB정리를 피함).
- `docs/backend-development.md`: 현재 주소/Debug stop 안내만3100으로 갱신했다. 이전 기능 계획·기록의3000은 실행 당시 이력으로 보존한다.
- `scripts/dev02-readonly-api.mjs`: 아래 한정 검증용 harness. 제품 startup/lifecycle 코드는 변경하지 않았다.

## 실제 검증·회차

cwd `backend/`, 안전 증거 `.cache/DEV02/`. DEV02 설정/health는 각각 최초1회 PASS·실패0·성공 후 재실행0·자동 retry0이다. build는 이전 F20 회차를 이어 **누적2/3**이다.

| 범위 | 실제 명령 | 결과·증거 |
| --- | --- | --- |
| 설정1필드/권한 보존 | 전용 in-memory byte 편집/비교 | 2026-11-26T01:17:59.106Z, `env-port-change.json`, API_PORT만 변경/나머지 bytes 동일·0600 |
| F20 이후 build2 | `pnpm build` | 1회 추가 PASS/누적2, `build-cumulative-2.log`; settings.mjs도 dist에 복사 |
| config 선택1 | 아래 선택 명령 | 4 tests PASS, `config-selected-1.log` |
| read-only3100 bind1 | `node scripts/dev02-readonly-api.mjs` | 실제 AppModule/dev runtimeConfig·127.0.0.1:3100 listen PASS, `bind-1.log` |
| health1 | `curl --silent --show-error --max-time 8 --output /dev/null --write-out '%{http_code}\n' http://127.0.0.1:3100/api/health/ready` | 정확1회200, `health-1.status` |
| owner 종료 | `kill -TERM 57889` | 앱 close/Prisma disconnect 후 exit0,3100 listener없음 확인 |

```sh
node --test --test-name-pattern='configuration|private environment contract' dist/tests/config.test.js dist/tests/dev01-policy.test.js
```

선택 테스트는 정상 dev3100·test3001, old3000 거절·다른 host/DB/role/schema/target·inherited API_PORT3000 충돌 거절,0600, DEV_SESSION opt-in/test failclosed를 검사했다. DB provider는 constructor에서만 쓰는 빈 DI 대역이며 실제 DB 접근은 없다. 기존 정상 DEV01 fixture 수정은 build에 포함됐지만 전체 guard/transaction 검증을 반복하지 않았다. source/new harness 문법·관련 공백/문서 링크 검사도 확인했다.

### read-only 실제 기동의 한계

일반 AppModule의 기존 GoogleAuthService.onModuleInit는 OAuth enabled 여부와 별개로 browser.cleanup DB정리와60초 timer를 실행한다. DEV02의 “dev 쓰기0” 조건을 위해 **harness에서만 GoogleAuthService provider를 빈 lifecycle 대역으로 override**했다. 제품의 정상 startup 코드를 바꾸거나 일반 start dev를 실행하지 않았다.

harness는 변경된 **dist/settings와 실제 `.env.app.dev`의 runtimeConfig/PrismaService**를 사용하되 Auth/MFA/Google config는 합성값을 명시 주입했다. 실제 Auth/MFA/Google 키 파일은 로드하지 않았다. 다른 provider의 startup write/timer가 없음을 코드로 확인했고, middleware는 GET `/api/health/ready`만 허용하여 다른 요청은 차단했다. 실제 요청은 해당 health1회뿐이며 foundation 표식 SELECT만 수행했다. 회원 로그인/세션·throttle·dev 쓰기/삭제·DB migration/Docker 작업은0이다.

따라서 증거는 **실제3100 bind/dev DB readiness/read-only AppModule 구성**이다. 일반 start dev 전체 인증/Google/lifecycle 기동 또는 사용자 IntelliJ 수용이 완료됐다는 뜻이 아니다.

### 실제 소유 서비스

시작 전3100 lsof 결과를 별도 도구 호출로 회수해 출력0/exit1을 확인하고, **다음 호출**에서만 harness를 시작했다. bind PID **57889**, exec session **31471**, cwd `/Users/jason/sourceCode/space-hub/backend`, command `node scripts/dev02-readonly-api.mjs`를 확인했다. health200 후 그 PID만 SIGTERM으로 종료했다. 2026-11-26T01:20:25Z 확인 시3100 listener가 없고 session exit0이었다. 재시작/추가 health는 하지 않았다.

F20 ordinary test API는 **PID49455/wrapper49453/session4212·3001 그대로** 유지했다. 불필요한 재시작/추가 요청을 하지 않았다. 이 프로세스는 F20 build1 기동 당시의 동일 business source를 사용하며, DEV02의 dev 설정/constructor 분기 변경은 test target에 영향을 주지 않는다. 이후 fixture/API가 읽는 최종 dist는 누적 build2다.

## 현재 실행·후속

frontend가 다음 직렬 단계에서 dev/preview proxy를3100으로 맞추고 QA3001을 유지한다. backend DB·포트 설정은 완료됐으며3100은 소유 harness 종료로 비어 있다. 사용자 IntelliJ는 기존 backend `start:dev` 또는 `start:debug`를 직접 실행하면 wrapper가 새 `.env.app.dev`를 읽는다. 오래된 IntelliJ/API_PORT 환경 override가3000이면 제거하거나3100으로 고친다. debugger는9229, 브라우저는5173 그대로다.

다른 프로젝트3000은 유지한다. frontend proxy 변경·독립 QA 뒤 사용자가 실제 IntelliJ 연결을 확인하며, 성공 전 DEV02 전체 수용으로 표시하지 않는다. F20 공간/삭제 UI 수용과 실제 개발 startup에서의 기존 cleanup은 사용자 단계다. 독립 회차 원본은 `qa/reports/DEV02/runs.md`이고 같은 F20 build는 링크로 참조해 중복 집계하지 않는다. Git/새 패키지/키/별도 사용량 수집은0이다.

후속 F20 QA의 API 사용 종료 뒤 ordinary3001도 backend owner가 정상 종료했다([F20 서비스 정리](f20-spaces-and-deletion.md#서비스-상태)). 이는 위 DEV02 검증 당시 QA3001을 재시작하지 않은 이력과 구분한다. DEV02의3100 harness는 이미 정리됐으며 실제 사용자 IntelliJ 수용 대기는 그대로다.
