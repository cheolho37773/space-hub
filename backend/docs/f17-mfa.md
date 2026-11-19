# F17 운영자 TOTP·복구 실행 안내

기준: [PLAN-009](../../docs/plans/PLAN-009-F17-admin-mfa-recovery.md), [F17 API 승인 계약](../../docs/contracts/F17-mfa-api.md), [실행·회차 증거](f17-verification.md). 독립 QA 원본은 QA가 작성하는 `qa/reports/F17/runs.md`다.

## 설정·실행

기존 Node24.22.2/Nest12.5.1/Prisma7.10.1을 유지한다. 승인된 runtime `otplib13.5.0`/`qrcode1.5.4`, dev `@types/qrcode1.5.2`만 정확 버전으로 추가했다. 공식 registry의 버전/배포 integrity/전이 의존성과 설치 후 로컬 타입/API를 확인했다. Node24에서 RFC 벡터·로컬 QR·실제 DB/HTTP 검증이 통과했다. 설치 lifecycle scripts는 실행하지 않았다.

`pnpm mfa:prepare -- test` / `pnpm mfa:prepare -- dev`는 target별 `.env.mfa.test` / `.env.mfa.dev`에 MFA_TARGET/MFA_KEY_ID/MFA_ENCRYPTION_KEY/MFA_RECOVERY_SECRET을 준비한다. 두 키는 서로 다른 무작위32byte이고0600·Git/Docker 제외다. 기존 파일은 검증만 하며 덮어쓰지 않는다. 누락·symlink·권한·canonical 인코딩·상속충돌·target/용도 충돌은 거절한다. 예시는 `.env.mfa.example` 자리표시자뿐이다.

기존 `pnpm start:test` / IntelliJ `pnpm start:dev` / `pnpm start:debug`는 선택한 앱/auth/MFA 설정을 검증한다. runtime은 migration/bootstrap 파일을 읽지 않는다. MFA 키가 없거나 맞지 않으면 자동 재생성/기기 초기화로 우회하지 않는다. 독립 QA 성공 뒤 backend 소유자가 dev migration/키 준비·읽기 보존 검증을 최초1회 완료했다. 사용자 프로세스의 재시작과 실제 최초 운영자 등록은 사용자가 직접 한다. 실행/시점은 [검증 인계](f17-verification.md)에 기록했다.

`node scripts/f17-migration-check.mjs test`는 새 F17 migration을 기존 db tool로 적용하고 기존 user/credential/event/bootstrap/session·legacy grants·F01/F02를 전후 비교한다. runtime offline request는 SELECT와 usedAt UPDATE만, 감사는 INSERT/id RETURNING만 허용됨을 실제 app 연결로 확인한다. dev 실행은 QA 성공 뒤 한 번 수행하고 합성 계정을 만들지 않는다. migration 파일 이동 뒤 빈 이전 디렉터리를 남기지 않도록 적용 전 파일 존재를 검사한다.

## 인증·권한 경계

일반 회원 흐름은 유지한다. ACTIVE/SUPER_ADMIN의 비밀번호 로그인은 PASSWORD_ONLY이며 매 로그인마다 추가 인증한다. AuthState에 mfa 요약과 PASSWORD_TOTP/RECOVERY_ONLY assurance가 추가됐다. 등록/검증/재인증/복구의 응답은 계약대로 `{ auth, ... }`이며 기존 session/login/me는 AuthState 직접 형식이다.

초기 등록은 비밀번호 재확인→세션/회원버전에 묶인5분 pending→새 OTP 확인이다. pending 원문 seed/otpauth URI/`image/png` QR data URL은 생성 응답에서만 반환한다. 확정 시 factor 활성화·복구 코드10개·현재 세션 회전, 기존 세션 철회를 원자 처리한다. 기기 교체는 fresh MFA+비밀번호가 필요하며 확인 전 기존 기기를 유지한다. 취소/만료는 기존 기기를 끄지 않는다.

`verify`는 해당 로그인의 PASSWORD_ONLY→PASSWORD_TOTP 초기 승격만 허용한다. 이미 유효한 MFA proof가 있는 세션은409 MFA_STATE_CONFLICT로 거절한다. 중요작업 freshness는 비밀번호+새 TOTP의 `reauth`로만 회복한다. 인증된 세션의 절대8시간 기한은 회전/승격으로 연장하지 않는다. 유휴는 최대30분이며 복구 세션은 복구 기한도 상한으로 적용한다.

기본 AdminMfaGuard/FreshAdminMfaGuard는 명시 보호활동으로 idle을 갱신한다. GET security는 별도 ReadonlyAdminMfaGuard를 실제 적용해 idle을 늘리지 않는다. status도 readonly다. Fresh guard는 서버 시각5분 경계/미래 proof·회원/기기버전 불일치를 거절한다. 후속 F08 쓰기는 같은 업무 transaction 안에서도 회원/권한/증명을 재확인해야 한다.

모든 인증 변경은 User→factor/enrollment/recovery-code/offline-request→Session 순서로 잠그고 다시 검사한다. TOTP는 SHA-1/6자리/30초·현재±1 step이며 계정의 마지막 소비 step보다 커야 한다. 같은 OTP의 동시 소비는 정확1성공이다. 새 기기 확정 때 factorVersion을 바꾸고, 단순 복구 코드 재발급은 recoveryGeneration만 바꾸어 기존 유효 MFA 증명을 유지한다.

seed는 AES-256-GCM의 매번 새96bit nonce/128bit tag로 암호화하고 target/user/purpose/factor 또는 enrollment ID를 AAD로 결합한다. canonical base64url도 검사해 decoder가 비문자를 무시하는 모호성을 막는다. 등록된 seed를 다시 조회해 보여주는 API는 없다. 복구 코드10개는 각160bit 무작위·5글자 그룹이고 DB에는 target/user/generation HMAC만 저장한다.

코드 복구는 비밀번호+미사용 코드 원자 소비→RECOVERY_REQUIRED·authVersion 철회→최대10분 RECOVERY_ONLY다. 이 세션은 새 기기 등록/본인상태/logout만 가능하고 Active/Admin/Fresh 관리 Guard를 통과하지 못한다. 미사용 옛 코드로 복구를 다시 시작할 수 있지만 새 기기 확정 시 옛 generation은 모두 폐기한다. 상시 MFA 해제 옵션은 없다.

MFA 시도는 별도 mfa-account5/mfa-ip100·고정15분 창을 공유하고 성공 시 계정만 초기화한다. 실패 예약/감사는 오류 transaction 밖에서도 보존된다. 형식 오류는400, 인증수단 오답은 일반화401, 제한은429+Retry-After, DB/키/암호화/감사 장애는503이다. seed/OTP/코드/키/본문/원문IP를 감사·로그에 남기지 않는다. 쿠키는 transaction commit 뒤에만 보낸다.

## 오프라인 PROJECT_OWNER 예외 Tool

실제 dev 운영자에 대한 prepare/approve/reset을 에이전트가 자동 실행할 권한은 없다. 실제 요청마다 프로젝트 소유자의 별도 명시 승인 또는 직접 실행이 필요하며 사람의 신원 확인은 별도 통제 경로에서 수행한다. `--owner-confirmed`는 그 확인을 대신하는 자동 신원 인증이 아니다. 이번 QA는 소유 test 합성 SUPER_ADMIN만 사용했다.

```text
pnpm mfa:recovery -- prepare <test|dev> <명시 user UUID> <현재 factorVersion UUID>
pnpm mfa:recovery -- approve <test|dev> <prepare가 만든 절대 요청파일 경로> --owner-confirmed
pnpm mfa:recovery -- cleanup <test|dev> <동일 요청파일 경로>
```

prepare는 기존 migration 접속의 소유권/DB/역할/기기버전을 검사해10분 request와 무작위 grant를 만든다. grant 원문은 backend의 비추적0600 `.env.mfa-recovery.<target>.<requestId>`에만 쓰고 stdout에는 request ID/파일 경로/만료시각만 출력한다. DB에는 HMAC만 저장한다. 승인 transaction은 준비 당시 회원/기기버전을 재검사하고 회원버전 증가·기존 코드/세션/기기 사용 차단·PROJECT_OWNER 감사를 수행한다. runtime API는 생성/승인 열을 쓸 수 없다.

당사자는 승인 후 다시 비밀번호 로그인하고 grant를 메모리에 입력해 제한 재등록 세션을 받는다. grant는 단일사용·같은10분/target/user/factor/승인후 회원버전에 묶인다. 미승인/만료/타 대상/중복 승인/재사용은 거절한다. 사용/만료된 자신의 요청파일만 cleanup할 수 있다. 원문 grant/신원 자료를 채팅·로그·명령 인자에 복사하지 않는다.

## test fixture·예산

`node scripts/f17-qa-driver.mjs smoke test`는 소유 합성 운영자로 등록/코드/취소/복구/재로그인 MFA/오프라인 승인/동시OTP를 검사한다. `reauth test`는 기존 MFA의 verify 우회 차단과 password+새 OTP 재인증만 검증한다. `budget test`는 읽기 전용이다. 성공 묶음을 반복하지 않고 인계된 회차를 재사용한다.

QA가 요청한 추가 offline 공격 경계는 backend 소유자가 `node scripts/f17-offline-security-check.mjs test`로 최초1회 실행해 통과했다. 요청파일을 backend에 쓰므로 QA가 직접 실행해 역할 경계를 넘지 않는다. 미승인/타회원/만료/중복승인/준비 뒤 role 복원 변경·동시 grant/재사용 거절을 검사하고 자기 합성계정/요청파일을 정리한다. 다른 fixture의 baseline 변경과 겹치지 않게 시작/종료 시점을 조율한다.

`scripts/f17-qa-fixture.mjs`를 import해 `createMfaFixture()`와 `createMfaBrowser()`를 사용한다. 반환하는 합성 자격/seed/코드/토큰/grant는 메모리에서만 사용하고 객체 전체를 출력하지 않는다.

- `create({ role?, status? })`: 무작위 f17 합성 회원을 소유 등록한다. 실제 F05 운영자는 사용/변경하지 않는다.
- `otp(seed, -1|0|1)`: test 시점의 창 내 번호를 메모리로 생성한다. 현재 step을 확정에서 소비했다면 검증에는+1을 한 번 사용하거나 서로 다른 합성 factor를 배치한다. 소비한 step을 재시도하거나 production 시계를 바꾸지 않는다.
- `inspect(user)`: factor 상태·암호문 존재·코드 hash/사용가능 개수·고정 감사 kind만 반환한다. 원문/hash 자체는 반환하지 않는다.
- `budget(user?)`: mfa IP100/소유 계정5의 count/remaining/resetAt만 반환한다. 로그인/가입 카운터와 별도다.
- `prepareOffline(user)` / `approveOffline(path)`: 소유 합성 ID/자체 요청파일만 허용한다. grant는 반환값 메모리에만 두고 파일을 보고서/HAR에 복사하지 않는다.
- `ageFresh` / `expirePending` / `expireRecovery` / `nearAbsolute`: 자기 계정/세션의 경계 데이터만 조정한다. nearAbsolute는 idle2초/absolute5초다.
- `expireOffline(path)`: 자기 요청만 만료시킨다. `corruptFactor(user, field)`는 자기 ciphertext/nonce/tag/keyId/factorVersion에 고정 fault를 넣고 메모리 복원 함수를 반환한다. finally에서 복원한다.
- `plaintextAbsent(user, longSecrets)`: 자기 MFA 관련 DB 행에 긴 합성 seed/코드/grant 원문이 없는지 boolean으로만 검사한다. OTP6자리의 우연한 부분문자열을 비노출 증거로 삼지 않는다.
- `change(user,{status,role,password})`: 자기 합성 회원만 변경한다. `preserved()`/`close()`는 기존 baseline을 비교하고 소유 MFA/감사/offline/code/enrollment/session/credential/event/user와 자체 요청파일만 정리한다. 전체 throttle/기존 계정/표식은 지우지 않는다.
- browser `request`는 같은 test Origin/cookie/CSRF를 메모리 관리하며 auth wrapper의 새 CSRF를 반영한다. `token()`/`snapshot()`은 자기 합성 replay/race 검증용 메모리 값이고 출력/저장을 금지한다.

`expireOffline`는 위 추가 offline 경계에서 첫 실제 검증을 통과했다. 그 밖의 추가 fault/만료 helper의 실제 결과는 독립 QA 원본을 따른다. 기본 smoke 성공을 별도 동작의 성공 근거로 대신하지 않는다. 실제 개인 인증 앱·공개 HTTPS·KMS/키 회전·보존 배치·외부 알림은 이번 자동 검증 범위 밖이다.

## 사용자 IntelliJ 수동 확인

dev 준비는 완료됐고 QA API3001은 소유자가 종료했다. 사용자가 기존 IntelliJ backend dev/debug와 frontend dev를 직접 실행하거나 필요한 프로세스만 직접 재시작한다.

1. 기존 dev 운영자 이메일/비밀번호로 로그인하고 `/security/mfa`에서 현재 비밀번호를 재확인한다.
2. 본인 TOTP 인증 앱으로 QR 또는 수동 키를 등록하고 표시된6자리 번호로 등록을 확정한다. QR/키/번호는 채팅이나 보고서로 보내지 않는다.
3. 한 번 표시되는 복구 코드10개를 본인이 안전한 장소에 보관하고 보관 완료를 누른다. 새로고침으로 원문을 재조회할 수 없다.
4. 로그아웃 후 다시 비밀번호로 로그인해 추가 인증이 다시 필요한지 확인한다. **등록/검증에 이미 쓴 번호는 재사용할 수 없으므로 인증 앱에 다음 새 번호가 표시될 때까지 기다린 뒤 제출한다.**
5. 필요 시 중요 작업 재인증은 비밀번호와 새 번호를 함께 입력한다. 이미 MFA를 마친 세션은 번호만 넣는 초기 verify를 재사용하지 않는다.

실제 dev 복구 코드 사용/오프라인 초기화/기기 분실 절차를 수동 확인을 위해 실행할 필요는 없다. 에이전트는 실제 F05 운영자를 등록·초기화하거나 복구시키지 않았다. 사용자 수동 등록/재로그인/복구 코드 보관 확인은 아직 대기다.
