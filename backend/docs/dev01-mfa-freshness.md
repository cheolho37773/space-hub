# DEV01 개발용 MFA 세션 유지 — backend 인계

기준: [PLAN-015 v1.0](../../docs/plans/PLAN-015-DEV01-development-mfa-session.md), [공개 계약 v1.0](../../docs/contracts/DEV01-mfa-freshness.md). 사용자 “PLAN-015 v1.0 DEV01 승인합니다.”(2026-11-20 17:01 KST) 후 `/root/backend_f08_resume`의 기존 backend 배정(GPT-6.1 Sol/high)을 재사용했다. thread/모델을 새로 만들거나 별도 독립 식별하지 않았다. backend/**만 수정했으며 UI01 결과는 보존했다.

## 적용 범위와 파일

- `scripts/settings.mjs`: 선택 키 `DEV_MFA_SESSION_FRESHNESS`의 정확한 true/false·미지정=false, 파일/상속 환경 충돌 검사와 검증된 dev/development·loopback/기존 dev 포트·DB 경계를 적용한다. test true/오타/대상 불일치는 고정 오류로 거절한다. 기존 child `toolEnvironment(loadTargetEnv(...))` 전달 경로를 그대로 사용한다.
- `src/common/config/runtime.ts`: 읽기 전용 `mfaFreshnessPolicy: RECENT|DEV_SESSION` 타입. 실제 값은 기존 runtime validator가 만든다.
- 새 `src/modules/auth/mfa-freshness.ts`: 중앙 verified/live-session/freshUntil/fresh 판정. RECENT는 min(인증시각+5분,절대만료), DEV_SESSION은 절대만료다. 절대/유휴 만료·철회·authVersion/issuedVersion 불일치, 비활성/일반 회원·미인증·미래 인증·기기 버전 불일치·복구 세션을 통과시키지 않는다. 기존 SESSION_INVALID/MFA_REQUIRED/MFA_RECOVERY_RESTRICTED/MFA_FRESH_REQUIRED 오류를 재사용한다.
- `auth.service.ts`: optional APP_CONFIG 주입·미주입 RECENT 기본, 인증/런타임 target 일치·dev 정책 loopback 재확인, `requireFreshMfa(actor,now)` 메서드와 모든 AuthState의 `mfa.freshnessPolicy`/동일 계산 freshUntil. 기존 두 인자 직접 constructor 호출과 기존 Nest provider 구성을 유지한다. actor의 서버 세션 조회·유휴/절대 만료·철회/버전 검사·8h/30m 갱신 로직은 변경하지 않았다.
- `auth.guards.ts`: 기본 free helper는 RECENT 호환 재export, FreshAdminMfaGuard는 AuthService의 현재 정책을 호출한다. `mfa.service.ts`의 기기 교체 시작/확정·복구 코드 재발급, `membership-review/review.service.ts`, `member-admin.service.ts`, `member-role.service.ts`의 각 transaction 직접 검사도 같은 메서드를 사용한다.
- `mfa.service.ts`의 security 요약에 `freshnessPolicy`를 추가했다. 기기 교체 start의 현재 비밀번호, confirm의 새 기기 TOTP·enrollment id/session/authVersion/기한, 수동 reauth의 비밀번호+TOTP 검증은 유지했다. 복구 코드 재발급은 기존 body 계약을 유지한다. 기존 factor/MFA/세션 rotate·감사 저장 로직을 재작성하지 않았다.
- `.env.app.example`: default false·개발 한정 주석. 비추적 `.env.app.dev`의 해당 키만 true로 설정하고 다른 줄/비밀·0600·Git 제외를 확인했다. `.env.auth`/`.env.mfa`는 변경하지 않았다.
- 새 `tests/dev01-policy.test.ts`/`dev01-boundaries.test.ts`: 설정·시간/만료·DI·Guard·실제 AuthService 조회·각 transaction 호출·MFA 증명 대역 검사. 기존 f08/f09/f10/f17 테스트 mock에는 새 AuthService 메서드 한 항목과 필요한 import만 추가했다. 다른 테스트 기대값/보호 기준을 약화하지 않았다.

API 경로/요청/오류/CSRF·DB 모델/마이그레이션·패키지·Cookie 경로 변경0이다. policy enum은 서버 런타임 설정에서만 나오며 요청/URL/쿠키·frontend 환경 변수로 선택하지 않는다. 익명/일반/미인증 응답에도 표시용 정책 필드는 있으나 인증/관리 권한을 주지 않는다. 미인증·복구 전용은 freshUntil=null이다.

## 실제 실행·회차

cwd `/Users/jason/sourceCode/space-hub/backend`, 자동 retry0. 기존 `backend.mjs test`는 node --test만 실행하고 build를 내부 수행하지 않는 것을 확인했다. 따라서 build의 타입 검사를 한 번의 통과 증거로 재사용하고 별도 typecheck를 추가하지 않았다.

| 범위 | 누적 회차 | 실제 명령·결과 |
| --- | --- | --- |
| DEV01 build/타입 | 1/3 | `node scripts/backend.mjs build` FAIL TS2352. 새 테스트의 빈 Request/Response assertion이 실제 transport 타입과 충분히 겹치지 않음. 제품 소스 오류는 아님 |
| 위 대역 타입 최소 수정 후 | 2/3 | 같은 build PASS. unknown 이중 assertion을 추가하지 않고 비연결 Node IncomingMessage/ServerResponse를 기반으로 입력/응답 대역을 만들고 닫도록 수정. listener/네트워크 연결0 |
| DEV01 설정·정책·직접 경계 | 1/3 | `node scripts/backend.mjs test dist/tests/dev01-policy.test.js dist/tests/dev01-boundaries.test.js` PASS5/5 |
| 변경 영향 기존 경계만 | 1/3 | `node scripts/backend.mjs test --test-name-pattern='F08 decisions\|F09 status transactions\|F10 role transaction shares\|F17 Guard/AuthState' dist/tests/f08.test.js dist/tests/f09.test.js dist/tests/f10.test.js dist/tests/f17.test.js` PASS4/4 |
| 로컬 옵션 반영 | 1/3 | 기존 private-file loader로0600 확인→해당 키만true 수정→나머지 내용/값 일치·dev 설정 검증·Gitignore 확인 PASS. 원문 출력0·서버 재시작0 |
| 정적 인계 검사 | 1/3 | 직접 호출 전부 AuthService 경유 검색·로컬 링크/표/fence·공백 확인 PASS |

DEV01 검증 범위의 원본은 비추적 `backend/.cache/DEV01/verification.json`, 실행 출력은 같은 폴더의 `build-1.log`, `build-2.log`, `selected-1.log`, `affected-1.log`다. 독립 QA는 이를 `qa/reports/DEV01/runs.md`로 통합한다. UI01이나 과거 F17/F08/F09/F10의 기존 한도를 초기화하거나 전체 검증을 재실행한 것이 아니며, 새 승인 정책의 영향받은 경계만 확인했다. 성공한 검사는 종료했다.

검증된 결과:

- 설정은 dev true만 DEV_SESSION이며 미지정/false는 RECENT다. test true·오타/빈 값·상속 충돌·host/port/NODE_ENV/target 불일치를 거절한다. production은 현재도 지원하지 않아 거절하며 운영 배포 실증 완료로 표시하지 않는다.
- RECENT 299999ms 허용/300000ms 거절, DEV_SESSION 6분 경과 허용·freshUntil 절대만료 일치. 절대/유휴 만료·철회·authVersion 불일치는 순수 정책과 실제 AuthService authenticate/actorInTransaction의 가짜 DB 경로 모두 거절한다. 기기 불일치·미인증·복구·미래 인증·비활성/일반 회원도 예외로 통과하지 않는다.
- 같은 기존 actor/mfaVerifiedAt을 dev true/false AuthService에 주입해 재시작 후 기준 변경에 해당하는 즉시 RECENT 재평가를 확인했다. DB/session에 새 영구 표시를 저장하지 않는다. optional APP_CONFIG 미제공 시 RECENT DI와 기존 constructor 호환을 확인했다.
- F08/F09/F10의 transaction 잠금 이후 정책 호출을 계측해 RECENT 거절/DEV_SESSION 통과를 확인했다. 통과 다음 읽기에서 명시적 대역 sentinel로 멈춘 결과는 실제 업무 commit/DB 검증으로 표시하지 않는다. 실제 서비스 메서드의 호출·현재 정책 연결 검증이다.
- MFA 교체 시작은 잘못된 현재 비밀번호를 거절하고 dev의 오래된 verified 세션+올바른 비밀번호는 허용했다. 교체 확정은 dev에서도 잘못된 새 기기 TOTP를 거절했다. 코드 재발급은 dev verified 세션에서 기존 계약대로 동작하고 순수 가짜 저장소에 hash만 남겼다. 수동 reauth는 dev에서도 잘못된 새 TOTP를 거절했다. security 요약의 정책/시각도 일치했다. 실제 계정/기기/복구 코드는 변경하지 않았다.

첫 build의 실패 원인은 I/O 대역의 구체 타입 부족이었다. 실제 Node HTTP 기반 대역으로 해결했고 서버를 열거나 unsafe unknown assertion으로 타입을 숨기지 않았다. 관련 없는 구현/검사·새 도구/의존성을 추가하지 않았다.

## 활성화 상태·사용자 확인·해제

**설정 파일의 true 반영은 완료, 현재 실행 중인 backend의 적용은 미확인**이다. 에이전트는 사용자3000/5173/9229 프로세스를 시작/종료/재시작하지 않았다. 현재 Run이 소스 watch로 갱신돼도 부모 wrapper의 환경 파일 로딩을 새로 수행했는지는 보장하지 않으므로 본인 IntelliJ Run을 재시작해야 한다.

1. 사용자가 IntelliJ backend의 기존 `start:dev` 또는 `start:debug` Run을 중지하고 같은 Run을 다시 실행한다. 대응 명령은 backend 폴더의 `pnpm start:dev` 또는 `pnpm start:debug`이며 같은 포트에 Run을 겹치지 않는다. 비밀 값을 IDE/채팅에 복사하지 않는다.
2. frontend 변경 반영 후 본인 운영자로 새 로그인하고 MFA를 한 번 완료한다. 개발용 세션 유지 안내와 서버 mfa.freshnessPolicy=DEV_SESSION을 확인한다. QR/seed/OTP·쿠키·복구 코드를 채팅/스크린샷에 보내지 않는다.
3. 같은 유효 세션에서5분이 지난 뒤 관리 화면을 다시 연다. 재인증 폼이 반복되지 않고 기기 교체/복구 코드 재발급의 작업 진입이 가능한지 안전한 화면만 확인한다. 실제 교체 확정·복구 코드 재발급·다른 회원 정지/권한 변경은 수동 확인의 필수가 아니다.
4. 로그아웃/유휴30분/절대8시간 만료/새 로그인에서는 다시 로그인 MFA가 필요하다. 이 옵션은 세션 수명을 연장하지 않는다.

해제: backend `.env.app.dev`에서 키를 false로 바꾸거나 제거하고 본인 backend Run을 재시작한다. 동일한 기존 mfaVerifiedAt으로 즉시 RECENT의5분을 재평가한다. DB 정리·세션 수명 수정·운영자 MFA 초기화가 필요하지 않다. 배포 기본은 RECENT이며 향후 배포에 이 옵션을 기본 true로 확장하지 않는다. 현재 운영 런타임은 미구현으로 운영 검증 완료를 주장하지 않는다.

## 독립 QA 가짜 provider 인계

별도 backend API3001이나 실제 DB를 준비하지 않았다. QA는 자기 폴더의 격리 Nest HTTP listener를 사용하고 안전한 임의 loopback 포트로 실행/종료한다. 사용자3000/5173/9229를 사용하지 않으며 test15433을 dev DB로 위장하지 않는다.

- `AppModule.register(runtime, authConfig, mfaConfig)`의 **세 인자를 모두 합성 값으로 제공**한다. `readRuntimeConfig`에는 dev/development·127.0.0.1:3000과 `databaseUrl('dev','space_hub_app',충분히긴합성문자열)`·flag true를 넘겨 실제 설정 검증을 통과시킨다. 실제 listener는 app.listen(0,'127.0.0.1')로 격리한다. 가짜 DB provider를 주입하기 전 실제 PrismaService를 실행하지 않는다. 인자를 생략해 실제 auth/MFA 파일 loader를 호출하지 않는다.
- `PrismaService`를 useValue 가짜 provider로 override한다. 실제 AuthService를 유지하고 `$transaction`, User owner 조회·세션/회원/MFA join의 `$queryRaw`, 필요한 `$executeRaw`와 업무 ORM 메서드만 메모리로 제공한다. 질의별 행은 복제해 반환하며 session touch가 미리 준비한 만료 actor를 되살리지 않게 한다. 실제 DB 연결0을 분리 기록한다.
- 합성 actor는 ACTIVE/SUPER_ADMIN, authVersion=issuedVersion, 미래 absolute/idle, factor ACTIVE·factorVersion=mfaFactorVersion, mfaVerifiedAt=현재-6분을 사용한다. 미인증·만료·철회·기기 버전 불일치·복구 variants를 같은 HTTP 경계에 넣는다. 실제 authenticate/actorInTransaction을 무조건 actor 반환 mock으로 바꾸면 만료 검증 증거가 사라지므로 그 경계를 유지한다.
- Cookie는 검증한 dev session명/host127.0.0.1/path`/api`·canonical43자 합성 token, Origin은 dev5173·CSRF는 실제 합성 AuthSecurity의 sessionCsrf를 사용한다. raw 쿠키/CSRF·사유/OTP·개인정보를 로그/콘솔/HAR에 남기지 않는다. 설정/정책/대상 응답의 허용 boolean·고정 코드만 기록한다.
- backend의 직접 경계 구성은 `tests/dev01-boundaries.test.ts`, 실제 AuthService 조회/DI 구성은 `tests/dev01-policy.test.ts`를 참고한다. RECENT는 같은 actor로5분 오류, DEV_SESSION은 세션 수명 안에서 통과하며 최종 요청의 현재 actor를 검사해야 한다. MfaSecurity 단독 응답에는 session이 없으므로 absolute 일치 확인을 가정하지 않는다.

실제/모의 구분: 현재 backend 결과는 순수·가짜 provider 단위 검증이다. 독립 실제 HTTP 대역·frontend 안내/decoder·사용자 IntelliJ 재시작/5분 경과는 후속 확인이다. 실제 DB/MFA 기기·배포 통과로 바꾸어 표시하지 않는다.

UI01/OPS04 계측이 활성 상태라 DEV01/OPS05 독립 집계는 불가하며 역할에서 계측을 새로 시작하거나 원본을 수집하지 않았다. root가 혼입/미집계 한계를 기록한다. Git stage/commit/push·외부 전송·DB/migration·실제 계정 변경0이다.
