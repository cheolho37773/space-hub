# F11 — 비밀번호 초기화·본인 변경 frontend 인계

기준: [PLAN-016 v1.0](../../docs/plans/PLAN-016-F11-password-reset.md)·[확정 API 계약](../../docs/contracts/F11-password-reset-api.md). root가 사용자 **“PLAN-016 v1.0 F11 승인합니다.”**(2026-11-23 09:45 KST)를 확인했다. 기존 frontend 담당/GPT-6.1 Sol medium·thread를 재사용했다. frontend/**만 수정했고 사용자 staged/root/QA/backend 변경·설정·새 의존성·Git 작업0이다. UI01 최근 심사/MFA 카드 정렬·DEV01 정책을 보존했다. OPS04 활성으로 F11 독립 계측0·집계 불가는 root가 기록한다.

## 화면·인증 연결

- `/forgot-password`: 이메일만 요청하며202 `{accepted:true}`에 공통 접수 안내를 표시한다. 계정 존재/제외/중복을 UI에서 구분하지 않는다.429/503은 성공으로 위장하지 않는다. 자동 이메일 발송을 주장하지 않는다.
- `/account/password`: 현재/새/확인 폼. 정상 운영자는 기존 fresh, RECOVERY_ONLY는 거절한다. 임시 세션은 `/password-change-required`로 먼저 이동한다. 현재값과 다른15~128 code point/1024byte·확인을 검사하고 서버 정책을 최종 적용한다. 변경 성공 후 모든 세션 종료·새 로그인 안내이며 자동 로그인0이다.
- `/password-change-required`: 임시값을 현재 비밀번호로 입력하는 최초 변경만 표시한다. Shell은 MFA보다 이 이동을 우선한다. MfaController도 제한 access를 거절해 direct read/action으로 우회하지 못하며 자동 MFA 호출0이다. 변경 후 새 정상 로그인에서 기존 최초 등록/verify/복구 흐름을 따른다.
- `/admin/password-reset-requests`: 상태 필터 POST 검색·목록/상세/처리 사유·과거 이력을 제공한다. 서버 allowedActions/restrictionCode와 fresh·자기대상 차단을 함께 적용한다. ‘승인/반려/재발급 준비’→사유·승인/재발급 신원확인→‘내용 확인’→‘확정’의 두 단계다. 사유는 정규화한 Unicode code point500자 카운터·평문 표시다.
- 로그인에 찾기 링크, 계정 메뉴에 변경 링크, 운영자 메뉴에 초기화 요청 관리를 추가했다. 보호 경로 bootstrap에서는 먼저 로그인 상태 확인을 표시하고 기존 회원/심사/보안 폼을 마운트하지 않는다. ready된 권한 경계는 기존 guard를 유지한다.

`session.ts`는 PASSWORD_CHANGE_ONLY/필수 decoded flag·expiry를 추가했다. 구서버 누락은false/null, 명시 undefined/null flag/알 수 없는 access·잘못된 조합은 거절한다. 제한 상태는 PASSWORD_ONLY/MFA미검증/freshUntil=null·상태 ACTIVE/PENDING/REJECTED이며 session absolute≤임시 expiry, idle≤absolute를 검증한다. 원본 DTO를 변경하지 않고 정규화한다. 기존 DEV01 verified 정책/expiry 시각 비교는 유지한다.

## 일회 비밀·오류·지연 경계

임시 비밀번호는 성공 commit 응답의32자 값만 controller 메모리에 보관한다. 기본 DOM/SSR에는 원문이 없고 ‘임시 비밀번호 표시’ 후에만 평문 code가 마운트된다. 복사도 표시 후 사용자의 별도 클릭으로만 가능하며 clipboard 읽기/자동 복사0이다. ‘임시 비밀번호 닫기’/새 조회·선택/이탈 dispose/계정 전환 시 원문을 폐기한다. 입력값은 제출 직전 지역 상태에서 비우고 view·URL·storage·로그·캡처에 저장하지 않는다.

POST는 자동 retry0이다. 확정마다 crypto.randomUUID의 새 operationId/expectedVersion을 사용한다. 응답 유실/409 뒤 uncertain 상태에서는 재확정을 막고 ‘최신 상태 확인’ GET을 먼저 요구한다. 이후 서버가 REISSUE를 허용하면 사람이 신원을 다시 확인하고 새 작업으로 재발급한다. GET/이력으로 원문을 복구하지 않는다. 계정 세대/AbortController/응답 선택id·version 검증으로 늦은 응답을 폐기한다.

현재 비밀번호401 INVALID_CREDENTIALS는 입력 오류로 안내하고 정상 session을 refresh/logout하지 않는다.401 SESSION_*·CSRF/권한·제한 capability 오류는 읽기 bootstrap으로 확인하고 POST를 재전송하지 않는다. 실패 원문/서버 내부 메시지는 표시하지 않는다.

## 변경 파일

신규 `src/features/password/passwords.ts`, `reset.ts`, `PasswordPages.tsx`, `ResetPages.tsx` 및 `tests/f11-passwords.test.ts`, `f11-reset.test.ts`, `f11-ui.test.ts`와 본 문서. 기존 `session.ts`·`mfa.ts`·`AuthPages.tsx`·`App.tsx`·`styles.css`·membership `review.ts`/`ReviewPages.tsx`를 필요한 연결에만 수정했다. typed fixture(auth/dev01/member-admin/membership/mfa/role-admin/signup/ui01-history-tabs)에 정상 flag 기본값을 추가했다. mfa/member-admin/membership SSR 기대값은 보호 화면의 unknown bootstrap 선표시로 정리했다. role-admin-ui는 App/Shell을 사용하지 않는 직접 표시 검사이므로 정적 영향 대조만 했고 불필요 재실행하지 않았다.

## 실제 개발 검증·회차

cwd는 `frontend/`. 실제 package scripts/파일을 확인하고 순서대로 실행했다. 신규 F11 범위의 최초 실패를 포함해 집계하며 UI01·DEV01 예전 범위를 초기화하지 않는다.

| 명령/범위 | 회차·결과 |
| --- | --- |
| `pnpm typecheck` | 첫1PASS. 아래 constructor 최소 수정 후 최종소스2회차PASS |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f11-passwords.test.ts tests/f11-reset.test.ts tests/f11-ui.test.ts tests/auth.test.ts tests/auth-ui.test.ts tests/mfa-ui.test.ts tests/member-admin-ui.test.ts tests/membership-ui.test.ts` | 첫1회: 기존 영향12건PASS·신규3파일FAIL. Node strip-only parameter-property 미지원2파일, SSR input 속성순서 가정1건 |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f11-passwords.test.ts tests/f11-reset.test.ts tests/f11-ui.test.ts` | 실패 범위2회차10/10PASS. 기존 영향12건은 반복0 |
| `pnpm build` | 최초1회PASS·117 modules·exit0 |

원인/최소 수정: 기존 controller 스타일처럼 constructor의 parameter-property를 명시적 field 선언/대입으로 바꿔 Node strip-only와 일치시켰다. UI 검사는 input을 name으로 찾은 뒤 type을 확인해 속성순서에 의존하지 않게 했다. 검사를 삭제/skip하거나 권한/비밀 기준을 낮추지 않았다. SSR은 직렬 실행, 신규 cache는 `.cache/f11/ssr`이고 ENOTEMPTY0이다. 실행 실패에도 실제 비밀 출력0, 실패 출력의 비밀번호 필드는 빈 markup뿐이다. 향후 신규 runtime TS도 기존 Node runner가 지원하는 구문으로 작성하는 예방안을 root에 전달했다.

선택 검사는 capability/기한 조합·미인증 temp의 MFA0·현재값401 분리·정상 변경 후 익명화·중복/계정전환·신원확인/자기처리 차단·operationId/version·응답유실 후 명시 GET/새 재발급·late 원문 폐기·native password manager/닫힌 원문 SSR/새 route guard를 확인했다. 메모리 transport/SSR이며 실제 DB/암호학·경합/독립 브라우저 PASS를 주장하지 않는다. 성공한 검사는 종료했다.

## QA 서비스·선택자·DTO

5174 listener 없음 확인 후 알려진 sandbox loopback 제약을 고려해 승인 도구 권한 맥락에서 `pnpm dev:qa > .cache/f11/vite.log 2>&1` 최초1회 실행했다. **PID46445 / exec session44809**, cwd `/Users/jason/sourceCode/space-hub/frontend`, node Vite `--mode qa`, ready74ms. `http://127.0.0.1:5174/login` 준비GET1회200. proxy는 고정 QA API3001이며 backend 소유 서비스다. 사용자5173/3000/9229는 조작하지 않았다. 서비스 종료는 QA 요청 후 frontend 소유자만 수행한다.

- 공개 `email` input·‘비밀번호 초기화 요청’ submit. 접수 문구 ‘비밀번호 초기화 요청을 접수했습니다’는 모든202에서 같다.
- 두 변경 경로 form aria-label=`비밀번호 변경`. input name=`currentPassword`/`newPassword`/`newPasswordConfirmation`, type=password, autocomplete=current-password/new-password/new-password. 제한 화면 현재 label은 ‘현재 비밀번호 (임시 비밀번호)’, submit ‘비밀번호 변경’. 붙여넣기 차단/readonly0.
- 관리자 select name=status; ‘목록 새로 확인’/‘최신 상태 확인’. list/detail aria-label=`초기화 요청 목록`/`초기화 요청 상세`. ‘승인 준비’/‘반려 준비’/‘재발급 준비’, textarea name=reason·label ‘처리 사유’, input name=identityConfirmed·label ‘대상 본인의 신원을 확인했습니다’. ‘승인 내용 확인’→‘승인 확정’ 등 동일 패턴, ‘처리 취소’로 비운다.
- 일회 pane은 section aria-label=`일회용 임시 비밀번호`. ‘임시 비밀번호 표시’·표시 후 ‘임시 비밀번호 복사’·‘임시 비밀번호 닫기’. 원문을 캡처/콘솔/트레이스/채팅에 넣지 않는다.
- 신규 DTO는 확정 계약 그대로다. 정상 auth는 passwordChangeRequired=false/passwordChangeExpiresAt=null, 임시는 access PASSWORD_CHANGE_ONLY/required=true/유효expiry·절대 만료 제한/PASSWORD_ONLY/MFAverified=false. 신규 최소 필드 외 기존 DEV01 enum·freshUntil을 유지한다. reset.target/reviewer·allowedActions/restrictionCode·history actor nullable·서명cursor를 그대로 처리한다.

독립 QA는 실제 API/test DB와 CDP 합성 UI를 구분해 담당한다. 정상 회원/운영자·ready된 익명·temp/recovery/MFA 순서,503/409·late/계정전환/일회 원문 폐기·360/1440은 독립 QA 후속이다. frontend는 중복 브라우저 도구/스크린샷0이다.

## 사용자 확인·현재 대기

독립 QA 후 backend 소유자의 dev migration/보존 확인과 사용자 IntelliJ backend 재시작이 선행돼야 한다. 사용자3000은 현재 중지 상태를 유지하며 frontend가 기동하지 않는다. 이후 합성 분실 요청→다른 운영자 승인/직접 전달→임시 로그인/최초 변경→새 정상 로그인·기존 MFA→본인 변경/다시 로그인 순서로 확인한다. 실제 운영자 비밀번호/인증 기기를 테스트로 바꾸지 않는다. 현재 개발 검사 PASS·QA/사용자 확인 대기이며 배포/메일/오프라인 복구/Git push는 범위 밖이다.

## 독립 QA 결과·서비스 종료·현재 중단 상태

[QA 누적 원본](../../qa/reports/F11/runs.md)·[HTTP1](../../qa/reports/F11/http-1.json): 독립 HTTP 최초1회 PASS다. 실제 test DB 합성 namespace에서 권한/capability·일회 발급/replay/재발급·경합·변경 후 세션 철회/MFA 보존을 확인했고, 실제 운영자/dev 자료 검증으로 확대하지 않는다. 정확한 AC와 재사용/미검증 한계는 QA 원본을 따른다.

Chrome은 [1회차](../../qa/reports/F11/browser-1.json)·[2회차](../../qa/reports/F11/browser-2.json)·[3회차](../../qa/reports/F11/browser-3.json) 모두 기록했다. 앞3 checkpoint와360/1440·원문 표시/폐기는 PASS이나, 마지막 필터 준비에서3회 FAIL해 상한 중단했다. **제품 원인 미확정이며 전체 Chrome/F11 완료가 아니다.** 로그아웃/cancel·계정 전환·late 독립 경계는 이번 QA에서 미검증이고 개발 generation 검사로 이를 대신하지 않는다. 추가 구현/검증은 root의 원인 분석과 사용자 추가 승인 후 필요한 범위만 진행한다.

QA가 비밀 없는 빈 폼 캡처 [분실 요청360](../../qa/artifacts/F11/forgot-password-360.png)·[최초 변경1440](../../qa/artifacts/F11/required-change-1440.png)을 직접 시각 검토했다. 임시 원문/입력된 비밀번호·OTP/cookie 캡처0이다. frontend 중복 브라우저/캡처0. QA 브라우저·프로필·test 합성 fixture 정리/baseline PASS 인계를 받았다.

QA 사용 종료 요청 후 frontend 소유 **PID46445**의 cwd/frontend·node Vite `--mode qa`·5174 listener를 재확인해 **SIGTERM1회**로 정상 종료했다. exec44809 종료143,5174 listener 없음. 사용자5173/3000/9229는 조작하지 않았고 제품/타입/test/build/HTTP 추가 실행0·로그 삭제0이다.

**현재 상태: 개발 최종 타입/선택/build PASS·독립 HTTP1PASS·Chrome 부분PASS/3회상한 중단.** dev migration/사용자 IntelliJ 재시작·실제 흐름 수동 확인은 root/backend 후속이며 보류 상태다. F11 전체 완료나 push 승인을 주장하지 않는다.

문서 검사 최초1회: 로컬 링크9개 존재·코드 블록 짝 확인 PASS. 결과 기록 외 추가 문서/제품 검사0이다.

### 사용자 추가 승인 Chrome4차·종료 인계

사용자 **“마지막 브라우저 검증 1회(누적 4회차, 약 3~5분)를 승인 합니다.”**를 root가 확인해 마지막 QA 범위를 재개했다. frontend는 기존 source 그대로 `pnpm dev:qa`를 승인된 권한 맥락으로 준비했다. PID59509/exec63406/cwdfrontend/node Vite `--mode qa`, 로그 `.cache/f11/vite-browser4.log`, ready57ms. 코드·타입/test/build·준비HTTP·backend 재시작0이며 사용자5173/3000/9229 불간섭이었다.

QA 인계에 따르면4차는 필터 native change 대기에서 FAIL해 추가 승인1회를 소진했다. 초기 search 완료·option/index·focus는 PASS지만 trusted change0/ISSUED 검색0이었다. 제품 원인은 확정되지 않았고 앞서 미검증인 마지막 계정전환/late 경계는 여전히 완료로 표시하지 않는다. 추가 수정·브라우저/진단 실행 없이 중단했다. 상세 실행 원본은 QA 누적 기록을 따른다.

QA 프로필 종료 후 본인 소유 PID59509의 명령/cwd/listener를 재확인해 SIGTERM1회로 정상 종료했다. exec63406 exit143·5174 listener 없음. 사용자 프로세스 조작/추가HTTP/제품 검사0이다. 현재 전체 F11 완료가 아니며 추가 원인 분석·검증은 root/사용자 후속이다. 이번 마감 기록에 대한 추가 문서 검사도 실행하지 않았다.

### 추가 승인 Chrome5차·소스 읽기·소유 서비스 종료

사용자의 최신 **“승인 합니다.”**는 root가 직전 제시한 PENDING 승인→ISSUED 상세 준비 방식의 마지막 Chrome 누적5차1회에 대한 승인으로 확인했다. 기존 source로 `pnpm dev:qa`를 준비해 PID62133/exec71061/cwdfrontend/node Vite `--mode qa`·ready64ms를 인계했다. 로그 `.cache/f11/vite-browser5.log`. 제품·타입/test/build/준비HTTP·backend 재시작0, 사용자5173/3000/9229 불간섭이다.

QA5차는 PENDING 승인→ISSUED 상세·원문 미표시 닫기까지 PASS했고, ‘재발급 준비’ 이후 input-reason helper 대기에서 FAIL해 승인1회를 소진했다. late 경계 미도달·제품 원인 미확정·대역 오류0 인계이며 추가 패치/실행 없이 중단했다. 앞선 HTTP/부분 UI 결과와 이번 미완료를 분리한다.

읽기 분석: ResetDecision은 selected id/version key를 사용하므로 승인 후 version이 바뀌면 action=null로 재마운트한다. 서버 allowedActions의 REISSUE 준비 버튼은 기존 fresh/busy/본인/uncertain 경계를 따르며, 준비 클릭 후 textarea[name=reason]의 disabled는 busy||confirming이고 초기 confirming=false다. 감싸는 label은1개다. QA fill은 input 태그 전용이 아니라 [name] 전체를 찾으므로 textarea 태그 자체가 불일치한 것은 아니다. 소스 읽기만으로 실제 missing/disabled/rect/labels 중 실패 조건을 확정할 수 없으며 추가 제품 변경의 근거로 삼지 않았다.

QA 프로필 종료 요청 후 소유PID62133의 node/cwd/listener를 재확인해 SIGTERM1회로 정상 종료했다. exec71061 exit143·5174 listener 없음. 제품/검사/HTTP/프로세스 추가조작0이며 사용자 프로세스는 그대로 유지했다. 현재 F11 전체 완료가 아니며 추가 검증 승인 대기다. 추가 문서 검사도 실행하지 않았다.

### 추가 승인 진단6차·읽기 발견·종료

root가 사용자 PLAN-016 진단 보강+마지막 Chrome 누적6차1회 승인을 확인했다. 소유 QA5174를 PID78180/exec1793/cwdfrontend/node Vite `--mode qa`·ready105ms로 준비했다. 로그 `.cache/f11/vite-browser6.log`. 코드·타입/build/test·준비HTTP·backend 재시작0이다.

QA6차 FAIL/승인소진: 승인용 사유 입력 각 준비 단계와 PENDING 승인→ISSUED/원문 닫기는 PASS. 재발급 준비 helper 뒤 reason 요소 존재 대기에서 WAIT_TIMEOUT이고 textarea/decision form 모두 없었다. label·focus·CDP 입력 단계는 미도달이므로 그 단계 문제로 오인하지 않는다. 제품 원인 확정0·추가 수정/실행0으로 중단했다.

읽기에서 별도 구체 결함을 발견했다: ResetDecision과 TemporaryPassword는 같은 부모의 형제인데 동일 id/version key를 사용해 승인 직후 key가 중복된다. clearSecret은 secret만 null로 바꾸며 이 형제를 제거하므로 관련 가능성이 있지만 이번 폼 소실과의 인과는 실행 증거가 없어 **미확정**이다. 최소 수정 후보는 두 key의 decision:/temporary: prefix 고유화이며 아직 수정하지 않았다. async submit의 후속 setter는 이전 version 인스턴스에 속하고 새 version은 key로 재마운트하므로 정상 경로에서 새 폼을 지울 수 없어야 한다. Button은 기본 type=button으로 props를 전달한다. QA helper는 focus/Enter 전송까지이고 실제 trusted click/onClick 상태 전환은 기록하지 않아 현재 증거로 자동화 활성화와 제품 상태 경계를 구분할 수 없다. 이 근거를 root/QA에 전달했다.

프로필 종료 후 본인 소유 PID78180의 명령/cwd/listener를 재확인→SIGTERM1회 종료, exec1793 exit143·5174 listener 없음. 사용자5173/3000/9229 불간섭·추가HTTP/제품/문서 검사0이다. F11 마지막 독립 경계는 여전히 미완료이며 제품 수정·추가 검증은 새 승인 전 진행하지 않는다.

### 승인 최소 key 수정·Chrome7차 부분 진행·종료

사용자 **“수정·검증 1회를 승인합니다.”**를 root가 확인해 ResetPages.tsx의 두 형제 key만 각각 `decision/${id}/${version}`·`temporary/${id}/${version}`로 고유화했다. 다른 제품 변경/타입/build/test 반복0이다. QA5174는 PID81086/exec37967/cwdfrontend/node Vite `--mode qa`·ready58ms, 로그 `.cache/f11/vite-browser7.log`로 준비했다. 준비HTTP/backend 재시작/사용자5173조작0.

QA7차 추가 승인1회는 소진/중단됐다. key 고유화와 QA 포인터 활성화를 함께 적용한 뒤 trusted click1·재발급 폼/사유 입력 전 단계·보류 reissue/networkId 도달은 PASS했다. 이전 실패 인과를 key 수정 하나로 확정하지 않는다. 이후 로그아웃 버튼 대기에서 FAIL해204/cancel/late 계정전환은 미도달이다.

읽기 대조에서 로그아웃 disabled는 SessionController.busy만 사용하고 ResetController.busy와 분리된다. CSS768px 이하에서 닫힌 sidebar-content는 display:none이며 메뉴는 초기/경로 변경 시 닫힌다. 마지막 only 준비의 viewport 미지정과 연결될 가능성이 있으나 실제 width/session busy 관측이 없어 이번 실패 원인도 확정하지 않았다. 제품 추가 수정/실행0이다.

QA 프로필 종료 후 소유PID81086의 명령/cwd/listener를 재확인해 SIGTERM1회 종료했다. exec37967 exit143·5174 listener 없음. 사용자포트 불간섭·추가검사/HTTP/문서검사0이다. 마지막 독립 경계는 여전히 미완료이고8차는 미승인이다.

### 승인 추가 범위8~10·마지막 경계9차 PASS·최종 서비스 종료

root가 사용자 QA viewport/로그아웃 관측 보완과 마지막 경계 추가 최대3회(누적8~10)를 승인받았다. 최초 성공 즉시 종료하며 제품 수정은 승인하지 않았다. 기존 고유 key 소스로 QA5174 PID84342/exec30725/cwdfrontend/node Vite `--mode qa`·ready58ms를 준비했고 로그는 `.cache/f11/vite-browser8.log`다. 제품·타입/build/test·준비HTTP·backend 재시작0이었다.

[QA9차 원본](../../qa/reports/F11/browser-9.json)·[누적 기록](../../qa/reports/F11/runs.md): 마지막 독립 경계 **누적9차 PASS**.8차는 로그인 email의 선택 범위 API 미지원(null)을 필수 숫자로 가정한 QA 진단 오류로 FAIL했고, 지원되는 입력 타입만 범위 단언하도록 최소 보완한 뒤9차에 통과했다. 제품 수정0,10차0으로 성공 즉시 종료했다.

1440 viewport에서 로그아웃 포인터 trusted click1→204/익명 session·UI 준비→보류 요청의 실제 Network cancel→다른 MEMBER 로그인/본인 UI→late fulfil의 CDP 거절과 이전 원문/영속 저장소0을 확인했다. 전체 API는 QA 대역·실POST/DB0이다. CDP가 거절한 late 응답을 브라우저가 실제 수신해 폐기했다고 확대하지 않는다. 과거 native 상태 필터/재발급 준비 키보드는 수동 별도 미검증으로 유지한다. 중복 key는 별도 고유화했으나 이전 실패의 단일 원인으로 확정하지 않는다.

QA Chrome/요청 종료·임시 프로필 삭제 후 소유PID84342의 명령/cwd/listener를 재확인→SIGTERM1회 정상 종료했다. exec30725 exit143·5174 listener 없음. 사용자5173/3000/9229는 조작하지 않았으며 제품·검사·HTTP 추가 실행/로그 삭제0이다.

**현재 결과: 기존 개발 타입/선택/build와 독립 HTTP1 PASS를 재사용하고, 마지막 독립 합성 브라우저 경계도9차 PASS다.** 아래 이전 미완료 기록은 당시 실행 이력이며 현재 마지막 경계 판정은 이 결과를 따른다. dev migration/사용자 IntelliJ 수동 확인·전체 완료/OPS04 종료는 root/backend 후속이다. 추가 문서 검사는 실행하지 않았다.

## 사용자 수동 피드백 — 필터 공통 스타일 보완

root가 PLAN-016 UI 수용 결함 범위로 요청 상태 select의 unstyled/버튼 세로 배치를 확인했다. ResetPages.tsx의 미정의 `review-toolbar` class 한 곳만 기존 `review-actions`로 바꿔 `membership-toolbar review-actions`를 사용한다. 기존 공통 flex/end/gap12와 descendant select44px/padding/border/radius를 재사용하며 추가 CSS/로직/전체 포맷0이다. 별도 타입/build/full test/준비HTTP0으로 실제 frontend 모듈의 독립 시각 QA에 인계했다.

[필터 QA 첫1회](../../qa/reports/F11/filter-1.json)는 PASS 후 즉시 종료했다.1440/360에서 select44px·border1px·radius8px, 버튼과 하단 기준선 차이0px·overflow0을 확인했고 PENDING 초기 검색/새로고침은 합성 POST2회다. 실 API/DB0, 기존 F11/late/HTTP/타입/build 반복0이다. 네이티브 키보드 select 조작은 이번 실행에서 미검증이며 수동 확인 대기로 유지한다.

QA가 [필터1440](../../qa/artifacts/F11/filter-1440.png)·[필터360](../../qa/artifacts/F11/filter-360.png)2개를 직접 시각 검토했으며 이메일/비밀 원문0이다. frontend 중복 캡처0.

QA5174는 PID91309/exec70557/cwdfrontend/node Vite `--mode qa`·ready68ms, 로그 `.cache/f11/vite-toolbar.log`로 준비했다. QA 종료 후 동일 명령/cwd/listener 재확인→SIGTERM1회 종료, exec70557 exit143·5174 listener 없음. 사용자5173/3000/9229 불간섭·backend 재시작0·제품 추가 수정/검사/HTTP/문서 검사0이다. 사용자 수동 재확인 및 전체 완료 기록은 root 후속이다.

## 사용자 수동 피드백 — 초기화 이력의 글자 위계

승인된 F11 UI 수용 결함 최소 수정으로 `styles.css`의 password-reset-page 이력에만 글자 위계를 적용했다. summary14px·기존 font-weight650 유지, content h3는13px/600/line-height1.6, content의 auth-help/plain-reason은12px/line-height1.7이다. JSX/동작/API/다른 화면 공통 이력 스타일은 변경하지 않았다.

읽기 검토: 이력 본문 plain-reason 선택자는 클래스3개로 기존 `.reset-detail .plain-reason`의 클래스2개보다 우선해12px이 적용되는 구조다. summary는 기존 공통13px보다 높은 specificity로14px을 덮고 나머지650/개폐 스타일은 상속한다. content h3도 페이지·본문 범위가 있어 기본 h3 크기에 우선한다. 새 선택자는 모두 `.password-reset-page`에 한정되므로 다른 이력 화면에는 적용되지 않는다.

이는 정적 선택자/변경 범위 검토이며 **수정 후 브라우저 시각 검증은 하지 않았다**. 저영향 CSS 범위에 따라 새 테스트/서비스/타입/build/full QA/DB·설치/문서 검사0이며 F11 전체 사용자 수동 확인 대기는 유지한다.
