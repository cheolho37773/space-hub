# F12 — Google 인증·가입 frontend 인계

기준: [PLAN-017 v1.0](../../docs/plans/PLAN-017-F12-google-signin.md)·[확정 계약](../../docs/contracts/F12-google-auth-api.md)·[backend 인계](../../backend/docs/f12-google-signin.md). 사용자 전체 승인 후 backend source 동결을 인계받아 순차 구현했다. 기존 GPT-6.1 Sol medium/thread·frontend/** 소유권을 유지했고 root/backend/QA 쓰기·Git stage/commit/push·새 의존성·설정/실 secret 열람0이다. UI01/F11 카드 정렬·필터/이력 위계와 DEV01·F11 우선순위를 보존했다. OPS04 충돌로 개별 사용량 수집0이다.

## 구현·보안 경계

- `src/features/auth/session.ts`: authenticationMethod(null/PASSWORD/GOOGLE)와 loginMethods의 두 boolean을 필수 strict decode한다. anonymous는null/false/false, PASSWORD는 실제 password 수단과 기존 assurance, GOOGLE은 GOOGLE_ONLY·MEMBER·google 수단·미검증/no MFA·정상 capability를 요구한다. Google을 PASSWORD_ONLY/MFA/임시 변경 권한으로 오인하지 않는다. 기존 F11 누락 기본값·DEV01 expiry 정책은 유지한다. 관련 typed fixture만 새 메타데이터에 맞췄다.
- `src/features/google/google.ts`: providers/readiness, start/finish/signup/cancel을 기존 Origin/CSRF·same-origin/no-store·timeout transport로 연결했다. callback code/token/proof는 frontend에서 읽거나 전달하지 않는다. start 반환 URL은 고정 Google HTTPS authorization endpoint만 허용한다. signup은 이름·이메일·선택 부서만 보낸다. sub/provider/비밀번호/userId/역할 입력0이다.
- 모든 POST 자동 retry0·중복 busy guard·계정 세대/abort·응답 직전 generation 재대조를 적용했다. 취소는 진행 중 finish를 중단할 수 있으나 취소 자체의 중복 POST는 막는다. 성공 auth는 현재 익명 세대에서만 기존 SessionController에 적용한다. 계정 전환/경로 이탈/취소는 profile을 메모리에서 폐기하며 URL/storage/로그에 저장하지 않는다. signup 응답 유실/서버 오류는 profile을 폐기해 상태 확인/재시작을 안내한다.
- `src/features/google/GooglePages.tsx`: providers=false 준비 중 안내·비활성 버튼, 고정 완료/실패 페이지·추가 정보 폼을 구현했다. 완료는 현재 bootstrap 후 finish를 한 번만 요청한다. complete→signup 경로 사이의 복원은 허용하되 이 그룹을 떠나면 layout effect에서 바로 취소/폐기한다. 다른 로그인 계정은 자동 교체하지 않는다. 원문 오류를 반사하지 않고409 SIGNUP_NOT_ALLOWED/SIGNIN_NOT_ALLOWED를 모두 현재 상태 확인/재시작 안내로 처리한다.
- `AuthPages.tsx`/`SignupPages.tsx`에 실제 Google 버튼을 연결하고 `App.tsx`에 provider/고정3경로를 추가했다. 기존 직접 로그인·MFA/F11 제한 라우팅을 먼저 적용한다. `passwords.ts`/`PasswordPages.tsx`와 계정 메뉴는 loginMethods.password=false에서 현재 비밀번호 폼·변경 링크를 제공하지 않고 서비스 비밀번호 없음/수단 연결 미제공을 안내한다.
- membership `review.ts`의 source에 GOOGLE_SIGNUP을 추가해 Google 첫 가입을 직접 가입으로 오인하거나 거절하지 않는다. 기존 심사/재신청·가입 승인 규칙은 유지한다.

## 버튼·로컬 자산

[Google 공식 branding 가이드](https://developers.google.com/identity/branding-guidelines)의 HTML/custom 기준을 확인했다. 현 가이드의 light fill#fff/stroke#747775/text#1F1F1F·Google Sans500·표준 G/좌우12px·logo 뒤10px을 사용하며 한국어 ‘Google로 계속하기’로 표시했다. 서비스 접근성 기준으로 최소 높이44px을 유지한다.

공식 [G PNG](https://developers.google.com/static/identity/images/g-logo.png)는 `public/brand/google/g-logo.png`, [Google Fonts 공식 CSS](https://fonts.googleapis.com/css2?family=Google+Sans:wght@500)가 지정한 폰트는 `src/assets/fonts/google-sans-medium.ttf`에 저장했고 CSS는 `../assets/fonts/google-sans-medium.ttf` 상대 경로로 참조한다. 폰트는 @font-face 로컬 참조만 사용하고 OS 설치0이다. 외부 SDK/One Tap/popup/제3자 이미지·폰트 요청0이며 실제 start 성공 후의 사용자가 선택한 Google 최상위 이동만 허용한다. 공식 자산의 비율/색을 임의로 재작성하지 않았다.

## 실제 검증·회차

모든 cwd=`frontend/`, 실제 package scripts/대상 파일을 먼저 확인했다. Node strip-only 지원 구문·고유 sibling key·SSR 속성순서 비의존·신규 SSR cache `.cache/f12/ssr`/직렬 실행을 사용했다. UI01/F11 기존 회차를 초기화하지 않으며 아래는 새 F12 영향 범위다.

| 실제 명령 | 회차·결과 |
| --- | --- |
| `pnpm typecheck` | 최초1PASS. 첫 검사 뒤 취소 요청 자체 중복 guard를 보완한 최종 소스2회차PASS |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f12-google.test.ts tests/f12-google-ui.test.ts tests/auth.test.ts tests/auth-ui.test.ts tests/signup-ui.test.ts tests/mfa.test.ts tests/f11-passwords.test.ts` | 최초1회27PASS/1FAIL. 신규 GOOGLE_SIGNUP 자가 신청 대역의 기존 memberStatus 누락으로 decoder가 거절한 fixture 오류 |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='F12 Google signup source' tests/f12-google.test.ts` | memberStatus 한 필드 정정 후 해당 실패 case만2회차1PASS. 제품 decoder 변경0·나머지27 반복0 |
| 아래 취소 영향 선택 명령 | 최종 cancel 중복 보완 영향: 기존 취소/late case2회차 + 신규 cancel중복 case최초1회,2/2PASS |
| `pnpm build` | 최초1회PASS·119 modules·exit0 |

취소 영향의 실제 명령:

```sh
node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='F12 duplicate finish|F12 cancel' tests/f12-google.test.ts
```

27건 전체를 다시 실행하지 않았고 성공 범위는 종료했다. 추가 취소 보완은 진행 중 finish 취소와 취소 자체 중복 억제를 구분하려는 동일 승인 기능 범위의 최소 controller 상태다. 서버/계약 변경0이다. 선택 검사는 strict method조합·enabledfalse/목적지·최소 signup body·PENDING·중복/late/다른 계정·취소/충돌/원문 비반사·가입 source·native 필드/로컬 버튼·bootstrap 폼 미표시와 기존 password/session/MFA/F11 보호를 확인했다. 메모리 transport/SSR이며 실제 Google/OIDC·실DB 통합 PASS를 주장하지 않는다.

## QA 서비스·최종 DOM/DTO

소유5174 listener 없음 확인 후 알려진 sandbox 권한 맥락으로 `pnpm dev:qa > .cache/f12/vite.log 2>&1` 최초1회 준비했다. **PID48124/exec96287/cwd `/Users/jason/sourceCode/space-hub/frontend`/node Vite `--mode qa`**, ready69ms. `/login` 준비GET1회200·QA API3001 proxy다. 사용자5173/3000/9229·backend 재시작0. QA 사용 후 frontend 소유자가 이 서버만 종료한다.

- `/login`·`/signup`: button text=`Google로 계속하기`, class=`google-button`, local img aria-hidden, providers `{google:{enabled:false}}`면 disabled+‘준비 중’이다. enabled 조회 실패도 직접 로그인/가입을 막지 않는다.
- `/auth/google/complete`·`/signup/google`: h1=`Google 인증 확인`. 익명 bootstrap 완료 후 POST finish, SIGNED_IN이면 MEMBER는홈/SELF_ONLY는account-status, COMPLETE_PROFILE이면signup/google 추가 정보로 이동한다. 기존 계정이면 ‘현재 로그인 중인 계정을 유지합니다’·현재 계정 링크이며 finish 자동 요청0이다.
- 추가 정보 form aria-label=`Google 가입 추가 정보`. name=`name`/`email`/`department`, 이름·이메일 필수/부서 선택. emailReadOnly=true는readonly input(값 포함), false는연락 이메일 직접 입력/소유 인증 아님 안내. submit=`Google 가입 신청`. profile.expiresAt에 도달하면 폼을 숨기고 명시 재시작을 안내한다.
- ‘Google 가입 취소’→POST cancel204/로그인, ‘로그인 상태 다시 확인’→기존 session GET. 자동 finish/signup 재전송0이다. ‘Google로 계속하기’는 새로운 start다. 실패 경로 h1=`Google 인증을 완료하지 못했습니다`·동의 취소/만료 안내이며 code/query 원문을 읽지 않는다.
- AuthState에 authenticationMethod/loginMethods를 항상 포함한다. Google MEMBER는GOOGLE_ONLY·mfa required/verified=false/factorNONE/freshnull, passwordChangeRequired=false/expiry=null이다. GOOGLE_ONLY/PASSWORD_ONLY 혼용·unknown/null method조합·Google SUPER_ADMIN은 decoder가 거절한다. password메타가false인 계정의 직접 `/account/password`는 ‘서비스 비밀번호가 없는 계정입니다’ 안내와 현재값 폼0이다.
- review source GOOGLE_SIGNUP을 기존 신청 DTO에 넣어 PENDING 본인/운영자 심사를 확인할 수 있다. F11 임시 access와 기존 MFA 우선순위는 그대로다. DOM/capture는 합성 .invalid 자료만 사용하며 Google code/state/token/claim/원문 secret·실계정 캡처/로그0으로 구분한다.

## 현재 대기·IntelliJ

현재 frontend 개발 검사와 독립 합성 UI QA는 PASS이며 backend protocol 회귀 수정·실 Google/사용자 확인은 대기다. API의 Google enabled=false는 실제 Cloud client 미준비를 뜻하며 대역 성공으로 실제 Google 연동을 완료 처리하지 않는다. 독립 QA 후 backend 소유 dev migration/보존·사용자 로컬 Cloud ID/secret 설정·backend 재시작이 필요하다. 사용자가 IntelliJ dev에서 실제 Google 동의/취소→추가 정보/PENDING→다른 로컬 운영자의 승인→Google 재로그인과 기존 직접 이메일 충돌 안내를 확인한다. agent가 사용자 Google 비밀번호/MFA/동의 화면을 대신 조작하지 않는다. F15 계정 연결·실Google ADMIN·배포·Git push는 범위 밖이다.


## 독립 UI QA 결과·소유 서비스 종료

[QA 원본](../../qa/reports/F12/runs.md)·[브라우저1](../../qa/reports/F12/browser-1.json)·[브라우저2](../../qa/reports/F12/browser-2.json): 첫 실행의 첫 checkpoint PASS 뒤 완료 경로 하네스 기대 오류로 FAIL했고, 그 기대를 정정한 뒤 남은3 checkpoint만2차에 PASS했다. 통과 checkpoint/기존 PNG를 반복하지 않았다. 제품 source 추가 수정0이다.

readonly 추가 정보·취소·만료/오류·현재 계정 보존·MFA/F11 우선순위·Google 전용 비밀번호 안내·실 요청 cancel 뒤 다른 계정·late fulfil CDP 거절/영속 저장소0을 확인했다. 전체 API는 합성 대역이며 실제 Google/서버 권한·DB 통합 검증으로 확대하지 않는다. CDP가 거절한 응답을 브라우저가 실제 수신한 것으로 주장하지 않는다.

QA가 [Google 로그인1440](../../qa/artifacts/F12/google-login-1440.png)·[추가 정보360](../../qa/artifacts/F12/google-profile-360.png)2개를 직접 시각 검토했다. 빈 합성 정보만 사용했고 secret/실계정/code/state/token/clipboard0이며 frontend 중복 캡처0이다.

QA Chrome/요청 종료·임시 프로필 정리 뒤 frontend 소유 PID48124의 cwd/node Vite `--mode qa`/listener를 재확인해 SIGTERM1회 정상 종료했다. exec96287 exit143·5174 listener 없음. 사용자5173/3000/9229는 조작하지 않았고 제품/타입/test/build/HTTP 추가 실행·로그 삭제0이다.

**UI 결과와 서버 protocol은 별개다.** QA 인계 시점 backend의 F11/F08 context 회귀 수정은 대기 중이며 해당 원본/수정은 root·backend/QA가 관리한다. frontend 통과 결과를 서버 전체 PASS로 바꾸지 않는다. 실제 Cloud client/secret 설정·dev migration·사용자 재시작/실Google 동의·최종 완료·OPS04는 root 후속이다.

최종 문서 검사 최초1회: 로컬 링크8개 존재·코드 블록 짝 확인 PASS. 이 결과 기록 외 추가 문서/제품 검사는 실행하지 않았다.


## IntelliJ 폰트 경로 resolve 피드백·자산 복구

사용자 IntelliJ의 public 절대 경로 resolve 오류에 따라 공식 폰트 원본을 `public/brand/google/google-sans-medium.ttf`에서 `src/assets/fonts/google-sans-medium.ttf`로 이동하고, `src/app/styles.css`의 @font-face URL 한 곳을 `../assets/fonts/google-sans-medium.ttf`로 바꿨다. 중복 public 폰트는 남기지 않았다. Google logo PNG는 public 경로 그대로이며 새 다운로드/의존성/IDE 설정/글꼴·스타일·동작 변경0이다.

이동 전후 원본은2,017,688bytes·SHA256 `4d6fb537efc4fd169ff6779cff64b3be9fe375dc8451a03bbcc171ad72f20029`로 동일하다. CSS 소스 상대 경로의 실제 파일 존재를 확인했다. 실제 `pnpm build` **F12 누적2회차 추가1회 PASS**(119modules·exit0) 후 생성 CSS가 `/assets/google-sans-medium-BRUHsLqc.ttf`를 참조하고 해당 생성 자산의 크기/해시가 원본과 같음을 확인했다. 이전 public/dist public 폰트는 없다.

타입/test/full QA/브라우저/서버/사용자 프로세스/env/Git 변경0이다. **실제 IntelliJ 경고 해소 여부는 사용자의 재확인 대기**이며 생산 URL 처리만 이번 build/자산 검증으로 확인했다. 다른 기존 PASS를 재실행하지 않았다.
