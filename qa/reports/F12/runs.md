# F12 독립 QA 누적 원본

기준 [PLAN-017 v1.0](../../../docs/plans/PLAN-017-F12-google-signin.md)·[F12 API 계약](../../../docs/contracts/F12-google-auth-api.md). 사용자 전체 승인 후 backend→frontend 최종 PASS/고정 source 인계를 root가 확인하고 독립 QA 구현·실행을 허용했다(2026-11-23). QA 담당/기존 Sol high·qa/** 소유권을 유지하며 Git·사용량 별도수집0이다. 실제 사용자 Google client 설정값은 읽지 않고 합성 설정만 사용한다.

## 실행 정책·대상

같은 범위 최초 실패 포함 최대3회·자동retry0·첫 성공 즉시 종료, 초과는 사용자 명시 추가승인 전 중단이다. 개발 성공한 서명 전체·기본 happy·기존 전체F11을 반복하지 않는다. 기존 backend build3 상한을 초기화하지 않으며 QA가 추가 build/제품 source 수정/ordinary API 관리/설치/real dev DB 조작을 하지 않는다. frontend 소유5174 PID48124/exec96287와 backend 소유 ordinary API3001(Google false)을 구분한다. protocol은 owner 공개 fixture.startApi의 in-process 임의 port이며 real test15433·실 openid-client/RS256·합성 transport다. 실 Google 연결이나 동의 검증이 아니다.

fixture는 그룹별1개 직렬/startApi→close/baseline이며 난수 AuthConfig.secret으로 실제한도는 유지한 채 HMAC bucket을 격리한다. budget 전후를 기록하고 quota 소진/전역counter삭제0이다. holdExchange.entered Promise와 waiting()으로 실제 교환 진입을 관측하고 sleep으로 순서를 확정하지 않는다. browser.snapshot/config/원문callback·state·nonce·proof·cookie·임시password는 메모리만, assert는 부울만 사용하며 로그/결과 직전 원문 가림 guard를 적용한다.

## 개발 근거 재사용

- [backend 인계](../../../backend/docs/f12-google-signin.md): 최종 build3 PASS(초기 FetchBody 타입/이후 advisory SQL 수정 포함,4미실행), 정책/OIDC 서명·claim/PKCE2건 첫 PASS·설정 실패만2차 PASS, 기존 영향2 첫 PASS, test migration/보존 최초1PASS, 최소 실제HTTP 누적3PASS(4미실행). callback proof-only/신규PENDING·credential0·GOOGLE_SIGNUP/기존sub·이메일미동기화/context만료logout/기본PASSWORD는 재사용한다.
- [frontend 인계](../../../frontend/docs/f12-google-signin.md): 타입 최종2PASS·선택 첫27PASS/fixture오류1→해당case2PASS·취소영향2PASS·build첫1PASS. 이 검사와 UI01/F11 기존 범위를 중복 실행하지 않는다.
- owner helper 추가분은 문법/정적대조만 PASS이므로 신규 entered/상태/F11/관측/HMAC격리는 실제 protocol 실행에서 확인할 범위다.

## 준비 코드·추가 범위

[protocol 실행기](../../scripts/f12-protocol.mjs)는 실제 helper signature를 읽어 연결했다. context: 교환진입 중 취소/비밀번호로그인·새start/취소뒤proof재사용·동시callback 1claim, races: 동일sub/동일email 가입1승자·기존Google finish/신규signup과 PASSWORD login 공유context 경합·추가 세션 정확1개, states: 실제 운영자 MFA 및 반려→재신청→승인·교환중정지/탈퇴/GoogleADMIN/F11 제한 차단을 추가한다. 사전조건용 기본가입은 필요한 최소 준비이며 기존 happy 전체를 다시 통과근거로 집계하지 않는다.

root가 기존 F06의 valid PASSWORD session 재로그인200/이전세션철회 계약과 새 SIGNED_IN context 거절의 회귀 의심을 발견했다. 이를 별도 최초 영향 범위 `relogin`으로 먼저1회 확인한다. 실제 응답/기존세션 상태를 기록하며409를 정상 정책으로 처리하지 않는다. 명령은 `node qa/scripts/f12-protocol.mjs 1 relogin`이다. 나머지 protocol은 첫 결과와 root 인계에 따라 직렬 진행한다. 아직 실행0이다.

UI는 최종 GooglePages/google controller와 실제 DTO를 읽었으며 스크립트는 별도 최소대역으로 준비한다. providers/App1회·전체API대역·외부Google이동 전송전 차단·1440/360·고유selector/폼준비·input type별선택API·포인터/후속상태를 첫실행전 고정한다. 실 API/DB와 UI 대역 결과를 분리하고 캡처는 합성빈폼/로고 최대2개·로그인 이메일/secret/실 Google 원문0이다.

## 현재 판정

**F12 최종 완료.** 구현·독립 QA·test/dev migration PASS에 이어 2026-11-23 사용자가 실제 Google/IntelliJ 전체 수동 확인 완료를 보고해 AC10을 수용했다. 실제 Google은 사용자보고 근거이며 agent가 계정/토큰을 관측하거나 원격 인증을 자동화한 검사가 아니다. 기존 PASSWORD 재로그인은 복구2차 PASS, context/races 첫PASS·UI 첫checkpoint1회PASS/나머지2차PASS다. F11 변경 후 재로그인/F08 재신청 후 재인증 회귀는 승인된 binding 최소복구/build5 후 각2회차 PASS다. 기존 회차·성공 종료·실제/대역 한계를 유지하며 OPS04 충돌로 F12 독립 정량 집계 불가/root 관리·QA 수집0·Git push0이다.

## 첫 실제 결과 · PASSWORD 재로그인 회귀

`node qa/scripts/f12-protocol.mjs 1 relogin`을 알려진 require_escalated 경로로 최초1회 실행했다. [protocol-relogin-1.json](protocol-relogin-1.json), 시각2026-11-23T05:49:58.666Z·exit1 FAIL·자동retry0이다. 합성 PASSWORD 정상 로그인 후 유효 세션/세션CSRF로 같은 계정의 POST login을 보냈다. 기존 F06 기대는200 및 이전세션 철회이나 실제409 SIGNIN_NOT_ALLOWED, 이전 세션me200·현재me200·현재계정유지였다. fixture.close/baseline PASS·임의 API 종료를 확인했다. 이 기존계약 회귀를 root/backend 소유자에게 재현/기대/실제/회차로 인계했으며409를 정상 정책으로 바꾸지 않는다.

확정 결함의 제품 source/build 수정은 QA 경계 밖이며 backend build3 상한의 추가승인 전0이다. 이 재로그인 범위 재실행0, 다른 protocol 그룹/Chrome 아직0이다. 독립 UI 코드 준비는 계속하되 최종 제품 변경/실행 인계와 구분한다.

이 결과로 F12-AC07의 기존 PASSWORD 재로그인 영향은 FAIL/제품수정 대기다. 후속 protocol의 실패 관측을 위해 고정 route template/HTTP status/기대 status/허용 오류 enum만 남기도록 준비 코드를 보완했으며 실행은 추가하지 않았다. 응답 body/원문 예외/비밀 출력0이다.

## 복구 source 인계 · 재로그인2차/추가 기존 영향

사용자 재로그인 최소복구+backend 추가 build 누적4차1회 명시승인을 root가 인계했다. backend owner는 build4 PASS/source·dist 고정, old actor 검증된 PASSWORD만 SIGNED_IN snapshot/최종lock 허용 및 이전 Session 최종 잠금/철회·epoch·만료 재검사를 구현했다. authenticated GETsession의 만료context bootstrap은 서비스 세션 수명을 늘리지 않는다. 새 ordinary3001 PID61330/exec49485는 Googlefalse이며 QA protocol 임의 API와 구분한다.

실제 browser(existingOwnedBrowser)의 cookie/CSRF clone·holdBrowserContext(browser)→release/waiting 및 revokeSession 옵션을 읽어 연결했다. 재로그인2차는 첫FAIL을 유지하고 old cookie401/new200, 만료context 인증bootstrap/GETidle 불연장, 실제 PG blocker 관측 후 이전 Session 중간철회→최종401/신규세션0을 추가한다. lock 진입을 sleep으로 단정하지 않고2초 statementtimeout 전에 해제한다.

root가 PasswordChangeService 성공 후 session cookie만 지우고 SIGNED_IN browser context는 유지하는 F11 영향 의심을 추가했다. 별도 최초 password-change scope로 정상 비밀번호변경200→익명bootstrap→새비밀번호 login200·이전cookie401을 확인한다. 제품 build5 미승인/QA직접수정0이며 실패를 정상409로 바꾸지 않는다. 명령은 각각 `node qa/scripts/f12-protocol.mjs 2 relogin`, `node qa/scripts/f12-protocol.mjs 1 password-change`다. 미실행 context/races/states 및 UI는 별도 첫 실행이며 기존 crypto/HTTP3/기본 happy는 반복하지 않는다.

원본의 이 절 추가 첫 apply_patch는 긴 문맥 일치 실패로 쓰기 전에 종료돼 실제 짧은 heading 문맥으로 문서만 반영했다. 제품 검증/별도검사 실행으로 집계하지 않는다.

## UI 준비 산출물

[F12 UI 실행기](../../scripts/f12-browser.mjs)·[순수 DTO fixture](../../fixtures/f12-preview.mjs)를 작성하고 최종 GooglePages/controller·AuthState·MFA/F11·자기신청 DTO를 읽어 대조했다. 4 checkpoint는 로컬자산/준비중·명시 start의 외부 이동 전송전 대역→추가정보/최소 signup body/PENDING, readonly/cancel/만료/409·503, 현재계정/Google password 안내/MFA·F11 우선, 진행중 finish취소 및 가입 이탈→다른 계정→late 취소/저장0이다. 이전 전체 보안/서명 suite를 재작성하지 않는다.

첫 실행 명령은 `node qa/scripts/f12-browser.mjs 1`이다. 각 탐색1440×960 명시·360 빈profile 캡처·폼 표시활성/label·email 선택 API 지원 차이·포인터 고유선택자·네트워크 요청/후속 라우트·실 canceled event를 확인한다. API 전부 합성, 고정 Google authorization Document 요청도 원격 전송 전에 내부 완료 경로로302 대역 처리한다. 나머지 외부/비API write는 fail closed다. 원문 exception/DOM 대신 고정 단계/종류/CDP method/허용 함수명·준비 부울만 기록한다. PNG는 로그인1440/빈추가정보360 최대2·비로그인/입력빈값/secret pane0에 한정한다. 아직 Chrome실행0이며 재로그인 회귀 보고 뒤 root의 수정/진행 인계를 기다린다.

## build4 독립 실행 결과

| 범위 | 실제 명령/회차 | 결과·기록 |
| --- | --- | --- |
| 재로그인 복구 | `node qa/scripts/f12-protocol.mjs 2 relogin` ·2회차 | [protocol-relogin-2.json](protocol-relogin-2.json) ·2026-11-23T06:06:59.312Z exit0 PASS. old401/new200·인증context복원/GETidle불연장·실PGblocker 후 old중간철회401/신규세션0·cleanup/baseline PASS. 성공 종료 |
| 비밀번호변경 영향 | `node qa/scripts/f12-protocol.mjs 1 password-change` ·최초1회 | [protocol-password-change-1.json](protocol-password-change-1.json) ·06:07:13.184Z exit1 FAIL. 변경200/old401/익명true 뒤 contextSIGNED_IN·새login409 SIGNIN_NOT_ALLOWED. 기대200과 달라 제품 회귀로 인계 |
| 새 context/races/states | `node qa/scripts/f12-protocol.mjs 1` ·각최초1회 | [protocol-all-1.json](protocol-all-1.json) ·06:07:43.647Z. context/races PASS, states는 실반려→재신청 뒤 동일브라우저 google/start409 SIGNIN_NOT_ALLOWED/contextSIGNED_IN으로 FAIL. 모든 fixture cleanup/baseline PASS |
| 실제 UI/전체대역 | `node qa/scripts/f12-browser.mjs 1` ·최초1회 | [browser-1.json](browser-1.json) ·06:08:27.787Z exit1 FAIL. 첫 checkpoint PASS, 다음 readonly 진입의 route 대기에서 WAIT_TIMEOUT. profile form/활성 입력이 이미 보여 source상정상 /signup/google 자동이동과 go의 원path 고정기대가 충돌한 QA 준비 오류 |

context/races는 기존 서명/happy를 반복하지 않고 entered 실제 교환 중 취소/다른로그인·proof재사용/새start·동시callback1claim, 동일sub/이메일 가입1승자·finish/signup 대 PASSWORD 세션발급1을 확인했다. 정확한 동시 요청 순서를 임의 확정하지 않았다. HMAC 격리 전후 예산에서 context start5/10·races6/10, signup0/10·5/10으로 한도를 유지했으며 quota 소진0/원문 로그0·고정 schema/route를 확인했다. PASS 두 그룹은 재실행하지 않는다. 상태그룹은 이후 승인/ACTIVE/정지/탈퇴/ADMIN/F11 부분에 미도달했다.

비밀번호변경과 F08 재신청 영향 회귀를 root에 묶어 인계했으며 제품/build5 수정0이다. 실제 서버 회귀와 분리된 UI 대역 검사는 서버 통합 PASS를 주장하지 않는다. UI는 이미 PASS한 첫 checkpoint/PNG를 제외한 remaining3개만2차로 진행한다. go는 complete의 정상최종경로 /signup/google를 허용하고 SIGNED_IN은 명시홈을 기대하도록 최소 보완했다. 기존 F09의 요청/최종 리다이렉트 구분 원칙을 이번 Google 자동진행 helper에 빠뜨린 QA 준비 오류이며 제품 변경0이다.

## UI 최종 결과 · 2회차 성공/서비스 정리

`node qa/scripts/f12-browser.mjs 2 remaining`을 기존 require_escalated 경로로 실행했다. [browser-2.json](browser-2.json), 시각2026-11-23T06:09:53.825Z·exit0 PASS·자동retry0이다. 첫 회 PASS checkpoint/캡처를 제외한 나머지 readonly/cancel/만료/오류, 현재계정/Google password 안내/기존MFA·F11 우선, 진행중 finish취소 및 signup 이탈/다른 계정의3 checkpoint 모두 PASS했다. 성공 즉시 종료하며3차 실행0이다. 전체 F12 UI 결과는 첫 회의1PASS와2회차의3PASS를 합친다.

첫 회 로고/Google Sans는 로컬 `/brand/google/g-logo.png`·`google-sans-medium.ttf`만 요청했고 img 정상 로딩/font 준비를 확인했다. Google 최상위 authorization Document1건을 전송 전에 내부302 완료 경로로 대역 처리했으며 원격 Google/SDK/실계정 자동화0이다. 추가profile는 readonly 여부/최소 name,email,department 요청·PENDING, disabled providers 상태에서도 직접로그인 폼 사용을 확인했다. 취소/오류/가입POST 자동재시도0·중복finish0·영속저장0이다.

late 두 경우는 해당 Network 요청 실제 canceled=true를 관측한 뒤 valid 합성 profile/auth를 fulfill하려 했으나 **REJECTED_AFTER_CANCEL**로 CDP가 거절했다. 실제 abort·다른 계정에 이전 profile 노출/저장0을 입증하며 늦은 DTO가 DOM까지 도달한 후 generation guard가 차단한 동적 실험으로 확대하지 않는다. 세대 보호 세부는 frontend 선택 검증 근거를 재사용한다.

- [Google 버튼/로그인1440](../../artifacts/F12/google-login-1440.png): 빈 직접 로그인 폼과 로컬 공식 로고·버튼 위계를 확인했다.
- [빈 Google 추가정보360](../../artifacts/F12/google-profile-360.png): 이름/이메일/선택 부서·연락이메일 안내·가입 신청과 취소가 세로 스크롤 화면에 배치되며 가로 overflow0이다.

두 PNG를 view_image로 직접 확인했다. 비로그인·합성 빈폼/입력값0·현재사용자 email/secret/QR/복구/임시password pane0 guard를 적용했고 원문/clipboard/HAR/trace0이다. 2회차캡처0으로 기존 파일을 덮어쓰지 않았다. 실 UI+순수 API대역이며 backend 회귀나 실제 Google 연동을 통합 PASS 처리하지 않는다.

frontend owner가 PID48124/명령/cwd/listener를 확인해 SIGTERM1회, exec96287 exit143·5174 listener 없음을 인계했다. 사용자5173/3000/9229 불간섭·제품/검사추가0이다. 각 protocol fixture 임의 API는 close/baseline PASS이고 ordinary3001 PID61330은 backend owner 관리/후속 제품수정 gate와 구분한다.

## AC 통합 중간 판정

| AC | 현재 근거·남은 범위 |
| --- | --- |
| F12-AC01 | 개발 설정/로딩 선택 근거 재사용·UI disabled providers/직접 로그인 폼 PASS. 실제 user 설정값 열람0 |
| F12-AC02 | 기존 정책+context 첫PASS: 실제교환 entered/취소·새start/proof재사용·동시callback1claim·실행순서 관측/비관측 구분 |
| F12-AC03 | backend 최초 서명/claim/PKCE/JWKS2PASS 재사용. 독립 protocol은 실 openid-client/RS256+실PG 추가경계이며 서명전체 반복0 |
| F12-AC04 | PASS · backend smoke3의 원자 PENDING/source/credential0 근거+UI PENDING 및 states2 실제 MFA 운영자 승인 후 Google ACTIVE/MEMBER 확인 |
| F12-AC05 | races 첫PASS: 동일sub/이메일1승자·loseridentity0/원자 이력·session1, context proof재사용거절·cleanup/baseline PASS |
| F12-AC06 | PASS · states 첫FAIL→2PASS. 실제 반려/REJECTED 재로그인→재신청/승인/ACTIVE, 교환 entered 뒤 정지·탈퇴 거절, 합성 Google ADMIN/legacy dual credential+실 F11 임시제한 우회 거절 |
| F12-AC07 | PASS · 재로그인 최초FAIL→복구2PASS(old/new·중간철회·idle/context). 비밀번호변경 후 login 및 재신청 후 start도 각첫FAIL→binding 성공후 최소복구/build5 뒤2PASS. 기존MFA/DEV01/F11 선택 근거 재사용 |
| F12-AC08 | context/races 첫PASS·UI1+2PASS·원문로그 schema/POST 자동retry0/영속저장0. 실제cancel 뒤 late주입은 CDP거절이며 DOM도달실험 아님 |
| F12-AC09 | PASS · test migration/보존 최초1PASS 재사용, dev15432 migration/보존 최초1PASS(2026-11-23T06:19:25.645Z) owner 인계. 실사용자변경/dev probe0·기존 PASSWORD 기본값/identity backfill0·grants/CHECK 보존 |
| F12-AC10 | **PASS · 사용자보고 근거** · 2026-11-23 “전체 수동 확인 완료”. enabledtrue/IntelliJ 실행·실제 Google 동의/취소·추가정보/PENDING·별도 직접 운영자 승인·Google 로그아웃/재로그인·기존 직접 이메일 자동연결 금지 질문범위의 전체 수용. agent 실값/계정/토큰 관측·원격 자동화0 |

남은 두 회귀는 명시 성공응답 뒤 browser binding/context 수명 정합 문제이며409를 정책 정상으로 바꾸지 않았다. 제품 수정/build5는 QA가 실행하지 않고 root의 추가승인·owner 인계를 기다린다. context/races/UI 성공 검사는 반복하지 않으며 원격 Google/실사용자/dev DB·사용량·Git 작업0이다.

## 추가 승인 · F11/F08 성공 후 binding 복구/build5

2026-11-23 root가 사용자의 최신 **“승인합니다.”**를 직전 F11 비밀번호변경/F08 재신청 성공 후 binding 최소복구와 추가 backend build 누적5차 단1회 승인으로 인계했다. 제품3파일 수정/build/API 준비는 backend 소유자에게 위임됐다. QA는 최종 source/build PASS 및 root 실행 신호 전 실행0을 유지한다. 이후 비밀번호변경 scope2회차와 states scope2회차만 실패 경계/미도달 후반 상태·MFA/F11을 검증하며 각각 첫FAIL/기본3회 한도를 유지한다. 기존 relogin2/context/races/UI PASS·PNG 재실행0이다.

ordinary API3001 PID61330은 owner가2026-11-23T06:12:06Z 정상종료한 상태로 root가 인계했다. QA5174도 이미 owner 종료/listener없음이며 이번 후속 검사는 fixture.startApi의 임의 API만 필요하다. dev/원격 Google/실 user secret 접근·제품 직접수정·새 검사 실행0이다.

## build5 최종 고정 source·실패 범위2차 결과

backend owner의 승인된 **build 누적5차 단1회 PASS/6미실행** 및 제품3파일 동결 인계를 root가 확인해 실행을 허용했다. source를 읽어 clearBinding은 target binding cookie의 HttpOnly/Lax/secure/path/api 일치 삭제만 수행하고 DB context row/generation을 바꾸지 않으며 F11 변경/F08 재신청 성공 commit 뒤에만 호출됨을 확인했다. 실패/GET/logout·Google의 SIGNED_IN 거절 정책은 바꾸지 않는다. 기존 닫힌 의도를 token 없는 GET으로 일괄 OPEN 처리하지 않은 source 근거와 신규 bootstrap 결과를 구분한다.

| 실패 범위/실제 명령 |2회차 결과|
| --- | --- |
| `node qa/scripts/f12-protocol.mjs 2 password-change` | [protocol-password-change-2.json](protocol-password-change-2.json), 2026-11-23T06:16:58.958Z exit0 PASS. 실제 변경200/이전cookie401·익명bootstrap/contextOPEN·새비밀번호login200. 첫FAIL 기록 유지·성공 종료 |
| `node qa/scripts/f12-protocol.mjs 2 states` | [protocol-states-2.json](protocol-states-2.json), 06:17:17.528Z exit0 PASS. 재신청 후 동일browser 익명/contextOPEN·Google start200, 실제 운영자MFA 승인→Google ACTIVE/MEMBER·미인증, 이후 아래 후반 차단 모두 PASS. 첫FAIL 유지·성공 종료 |

states2의 미도달 후반은 실제 token 교환 entered/waiting을 관측한 뒤 소유 상태를 SUSPENDED로 바꾸고 finish의 최종403 MEMBER_UNAVAILABLE/익명 유지, WITHDRAWN403, 합성 role SUPER_ADMIN403 OAUTH_LOGIN_METHOD_UNSUPPORTED, 합성 legacy/dual credential 사전조건에 실제 public F11 요청/타MFA 운영자 승인으로 mustChangePassword를 구성한 뒤 Google403을 확인했다. role/status/addCredential은 owner가 허용한 소유 합성 사전조건이며 실제 F10 권한 지정/상태 audit나 F15 연결 성공이라고 표시하지 않는다. F11 flag를 직접 true로 조작하지 않았다. 실제 Guard/특정 User 잠금 대기를 관측했다고 확대하지 않으며 token 교환 진입 후 상태 변경이라는 순서만 확인했다.

두 fixture 모두 close/기존 baseline PASS·원문 비노출/고정 로그7필드 PASS, 한도는 states start7/10·signup1/10으로 실제 제한을 유지했다. HMAC 난수 key/모든 rawcookie·CSRF·code/state/nonce/proof/임시password는 메모리만 두고 결과·로그·스크린샷에 출력0이다. 초기코드/최종build5로8개의 소유 fixture를 직렬 실행했고 각각 정리/baseline을 통과했다. 기존 relogin2/context/races/UI/PASS·PNG·crypto/HTTP smoke 재실행0, 제품 추가수정/build6/실Google/실devsecret/실사용자 변경0이다.

## 최종 역할 검증 회수·남은 수용

backend 최종 build5까지는 최초3회와 사용자 추가승인4·5 각1회를 구분하며6차는 미실행이다. 서명/claim/PKCE·encrypted proof 기존2건 첫PASS·실패 설정만2PASS·영향2 첫PASS·test migration1PASS·smoke3PASS를 재사용했다. frontend는 타입2PASS/선택첫27PASS·fixture실패1만2PASS/취소 영향2PASS/build1PASS로 고정됐다. QA는 relogin2PASS, context1/races1PASS, password-change2/states2PASS, UI 첫1PASS+remaining2PASS이며 각 최초FAIL과 cleanup 증거를 보존했다. 동일 성공을 역할별 새 회차로 중복 계산하지 않는다.

독립 QA의 미해결 필수 경계는 없으며 root가 backend 소유자에게 dev15432 migration/보존 최초1회와 ordinary3001 PID73833/exec94216 종료를 인계했다. dev 결과 수신 전 AC09를 PASS로 확대하지 않는다. AC10 원격 Google/Cloud/사용자 IntelliJ 실제 동의·취소/신규PENDING·운영자승인·재로그인·직접 이메일 충돌 수용은 미검증이다. 사용자 client는 dev 파일에 입력/enabledfalse 보고만 받았고 QA는 실값 열람/사용0이다. callback/proof/rawcookie 경계의 protocol client는 경로/expiry를 Chrome처럼 강제하지 않으며 실제 원격/브라우저 provider cookie 동작은 사용자 수용으로 분리한다.

UI cancel/계정전환 late는 실제 cancel 뒤 CDP fulfill 거절이어서 늦은 응답을 DOM에 전달한 실험이 아님을 유지한다. OIDC 서명/claims·실 Nest/PostgreSQL과 CDP 전체대역을 각각 구분하며 실제 Google 연동 성공으로 표시하지 않는다. root의 공통 개선/계획/계측 마감과 별개로 QA 새검사/패키지/서버관리/사용량 수집·Git0이다.

## dev 최초 적용·서비스 최종 회수

backend owner의 최종 [인계문서](../../../backend/docs/f12-google-signin.md)와 직접 메시지를 확인했다. 실제 `node scripts/f12-migration-check.mjs dev`는 cwd backend·최초1회 PASS/exit0, 2026-11-23T06:19:25.645Z다. 내부 deploy는 `node scripts/db.mjs deploy dev`이며 같은 실행을 QA 새 회차로 세지 않는다. owned space-hub-local/loopback15432·PostgreSQL18.7·F01/F02/migrator identity, 기존 모든 User 두version·credential/MFA/session·심사/상태/역할/보안/F11 이력/bootstrap·grants·변경대상 외 CHECK 보존을 확인했다. 기존 Session.authenticationMethod는 PASSWORD, identity backfill0·context/flow/proof 신규행0이다. 신규 identity SELECT/INSERT와 UPDATE/DELETE 거절·기존 최소권한을 보존했다. F08 Google source CHECK/trigger 확장은 승인 범위 적용이며 기존 심사 자료는 불변이다.

dev source runtime probe는 의도적으로 미실행이고 test의 source/권한/전이 증거를 재사용했다. 실사용자 status/role/password/MFA 변경·reset/bootstrap·실dev Google값 열람/수정·제품검사/build6은0이다. 사용자3000/9229는 전후 listener 없음/시작·종료0으로 owner가 인계했다.

ordinary API3001 PID73833은 owner가 cwd/dist 명령/listener 소유를 확인해 SIGTERM 종료했고 exec94216 종료·2026-11-23T06:19:32Z listener 없음을 확인했다. launcher exit1은 의도한 자식 SIGTERM에 따른 종료이며 QA 실패가 아니다. QA5174는 PID48124/exec96287 owner 종료 인계를 이미 반영했다. protocol 임의API/소유fixture8개는 모두 close/baseline PASS·프로필 정리 완료다.

남은 AC10은 사용자의 실제 Google 설정 활성화/IntelliJ 재시작 뒤 동의·취소/고정callback/신규 PENDING→타운영자승인→Google재로그인/기존 직접 이메일 충돌 안내 수용이다. 사용자 client 입력/enabledfalse 보고는 받았으나 QA는 실제 값을 보거나 원격 로그인/실Google 계정/동의 화면을 조작하지 않았다. 합성 검증으로 AC10을 대신 PASS 처리하지 않는다. F12 전체완료는 사용자 실제 수용 후 root가 판정하며 UI01/OPS04 대기는 별도로 유지한다. 정량 계측 불가·Git push0 상태도 유지한다.

최종 QA 원본 문서 검사 최초1회 PASS(exit0): Python pathlib/re로 로컬 링크18개 존재·code fence 균형·후행공백0을 확인했다. 제품/브라우저/DB 검사나 성공 범위 재실행이 아니며 추가 문서검사0이다. 이후 root의 동일 dev 최종 결과 인계를 받아 위 AC09와 서비스 기록이 일치함을 문서 근거로 반영했고 새 검사/서비스 실행은 하지 않았다. root는 사용자에게 enabledtrue+IntelliJ 실제 Google 수용 AC10을 요청한 상태이며 보고는 아직 대기다.

## 최종 실제 Google 사용자 수용 · F12 완료

2026-11-23 root가 사용자의 실제 Google/IntelliJ 수용 질문에 대한 원문 **“전체 수동 확인 완료”**를 인계했다. 질문범위는 GOOGLE_OAUTH_ENABLED=true와 IntelliJ 실행→실제 Google 동의/취소→신규 추가정보/PENDING→별도 직접 운영자 승인→Google 로그아웃/재로그인·기존 직접 이메일 자동연결 금지다. 이 전체 범위에 대한 사용자보고로 AC10 PASS를 반영한다. agent가 사용자 계정/비밀번호/MFA/동의 화면을 조작하거나 실제 code/state/token/proof를 관측한 자동 검증으로 표시하지 않는다.

AC01~10의 개발/독립 QA·test/dev 적용 및 사용자 최종 수용을 합쳐 **F12 최종 완료·필수 미완료0**으로 판정한다. 앞선 실제 Google 대기 표현은 각 시점의 이력이며 이 최종 상태가 우선한다. 기존 실패/승인/회차, 실 signed OIDC/Nest/test PostgreSQL과 순수 CDP API대역의 구분, 실제 cancel 뒤 late fulfill CDP 거절이 DOM 도달 실험이 아니라는 한계를 유지한다.

이번 반영은 qa/reports/F12/runs.md 문서만 수정했으며 새 제품/문서검사·서비스·DB·Git 실행0이다. OPS04 활성 충돌에 따른 F12 독립 정량 계측 불가·QA 별도 수집0 및 root의 질적 분석 완료를 구분한다. UI01/OPS04는 F12 완료로 닫지 않고 별도 대기를 유지한다. agent Git push0이다.
