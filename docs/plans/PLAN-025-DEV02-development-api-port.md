# PLAN-025 — DEV02 개발 API 포트3100 변경

버전 **v1.0** · 작성일 **2026-11-26 KST** · 작성자 orchestrator · 상태 **IN_PROGRESS**

승인 기록: 2026-11-26 사용자 **“PLAN-025 v1.0 DEV02 승인 (3100)”** 선택을 수신해 이 버전 전체를 승인받았다. F20 backend 동결/검증 결과를 회수한 뒤 같은 담당자가 DEV02 backend 포트를 먼저 수정하고, frontend가 F20 UI와 프록시 변경을 함께 반영해 중복 build를 피한다. QA는 같은 실행의 중복 집계 없이 원본 간 참조를 남긴다.

## 1. 요청·근거

사용자는 3000을 사용하는 다른 프로젝트를 유지하고 **“space-hub 개발 포트를 변경하고 싶습니다”**라고 선택했다. 현재 backend `scripts/settings.mjs`는 dev API_PORT=3000/test=3001을 엄격하게 고정하고, frontend `config/proxy.ts`도 개발/preview는3000·QA는3001만 허용한다. 환경값 하나만 바꾸면 기존 guard에 의해 실행이 차단되므로 두 역할의 기준을 함께 수정해야 한다.

권장 새 개발 API는 **http://127.0.0.1:3100**이다. 계획 조사 시 read-only listener 조회에서3100 출력은 없었지만 예약된 포트는 아니므로 실행 직전 다시 확인한다. 브라우저5173·디버그9229·QA API3001/웹5174·DB15432/15433은 그대로다. 기존 다른 프로젝트3000은 조회/종료/설정 변경하지 않는다. 사용자 상세 승인 전 코드/설정·실행은 하지 않는다.

## 2. 변경·인계

| 담당 | 모델·경계·작업 |
| --- | --- |
| root | docs/**: 현재 실행·환경·수동 확인 안내와 이 계획/승인·판정 갱신. 기존 기능 계획/QA의 과거3000 기록은 실행 당시 이력으로 보존 |
| backend_f08_resume | 기존 GPT-6.1 Sol high·backend/**만: TARGETS.dev.apiPort=3100·관련 dev 기준 테스트/실행 문서·비추적 `.env.app.dev`의 API_PORT만 변경 |
| frontend_f08_resume | 기존 GPT-6.1 Sol medium·frontend/**만: development/production preview 프록시의 로컬 API 대상3100·관련 proxy 테스트/예시/현재 개발 문서. QA는3001 |
| qa_f08 | 기존 GPT-6.1 Sol high·qa/**만: loopback3100 개발 바인딩/프록시와3001 QA 고정의 추가 검증·증거. F20 필수 검증과 중복하지 않음 |

작업은 backend→frontend→QA 직렬이다. 같은 파일은 활성 작성자1명만 수정한다. F20 서비스/계약 구현과 겹치면 같은 담당자에게 묶고 source 동결/인계를 구분한다. F20의 DB/공간/삭제 동작은 변경하지 않는다. 예상 수동파일10~15개이며 전체 팀/별도 리뷰 에이전트를 늘리지 않는다.

backend `.env.app.dev`는 실제 비밀을 출력하지 않고 API_PORT 한 필드만 수정하며 나머지값·권한0600을 보존한다. prepare 재실행·비밀번호 재발급·`.env` 전체 덮어쓰기는 하지 않는다. 실제 frontend 비추적 환경에 API_PROXY_TARGET이 설정돼 있으면 그 키만3100으로 맞추고 다른 값을 보존한다. 추가 비밀·새 설정 키·패키지는 없다. inherited API_PORT/수동 IntelliJ override가3000이면3100으로 바꾸거나 제거하도록 안내하고 엄격한 충돌 검증을 유지한다.

브라우저는 기존 상대 `/api`를 계속 사용한다. Origin5173·쿠키/세션·Google redirect5173의/api 경로·OAuth secret·Slack 설정은 바꾸지 않는다. production 모드는 현재 로컬 Vite preview 계약만3100으로 변경하며 공개 배포 포트를 정하는 것이 아니다.

## 3. 검증·실행 범위

- 기존 설정/프록시 테스트의 실제 파일을 확인하고 dev 정상3100/옛3000거절·임의host/타깃거절·QA3001유지를 한정 검증한다. 단순 문자열 전체 치환으로 negative case의 의미를 바꾸지 않는다.
- backend build는 변경된 settings가 dist에 복사되므로1회 필요하다. F20 build1을 회수해 그 이후 build2로 기록하며 새 계획 이름으로 같은 빌드 누적을 초기화하지 않는다. 전체 F20/인증 테스트는 반복하지 않고 관련 설정 테스트만 실행한다.
- frontend 타입/proxy 선택 검사와 실제 개발 프록시 설정 확인을 한정 수행한다. F20 UI build에 함께 반영할 수 있으면 따로 중복 build하지 않는다. QA3001/5174 서비스의 target은 바꾸지 않는다.
- 소유 개발3100 서버를 별도로 준비해 실제 listen·최소 health1회를 검증한 뒤 owner가 종료한다. health/readiness 외 실제 회원 로그인·dev DB 쓰기·삭제는 하지 않는다. 브라우저/프록시 검증도 소유 서버/합성 대역으로 한정한다. 다른 프로젝트3000에는 테스트 요청도 보내지 않는다.
- 사용자 IntelliJ Run/Debug가 backend 새 설정과 frontend `/api` 프록시로 정상 연결되는지 수동 확인한 뒤 완료한다. 기존 사용자 프로세스의 종료/기동은 사용자가 수행하며 에이전트는 명령만 안내한다.

실제 명령은 기존 `pnpm build`·해당 `dist/tests/config.test.js` 등 존재하는 선택 파일·frontend `tests/proxy.test.ts` 기준으로 담당자가 확인한다. 실행 전 수정 후보들의 dev 포트 의존성을 검색하고 관련 검증만 묶는다. 설치/DB migration·Docker·실제 데이터 삭제는 없다.

회차 원본은 `qa/reports/DEV02/runs.md`로 QA가 기록하고 F20과 같은 실행은 링크로 참조해 중복 집계하지 않는다. 각 동일 검증 최초 실패 포함3회·자동retry0·성공종료·4차 이상 별도 승인이다. 신규 source가 바뀐 검증 범위만 실행하고 F20/API의 통과 결과는 재사용한다.

## 4. 위험·복구·승인 요청

위험은 runtime guard/비추적 환경/proxy의 포트 불일치와 오래된 IntelliJ override다. 세 기준과 실제 준비를 함께 확인한다.3100이 사용 중이면 다른 프로세스를 종료하거나 임의 포트로 이동하지 않고 보고한다. 복구는 이번 포트 관련 소유 변경만 대상으로 하며 F20/다른 사용자 변경·DB·다른 프로젝트는 건드리지 않는다.

OPS04 경계 충돌로 독립 정량 사용량은 집계하지 않고 `.cache/usage/DEV02/analysis.md`에 F20과 중복 실행을 피한 실제 조치/회차만 기록한다. raw 로그/비밀 수집·외부 전송·토큰 추정은 하지 않는다.

**승인 범위: PLAN-025 v1.0 DEV02, space-hub 개발 API3000→3100과 프록시/환경/문서·한정 검증.** 실제 승인 발언은 위 기록과 같다. F20은 기존 test3001/QA5174로 계속 진행한다. 이 승인은 Git stage/commit/push·사용자/다른 프로젝트 프로세스 조작·DB 변경/삭제·QA 초과 실행을 포함하지 않는다.

## 5. 실행 인계

[backend 최종 인계](../../backend/docs/dev02-api-port.md): dev 설정3100·기존 DEV_SESSION guard의 같은 기준·관련 정상 fixture/negative3000을 맞췄다. `.env.app.dev`는API_PORT4바이트만 수정하고 나머지 bytes/0600 권한을 보존했다. F20 이후 누적 build2·선택 config4건 최초1회가 PASS했으며 F20/인증 전체 검사는 반복하지 않았다.

정상 AppModule startup의 기존 Google lifecycle은 DB cleanup/timer를 실행하므로 **검증 harness에서만** 이 provider를 override하고 합성 인증 설정을 주입했다. 실제 dev runtimeConfig/Prisma·AppModule의3100 listen과readiness GET1회200은 확인했으나, 일반 startdev 전체 인증/Google 기동 성공으로 표시하지 않는다. 비health 요청 차단·dev쓰기0, 소유PID57889/exec31471은 SIGTERM/exit0으로 종료했고3100 listener없음을 확인했다. 기존 F20 QA3001은 재시작하지 않았다. 실제 IntelliJ·frontend proxy/독립 확인은 아직 대기다.

[frontend 인계](../../frontend/docs/dev02-api-port.md): development/production 로컬 preview의 target3100, QA3001을 고정하고 proxy 선택2건이 포함된 F20 공동 선택12건·타입·build를 각각 최초1회 통과했다. 별도 build/전체 suite는 추가하지 않았다. 비추적 override 수정 대상은0이었다. [사용자 확인 안내](../f20-dev02-intellij-check.md)에 따라 실제 IntelliJ와5173→3100 연결 수용을 요청했으며 독립 QA/사용자 수용은 아직 대기다.

독립 확인: [DEV02 QA 원본](../../qa/reports/DEV02/runs.md)에 frontend loadEnv→strict proxy의 development/preview3100·QA3001, backend wrapper→loadTargetEnv→TARGETS/runtime 연결을 정적 검토한 결과를 기록했다. owner config/bind/health의 실제 PASS는 재사용하고3100/다른 프로젝트3000에 추가 요청하지 않았다. F20 UI 초점/촬영의 추가 회차는 DEV02 재검증으로 중복 집계하지 않는다. 소유 서버는 모두 정리됐으며 **구현/한정 QA 완료·실제 IntelliJ 사용자 수용 대기**다.
