# PLAN-009 — F17 운영자 추가 인증·복구

버전 **v1.0** · 작성일 2026-11-18 KST · 완료일 2026-11-19 KST · 상태 **COMPLETED** · 작성자 orchestrator

사용자 요청: “F17 ‘운영자 추가 인증·복구’ 진행해줘.” 정책3건 답변 후 사용자 **“PLAN-009 v1.0 F17 승인합니다.”**로 전체 계획을 명시 승인받았다. 승인 전에는 조사·문서만 수행했고 아래 기록에 따라 구현을 시작한다.

기준: [F17 체크리스트](../11-implementation-checklist.md#f17-운영자-추가-인증복구--f08-전-선행), D-40/41, R-19/Q-20, [보안 5.2](../09-privacy-and-security.md#52-세션관리자-보호), [계획 Workflow](../../workflows/plan-feature.md), [F17 계약](../contracts/F17-mfa-api.md).

## 1. 목표·현황·범위

ACTIVE/SUPER_ADMIN이 비밀번호 로그인 뒤 TOTP를 검증해야 관리 기능을 이용하게 한다. 중요 작업은 최근5분 추가 인증을 요구한다. 기기 분실 시 일회용 복구 코드 또는 프로젝트 소유자 승인 오프라인 절차로 새 기기를 등록하고 옛 인증/세션의 재사용을 막는다.

F06/F07 완료 상태다. Session.mfaVerifiedAt은 있으나 MFA 발급은 없고 AdminMfaGuard는 언제나 MFA_REQUIRED로 거절한다. F05 운영자·회원 상태/권한·authVersion 철회·PostgreSQL throttle·CSRF/Origin·React 메모리 세션·QA CDP를 재사용한다. 일반 회원의 로그인 흐름은 유지한다.

포함: 운영자 TOTP 최초 등록·검증·중요 작업 재인증·기기 교체/기존 기기 해제·복구 코드 발급/재발급/사용·오프라인 예외 복구 Tool·DB/키·감사·세션 교체·보안 화면·실제 DB/Chrome/IntelliJ·계측/개선.

제외: F08 심사 API/화면, 일반 회원 MFA, WebAuthn/패스키·SMS/이메일 MFA, Google/F11 비밀번호 복구, Slack 알림 전송, 공개 HTTPS 배포, 운영 키 회전 자동화/KMS·백업/보존 배치, Git commit/push. **실제 dev 운영자의 MFA 초기화를 에이전트가 실행하는 것은 포함하지 않는다.** Tool 구현과 test 합성회원 검증만 승인 요청한다.

## 2. 사용자 확정·구현 제안·미정

| 구분 | 내용 |
| --- | --- |
| D-46 사용자 확정 | TOTP 인증 앱으로 우선 구현 |
| D-47 사용자 확정 | 매 로그인 MFA, 중요 작업은 최근5분 이내 추가 인증. 기존 절대8h/유휴30m 유지 |
| D-48 사용자 확정 | 일회용 복구 코드10개, 코드까지 분실하면 사용자 본인(프로젝트 소유자)이 신원 확인 후 오프라인 초기화 승인 |
| 제안: 대상/시점 | ACTIVE/SUPER_ADMIN만 등록/검증/복구. 최초 운영자도 예외 아님. 비밀번호만으로 관리 접근 불가, MFA 미등록은 등록 안내로 이동 |
| 제안: TOTP | 무작위160bit seed·SHA-1·6자리·30초, 서버 시각의 현재/앞뒤1 step만 허용. 계정별 마지막 소비 step보다 큰 값만 원자 수락. 단순 라이브러리 valid 결과로 재사용 방어를 대체하지 않음 |
| 제안: 중요 작업 | MFA/기기 교체·복구 코드 재발급·보안 설정과 후속 F08 승인/반려 등 관리 쓰기에 FreshAdminMfaGuard 적용. 서버 기준 5분 경계와 같아도 재인증. F08 계약에서 업무 권한/트랜잭션 검사도 연결 |
| 제안: 해제 | 운영자 MFA를 상시 끄는 우회 옵션 없음. 새 기기 등록 확정 때 기존 기기를 해제하거나, 복구에서 기존 기기 사용을 막고 새 등록만 허용 |
| 후속 미정 | 공개 TLS/Origin/프록시, 보존/파기 Q-19, 외부 알림 F38, 실제 KMS/키 회전 운영 절차. 이번 로컬 구현으로 완료됐다고 표시하지 않음 |

TOTP는 피싱 방지 인증 방식이 아니다. 기기/복구 코드·재인증 보호를 적용하며 패스키는 후속 선택이다. 기준은 [RFC6238](https://www.rfc-editor.org/rfc/rfc6238.html), [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)다.

## 3. 상태·세션·원자성 설계

### 상태와 흐름

1. 비밀번호 로그인은 PASSWORD_ONLY. 일반 회원은 기존 흐름, 운영자는 `/security/mfa`의 등록 또는 번호 입력으로 이동한다. 로컬 관리자 로그인 성공을 MFA 완료로 표시하지 않는다.
2. 최초 등록: 현재 비밀번호 재확인 → 해당 세션/회원버전에 묶인5분 pending enrollment → 서버가 생성한 QR/수동 키를 본인에게만 일시 반환 → 앱 번호 확인 → ACTIVE factor 설치·복구 코드10개 발급·현재 세션 회전. 확인 전 pending seed는 유효 MFA가 아니다.
3. TOTP 검증: 유효 로그인 세션·현재 ACTIVE factor·새 step 검증 후 현재 세션만 MFA 확인/ID 회전. 다른 비밀번호 세션에 MFA를 전파하지 않는다. 새 로그인은 항상 미검증으로 시작한다. 이미 MFA 확인된 세션은 `/verify`로 확인 시각을 갱신할 수 없고409로 거절해 비밀번호+새TOTP `/reauth`를 거치게 한다.
4. 중요 작업 재인증: 비밀번호와 새 TOTP를 확인해 현재 세션의 확인 시각/ID를 갱신한다. FreshAdminMfaGuard는5분 이내 증명과 최신 회원/인증 버전/역할을 검사한다. 재인증으로 원래 세션의 절대8시간 기한은 연장하지 않는다.
5. 기기 교체: fresh MFA+현재 비밀번호를 요구해 pending 새 seed 생성. 확인 전 기존 factor는 유지하며 새 코드 확인 때만 원자 교체한다. 기존 코드/복구 세대·다른 세션은 철회한다. 취소/만료 pending은 권한을 바꾸지 않는다.
6. 복구 코드 사용: 비밀번호+미사용 코드 검증 → 그 코드 원자 소비·옛 TOTP 차단·기존 세션 철회 → **새 기기 등록만 가능한 최대10분 복구 세션** 발급. 관리 업무/중요 작업 접근은 거절한다. 새 기기 등록 확정 후 남은 옛 복구 코드도 무효화하고 새10개를 발급한다. 복구 중단/만료 시 남은 미사용 코드 또는 소유자 예외 절차로 다시 시작한다.

복구 상태는 factor의 RECOVERY_REQUIRED와 해당 세션의 복구 기한으로 제한한다. 그 상태에서 비밀번호만 아는 다른 세션이 새 기기를 등록할 수 없어야 한다. 최초 미등록과 복구 대기를 구분한다. 복구 코드나 소유자 grant만으로 비밀번호를 재설정하거나 관리 MFA 증명을 만들지 않는다.

### DB·잠금·권한

예정 모델/열은 아래와 같다. 최종 Prisma 명칭은 동일 의미로 backend에서 일관되게 정하고 계약에 DB 전체 모델을 노출하지 않는다. 새 Prisma migration을 작성해 test→QA→dev 순서로 적용, 기존 migration/표식/계정은 보존한다.

| 대상 | 데이터·제약 |
| --- | --- |
| MfaFactor | userId UNIQUE, ACTIVE/RECOVERY_REQUIRED 상태, factorVersion·recoveryGeneration UUID, 암호문/nonce/tag/keyId, enabledAt·lastAcceptedStep. 평문 seed 없음 |
| MfaEnrollment | user/session/회원버전·용도(최초/교체/복구)·암호화 pending seed·expiresAt5m·소비/취소. 회원당 pending1개, 응답 유실 시 본인 재확인 후 새 pending으로 교체 |
| MfaRecoveryCode | user/factorVersion/별도 recoveryGeneration·무작위 코드의 HMAC hash UNIQUE·createdAt/usedAt/revokedAt. 원문/끝자리 미저장 |
| Session 확장 | mfaFactorVersion·mfaRecoveryUntil 등 최소 증명 상태. 기존 mfaVerifiedAt 재사용. 복구 기한이 끝나면 해당 제한 세션도 거절 |
| OfflineMfaRecoveryRequest | requestId/user/대상 factorVersion·준비/승인 authVersion·grant hash·10분 기한·approvedAt/usedAt·승인자 PROJECT_OWNER/고정 reason. 코드/비밀/신원 확인 자료 원문 미저장 |
| MfaSecurityEvent | 등록/검증/교체/복구/재발급/실패/예외 승인·사용의 고정 event/reason·대상/담당자 유형·시각/requestId. seed/OTP/복구코드·원문IP/UA/본문 없음 |

모든 인증 변경은 User→factor/pending/code→Session의 일관된 순서로 잠그고 회원 상태/역할/버전·세션 기한을 트랜잭션 안에서 재확인한다. TOTP lastAcceptedStep·복구 코드 usedAt·오프라인 grant는 단일 트랜잭션 조건부 갱신으로 동시 재사용을 막는다. 최초 등록 확정/기기 교체 확정/복구 시작/오프라인 승인에는 회원 authVersion을 증가시키고 기존 세션을 철회한다. 온라인 성공 브라우저에만 새 검증/제한 세션을 발급한다. verify/reauth는 현재 세션만 회전하고 다른 기기의 세션을 철회하지 않는다.

factorVersion은 새 기기 등록 확정 때만 새 UUID로 바꾼다. 복구 시작은 RECOVERY_REQUIRED+authVersion 증가로 옛 TOTP/증명을 차단하되 미사용 복구 코드의 factorVersion/세대는 유지해 복구 재시작을 허용한다. 새 기기 확정 때 옛 복구 세대도 모두 철회한다. 단순 복구 코드 재발급은 recoveryGeneration만 교체하며 factorVersion/기존 MFA 세션을 바꾸지 않는다. 오프라인 request는 prepare의 회원버전과 승인 후 회원버전을 구분해 중간 상태/권한/기기 변경을 검출한다.

MFA 승격/등록/교체/재인증의 ID 회전은 기존 absoluteExpiresAt을 보존하고 idle도 그 기한을 넘지 않는다. 이전 Cookie/CSRF는 거절한다. 복구·logout·상태/역할/비밀번호 변경과 경합해 철회된 세션/MFA가 살아나면 안 된다. 인증 DB/키/감사 쓰기 실패는503이며 성공으로 숨기지 않는다. 실패 횟수/실패 이력은 오류 응답 때문에 rollback되지 않게 처리하되 비밀은 기록하지 않는다.

runtime은 factor/pending/code의 필요한 SELECT/INSERT/UPDATE와 pending 제한 정리만 허용한다. 감사는 INSERT와 필요한 RETURNING id SELECT만. offline request는 SELECT와 usedAt 소비에 필요한 **열 단위 UPDATE만**, 승인/생성/삭제 권한은 runtime에 주지 않는다. 기존 bootstrap/migration metadata/DDL 접근 차단 유지. 승인 CLI는 기존 통제된 migrate 접속 경계를 재사용한다.

### 암호화·복구 코드·키

- seed/pending은 Node crypto AES-256-GCM(매번 새96bit nonce/128bit tag)로 암호화, AAD에 target/user/용도/factor 또는 enrollment 식별자를 묶는다. 복호화는 확인에 필요한 순간만 하고 confirmed seed를 다시 조회해 보여주지 않는다.
- `backend/.env.mfa.dev`/`.test`: MFA_TARGET, MFA_KEY_ID, MFA_ENCRYPTION_KEY, MFA_RECOVERY_SECRET. 환경별 별도 무작위32byte 키·0600·Git/Docker 제외·symlink/상속충돌/대상 불일치/필수값 검증·기존파일 덮어쓰기 금지. `.env.mfa.example`은 자리표시자만. auth/DB/bootstrap secret과 분리하며 런타임은 migrate/bootstrap 비밀을 읽지 않는다.
- 키 누락/불일치/복호화 실패는 안전하게 차단하며 자동 키 재생성/기기 초기화를 하지 않는다. 실제 키 회전은 별도 계획으로 다루고 현재 keyId와 일치하는 키를 준비해야 한다.
- 복구 코드 각128bit 이상·읽기 쉬운 그룹 표기,10개 원문은 생성 응답에서 한 번만 표시한다. HMAC은 user/target/세대 목적을 구분해 저장한다. 응답 유실 시 조회로 원문을 복구하지 않고 fresh MFA 후 재발급하며 옛 세대 전체를 무효화한다.
- QR/otpauth URI 생성은 로컬 라이브러리만 사용하고 외부 QR 서비스·CDN·이미지 파일 저장·접속 URL query에 seed를 넣지 않는다. seed URI는 등록 화면 메모리에만 존재한다. 화면 이탈/완료/계정 변경 때 seed/OTP/복구코드를 정리한다.

### 시도 제한

기존 AuthThrottle에 mfa-account/mfa-ip 목적 HMAC key를 분리해 적용한다. 제안은 계정5/IP100회·고정15분 창의 인증 시도 예약, 성공 시 계정만 초기화·IP는 유지다. 등록/검증/복구/재인증의 같은 계정 예산을 공유한다. 잘못된 형식은 값 없는400, 유효 형식의 오답은 일반화된401, 한도 초과429+정수 Retry-After. 코드를 맞혔는지/어느 복구 코드가 남았는지 외부에 상세 노출하지 않는다. 서버 시각을 사용하고 클라이언트 epoch/검증 완료 주장/role을 받지 않는다.

## 4. 오프라인 예외 복구

승인 담당자는 사용자 본인 PROJECT_OWNER다. 신원 확인은 승인 담당자가 별도 통제된 경로에서 수행하는 사람의 절차이며 CLI가 이를 자동 인증했다고 주장하지 않는다. 이메일/Slack/채팅만으로 해제를 허용하지 않는다.

1. backend 소유 `mfa:recovery prepare` 예정 Tool로 명시 target·대상 user·현재 factorVersion을 확인해10분 request와 무작위 grant를 준비한다. grant 원문은 비추적0600 `.env` 요청 파일에만 두고 DB에는 hash만 저장한다. stdout에 출력하지 않는다.
2. 프로젝트 소유자가 해당 대상/사유를 확인한 뒤 `approve` Tool을 직접 실행한다. 매 실제 초기화에는 별도 사용자 명시 승인/직접 실행이 필요하다. runtime API는 approvedAt을 쓸 수 없다. 승인 transaction은 기존 MFA/복구 코드/세션을 철회하고 RECOVERY_REQUIRED로 전환·감사 기록을 남긴다.
3. 당사자가 비밀번호 로그인 후 승인된 미사용 grant를 제출하면 같은10분 기한 안에서 grant를 원자 소비해 제한된 기기 재등록 세션을 받는다. 다른 회원/target/세대·미승인/만료/재사용 grant는 거절한다. 등록 확정 후 옛 grant/세션은 사용할 수 없다.
4. 기한 종료/사용 후 파일을 재사용할 수 없도록 DB에서 차단한다. Tool은 자신이 만든 요청 파일만 정리하고 다른 비밀/자료를 삭제하지 않는다. 응답 유실·만료 시 새 승인 절차로 진행하며 기간 연장/자동 우회는 없다.

실제 dev 운영자에 대한 prepare/approve/reset을 에이전트가 자동 수행하지 않는다. 이번 구현/QA는 test 합성 SUPER_ADMIN으로만 검증한다. F05 최초 운영자·표식은 재생성하지 않는다.

## 5. API·UI 영향

상세 필드는 [F17 계약](../contracts/F17-mfa-api.md)이 원본이다. 기존 `/api/auth/session|login|me`의 AuthState에 MFA 요약을 추가하고 assurance에 PASSWORD_TOTP/RECOVERY_ONLY를 추가하는 **의도된 호환 변경**을 backend/frontend/QA 한 계약으로 적용한다. user/access 의미·일반 회원·쿠키/오류/CSRF·로그 규칙은 유지한다. 정책이 다른 F06 응답을 프론트엔드만 추정해서 읽지 않는다.

- 준비/상태 조회는 readonly로 idle을 늘리지 않는다. 모든 상태 변경은 세션/CSRF/정확한 Origin·no-store·추가키/크기 검사. 성공으로 세션이 바뀌면 새 CSRF/AuthState도 함께 받고 기존 세대 요청은 취소한다.
- 기본 AdminMfaGuard: ACTIVE/SUPER_ADMIN+유효 MFA/현재 factorVersion. FreshAdminMfaGuard: 추가로 검증 시각이 최근5분. 복구 세션/미등록/새 로그인은 두 Guard 모두 거절한다. 보안 요약 API에 실제 Guard를 적용해 현재 단계에서도 HTTP 검증한다.
- `/security/mfa`: 초기 등록 QR/수동 키·6자리 입력·검증/재인증·보안 요약/기기 변경·복구 진입. `/security/recovery-codes`: 메모리의 새 코드10개 일회 표시·보관 안내·명시 완료, 새로고침 시 원문 재조회 불가. `/security/mfa/recover`: 본인 비밀번호+복구 코드 또는 소유자 grant 입력·제한 상태/새 등록 안내.
- 매 로그인마다 운영자는 MFA 화면으로 이동하고 일반 회원 가입/로그인은 유지한다. OTP 자동완성 one-time-code·숫자 키보드·레이블·Tab/Enter·360/1440px, 만료/재사용/오답/429/503·QR/카메라를 못 쓰는 수동 키 경로를 제공한다. 민감 값을 오류/URL/history state/브라우저 저장소/콘솔에 넣지 않는다.
- 비밀번호·OTP·복구 코드는 자동 재전송하지 않는다. 제출 중 중복 방지, CSRF/계정 상태 변경 때 readonly 준비와 사용자 재제출을 구분한다. QR·키·코드를 스크린샷/분석 도구/외부로 보내지 않는다. QA는 사용자 OS 클립보드를 읽거나 바꾸지 않는다.

## 6. 역할·실행 순서·도구

예상45~60개 파일(코드·테스트·문서·migration·역할 잠금 포함, 생성물 제외). 인증을 가로지르는 변경이므로 파일 수로 병렬 팀을 늘리지 않고 **계약 → backend → frontend → 독립 QA** 직렬 조율한다. 계획 단계는 root만 수행하며 서브에이전트는 아직 실행하지 않았다.

| 역할·예정 모델 | 쓰기 범위·완료 인계 |
| --- | --- |
| backend GPT-6.1 Sol·high | backend의 MFA 모듈·Guard/AuthState·Prisma/migration·설정/prepare·offline Tool·tests/fixture/docs, 선택검사·test 적용·QA API3001과 소유 PID/세션/로그 |
| frontend GPT-6.1 Sol·medium | frontend의 AuthState/세션·MFA/복구 화면·컴포넌트/선택검사/docs, QA웹5174와 소유 인계 |
| QA GPT-6.1 Sol·high | qa의 독립 DB/HTTP/보안/Chrome·합성 자료·reports/F17/runs.md 원본, 누적 회차·실제/모의·cleanup |
| orchestrator 부모 설정 | docs/contracts/plans/결정·체크리스트·공통 Workflow/도구 목록·로컬 계측, 사용자 수동 확인·완료 보고 |

각 폴더 단독 작성자·다른 역할 밖 쓰기 금지. 기존 관련 담당자를 재사용하고 실제 배정은 승인 후 기록한다. 인계는 승인·경로/계약·환경·회차·미검증 중심, 공통 원문 재전달/작성 중 파일 반복 조회/성공검사 반복을 줄인다. 큰 backend 작업은 암호/상태/DB → API/복구 → 선택검사/서비스 준비의 내부 체크포인트로 나누되 같은 담당자가 일관되게 수행한다.

새 dependency 승인 요청: backend runtime **otplib13.5.0**(TOTP), **qrcode1.5.4**(로컬 QR), dev **@types/qrcode1.5.2**. 공식 배포/API·Node24 호환·무결성/전이 의존성을 설치 직전 확인하고 해당 backend package.json/lock에 정확 버전 고정한다. 설치 registry 요청에 비밀을 전달하지 않는다. 다른 버전/대체 패키지 필요 시 영향 보고·계획 수정 여부를 판단한다. frontend/QA 새 패키지는 기본 불필요하다. 근거: [otplib releases](https://github.com/yeojz/otplib/releases), [node-qrcode package](https://github.com/soldair/node-qrcode/blob/master/package.json), [types 배포](https://www.npmjs.com/package/@types/qrcode?activeTab=versions).

기존 명령/Tool: backend `pnpm build`(타입 포함)·선택 `node scripts/backend.mjs test <F17 실제대상>`, Prisma db.mjs create/generate/deploy, 추가할 mfa:prepare/offline Tool; frontend 최종 `pnpm typecheck`·F17 선택 Node 검사·`pnpm build`; QA 기존 CDP/Node. 새 명령은 구현 후 실제 package.json/파일을 확인하고 사용한다. 서버/DB 설정·민감파일/로그/캐시는 backend, UI/빌드 캐시는 frontend, QA 결과/프로필은 qa 내부에만 쓴다.

test PostgreSQL15433에 선적용·합성운영자만 생성, F05 초기 운영자/marker·F06/F07 계정/세션/이력 보존. 독립 QA 성공 뒤 dev15432 적용·새 MFA키 준비, 실제 최초 운영자의 등록/인증/코드 보관은 사용자가 IntelliJ에서 직접 한다. 사용자3000/5173/9229는 임의 종료하지 않고 QA3001/5174만 소유자가 확인 후 관리한다. test fixture는 자신이 만든 계정/기기/코드/request/event/session만 정리한다.

승인 후 [사용량 Workflow](../../workflows/record-usage.md)의 F17 start/register/finish1회·로컬 analysis를 재사용한다. `.cache/usage/F17/`만 Git 제외로 저장, 원본 읽기 전용/본문·비밀 미수집/외부전송·상시감시 금지, 등록 전 누락/진행 중/총합 불확실성 명시. 완료된 F06/F07 전체검사와 계측을 반복하지 않는다.

## 7. 검증·완료 기준

원본 `qa/reports/F17/runs.md`. 동일 검증 범위 최초 실패 포함3회, 자동retry0·성공 즉시 종료·수정 영향만 재검증,4회 이상 사용자 별도 승인. 이전 기능의 미해결 범위 회차를 이름만 바꿔 초기화하지 않는다.

| ID | 검증 가능한 기준 |
| --- | --- |
| F17-AC01 | RFC6238 공개 test vector/30초·경계·창·선행0·잘못된 형식, actual test 등록→MFA 확인. 실제 소비 step는 서버에서 산출하고 동시 같은 OTP는 정확1성공 |
| F17-AC02 | 미등록/비밀번호만/일반/미승인/정지/탈퇴·복구 세션은 관리 Guard 거절. 실제 보안 API에서 MFA 성공 후만 허용, 중요 Guard는5분 미만·정확경계/미래시각·factor버전 검증 |
| F17-AC03 | pending5분·session/user/version 바인딩·확인 전 미활성·취소/교체 실패 시 기존기기 유지, 새확인 후 옛seed/코드/세션/증명 철회 |
| F17-AC04 | 코드10개 원문1회/DB HMAC만, 동시같은코드1성공·옛세대/재사용거절, 복구는10분 등록전용·비밀번호만/다른세션등록금지·확정후새10개 |
| F17-AC05 | test offline prepare→소유자 승인→비밀번호+grant→등록전용, 미승인/만료/타target/타회원/타factor/중복승인·동시grant재사용거절, runtime 승인권한없음·실제dev초기화미실행 |
| F17-AC06 | 암호문/nonce/AAD/tag/keyId 변조/누락 fail-safe, secret/env0600·Git/Docker 제외·target분리, seed/OTP/코드/키 비노출. 실제 DB/키 장애는 모의와 구분 |
| F17-AC07 | 승격/등록/교체/재인증의 ID/CSRF 교체·절대8h/유휴30m보존·logout/상태·권한/비밀번호변경경합 후 증명복원없음·재로그인MFA다시요구 |
| F17-AC08 | 제한/실패감사 유지·동시횟수·429/Retry-After·DB503·Origin/CSRF/추가키/고정오류·no-store·기존일반로그인/가입 영향검사 |
| F17-AC09 | 실제Chrome 등록/검증/교체/코드보관화면/복구·fresh만료/늦은응답/탭/오류,360/1440·키보드/레이블·스토리지/로그/프로필 정리. 실제개인기기seed나사용자클립보드 접근없음 |
| F17-AC10 | dev/test migration·권한·기존표식/계정보존. 사용자 IntelliJ에서 본인 인증 앱 등록→실제TOTP→로그아웃/재로그인 추가인증→복구코드보관 확인. 실제dev계정복구는실행요구하지않음 |
| F17-AC11 | 계약/회차/보안경계·실제/모의·미검증 기록, 역할별 로컬 사용량 분석·개선 반영·기능 완료/push 구분 |

테스트는 합성 seed/코드/시각으로 단위경계를 검증하고 실제 HTTP/DB는 test 자체시각/소유 합성요소만 사용한다. production 시계 우회/고정 OTP·숨은 관리 bypass를 추가하지 않는다. 서로 다른 합성 factor/시간 step을 계획해 이미 소비한30초 OTP를 무작정 반복하지 않는다. API/암호화/OTP 단위 성공을 실제 개인 인증 앱 검증으로 대신하지 않는다.

## 8. 위험·복구·승인 요청

위험은 최초 등록 가로채기·OTP/복구/grant 재사용·기기변경 잠금 경합·암호화 키 분실·재인증 유실·민감 QR/코드 노출이다. 현재 비밀번호 재확인/짧은 pending·세션 바인딩·서버 권한/버전·암호화/AAD·단일사용·예외 승인 분리로 통제한다. 키 분실은 자동 reset이 아닌 소유자 통제 절차 대상이다. QR/코드는 사용자 본인이 보관하고 에이전트/보고서에 전달하지 않는다.

DB 변경은 새 migration과 최소 grant로 전진 적용, 기존 migration/reset/drop/db push/volume삭제·bootstrap재실행 금지. 실패 시 MFA/관리 작업을 안전하게 막고 읽기 진단·상태 보고, 임의 password-only 우회나 복구코드 삭제로 통과시키지 않는다. 일반 로그인 가용성 영향·복구 요청/키 보존 상태를 확인하고 필요한 전진 수정은 승인 범위/3회 한도 안에서 수행한다. 주요 계약/정책/권한/외부서비스가 달라지면 영향 작업 중단·계획 수정·재승인.

승인 요청: **PLAN-009 v1.0 F17 전체** — 위 제안/계약, 역할별 구현·명시한 backend 패키지 설치·dev/test migration/별도키 준비·test 합성 복구/승인 Tool 검증·QA서비스 관리·사용자 최초실등록·계측/개선. 실제 dev MFA 초기화·공개배포·외부알림·Git commit/push·QA4회 이상은 포함하지 않는다.

승인 이력: 2026-11-18 KST 정책3건 답변 → v1.0 계획/계약 작성 → 사용자 **“PLAN-009 v1.0 F17 승인합니다.”**. 위 제안·계약·역할별 구현/패키지·dev/test migration/키·합성 복구/QA/계측 범위를 승인받았다. 실제 dev MFA 초기화·공개배포·Git commit/push·QA초과는 포함하지 않는다.

실제 배정: F17 사용량 시작/역할 등록 경계 확보. 기존 `/root/backend_f06`를 backend 담당으로 재사용(GPT-6.1 Sol·high), backend 준비 후 기존 `/root/frontend_f06`를 frontend 담당으로 재사용(GPT-6.1 Sol·medium), frontend 준비 후 기존 `/root/qa_f06`를 독립 QA 담당으로 재사용(GPT-6.1 Sol·high)한다. 각 역할은 자기 폴더만 수정한다.

backend 중간 결과: 승인 패키지 설치·client generate·F17 build·선택 단위/HTTP/설정5건·test 키 준비·test migration 각1회 PASS. 첫 실제 HTTP smoke는 HTTP 전에 합성 User INSERT 컬럼/값 수 불일치로 실패했고 해당 updatedAt 값만 보완해2회차 PASS(제품 API 수정0). 등록/복구/오프라인 test 승인·재등록·동시 OTP 단일소비·세션 회전/기한 보존·합성 cleanup/기존 baseline 보존을 확인했다. 기본 Admin/Fresh의 활동 갱신과 상태조회용 ReadonlyAdminMfaGuard를 분리했다. frontend 구현/독립 QA·dev 적용·사용자 확인 전이며 상세 회차는 역할 인계에서 QA 원본으로 통합한다.

backend 추가 보안 검토: 암호문/nonce/tag의 canonical Base64 검증 보강 후 build2·GCM 영향 검사2회차 PASS. 이미 MFA인 세션이 OTP만으로 freshness를 갱신하지 못하도록 `/verify` 초기 승격 전용을 명확히 했고 build3·해당 신규 단위1회·실제 HTTP 영향 범위(보수 누적3회) PASS. build와 해당 HTTP 범위는 기본 한도 소진, 추가 동일 검증은 사용자 별도 승인 전 실행하지 않는다. 최종 QA API는 최신 빌드로 소유 재시작했으며 독립 QA는 기존 결과를 재사용하고 추가 경계/보안/브라우저 범위를 검증한다.

frontend 인계: AuthState/assurance·MFA/복구UI·세션 회전과메모리 정리를 연결했다. 동일 탭 BroadcastChannel 자기 echo를 제거하고 다른 탭 동기화를 유지했다. 최종 타입·선택18건·build 각1회차 PASS. 실제 API/사용자 클립보드 접근0. 독립 QA 진행 중이며 dev 적용·사용자 인증 앱 검증·종료 계측 전이다.

최종 자동 실행 결과: 독립 QA의 실제 GCM 변조/감사·pending 바인딩/만료·fresh5분/절대기한·복구코드 동시성/복구기한/기기교체·기존 증명 철회·호출 제한과 Chrome 등록/코드표시/다른탭/오류/지연 응답이 PASS, 미해결 제품 결함0. 오프라인 추가 공격 경계는 파일 소유권 때문에 backend 소유자가 test에서 실행해 QA가 인계받았다. 기기 교체/복구 Chrome 묶음은 최초 입력 단계 실패(준비 상태 대기 문제 가설) 후2회차 PASS, 제품 코드 변경/추가 build0. 상세 누적 회차·실제/모의·미검증은 QA 원본으로 통합한다.

개발 준비: dev migration·기존 데이터/세션/권한/표식 보존 최초1회 PASS(2026-11-18T08:44:16.119Z, dev 합성 probe0). MFA dev키 최초 prepare와 환경/용도 분리·0600/Git/Docker 제외 검증 PASS(08:44:34Z). 에이전트는 실제 F05 운영자 등록/초기화·오프라인 prepare/approve를 실행하지 않았다. QA API/웹은 각 소유자가 종료했고 사용자 dev 프로세스는 조작하지 않았다.

완료 기록(2026-11-19 KST): 사용자 **“인텔리제이에서도 확인 하였습니다.”** 답변을 받았다. 직전 요청한 본인 인증 앱 등록·TOTP·복구 코드10개 보관·로그아웃/재로그인 새 OTP 확인의 AC10 사용자 수동 검증을 충족했다. 실제 dev 복구/초기화는 요청하거나 수행하지 않았다. 역할별 로컬 사용량 종료 기록/분석·공통 개선 반영으로 AC11도 완료했다. 루트 잠정·등록 전 누락·부모/자식 총합 보류를 로컬 기록에 명시했다. **F17 구현·검증 완료 / commit·push 미실행 / push 별도 승인 필요**. 다음 후보 F08은 사용자 선택·상세 계획 승인 후 진행한다. 실제 장애 주입/공개TLS/KMS·키 회전/보존 정책 등 미검증·후속 범위는 유지한다.
