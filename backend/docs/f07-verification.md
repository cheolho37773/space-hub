# F07 backend 개발 검증 인계

작성자 `/root/backend_f06` · 모델 GPT-6.1 Sol/high · 승인 `PLAN-008 v1.0 F07` · 2026-11-18 KST. 변경은 backend 안에서만 수행했고 사용량은 root만 수집한다. 상세 독립 판정/누적 회차 원본은 `qa/reports/F07/runs.md`다.

## 범위·기존 결과 재사용

F07 신규 policy/blocklist/service/signup endpoint와 기존 auth 익명 확인/최소 throttle 일반화·고정 오류 처리, 고지 reason 한 값의 CHECK 추가 migration, 선택 단위/HTTP·test fixture/driver·역할 문서가 변경 대상이다. schema/client/잠금 파일/의존성/비밀 변경0. 기존 F06 로그인 domain/한도/이메일성공reset은 유지한다.

F06 build4회 추가승인/설정검사3회 성공 기록은 그대로 유지하고 F06 전체 검사는 재실행하지 않았다. 이번 build는 F07 변경 코드의 새 통합 컴파일 범위다. tsc build가 타입 검사도 수행해 별도 typecheck를 반복하지 않았다. 자동retry0.

## 실제 실행·회차

cwd는 별도 표기가 없으면 `backend`다. 편집은 절대경로 apply_patch로 수행하고 완료를 확인한 다음 별도 명령으로 검증했다.

| 범위 | 회차 | 실제 명령 | 결과 |
| --- | --- | --- | --- |
| F07 통합 build | 1/3 | `node scripts/backend.mjs build` | PASS. 신규 service/controller/policy/test 컴파일·타입 검사 |
| F07 정책/원자성/분리/HTTP | 1/3 | `node scripts/backend.mjs test dist/tests/f07.test.js` | PASS4/4. code-point14/15/128/129·Unicode/공백원문·blocklist/NUL/surrogate·부서/notice/주입, transaction rollback 모의·UNIQUE 모의409, signup3/10/login5/100 domain분리·인증중가입 idle불변, HTTP201/noCookie/고정400/409/503/파서/no-store·safe log |
| test migration·보존 | 1/3 | 안전 Node wrapper 안 `node scripts/db.mjs deploy test` | FAIL migration 단계. 원문 오류코드 미수집, 기존 데이터 변경은 시작되지 않음 |
| 실패 읽기 진단 | — | migration 디렉터리 목록·Prisma migrate status | 자체 이전 timestamp의 빈 migration 디렉터리 잔존·pending 상태 확인. status는1이나 고정P코드 없음 |
| 최소 수정 | — | 자체생성 디렉터리의 항목0 확인 후 rmdir | `20261118040000_f07_signup_notice` 빈 디렉터리만 제거. 기존 migration/파일 삭제0 |
| test migration·보존·CHECK | 2/3 | `node scripts/f07-migration-check.mjs test` | **PASS 2026-11-18T03:33:36.094Z**. F01/F02·F05/F06 기존 user/credential/event/bootstrap·runtime grant 전후 동일, CHECK validated·허용/금지7개 rollback probe·cleanup PASS |
| 실제 test signup 최소 smoke | 1/3 | `node scripts/f07-qa-driver.mjs smoke test` | PASS. signup1회→PENDING/MEMBER·hash원문일치·event·부서공백생략·세션미발급→F06 SELF_ONLY login→인증중signup409·이전session/idle보존→logout·소유합성cleanup |
| 문서/로그 읽기 검토 | 문서2/3, 로그1/3 | 두 F07 문서 local link/code block 검사·실제 로그 key allowlist | PASS. 문서1회는 QA 원본 생성 전 링크1건 미존재→미래 경로를 코드문자열로 표기→2회 누락0/불균형0. 로그는 기존 고정 schema만 사용 |

원자 transaction 실패/DB 장애503는 모의다. 실제 DB에서는 정상 commit·credential/event/UNIQUE 기반·새 CHECK 경계/rollback probe를 확인했다. 실제 동시 UNIQUE/호출 한도·추가 보안/Chrome은 독립 QA가 수행한다. 기존 성공 검사로 실제 outage/법적 동의/이메일 소유 인증을 완료했다고 주장하지 않는다.

## 서비스·예산 인계

QA API **`127.0.0.1:3001` · PID62188 · exec세션99332 → 독립 QA 종료 뒤 2026-11-18T03:50:16.182Z 정리 완료**. cwd `/Users/jason/sourceCode/space-hub/backend`, 실제 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/f07/api-test.log`. 시작 전3001 listener 부재 확인→신규 시작→listener/`API_STARTED target=test`·실제 smoke로 준비 확인했다. backend가 소유 확인 후 종료했다. 사용자3000/5173/9229는 시작/종료/재시작하지 않았다.

실제 smoke 후 창 예산: **signup IP1/10·남은9**, login IP1/100·남은99, **resetAt `2026-11-18T03:45:00.000Z` / KST12:45**. `f07-qa-fixture.mjs`의 `budget()`로 가입/로그인 예산을 구분해 읽을 수 있다. 실제 가입1회만 소비했고 인증중409는 별도소비0이다. 전체 카운터 삭제0. 합성 후보로 만든 계정/credential/event/session은 fixture가 소유 ID로 정리했다. 기존 baseline 보존은 실제 DB snapshot으로 확인했다.

## 불일치·예방·남은 작업

계획의 기존 schema 재사용 가정과 실제 F05 CHECK가 달랐다. DIRECT_SIGNUP_LOCAL_V1을 넣을 수 없어 root에 먼저 보고했고, root는 기존 조건을 보존하며 한 reason만 추가하는 단일transaction migration을 승인 범위의 최소 기술 보완으로 판단했다. 기존 migration은 수정하지 않았다. 신규 migration timestamp는 F06 뒤 순서로 작성했다.

이동한 migration 파일의 빈 이전 부모 디렉터리가 남아 최초 deploy가 실패했다. 그 빈 디렉터리만 제거한 뒤2회에 통과했다. 원문 오류코드는 미수집으로 유지한다. 예방: migration 파일 이동/이름 변경 후 이전 디렉터리가 비었더라도 남아있는지 확인하고, 모든 migration 디렉터리에 migration.sql이 있는지 확인한 뒤 실행한다. pending 상태 진단과 실제 deploy 재실행 회차를 구분한다.

test migration 성공 뒤 도구의 dev 분기를 보완해 rollback 합성행 probe를 test에만 한정했다. test의 기존7개 probe 동작은 유지하며 재실행하지 않았다. dev는 QA 성공 뒤 migration/제약 metadata·기존행·권한 읽기만 수행하고 합성행을 쓰지 않는다. dev 분기는 해당 후속 첫 실행에서 검증할 예정이다.

이후 frontend·독립 자동 QA PASS/미해결 제품 결함0을 인계받고 아래 dev 후속을 완료했다. 미완료는 사용자 IntelliJ 실제 합성 회원가입/실제 붙여넣기/별도 로그인/승인 대기/logout과 root 사용량 분석이다. 공개 배포/실제 메일 전송/기존 bootstrap 재실행/Git stage/commit/push는 수행하지 않았다.

## 독립 QA 성공 후 dev CHECK 적용·QA API 정리

root 지시와 `qa/reports/F07/runs.md`의 최종 자동 QA PASS를 확인한 뒤 다음 후속만 실행했다. 성공한 build1/선택 단위1/실제 signup smoke1/test migration2 결과를 재검증하지 않았다.

| 범위 | 회차 | 실제 명령 | 결과/시점 |
| --- | --- | --- | --- |
| dev CHECK migration·읽기 보존 | 최초1/3 | `node scripts/f07-migration-check.mjs dev` | **PASS 2026-11-18T03:50:03.678Z** |
| 소유 QA API 정리 | 최초1회 | lsof PID62188 cwd/listener 확인 → `kill -TERM 62188` →3001 listener 부재 확인 | **PASS 2026-11-18T03:50:16.182Z**, `listenerAbsent=true` |

dev의 `F07_MIGRATION_VERIFIED` 결과: migration, existingDataPreserved, appPrivilegesPreserved, f01f02Preserved, constraintValidated 모두 true. 새 고지 reason 한 값만 허용하는 CHECK가 적용됐고 기존 F05/F06 user/credential/event/bootstrap 전후 동일·기존 runtime table grants·F01/F02·validated 제약 metadata를 확인했다. **constraintCases=0 / rollbackProbe=NOT_RUN_DEV**이며 test 합성행 probe를 dev에서 실행하지 않았다. 실제 F05 계정/비밀/표식 수정·DB reset·새 비밀 생성0, 사용자3000/9229 조작0이다.

test signup 카운터는 QA가 기록한04:00Z/KST13:00 창 만료까지 포화 상태로 두었고 삭제하거나 로그인/가입 검사를 반복하지 않았다. dev domain/target은 별도다. QA API는 종료됐고 기존 로그는 보존했다.

IntelliJ 준비: 기존 backend `pnpm start:dev` 또는 `pnpm start:debug`와 frontend dev를 사용자가 직접 실행/필요 시 재시작한다. `http://127.0.0.1:5173/signup`에서 합성정보와 정책에 맞는 비밀번호를 실제 붙여넣어 가입→신청 완료→별도 로그인→승인 대기→로그아웃을 확인한다. 사용자가 생성한 dev 회원을 자동 삭제하지 않는다. 승인 대기는 이용 승인/소유 인증 완료가 아니다. 사용자 수동 AC08은 아직 확인 대기다.
