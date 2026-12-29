# F06 누적 검증 원본

PLAN-007 v1.0, 사용자 “PLAN-007 v1.0 F06 승인합니다.”(2026-11-18 KST). 작성자 `/root/qa_f06` (GPT-6.1 Sol, high), `qa/**`만 수정. 자동 retry 0. 개발 인계 증거는 [backend](../../../backend/docs/f06-verification.md), [frontend](../../../frontend/docs/f06-verification.md). 실제 실행된 실패도 포함하며 통과한 묶음을 이유 없이 반복하지 않는다.

## 개발자 실행 인계

아래 backend 명령 cwd는 `backend/`, frontend 명령 cwd는 `frontend/`. 시각은 2026-11-18 KST, 개별 초 단위 시작 시각은 인계 미제공. 대상은 PLAN-007 구현 working tree이며 커밋 미생성. 기존 dev3000/5173/9229는 조작하지 않았다.

| 범위 | 명령 | 누적 회차·결과 / 근거 |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | #1 PASS. DB 변경 없음 |
| backend build | `node scripts/backend.mjs build` | #1 FAIL TS2352 테스트더블 단언, #2 최소수정 PASS, #3 선행 cwd 편집 실패 뒤 기존코드 불필요 반복 PASS, #4 사용자 추가1회 승인 뒤 최신 잠금수정 PASS. #5 미승인 |
| F06+기존 HTTP | `node scripts/backend.mjs test dist/tests/f06.test.js tests/f06-settings.test.mjs dist/tests/http.test.js` | #1 PASS 6/6 |
| F06 잠금 영향 | `node scripts/backend.mjs test --test-name-pattern=F06 dist/tests/f06.test.js` | 해당 F06 #2 PASS 4/4. 최신 User→Session 잠금 포함 |
| auth 설정 | `node scripts/backend.mjs test tests/f06-settings.test.mjs` | #1 위 통합에 포함 PASS, #2 불필요 반복 PASS, #3 launcher AUTH충돌보강 PASS 2/2. 상한 도달·반복 금지 |
| test migration | `node scripts/db.mjs deploy test` | #1 Docker daemon 환경 실패, #2 Engine 복구 후 PASS. 기존 volume/F01/F02/F05 보존 |
| test auth 비밀 | `node scripts/auth-prepare.mjs test` | #1 PASS 0600 신규 생성·값 비출력 |
| test DB 준비 | `node scripts/local-db.mjs up test` | #1 PASS 기존 volume 보존·healthy |
| 실제 snapshot | `node scripts/f06-qa-driver.mjs snapshot test` | #1 PASS; dispatch전 abort는 실행0 |
| 실제 HTTP smoke | `node scripts/f06-qa-driver.mjs smoke test` | #1 PASS 초기 운영자 login/me/logout, rotation/hash-only/상태복원철회/idle/SELF_ONLY·합성cleanup |
| backend 공백·비밀/로그 | `git diff --check -- backend`, 값 비출력 Node 검사 | 공백 #1 생성주석 공백 FAIL→#2 PASS; 비밀/로그 #1 PASS. test auth0600/Git제외/로그원문비노출 |
| frontend 타입 | `pnpm typecheck` | #1 PASS, 새 auth-ui 파일 추가후 #2 PASS |
| auth 합성 단위 | `node --disable-warning=ExperimentalWarning --test tests/auth.test.ts` | #1 PASS 7/7. late session/login 폐기, 중복억제,401정리,자격재전송없음,실패logout,고정오류/returnTo |
| auth SSR/shared UI | `node --disable-warning=ExperimentalWarning --test tests/auth-ui.test.ts tests/ui.test.ts` | #1 PASS 2/2 |
| frontend bundle | `pnpm build` | #1 PASS Vite8.3.8 101modules |
| frontend 공백 | `git diff --check -- frontend` | #1 PASS |
| dev migration | `node scripts/db.mjs deploy dev` | #1 PASS, 2026-11-18T02:30:56.652Z 후속 인계. F05 user/credential/event/bootstrap 전후동일·F01/F02보존 |
| dev auth 비밀 | `node scripts/auth-prepare.mjs dev` | #1 PASS. dev/test auth0600·Git/Docker제외·서로다름·DB/운영자자격분리 |
| dev/test 준비·최소권한 후속 | backend F06_DEV_READY 안전검사 | #1 PASS 총13boolean, 위 시각. runtime bootstrap/metadata/schema차단·session/throttle권한 포함. backend 소유 실행 증거 재사용 |

추가 build #4 승인 근거: 사용자 “추가 빌드 1회 승인 (권장)” (2026-11-18 KST), backend build 누적4회 한 번만. 제품 build/설정/단위 검사를 독립 QA에서 재실행하지 않았다. 기존 모의 DB실패503/Guard/MFA/dummy KDF/HTTPS거절 검증은 해당 개발 단위 증거를 재사용하며 실제 DB장애 주입과 구분한다.

## 독립 QA 범위·회차

추가 가치는 실제 PostgreSQL의 원자적 제한·철회·경합과 실제 Chrome 통합이다. 개발 smoke 전체를 반복하지 않고 추가 경계 시나리오를 실행했다. 각 스크립트 내부 동시 호출은 계획된 1회 시나리오이며 실패 재시도가 아니다. 결과 파일은 상태·boolean만 보존하며 cookie/credential/hash/CSRF/본문/HAR를 저장하지 않는다.

| 묶음·관련 AC | 명령 (cwd repository root) | 회차·대상·결과 |
| --- | --- | --- |
| HTTP core AC02~05/07 | `node qa/scripts/f06-http.mjs core` | #1 PASS, 2026-11-18T02:21:07Z 종료, API3001 최신 backend build4. [안전 결과](http-core.json) |
| Chrome real AC06 | `node qa/scripts/f06-browser.mjs real` | #1 PASS, 2026-11-18T02:22:39Z 종료. [안전 결과](browser-real.json) |
| 서버 재기동 AC02 | `node qa/scripts/f06-http.mjs restart` | #1 PASS, 2026-11-18T02:25:30Z 종료. [안전 결과](http-restart.json) |
| 실제 절대상한 AC02 | `node qa/scripts/f06-http.mjs absolute-cap` | #1 PASS, 2026-11-18T02:25:43Z 종료. [안전 결과](http-absolute-cap.json) |
| Chrome 오류 AC06 | `node qa/scripts/f06-browser.mjs errors` | #1 PASS, 2026-11-18T02:24:01Z 종료. [안전 결과](browser-errors.json) |
| IP한도 AC05 | `node qa/scripts/f06-http.mjs ip-limit` | #1 PASS, 2026-11-18T02:27:40Z 종료. [안전 결과](http-ip-limit.json) |
| Chrome timer/지연응답 AC06 | `node qa/scripts/f06-browser.mjs race-timer` | #1 timer PASS, 지연응답 FAIL(원문 미보존으로 상세원인 미확정). [안전 결과](browser-race-timer.json) |
| Chrome 지연응답 영향만 AC06 | `node qa/scripts/f06-browser.mjs late-response` | 지연응답 누적 #2 PASS, 2026-11-18T02:27:00Z 종료. 성공timer 미반복. [안전 결과](browser-late-response.json) |
| runtime 최소권한 AC07 | fixture `runtimePrivileges()` backend 소유 실행 | #1 PASS 8boolean; QA 재실행 없음. app test identity, bootstrap SELECT/UPDATE·migration metadata SELECT·schema CREATE 거절, session3DML/DELETE거절, throttle4DML 확인 |

HTTP core #1: role/email/credential 변경·복원 후 옛세션401; REJECTED SELF_ONLY와 SUSPENDED/WITHDRAWN 신규발급거절; 동시 logout/touch/relogin 완료 후 옛세션401; readonly session lastSeen/idle 불변·초기8h/30m·absolute만료401; Origin누락/null/localhost/dev/외부거절·타 익명CSRF/변조CSRF·중복cookie·추가필드/객체입력/NUL거절·고정오류/no-store·로컬cookie속성; 없는계정/오답동일code/message·실제8동시계정시도 5×401+3×429·정수Retry-After; 합성cleanup/표식보존 모두 PASS.



Chrome real: 360/1440 가로넘침 없음·레이블/autocomplete·Tab/Enter 실제 로그인·새로고침 후 session 지속/유휴 미갱신·다른 탭 logout동기화·PENDING 안내/만료시 개인정보제거·local/sessionStorage0·HttpOnly·console비밀비노출 PASS. 로그인 전 PNG 2장을 QA가 직접 시각검사해 겹침/잘림 없음 확인.

Chrome errors: 네트워크 실패 logout은 개인표시를 숨기고 완료라고 표시하지 않음·자동 POST retry0·사용자 명시재시도로 완료; 합성503 고정한국어/unsafe message 비반사·로그인버튼비활성; 실제 로그인 후 외부 returnTo 대신 허용 홈으로 이동 PASS.

서버 지속성: QA가 합성 세션 원문을 프로세스 메모리에만 보관한 상태에서 backend 소유자가 test API PID27459만 종료하고 같은 설정으로 PID36654/exec57870 재시작·ready200 확인. 재기동 뒤 동일 세션 me200/logout204 PASS. build/설정검사 추가0. 절대상한: own-user fixture가 idle now+2s/absolute now+5s 설정, me가 idle을 absolute에 정확히 제한하고 5.1초 뒤401 PASS. 실제 UI timer는 readonly GET session만 사용해 만료 처리·me heartbeat 없음 PASS.

IP100: 시작 count26, 단독71회 허용→count97, 서로 다른 이메일6개 동시 요청 중3×401/3×429로 정확히100회 한도. PostgreSQL 고정창은 **2026-11-18T02:30:00Z / KST11:30**에 종료된다. 카운터는 지우지 않았다. 만료 뒤 서비스 bounded 정리가 처리하며 해당 시각 전 test loopback 로그인429는 예상된 검증 후 상태다. dev target/IP 키와 분리되어 dev 작업은 영향 없음.

## 결함·자기 개선 기록

`F06-QA-LATE-01`: 실제 Chrome 추가 지연응답 #1 실패. 기존 frontend generation 합성단위 #1 PASS와 별개다. 첫 하네스는 모든 예외를 숨겨 단계/메서드를 남기지 않아 제품·주입 실패를 상세확정할 근거가 부족했다. controller가 취소한 paused request에 응답을 강제주입하면 CDP 거절이 가능한 코드 경로를 확인했다. #2에서는 안전한 고정 CDP/timeout reason만 기록하고, Fetch.fulfillRequest 거절은 반드시 해당 login의 Network.loadingFailed canceled=true가 관찰된 경우에만 정상 취소로 인정한 뒤 개인정보 UI가 복원되지 않음을 검증했다. #2 PASS, 제품수정0, 성공한timer/다른묶음미반복. 최초 실패의 원인은 미확정으로 유지한다. 검증된 예방책: 비밀값은 숨기되 고정 단계/오류종류·요청취소 boolean을 구분해 증거를 남긴다. #3 미사용.

## AC 최종 판정

| AC | 판정·근거 |
| --- | --- |
| AC01 | PASS 개발 actual smoke/DBhash-only·로그검토 + 독립 realChrome. 세션/자격 원문을 JSON/로그/산출물에 저장하지 않음 |
| AC02 | PASS 개발 idle·독립 readonly8h/30m/absolute경계/경합/실제서버재기동/Chrome timer |
| AC03 | PASS 개발 Guard/MFA 단위 + 실제 DB 상태·역할·이메일·credential 철회/복원·SELF_ONLY |
| AC04 | PASS 개발 cross-target/HTTPS설정거절·실제 HTTP Origin/CSRF/cookie/입력·실제Chrome 외부returnTo |
| AC05 | PASS 실제 PostgreSQL 계정/IP 원자성·429·동일오류, dummy KDF/DB503는 개발 모의증거. 실제 DB outage 주입 미실행 |
| AC06 | PASS 실제 Chrome real/errors/timer + 지연응답 #2. 360/1440·키보드·storage/console 확인 |
| AC07 | dev/test PASS. backend 후속 deploy/authprepare 각#1·13boolean으로 F01/F02/F05보존·0600/Git/Docker제외·환경/자격분리·최소권한 확인 |
| AC08 | PASS(사용자 수동 확인). 2026-11-18 KST 사용자 “F06에 대해서 확인완료하였습니다.”. 앞서 요청한 IntelliJ dev 로그인·새로고침 세션유지·로그아웃 확인에 대한 답변이며 자동검사와 구분 |
| AC09 | PASS. QA 계약/소유권/회차·미검증 기록과 root 공통개선 반영·usage finish 1회·등록구간 역할별 집계/로컬 분석 완료. root가 `.cache/usage/F06/analysis.md` 작성완료를 인계(2026-11-18 KST). 부모 포함관계 미확인으로 총합 보류·root 구간 잠정·등록 전 제외, 본문 수집 없음. 로컬 수치는 복사하지 않음 |

최종 F06 판정: **구현·검증 완료**. 실행한 모든 제품 시나리오 PASS, 미해결 제품 결함 없음. AC07 dev/test 적용, AC08 사용자 수동 확인, AC09 root 사용량 분석·공통개선 반영까지 완료됐다(2026-11-18 KST). 실제 DB장애·공개HTTPS·실제MFA는 실행하지 않았으며 위 근거/범위를 구분했다. GitHub push 승인·전송 상태는 기능 완료와 별도로 root가 관리한다.

## 환경·보호·남은 확인

- 테스트 서비스 종료 완료(소유자 인계 재사용): backend API PID36654/exec57870은 2026-11-18T02:31:22Z backend가 소유 재확인 후 TERM·3001 listener 없음 확인. frontend 웹 PID31126/exec59293은 frontend가 TERM·exit143/5174 listener 없음 확인. 사용자 dev3000/5173/9229 미접촉. 기존 로그는 각 backend/frontend `.cache/f06/`에 유지. QA가 서비스를 시작/종료하지 않음.
- 독립 QA DB는 test15433 / `space_hub_test`만 사용했고 dev 적용은 backend 소유자가 수행했다. fixture가 컨테이너/DB/F01/F02 소유권을 먼저 확인한다. cleanup은 해당 인스턴스 생성 ID만 삭제. 초기 운영자·완료표식·전체 throttle 카운터를 변경/초기화하지 않는다. test 카운터 창 기한(02:30Z)은 경과했으며 만료 정리 검사를 반복하지 않았다.
- Chrome 프로필은 `qa/artifacts/F06/chrome-*`에 임시 생성 후 Browser.close와 함께 삭제. 로그인 전 360/1440 화면만 비추적 PNG로 보존; 개인정보 화면은 캡처하지 않는다.
- network/Chrome/DB 검증은 알려진 sandbox 제약 때문에 도구 escalation으로 실행했다. 프로세스 실행 전 권한거절은 없으며 현재 환경 실패 없음. 실제 Chrome 지연응답 하네스 실패 #1과 #2 영향재검증은 위 기록을 따른다.
- AC07 dev migration/auth 준비와 dev/test 보호 검사는 backend 후속 #1 결과로 완료. AC08은 2026-11-18 KST 사용자 “F06에 대해서 확인완료하였습니다.” 답변으로 수동 PASS. AC09 공통개선 반영/usage finish 1회/로컬 분석은 root 완료 인계를 재사용했다. 부모 포함관계 미확인으로 총합 보류·root 잠정·등록 전 제외를 유지하며 본문은 수집하지 않았다. 로컬 수치를 QA 문서에 복사하지 않는다.
- OAuth/Slack/공개 HTTPS/운영자 MFA F17은 이번 범위 밖. 실제 DB outage는 유저환경 보호를 위해 주입하지 않고 모의503 증거를 구분한다.

최종 문서/산출물 검사(2026-11-18 KST): 로컬 링크 누락0, 임시Chrome프로필0, 로그인 전 PNG2장 Git제외 확인, `git diff --check -- qa` PASS. 실제 자격·cookie·CSRF·DB hash를 결과 JSON/스크린샷에 보존하지 않음. 테스트 서비스는 각 소유자가 종료했고 QA가 시작/종료하지 않음. 최종상태 갱신은 소유자 인계 재사용만 수행했으며 앱테스트/DB정리검사를 재실행하지 않음.

최종 사용자 확인·분석 반영(2026-11-18 KST): 사용자 “F06에 대해서 확인완료하였습니다.”를 AC08 수동 확인으로 기록하고 root의 로컬 분석 작성완료 인계를 AC09에 반영했다. 이 갱신에서는 앱·DB·브라우저 검사, 계측, Git 행위를 실행하지 않았으며 기존 검증 회차·한도는 그대로 유지했다.
