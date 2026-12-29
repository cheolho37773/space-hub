# DEV04 로컬 개발 포트·Origin 인계

기준: [PLAN-031 v1.0](../../docs/plans/PLAN-031-DEV04-local-web-api-ports.md), 이슈 #52. 기존 경로 `/Users/jason/IdeaProjects/toy_project/space-hub/backend`와 `feat/52-local-web-api-ports`에서 진행한다. BOOT01 helper·최초 운영자 트랜잭션·공용 DB·기존 비밀은 보존한다.

| 항목 | 현재 계약 |
| --- | --- |
| 개발 API | `http://127.0.0.1:43121` |
| 개발 웹·허용 쓰기 Origin | `http://127.0.0.1:43122` |
| 개발 Google callback | `http://127.0.0.1:43122/api/auth/google/callback` |
| QA API·웹 | 기존 `127.0.0.1:3001` / `127.0.0.1:5174` |
| debugger·공용 DB | 기존 `127.0.0.1:9229` / `127.0.0.1:15432` |

dev runtime은 구형3100·다른 host·QA API 혼용을 거절한다. AuthSecurity와 Google 설정/생성자는 새 웹 Origin/callback만 허용하고 구형5173·다른 host·QA callback 혼용을 거절한다. F06/CSRF/F09의 test target에서5173을 거절하는 기존 사례와3000 negative·시간 상수는 보존했다. 실제 Google 인증·외부 Console은 변경하거나 검증하지 않았다. 향후 활성 Google OAuth를 사용한다면 Console의 허용 redirect URI도 사용자가 별도로 정합해야 한다.

## 환경파일 보존

실제 `.env.app.dev`는0600·regular/no-symlink·소유자·inode·동시 변경을 확인한 뒤 **API_PORT 한 필드만** 변경했다. 나머지 바이트·권한·소유자·inode 보존을 메모리 비교로 확인했으며 실제 값·전체 파일·해시는 출력/복제하지 않았다. `.env.google.dev`는 수정 직전에도 없어 새로 만들지 않았다. DB URL·auth/MFA/photo/bootstrap 비밀과 다른 환경파일은 수정하지 않았다.

## 소유 health-only smoke 준비

기존 `scripts/dev02-readonly-api.mjs`를43121/43122 계약으로 갱신했다. 오케스트레이터의 소유 기동 요청 후 backend가 빈 포트 gate를 직접 확인하고 별도 명령으로 시작한다. HTTP 요청은 QA의 한정 묶음에 맡긴다. 준비 명령은 backend cwd의 다음 명령이다.

```sh
node scripts/dev02-readonly-api.mjs
```

소스 gate: harness는 실제 auth/MFA/Google/photo 키를 읽지 않고 합성 비활성 설정을 사용한다. GoogleAuthService와 PhotoStorageService를 이 harness에서만 대체하여 startup cleanup·주기 worker·사진 파일 작업을 실행하지 않는다. 제품 일반 앱은 바꾸지 않았다. HTTP는 정확한 GET `/api/health/live`, `/api/health/ready`만 허용하며 다른 경로/메서드는404로 막는다. live는 생존 응답이고 ready는 기존 앱 권한으로 F02 표식만 읽는다. 새 계정·세션·표식·schema를 만들지 않는다.

시작 로그의 `DEV02_READONLY_BOUND` 이벤트 이름은 기존 것을 유지한다. 현재 port/cwd/PID·두 lifecycle 대체 boolean·비health 차단 boolean을 인계한 뒤 종료 책임도 함께 넘긴다. 사용자43121 점유나 구형3100/5173·다른 프로젝트 프로세스를 종료하지 않는다. 자신이 시작한 정확한 PID만 소유 확인 후 SIGTERM으로 정리한다. 실제 smoke 결과는 [DEV04 QA 기록](../../qa/reports/DEV04/runs.md)을 따른다.

소유 기동·종료 기록:43121 LISTEN 사전 조회는 출력0/exit1이었다. 별도 승인 명령으로 기동한 PID **26125**, exec session **76079**, cwd는 위 backend 경로다. 바인딩 로그에서 Google cleanup/사진 lifecycle 대체·비health 차단은 모두true, 실제 auth 키 로딩은false였다. backend의 HTTP 요청은0이며 QA에 요청 묶음을 인계했다. QA의 직접 API·웹 proxy live/ready **4요청 모두200 PASS** 결과를 오케스트레이터에게12:46:49Z 기준으로 인계받았다. 그 뒤 실제 command/cwd/43121 소유를 다시 확인하고 해당 PID만 SIGTERM으로 종료했다. session에서 `DEV02_READONLY_STOPPED` / exit0을 회수했고,43121 LISTEN 조회 출력0/exit1로 해제를 확인했다(종료 결과 관측2026-12-01 12:48:32Z). 추가 HTTP·DB 검증이나 다른 프로세스 조작은 없었다. smoke 결과의 원본은 위 QA 기록이다.

## 검증·IntelliJ 인계

backend source build1회와 변경된 설정/생성자·Origin/CSRF·선택 fixture 경계만 묶어1회 검사했다. 전체 F05/F12/F21·실제 DB/API/Google 인증 QA는 실행하지 않았다.

```sh
node scripts/backend.mjs build
node scripts/backend.mjs test \
  '--test-name-pattern=^(configuration:|private environment contract:|DEV02 configuration|DEV04 |F06 auth settings|F06 CSRF binds|CSRF01 missing malformed|CSRF01 strict mismatch|DEV01 configuration|DEV01 AuthService DI|DEV03 configuration|DEV03 manual config)' \
  dist/tests/config.test.js tests/f06-settings.test.mjs \
  dist/tests/f06.test.js dist/tests/csrf01.test.js \
  dist/tests/dev01-policy.test.js dist/tests/dev03-resource-rate.test.js
```

실행 결과(2026-12-01 UTC): build1은06:20:54 시작·06:20:59 결과 관측으로 exit0이었다. 중단 후 이어서 선택묶음1을12:42:54 시작·12:43:01 결과 관측해 **12/12 PASS**, 실패0·재실행0을 확인했다(러너1090.653ms). dev API/Origin/Google callback 정상·구형값/QA/다른 host 거절·F06/CSRF 및 dev01/dev03 설정/생성자 경계를 포함했다. Google authorization URL은 로컬 생성만 했고 외부 요청은 없었다. private-file 검사는 backend 내부 임시 합성 파일만 만들고 정리했다. 실제 환경파일·DB·계정·서비스는 이 검증에서 변경하지 않았다. 소유 smoke는 별도 단계이며 실제 결과는 QA 기록에 남긴다.

IntelliJ의 기존 사용자 Run은 사용자가 Stop/Run한다. backend package.json과 cwd는 기존 프로젝트 경로의 backend, script는 `start:dev` 또는 빌드 후 `start:debug`다. 프론트엔드는 새 웹43122를 열고 API43121 프록시를 사용한다. 이전 탭5173에서 쓰기 요청을 보내지 않는다. debugger9229의 Attach 설정은 유지한다. 이 health-only 검증을 실제 로그인·MFA·Google·사진 저장·IntelliJ 중단점 수용으로 확대하지 않는다.
