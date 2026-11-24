# F15 — 로그인 수단 관리 frontend 인계

기준: [PLAN-018 v1.0](../../docs/plans/PLAN-018-F15-login-methods.md)·[확정 계약](../../docs/contracts/F15-login-methods-api.md)·[backend 인계](../../backend/docs/f15-login-methods.md). 사용자 전체 승인 후 backend 최종 build3/source 동결을 받아 순차 구현했다. 기존 GPT-6.1 Sol medium/thread·frontend/** 소유권을 유지한다. root/backend/QA·staged font/docs·사용자 .env/프로세스·Git·별도usage 변경0이다.

## 구현·보존

- 신규 `src/features/login-methods/methods.ts`: 수단/이력/nullable Google 이메일 strict decoder와 본인 ACTIVE·운영자 fresh 경계, 네 가지 작업 controller를 구현했다. 작업명은 메모리의 표시 상태일 뿐 인증 근거가 아니다. 모든 쓰기는 기존 Origin/CSRF/same-origin/no-store/timeout transport를 재사용하고 자동 retry0이다.
- 신규 `MethodPages.tsx`: `/security/login-methods`와 `/security/login-methods/complete`에 계정 기본 정보·상단이 맞는 두 수단 카드·분리된 확인 작업·과거 이력을 구성했다. 현재 비밀번호·새 비밀번호는 필요한 단계에서만 마운트하고 제출 직전 지역 상태를 비운다. 이름/서비스 이메일을 수정하는 입력/API는 없다. null Google 이메일은 정확히 ‘Google 이메일 정보 없음’으로 표시한다.
- 완료 화면은 POST inspect의 purpose와 최신 GET methods/can*만으로 LINK→GOOGLE_LINK, REAUTH/비밀번호없음→PASSWORD_ADD, REAUTH/양수단있음→PASSWORD_REMOVE를 복원한다(root 합의). 불가능/허용되지 않은 조합은 재시작 안내다. 저장소/URL에 작업명을 남기지 않으며 실제 operation/actor/proof는 서버가 최종 검증한다. provider cookie/subject/proof 원문은 JS에서 읽지 않는다.
- `session.ts`는 GOOGLE_TOTP와 Google 운영자의 GOOGLE_ONLY/RECOVERY_ONLY 조합을 엄격히 수용한다. Google 운영자는 password+google이 모두 있어야 하며 verified 상태는 ACTIVE factor·적절한 TOTP assurance·freshUntil을 요구한다. PASSWORD/GOOGLE primary를 혼용하지 않고 DEV_SESSION expiry 일치도 유지한다.
- `mfa.ts`의 보안 요약 조회·`MfaPages.tsx`의 verified 표시·membership `review.ts`의 canManage는 GOOGLE_TOTP도 수용한다. 기존 등록/확인/복구·현재 비밀번호/새기기 증명·DEV01·F11 제한 우선순위와 8h/30m를 바꾸지 않았다.
- `App.tsx`/`AuthPages.tsx`에 두 경로·ACTIVE 계정 메뉴를 연결했다. F12 충돌·F11 Google 전용 비밀번호 안내는 이제 로그인 수단 관리에서 추가/연결하도록 갱신했다. 기존 F12 로고·상대 폰트 경로와 사용자 staged AD는 그대로다.
- `styles.css`에는 F15 scoped 카드/grid/폼/이력 위계만 추가했다. 두 카드의 외곽 top은 동일 grid row/align-start이고768px 이하 자연 단일 열이다. 기존 다른 화면 전면 포맷/재설계0이다.

## 작업·실패 경계

GOOGLE_LINK는 현재 비밀번호→LINK Google start→고정 callback/inspect→대상 확인/명시 연결, GOOGLE_UNLINK는 현재 비밀번호→남는 password 확인/해제다. PASSWORD_ADD는 기존 Google REAUTH→inspect→새 비밀번호/확인·명시 추가, PASSWORD_REMOVE는 현재 비밀번호→남길 Google REAUTH→inspect/명시 제거다. 운영자 password 제거는 서버 can* 외에도 UI/controller에서 차단한다. 마지막 수단 제거 불가 안내를 유지한다.

현재 password 확인 오류401 INVALID_CREDENTIALS는 정상 session을 강제 refresh/logout하지 않는다. 세션401/CSRF/권한 경계는 bootstrap을 확인하고 POST를 재전송하지 않는다.409/410은 작업/proof 표시를 폐기하고 재시작을 안내하며 callback의 IDENTITY_UNAVAILABLE/provider 오류를 안전한 메시지로 구분한다. 최종 응답 유실은 uncertain으로 재적용을 막고 로그인 상태 확인/새 작업을 요구한다.

계정/세션 교체·이탈 dispose는 generation을 올리고 AbortController/이메일·작업·기한 표시를 폐기한다. 취소는 중복을 막고 서버 cancel 성공 뒤 현재 session/수단을 유지한다. Google 확인과 password 확인의 기한은 각각 서버가 검증하며 하나를 다른 증명으로 대체하지 않는다. UI의 Google 확인 기한 안에도 선행 password 증명이 먼저 만료될 수 있어 최종 서버410/재시작을 따른다.

모든 변경 commit 성공은 session/binding 쿠키 삭제 후 기존 refreshAfterAccountChange로 새 익명 bootstrap과 **‘로그인 방법을 변경했습니다. 다시 로그인해 주세요.’** 안내/로그인 이동을 수행한다. 자동 정상 로그인/MFA 우회0이다.

## 실제 검증·회차

실제 package scripts/파일·strict decode/필수 DTO·오류·native 필드·닫힌 폼·내부 ID 비노출을 먼저 대조했다. 기존 Node strip-only 구문·직렬 SSR/`.cache/f15/ssr`·고유 form key를 사용한다. UI01/F11/F12 과거 회차를 초기화하지 않는다.

| 명령/범위 (`frontend/` cwd) | 실제 결과 |
| --- | --- |
| `pnpm typecheck` | 첫1회FAIL: 새 test proof.purpose가 string으로 추론되어 MethodProof 인자와 불일치. 제품 수정 없이 fixture에 MethodProof 타입 명시 후2회차PASS |
| 아래 선택 명령 | 최초1회15/15PASS·exit0 |
| `pnpm build` | 최초1회PASS·121 modules·exit0 |

```sh
node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='F15|authentication transport|late session and account|duplicate login|MFA AuthState|security reads|F11 temporary|F12 strict' tests/f15-methods.test.ts tests/f15-methods-ui.test.ts tests/auth.test.ts tests/mfa.test.ts tests/f11-passwords.test.ts tests/f12-google.test.ts
```

신규 `f15-methods.test.ts`/`f15-methods-ui.test.ts`는 Google primary 운영자 MFA 전/후/복구·freshness·methods/proof/작업 복원/null 이메일·current401 세션 유지·네 작업 최소 body/강제 logout·start purpose·운영자 제거 차단·계정 세대/late·응답 유실/자동 재전송0·기한/취소중복·native 폼/명시확인/부트스트랩 가림을 확인한다. 기존 auth/MFA/F11/F12 중 명시 패턴의 영향 case만 선택했고 전체 suite/QA/backend PASS를 반복하지 않았다. 첫 타입 실패는 누락된 fixture 타입 선언의 예방 교훈이며 실제 실패로 집계했다. 성공 후 반복0·제품 source 동결이다.

결과는 SSR/메모리 transport이며 실제 Google/서버 transaction/DB 검증으로 확대하지 않는다. native 브라우저 동작/화면 폭·독립 증명/경합은 QA 후속이다.

## 최종 QA 서비스·DOM/DTO

소유5174 listener 없음 확인 후 알려진 sandbox 권한 맥락으로 `pnpm dev:qa > .cache/f15/vite.log 2>&1` 최초1회 준비했다. **PID28164/exec3077/cwd `/Users/jason/sourceCode/space-hub/frontend`/node Vite `--mode qa`**, ready70ms. `/security/login-methods` 준비GET1회200. 고정 QA API3001 proxy이며 실제 Google 모의 정상은 QA 소유 fixture/CDP 대역으로 별도 준비한다. 사용자5173/3000/9229/실 .env 조작0. QA 사용 후 frontend가 본인 서버만 종료한다.

- 페이지 h1 `로그인 수단 관리`. 계정 section aria-label=`현재 서비스 계정`. GET methods와 `/events?limit=20`을 한 번에 읽고, `로그인 수단 새로 확인`은 명시 GET이다. 초기 loading과 실패·빈 이력을 구분한다. 전역 F12 providers GET은 기존 App 동작이므로 대역에 포함한다.
- 카드 aria-label=`이메일과 비밀번호 수단`/`Google 로그인 수단`. ‘Google 연결 시작’/‘Google 연결 해제 시작’/‘비밀번호 추가 시작’/‘비밀번호 제거 시작’. can*와 busy/진행 중 작업을 적용하며 운영자는 제거 disabled와 사유를 표시한다. 같은 바깥 `.method-cards > .auth-card` 위계다.
- 현재 확인 form aria-label=`로그인 수단 현재 비밀번호 확인`, input name=`currentPassword`/type=password/autocomplete=current-password, submit=`현재 비밀번호 확인`. Google 단계는 공식 로컬 `Google로 계속하기` 버튼이며 외부 SDK/비밀 저장0이다.
- 완료 화면은 정상 auth 복원→최신 summary/events→POST inspect1회다. 새 로그인/계정 변경/실패 응답에서 자동 재inspect/retry하지 않는다. inspect DTO `{purpose,googleEmail:string|null,expiresAt}`와 summary의 methods/can*는 계약 그대로이며 operation을 임의 서버 필드로 추가하지 않았다.
- 확정 form aria-label=`로그인 수단 변경 확인`. section aria-label=`확인한 Google 계정`, null 문구 위와 동일. PW 추가에서만 input name=`newPassword`/`newPasswordConfirmation`, autocomplete=new-password. checkbox name=`methodConfirmed`와 각 작업의 남는 수단/전체 session 종료 안내가 있다. 명시 submit은 ‘Google 연결 확정’/‘Google 연결 해제 확정’/‘비밀번호 추가 확정’/‘비밀번호 제거 확정’이다. ‘작업 취소’는 cancel POST, 성공 시 session 유지/완료 경로라면 원래 관리 경로로 돌아간다.
- history details summary=`로그인 수단 변경 이력`, operation은 한국어 label·시각만 표시한다. `변경 이력 더 보기`는 서명 cursor GET이며 URL에 이메일/증명을 넣지 않는다.
- AuthState: Google 운영자는 loginMethods password=true/google=true, primary GOOGLE, MFA 전 GOOGLE_ONLY·완료 GOOGLE_TOTP·제한 RECOVERY_ONLY. verified=false의 freshUntil은null, verified DEV_SESSION은 session.absoluteExpiresAt과 같은 시각이다. 일반 Google 전용 회원은 기존 GOOGLE_ONLY/비밀번호없음이며 F11 current값 폼으로 오인하지 않는다.

독립 QA에서 준비/클릭·후속 상태를 실제로 기다리고 viewport를 명시한다. API별 입력 타입에 맞춘 native 진단·1440/360·키보드·증명 만료/다른 operation·늦은 응답/계정 변경·성공 후 재로그인을 확인한다. password/proof/cookie/실 Google 이메일 원문을 캡처/콘솔/trace에 넣지 않는다. frontend 중복 브라우저 도구/캡처0이다.

## 사용자 순서·현재 상태

현재 frontend 개발 검사 PASS/독립 QA 대기다. 독립 QA→backend 소유 dev migration/보존 확인 전 IntelliJ backend를 먼저 재시작하지 않는다. 이후 사용자가 합성 본인 계정으로 네 작업·수단 변경 후 새 로그인·Google 운영자의 기존 MFA/복구·서비스 이메일 불변을 확인한다. 실제 Google 동의/본인 계정 소유 확인은 사용자만 수행한다. 실제 secret·현재 계정 자격을 agent가 읽거나 대신 변경하지 않는다. dev/실 Google 수용·전체 완료/OPS04는 root 후속이다.

## 독립 QA 요약·소유 서비스 정리

[QA 누적 원본](../../qa/reports/F15/runs.md): 독립 UI workflow/errors/late는 최초1회 PASS 후 즉시 종료했다.1440px 두 카드 top 차이0/360px 자연 stack·overflow0, native 준비/checkbox·대표 LINK 통합과 ADD/REMOVE 복원·취소/410·운영자 보호·uncertain/실 cancel/계정 전환/영속 저장소0을 확인했다. PNG2개는 QA가 직접 시각 검토했고 이메일 가림·secret0이다. frontend 중복 브라우저/캡처0이다.

독립 실제 API 추가4그룹도 각 최초 PASS·합성 fixture cleanup/baseline 완료 인계를 받았다. API의 실제 test DB 검증과 UI의 전체 API 대역/실API 쓰기0을 구분하며, 실제 Google·IntelliJ 사용자 수용으로 확대하지 않는다. 정확한 범위/원본/한계는 QA 누적 기록을 따른다.

QA가 Chrome/요청·임시 profile 정리와5174 사용 종료를 확인한 뒤 frontend 소유 PID28164의 cwd/frontend·node Vite `--mode qa`·listener를 재확인해 SIGTERM1회로 정상 종료했다. exec3077 exit143·5174 listener 없음. 사용자5173/다른 프로세스는 조작하지 않았고 추가 source/type/test/build/HTTP/문서 검사0이다.

현재 개발/독립 QA는 PASS이며 dev migration은 backend 담당 후속이다. **실제 Google·IntelliJ 수용 전까지 F15 전체 완료로 표시하지 않는다.** OPS04/전체 완료·push 판단은 root와 사용자 후속이다.
