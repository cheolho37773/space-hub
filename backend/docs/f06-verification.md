# F06 backend 개발 검증 인계

작성자 `/root/backend_f06` · 승인 `PLAN-007 v1.0` · 2026-11-18 KST. QA 원본은 `qa/reports/F06/runs.md`로 오케스트레이터/QA에 인계하며 아래는 backend 실행 증거 요약이다. 자동 재시도0. frontend/qa/공통 문서에 쓰지 않았다.

| 검증 범위 | 회차 | 실제 명령(cwd backend) | 실제 결과 |
| --- | --- | --- | --- |
| 생성 client | 1 | `node scripts/db.mjs generate dev` | PASS, Prisma7 생성. DB 변경 없음 |
| F06 build | 1 | `node scripts/backend.mjs build` | FAIL TS2352: Guard 단위 fixture를 AuthService로 직접 단언. 민감 값 없음 |
| F06 build | 2 | 같은 명령 | PASS. 테스트 fixture 단언을 `as unknown as AuthService`로 한정 수정 |
| F06 단위·관련 HTTP | 1 | `node scripts/backend.mjs test dist/tests/f06.test.js tests/f06-settings.test.mjs dist/tests/http.test.js` | PASS 6/6. CSRF/Origin/Cookie, 세션/유휴/철회·버전, Guard/MFA, auth HTTP 실패안전/no-store, 기존 HTTP 로그/파서 회귀, auth 설정 |
| test migration | 1 | `node scripts/db.mjs deploy test` | FAIL DB 적용 전 보호검사: Docker daemon 미준비. 이 실패도 보수적으로1회 집계 |
| test auth 비밀 | 1 | `node scripts/auth-prepare.mjs test` | PASS, 신규0600 파일 생성·값 비출력 |
| 환경 읽기 진단 | — | Prisma migrate status, `node scripts/local-db.mjs status test` | Docker version 실패 및15433 미접속. 자동 재실행 없이 root에 보고 |
| Docker 복구 진단 | — | root의 Docker 앱 시작 후 `node scripts/local-db.mjs check` | PASS Engine29.9.2/Compose5.6.1, 기존 양 target 설정·소유권·포트 검사 통과 |
| test DB 시작 | 1 | `node scripts/local-db.mjs up test` | PASS 기존 named volume 보존·healthy, dev 미실행 |
| test migration | 2 | `node scripts/db.mjs deploy test` | PASS F01 표식 보존, 신규 F06 schema 적용 |
| F06 build | 3 | `node scripts/backend.mjs build` | PASS. 앞선 python 편집에 backend cwd를 중복하여 파일을 찾지 못했고 편집은 미실행. 다음 build는 불필요한 기존 코드 재검증이 됐음. 신규 auth-settings는 포함되나 이후 User→Session 잠금 변경은 미포함 |

동일 build 범위를 보수적으로3회로 집계해, 그 후 잠금 순서를 명시한 소스 변경의 build4회와 최신 API 검증/서비스 시작을 멈췄다. root가 사용자 **“추가 빌드 1회 승인 (권장)”** 답변을 전달한 뒤에만 아래4회를 실행했다. 승인 전 부가 재컴파일·API 검증을 실행하지 않았다.

최초 build 실패 원인은 제품 인증 코드가 아닌 테스트 더블의 불완전 타입 단언이다. 수정은 테스트 더블 경계에서 unknown을 거쳤고2회에 통과했다. 이후 cwd 오류는 backend 명령에서 `backend/` 접두 경로를 재사용한 것이며 source 파일 쓰기 전에 실패했다. 예방: exec의 cwd와 파일 상대 경로를 일치시키고 선행 편집 실패 뒤 후속 build를 같은 명령으로 계속 실행하지 않는다.

잠금 변경: actor의 User→Session을 별도 잠금으로 명시했다. login은 이전/새 사용자 ID를 정렬해 선잠금하고, Credential의 commit을 User authVersion trigger에서 직렬화하므로 Credential 행 잠금을 추가하지 않는다. Credential UPDATE→trigger User와의 역순 잠금을 막는다. 최신 소스는 아래 build4회와 실제 HTTP smoke로 검증했다.

| 추가/후속 검증 범위 | 누적 회차 | 명령(cwd backend) | 결과 |
| --- | --- | --- | --- |
| 추가 승인 build | 4, 승인 추가1회 | `node scripts/backend.mjs build` | PASS, 최신 잠금 순서 포함. 기존 tracked Prisma 파일의 생성 주석 공백만 내용 불변 정리 |
| F06 잠금 영향 단위·HTTP | 2 | `node scripts/backend.mjs test --test-name-pattern=F06 dist/tests/f06.test.js` | PASS4/4. 설정/기존 HTTP 전체는 반복하지 않음 |
| 실제 DB fixture snapshot | 1 | `node scripts/f06-qa-driver.mjs snapshot test` | PASS 소유권·F01/F02/F05 표식. 앞선 dispatch 전 abort는 실행0 |
| 실제 HTTP smoke | 1 | `node scripts/f06-qa-driver.mjs smoke test` | PASS 운영자 login/me/logout, 합성 회전/hash-only/상태 복원 철회/idle 만료/SELF_ONLY·cleanup |
| auth 설정 검증 | 2 | `node scripts/backend.mjs test tests/f06-settings.test.mjs` | PASS1/1. cwd 경로 편집 실패 후 기존 검사가 불필요하게 반복됐음을 집계 |
| auth 설정·launcher 충돌 거절 | 3 | 같은 명령 | PASS2/2. launcher가 child환경 정리 전에 AUTH 충돌을 검사하도록 보완. 직접 mjs 수정으로 추가build 없음 |
| diff 공백 검토 | 2 | `git diff --check -- backend` | PASS. 최초 검사 실패는 Prisma 표준 주석 공백이며 기존 tracked 생성물만 내용 불변 정리 |
| 비밀/로그 읽기 검토 | 1 | 값 비출력 Node 검사 | PASS test auth0600/Git 제외·auth secret/기존 test password 로그 비노출·민감 레이블 비노출 |

QA API: `127.0.0.1:3001`, 최초 PID27459/exec세션99336 → 지속성 시나리오의 재시작 후 PID36654/exec세션57870 → **QA 종료 후 2026-11-18T02:31:22.378Z 정리 완료**, cwd `/Users/jason/sourceCode/space-hub/backend`, 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/f06/api-test.log`. backend가 시작·종료했다. 최초 기존3001 listener가 없어서 종료한 프로세스는 없었다. `services.owner`라는 별도 파일은 존재하지 않으며 root가 역할별 관리 인계 의미였다고 정정했다.

당시 미실행이었던 실제 DB 경합/독립 보안 QA와 dev migration·auth 준비는 아래 후속 인계로 완료됐다. **사용자 IntelliJ 로그인·새로고침·로그아웃 수동 확인은 대기**다. F05 bootstrap 재실행·운영자 변경 없음. 사용자 dev3000/9229 종료·commit/push 없음. typecheck 별도 실행은 하지 않았고 build의 실제 tsc 타입 검사를 재사용했다.

동일 cwd 경로 접두 실수가 두 번 발생해 두 번째부터 편집을 절대경로 `apply_patch`로 전환했다. 선행 편집과 검증을 분리 호출해 편집 성공을 확인한 다음에만 검증한다. 설정 검사도 보수적으로3회에서 종료했다.

독립 QA 지원: `f06-qa-fixture.mjs`에 own-user 고정 `nearAbsolute`와 read-only `ipBudget`/`runtimePrivileges`를 추가했다. 2026-11-18T02:30Z 창 종료 전 최초1회 read-only probe PASS: IP count21/remaining79, app identity·bootstrap read/update 거절·metadata read 거절·schema create 거절·session SELECT/INSERT/UPDATE 및 DELETE 거절·throttle4DML 모두 true. 원문 키/비밀/세션/개인정보는 출력하지 않았다. build/설정 검사는 반복하지 않았다. `nearAbsolute` 실제 실행은 QA가 AC02 시나리오 첫 실행에서 검증한다.

QA 재시작 지속성 지원: `/root/qa_f06`가 test 합성세션을 메모리에 준비하고 API 호출을 중단했다고 알린 뒤, backend가 기존 소유 PID27459의 cwd/listener를 lsof로 재확인하고 해당 PID만 TERM했다. `ps` 읽기는 sandbox에서 거절돼 lsof와 기존 자체 시작 기록을 사용했다. 동일 test 시작 명령/설정·기존 로그 append로 1회 재시작해 PID36654/세션57870을 확보했다. listener3001 및 `/api/health/ready`200을 최초1회 확인하고 QA에 재개 신호를 전달했다. build/설정검사 재실행0, dev 프로세스 미접촉. 세션 지속성 최종 판정은 QA 원본에 기록한다.

## 독립 QA 성공 후 dev 적용·서비스 정리

root와 [QA 원본](../../qa/reports/F06/runs.md)의 독립 자동 QA PASS/미해결 제품 결함0을 확인한 뒤 dev에만 아래 후속을 실행했다. root 지시로 기존 소유 QA API만 종료했고 사용자3000/9229 프로세스는 시작·종료·재시작하지 않았다.

| 범위 | 회차 | 실제 실행 | 결과/시점 |
| --- | --- | --- | --- |
| dev 소유권/준비 읽기 | 최초1회 | `node scripts/local-db.mjs status dev` | 기존 container running/healthy·15432 loopback·named volume·network 보존 확인, up 불필요 |
| dev migration | 최초1회 | 안전한 Node wrapper 내 `node scripts/db.mjs deploy dev` | PASS, F01 표식 보존 |
| dev auth 준비 | 최초1회 | 같은 wrapper 내 `node scripts/auth-prepare.mjs dev` | PASS, 신규0600 파일·비밀 비출력 |
| dev 보존/비밀/권한 확인 | 최초1회 | migration 전후 snapshot과 read-only privilege/파일 검사 | `F06_DEV_READY`, **2026-11-18T02:30:56.652Z**, 아래13개 boolean 모두 true |
| QA API 정리 | 최초1회 | lsof로 PID36654 cwd/3001 listener 소유 재확인 → `kill -TERM 36654` → listener 부재 확인 | `F06_QA_API_STOPPED`, **2026-11-18T02:31:22.378Z**, listenerAbsent=true |

13개 검증 결과: migration, authPrepared, existingF05DataPreserved, f02Preserved, authTargetsDistinct, authFiles0600, bootstrapFiles0600, authGitIgnored, authUntracked, dockerEnvExcluded, devTestDatabasesDistinct, bootstrapCredentialsDistinct, runtimePrivilegesPreserved. 기존 F05 users/credentials/security events/bootstrap의 전후 JSON을 메모리에서만 비교했고 동일했다. 새 authVersion 열만 비교에서 제외했다. F01/F02 표식을 전후 확인했으며 runtime의 bootstrap read/update·migration metadata read·schema create 차단, 신규 session SELECT/INSERT/UPDATE·DELETE차단 및 throttle4DML을 확인했다. 자격/PHC/비밀/세션 값은 stdout·파일로 저장하지 않았다.

추가 build/설정검사0, bootstrap 재실행/DB reset0, test throttle 카운터 삭제0. test IP100 소진은 QA가 기록한02:30Z 창 종료 상태로 두었으며 추가 로그인 검사를 실행하지 않았다. dev API 자동 시작은 하지 않았다.

사용자 IntelliJ 준비: backend 작업 폴더에서 기존 `pnpm start:dev` 또는 `pnpm start:debug`, frontend의 기존 dev 실행으로 `http://127.0.0.1:5173`에 접속한다. 기존 비추적 `backend/.env.bootstrap.dev`의 dev 로그인 이메일/비밀번호를 사용해 로그인→새로고침→로그아웃을 수동 확인한다. bootstrap CLI를 다시 실행하지 않는다. 로그인 성공은 운영자 MFA 완료가 아니며 F17 전 관리 Guard는 차단된다. 이 수동 AC08은 아직 사용자 확인 대기다.
