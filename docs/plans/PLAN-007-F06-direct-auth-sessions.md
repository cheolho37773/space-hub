# PLAN-007 — F06 직접 로그인·로그아웃·세션

작성일: 2026-11-18 KST · 버전 **v1.0** · 상태 **DONE**

## 1. 목표·현재 상태·범위

사용자 요청은 “F06 ‘직접 로그인·로그아웃·세션’ 진행해줘.”다. 계획 작성 당시 F05 회원/자격/역할·Argon2id·dev/test 초기 운영자와 F04 QA 기반, OPS01 계측 도구가 준비돼 있었고 인증 HTTP·세션·로그인 화면은 없었다. 이후 아래 승인 기록에 따라 구현 중이다.

목표: 사용자가 IntelliJ로 실행한 웹에서 이메일·비밀번호로 로그인하고, 서버 세션으로 본인 상태를 확인하며, 로그아웃/만료/철회 후 이전 세션을 사용할 수 있게 하지 않는다. [체크리스트](../11-implementation-checklist.md#f06-직접-로그인로그아웃세션) · [계획 Workflow](../../workflows/plan-feature.md)

포함: 인증 계약·PostgreSQL 세션/호출 제한·CSRF/Origin·Cookie·권한/철회 기반·API·로그인/상태/로그아웃 UI·합성/실제 DB/HTTP/브라우저·IntelliJ 검증·문서/계측. 신규 npm 의존성은 기본적으로 추가하지 않고 기존 Node/Nest/Express/Prisma·React·QA CDP를 재사용한다. 필요성이 생기면 설치 전에 영향과 계획 차이를 검토한다.

제외: 가입/심사/관리자 업무 API·비밀번호 복구·Google OAuth·Kakao/Naver·MFA 실제 구현·예약·공개 배포·Git commit/push. F05 bootstrap은 다시 실행/초기화하지 않는다.

## 2. 확정·제안·미정

| 항목 | 기준 |
| --- | --- |
| 로그인/역할 | D-37/38: 이메일·비밀번호, MEMBER/SUPER_ADMIN. Google은 F12, 건물 관리자는 F10에서 결정 |
| 만료 | 사용자 확정 D-40: **모두 절대8시간·유휴30분**. 만료 시각과 같아도 거절. 절대 만료는 연장하지 않음 |
| MFA | 사용자 확정 D-41: F06은 로컬 로그인·세션만. 기존 F17을 앞당겨 F08 운영자 관리 API의 선행 조건으로 추가. 방법/등록/복구 담당자는 F17 계획에서 결정 |
| 접속 | 사용자 확정 D-42: 외부 인터넷 접속 허용 방향. 현재 F06은 기존 loopback 유지. 공개 배포의 HTTPS·Secure Cookie·신뢰 프록시·운영 Origin은 별도 배포 단계에서 검증 |
| 이 계획의 제안 | PostgreSQL 서버 세션, 아래 제한된 MFA 미완료 상태/CSRF 설계, 계정5·IP100회/15분 제한, 브라우저별 다중 세션 허용·로그아웃은 현재 세션만. 로그인 성공 시 현재 세션 ID 교체 |
| 후속 미정 | 이메일 검증/복구·일반 가입 비밀번호 정책·인증 기록 보존 Q-19·MFA 방법 Q-20. 세션 기술 만료와 개인정보 보존 기간을 동일시하지 않으며 공개 전 남은 보존/정리 정책 확정 |

제안은 이 계획 승인 시 채택한다. 미정 정책을 묵시적으로 확정하지 않는다. 관리자 로그인 성공을 MFA 완료 또는 관리 업무 권한 사용 완료라고 표시하지 않는다.

## 3. API·세션·보안 설계

경로·입출력·Cookie·오류·권한 상태의 원본은 [F06 인증 API 계약 v1.0](../contracts/F06-auth-api.md)이다. backend/frontend는 동일 필드와 code를 사용한다. 기존 health API와 오류/로그 계약을 보존하며 인증 전용401/403/429 허용 코드를 고정 매핑으로 추가한다.

### 데이터와 원자성

| 대상 | 변경·제약 |
| --- | --- |
| User | 내부 authVersion 정수 추가(default0). 상태/역할/이메일 변경 시 DB trigger로 증가. 공개 응답에서는 제외 |
| Session | UUID·userId·무작위 세션 원문의 SHA-256 해시 UNIQUE·발급 authVersion·createdAt/lastSeenAt·idleExpiresAt/absoluteExpiresAt·revokedAt·향후 MFA 확인 시각 nullable. 만료/회원 조회 index, 원문/원문 IP·UA 저장 안 함 |
| AuthThrottle | HMAC으로 가명화한 이메일/IP·창 구분 키, 카운터·창 만료 시각. 원문 식별자 미저장. 만료 창은 bounded 정리하며 업무/감사 이력의 보존 기간을 새로 정하지 않음 |

기존 PasswordCredential INSERT/해시 변경/삭제도 authVersion을 증가시킨다. 상태·권한을 바꿨다가 돌려도 옛 세션이 살아나지 않게 한다. 기존 User/credential·초기화 표식은 보존하며 F05 bootstrap/기본 권한을 느슨하게 하지 않는다.

세션 발급은 자격 검증 후 최신 회원 상태/버전을 잠금·재확인하는 트랜잭션으로 수행한다. 요청의 actor/status/role을 신뢰하지 않는다. 현재 브라우저의 이전 세션 철회와 새 발급도 원자화하고 다른 기기의 유효 세션을 임의로 모두 지우지 않는다.

매 인증 요청에서 DB의 현재 사용자·버전·철회·두 만료 시각을 확인한다. 유휴 갱신은 조건부 UPDATE로 절대 만료를 넘지 않고, 로그아웃과 경합해 철회/만료 세션을 되살리지 않는다. 상태/역할 변경은 다음 서버 검증에 반영하며 진행 중인 미래 업무의 쓰기 권한은 해당 트랜잭션에서도 확인하도록 인계한다.

`GET /auth/session`은 유휴 갱신 없는 상태 확인이다. 명시적 `/auth/me`와 후속 보호 API 요청만 활동으로 갱신한다. 자동 heartbeat로 유휴시간을 무기한 늘리지 않는다. 주기적인 세션 polling도 하지 않는다.

### 자격·권한·호출 제한

F05 이메일 정규화·해시 검증을 재사용한다. 존재하지 않는 이메일도 동등한 dummy KDF 경로를 사용해 계정 존재의 과도한 노출을 줄인다. 입력은 email/password만 허용하고 password는 F05 자원 상한1024 UTF-8 byte를 유지한다. 가입 비밀번호 정책을 새로 확정하지 않는다.

ACTIVE는 업무 접근 가능, PENDING/REJECTED는 본인 상태/로그아웃만 가능한 SELF_ONLY, SUSPENDED/WITHDRAWN은 신규 세션 거절이다. 실제 세션으로 회원을 구성하는 Guard와 ACTIVE 검사·관리자+MFA 검사를 분리한다. F06에서는 MFA 확인을 발급하지 않으며 관리자 Guard는 MFA_REQUIRED로 막힌다. 존재하지 않는 예약/심사 API를 만들거나 검증 완료로 주장하지 않는다.

PostgreSQL 호출 제한은 HMAC 키의 고정15분 창을 사용한다. 예약/차단은 원자적이며 잠금 순서를 일정하게 해 동시 시도에서도 우회하지 못하게 한다. 성공 시 이메일 카운터만 초기화하고 IP 한도는 유지한다. DB 장애 시 메모리/무제한 fallback 없이503으로 차단한다. 현재 trust proxy=false를 유지해 임의 X-Forwarded-For를 신뢰하지 않는다. 로컬 프록시에서는 IP가 loopback으로 보이는 한계를 문서화하고 공개 배포 때 신뢰 프록시를 별도 설계한다.

### 비밀·Cookie·CSRF·로그

target별 `backend/.env.auth.dev`/`.test`에 서로 다른 무작위32byte AUTH_SECRET과 target을 0600·Git/Docker 제외로 준비한다. 예시는 placeholder만 둔다. `auth:prepare` 예정 helper는 기존 파일/값을 덮어쓰지 않는다. 런타임은 명시적 target의 파일만 읽고 누락·symlink·권한·충돌을 안전하게 거절한다. 프론트엔드에는 비밀 설정을 넣지 않는다.

이 비밀은 도메인을 구분한 HMAC(CSRF/제한 키)에 사용한다. 익명 CSRF는 서명/발급 시각/유효15분·헤더/HttpOnly Cookie 일치, 로그인 후는 세션 해시에 결합된 HMAC을 검증한다. Origin도 정확히 검증한다. 공개 배포의 Cookie는 Secure 필수이고 현재 HTTP loopback에만 예외를 둔다. target별 Cookie 이름으로 포트가 다른 dev/test의 충돌도 방지한다. 비정상/중복 Cookie와 불명확한 파싱은 거절한다.

인증 응답 no-store, 비밀 없는 기존 요청 로그를 유지한다. 토큰·CSRF·password·PHC·Cookie·본문·원본 DB 오류를 로그/보고/브라우저 저장소에 남기지 않는다. POST 실패 시 프론트엔드에서 자격을 자동 재전송하지 않는다. DB/네트워크 장애를 로그인 실패 또는 로그아웃 성공으로 숨기지 않는다.

## 4. 프론트엔드·사용자 흐름

- 기존 공통 레이아웃에 로그인/현재 사용자·로그아웃을 연결한다. `/login`에 이메일·비밀번호·명확한 오류/대기/중복 제출 방지·접근성·password manager/붙여넣기를 제공한다. Google 버튼은 F12 이전에 동작하는 것처럼 표시하지 않는다.
- 앱 시작의 읽기 전용 session 조회 → 익명/회원/SELF_ONLY 판정. 로그인 성공 후 홈 또는 `/account-status`, 실패/제한/네트워크 상태를 고정 한국어로 안내한다. 가입/복구/심사 UI는 아직 제공하지 않는다. 기존 홈/서비스 상태는 공개 안내로 유지한다.
- 세션/CSRF/개인 데이터는 메모리만 사용한다. API는 같은 출처·credentials·no-store·AbortSignal을 사용한다. 401/로그아웃/계정 교체 때 기존 개인 요청을 취소하고 세대 번호로 늦은 응답이 이전 회원 데이터를 복원하지 못하게 한다.
- 로그아웃 서버 성공 전에 완료로 표시하지 않는다. 실패 시 개인정보 노출을 줄이고 종료 미확인/재시도를 안내한다. 자격/CSRF를 자동 재전송하지 않는다. returnTo는 허용 내부 경로만 사용한다.
- 다른 탭은 BroadcastChannel의 비밀 없는 변경 신호/창 복귀 시 readonly session 확인으로 동기화한다. localStorage나 주기 heartbeat를 추가하지 않는다. 만료 타이머의 확인도 readonly로 제한한다.

## 5. 환경·마이그레이션·소유권·순서

기존 dev15432/test15433의 app schema에 새 migration을 create-only로 작성하고 test부터 적용한다. enum/표식·기존 migration은 수정하지 않는다. session/throttle의 필요한 명시적 DB 권한과 trigger를 검증하며 runtime에 bootstrap/migration 메타데이터 권한을 주지 않는다. reset/db push/volume 삭제는 금지한다.

QA API3001은 backend 소유자가 기존 프로젝트 QA 프로세스의 PID/실행 경로·관리 인계를 확인한 뒤 필요한 경우에만 F06 코드로 교체한다. 정체가 불명확하면 중단/종료하지 않고 보고한다. QA 웹5174는 frontend 소유자가 관리한다. 사용자3000/5173/9229 프로세스는 임의 종료하지 않는다. F05 계정·표식·비밀 파일을 재생성하지 않는다.

예상 약40~55개 코드/설정/테스트/문서(생성물 제외). 인증은 전 영역 변경이므로 **단일 오케스트레이션에서 계약 확정 → backend → frontend → QA로 직렬 인계**한다. 역할별 쓰기는 유지하며 병렬 팀으로 계약을 분리하지 않는다. 계획 작성은 주 세션 단독이며 서브에이전트는 실행하지 않았다.

| 역할·예정 모델 | 소유 파일·책임 |
| --- | --- |
| backend / GPT-6.1 Sol·high | `backend/src/modules/auth/`의 controller/DTO/session/CSRF/limit/Guard, 기존 HTTP/config/module 연결, Prisma schema/new migration, auth 비밀 준비·실행·QA fixture driver·테스트·문서 |
| frontend / GPT-6.1 Sol·medium | `frontend/src/features/auth/`, shared API/세션 상태, app 레이아웃·라우팅·스타일, 역할별 테스트/문서. server 계약은 읽기만 |
| QA / GPT-6.1 Sol·high | `qa/tests/{integration,e2e,security}/`의 F06 검증·합성 fixture·스크립트·`qa/reports/F06/runs.md`. 기존 CDP 재사용, 준비된 서비스 사용 |
| 오케스트레이터 / 부모 설정 상속 | `docs/contracts/`·계획/결정·체크리스트·가이드, 기존 계측 CLI·로컬 분석 |

승인 후 순서: F06 계측 start/역할 register → backend 구현·단위/최소 HTTP·test migration/비밀 준비 → 계약/서비스 인계 → frontend 구현/자체 검사 → 실제 QA·관련 결함 최소 수정 → dev 적용·사용자 IntelliJ 로그인/로그아웃 확인 → 계측 finish/분석·완료 기록. 실제 담당 ID·모델 배정은 실행 시 기록한다. 계측 대상은 승인 후 구현 구간이며 이번 계획 작성 구간의 사용량은 포함하지 않는다.

실제 배정: `/root/backend_f06` = GPT-6.1 Sol·high, `/root/frontend_f06` = GPT-6.1 Sol·medium, `/root/qa_f06` = GPT-6.1 Sol·high. 동일 계약으로 backend → frontend → 독립 QA 순서로 인계했으며 각 역할 폴더만 수정한다. 오케스트레이터는 현재 주 세션 설정을 유지한다.

API/웹은 소유자만 시작/종료하고 출력도 자기 폴더다. QA 자동화 프로세스에는 **test용** `.env.bootstrap.test`의 로그인 필드만 메모리로 읽어 브라우저/HTTP 입력에 사용하는 범위를 승인 요청한다. 프롬프트/원문 출력/산출물·HAR에는 복사하지 않는다. F05의60분은 초기화 CLI의 창이며 기존 계정 로그인 암호를 만료시키는 것이 아니다. 만료된 초기화 파일을 이유로 bootstrap을 다시 실행하지 않는다.

QA 합성 회원/세션·철회/만료/역할 변경은 사전에 합의한 test 전용 driver/transaction으로 생성·검증한다. F05의 실제 초기 운영자 비밀번호/역할·완료 표식을 변경/정리하지 않는다. cleanup은 이번 검증의 합성 데이터만 대상으로 하며 사용자가 직접 실행하는 dev는 건드리지 않는다.

## 6. 검증·완료 기준

예정 명령은 기존 `pnpm typecheck`/`pnpm build`와 구현할 backend/frontend/QA의 F06 선택 테스트다. F05/F03 전체 묶음을 반복하지 않고 변경한 공통 오류/health·관련 경계를 포함한다. 명령은 실제 package.json 확인 후 실행한다.

| ID | 실행 가능한 수용 기준 |
| --- | --- |
| F06-AC01 | 실제 QA 계정 로그인·me·logout, 세션 원문 DB/JSON 비저장·로그 비노출, 새 로그인 ID 교체·이전 Cookie 거절 |
| F06-AC02 | 모두 절대8h/유휴30m·유휴 갱신 상한·서버 재기동 후 유효 세션 지속. 만료/철회·logout 경합이 유효성을 복원하지 않음 |
| F06-AC03 | PENDING/REJECTED SELF_ONLY·정지/탈퇴 거절, 상태/역할/암호 변경과 복원 후 옛 세션 거절. MFA 미완료 관리 Guard 거절 |
| F06-AC04 | Origin/익명·세션 CSRF·교차 target·중복/변조 Cookie·입력 주입·고정/외부 returnTo 거절, HTTPS 설정/로컬 예외 검증 |
| F06-AC05 | 없는 계정/오답 동일 응답·dummy KDF, 계정/IP 한도·원자성·429/Retry-After, DB 장애는503으로 실패 안전 |
| F06-AC06 | 실제 Chrome 로그인/새로고침/로그아웃·만료 UI·느린 이전 응답/계정 전환·탭 동기화, 360/1440px·키보드/레이블, 영속 저장소/로그에 비밀 비노출 |
| F06-AC07 | dev/test migration·비밀 분리/0600/Git/Docker 제외·F01/F02/F05 보존. 앱의 bootstrap/metadata 권한 미확대·runtime 비밀 격리 |
| F06-AC08 | 사용자의 IntelliJ API start:dev/웹 dev에서 실제 F05 dev 계정 로그인·새로고침·로그아웃 확인. 자동/수동 근거 분리 |
| F06-AC09 | 실제 계약·변경 소유권·누적 회차·미검증 기록, 로컬 사용량 분석과 검증된 개선 반영 |

만료 검증은 합성 시각·test 전용 만료 데이터로 수행하고 실제8시간 대기나 production 타이머 우회 설정을 추가하지 않는다. 같은 원인의 개발/QA 검증은 최초 포함 최대3회·자동 재시도0. 성공 시 종료하고 실패 영향 범위만 재실행한다. 요청 로그·브라우저 증거는 상태/요청ID/보안 속성 위주이며 Cookie/자격 값은 제거한다. 실행 원본은 `qa/reports/F06/runs.md`다.

## 7. 위험·복구·승인 기록

주요 위험: CSRF bootstrap/다중 탭 경합·logout/유휴 갱신 경합·권한 변경 세션 재사용·로컬 HTTP 예외의 외부 확대·비밀/로그 노출. 계약의 안전한 실패와 상태/버전 조건부 갱신을 독립 검증한다. 기존 데이터/마이그레이션은 보존하고 실패 시 자동 DROP/reset·이전 비밀 덮어쓰기를 하지 않는다. 이미 적용된 schema는 상태를 보고하고 후속 복구를 검토한다.

공개 접속·운영자 MFA·보존 정책이 해결된 서비스라고 표시하지 않는다. 공개 배포는 HTTPS·프록시/Origin·Secure Cookie·F17 MFA·남은 보존/운영 정책 검증 후 별도 승인한다. 이메일/비밀번호 외 실제 외부 서비스 자격·계정 정보는 필요 없다.

승인 요청: **PLAN-007 v1.0 F06** — 위 제안과 계약, backend/frontend/QA 구현·dev/test DB/비밀·확인된 QA 서비스 교체·test 자격 메모리 사용·자동/수동 검증·계측/개선 범위.

현재: **F06 구현 완료**. backend·frontend 자체 검증·독립 자동 QA·dev/test 적용·사용자 IntelliJ 확인 PASS. 역할별 사용량 종료 기록·분석 완료(루트 잠정·등록 전 누락·총합 보류를 로컬 기록에 명시). commit·push 미실행 / push 별도 승인 필요.

완료 기록: 2026-11-18 KST 사용자 **“F06에 대해서 확인완료하였습니다.”**. 직전 요청한 IntelliJ dev 로그인·새로고침 후 로그인 유지·로그아웃 확인의 완료 답변으로 AC08을 충족했다. AC09의 로컬 사용량 종료 기록과 분석 및 검증된 개선 반영까지 마쳤다. 다음 기능은 사용자 선택·별도 계획 승인 후 진행한다.

승인 기록: 2026-11-18 KST 사용자 **“PLAN-007 v1.0 F06 승인합니다.”**. 위 제안과 계약·backend/frontend/QA·dev/test DB/비밀·QA 서비스 교체·test 자격 메모리 사용·검증·계측 범위를 승인받았다. F06 시작 계측을 확보하고 구현을 시작한다. Git commit/push와 F17 구현은 포함하지 않는다. 실제 담당과 실행 결과는 회수 후 기록한다.

추가 검증 승인: backend 빌드1회차 테스트 타입 오류 실패→2회차 통과→수정 명령 미실행 상태의 불필요한3회차 기존 코드 통과. 이후 잠금 순서 보강의 검증을 위해 사용자에게 범위/원인/예상1분 이내·추가1회 요청을 제시했고, 사용자가 **“추가 빌드 1회 승인 (권장)”**을 선택했다(2026-11-18 KST). 허용 범위는 backend의 `pnpm build` 누적4회차 한 번이며 실패 시 추가 반복 승인은 포함하지 않는다.

실행 결과: 승인된 build4 PASS. [QA 원본](../../qa/reports/F06/runs.md)에 개발 인계·독립 실제 DB/HTTP/Chrome·회차·미검증을 통합했다. 권한/자격 변경 철회, logout 경합, 8h/30m 및 절대 상한, 서버 재기동 지속성, 계정/IP 원자 제한, CSRF/Origin·입력, 360/1440px·키보드·탭·만료·네트워크 오류 시나리오가 통과했다. Chrome 지연응답은 첫 실패의 상세 원인을 미확정으로 남기고 하네스의 취소 관측을 보완해2회차 PASS(제품 수정0). dev 적용은 기존 F01/F02/F05 보존·비밀/권한 분리 검증과 함께 완료했다. QA API/웹은 각 소유자가 종료했고 사용자 dev 프로세스는 변경하지 않았다. 실제 DB 장애 주입·공개 HTTPS·MFA 구현은 미실행이며 모의/후속 범위를 구분한다.

근거: [OWASP Session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [NestJS Guards](https://docs.nestjs.com/security/authorization). 기존 설치 버전은 각 역할 package.json을 기준으로 한다.
