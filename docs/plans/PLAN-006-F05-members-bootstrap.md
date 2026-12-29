# PLAN-006 — F05 최초 운영자·회원 상태·권한 기반

작성일: 2026-11-17 KST · 버전 **v1.0** · 상태 **COMPLETED**

## 1. 목표·현재 상태·범위

사용자 요청은 “F05. 최초 운영자·회원 상태·권한 기반을 진행해줘.”다. 계획 당시 선행 F04/OPS01은 완료했고 회원/인증 모델은 없었다. 실제 승인·구현·검증 결과는 8절에 기록했다.

목표는 회원 상태·역할·비밀번호 저장 기반과 최초 운영자 CLI를 제공하고, F06에서 사용할 로컬 테스트 운영자를 안전하게 준비하는 것이다. [F05 체크리스트](../11-implementation-checklist.md#f05-최초-운영자회원-상태권한-기반) · [요구사항](../02-functional-requirements.md) · [사용량 Workflow](../../workflows/record-usage.md)

포함: Prisma 모델/마이그레이션·최소 이력, 회원 생성/권한 판정의 내부 서비스, 비밀번호 해시/검증, 일회성 초기화 CLI·비밀 설정, dev/test 적용·합성/실제 DB 검증·문서화.

제외: 회원가입/로그인/관리자 HTTP API와 화면·세션·MFA·이메일 발송/인증·Google OAuth·Kakao/Naver·건물 관리자·예약·배포·Git commit/push. 이 기능의 내부 정책 검증을 실제 HTTP 인증/접근 제어 완료로 표시하지 않는다.

## 2. 확정·제안·미정 사항

| 항목 | 상태·처리 |
| --- | --- |
| 초기 역할 | 사용자 확정 D-37: 전체 운영자 `SUPER_ADMIN`, 일반 회원 `MEMBER`만. 건물 관리자는 F10에서 결정 |
| 직접 로그인 식별자 | 사용자 확정 D-38: 이메일 주소. 별도 아이디 미수집. 모든 가입 경로 운영자 승인·Google 동일 이메일 자동 병합 금지 유지 |
| 이메일 정규화 | **이 계획의 제안:** 앞뒤 공백 제거·소문자 정규화·최대254자·기본 이메일 문법 검증·정규화 값 UNIQUE. 비밀번호 없는 Google 전용 회원도 같은 이메일 필드 사용. 기존 이메일이라는 이유로 OAuth identity를 자동 연결하지 않음 |
| 회원 상태 | 기존 기획의 PENDING/ACTIVE/REJECTED/SUSPENDED/WITHDRAWN을 저장·판정에 사용. 생성 기본 PENDING, 나머지 전이 업무/API는 F08/F09 이후 |
| 최초 운영자 | **제안:** 가입 신청과 구분된 오프라인 초기 프로비저닝만 ACTIVE/SUPER_ADMIN 생성 허용. 일반 회원은 PENDING/MEMBER로만 생성. 계획 승인이 이 초기 프로비저닝 범위를 포함 |
| 초기 비밀·시간 제한 | **제안:** dev/test별 무작위32byte 비밀번호를 base64url로 저장, CLI 실행 준비 시점부터 최대60분 내 초기화. 완료 후 반복 초기화·비밀번호 덮어쓰기·자동 복구 금지 |
| 남은 정책 | 일반 가입 비밀번호 규칙·이메일 검증/복구 수단은 해당 후속 단계에서 결정. 운영자 MFA/복구 Q-20과 상담실 예외 권한은 미정이며 이번 CLI 구현으로 확정/면제하지 않음 |

이번 질의의 사용자 선택은 D-37/38과 기획에 반영했다. 이메일 정규화·60분 초기화 창 등 위 **제안**은 이 계획 승인 시 채택하며, 동의 전 임의 확정하지 않는다. 실제 운영자의 이메일·비밀번호를 채팅으로 요청하지 않는다.

## 3. 데이터·도메인·API/UI 영향

모든 신규 모델은 기존 PostgreSQL `app` schema에 둔다. Prisma Migrate만 사용하고 F01 표식·F02 데이터/권한·기존 migration SQL은 보존한다.

| 모델 | 최소 필드·제약 |
| --- | --- |
| User | UUID, 정규화 email UNIQUE(254자), name(1~100자), department 선택, status 기본PENDING, role 기본MEMBER, createdAt/updatedAt. 상태/역할 enum 사용, 이메일 정규화 DB CHECK 병행 |
| PasswordCredential | userId PK/FK, passwordHash(PHC 형식), changedAt. 비밀번호 없는 회원 허용. 원문/복호화 가능 비밀번호는 DB에 저장하지 않음 |
| MemberSecurityEvent | UUID, 대상 회원, 행위자 nullable(초기 CLI), 사건 종류·이전/이후 상태·시각·고정 사유 코드. 이메일/이름/해시·토큰·자유 JSON/본문 중복 저장 금지 |
| BootstrapState | 고정 단일 키, initializedAt·최초 회원 참조. migration이 미초기화 행을 생성. 성공 후 영속 차단 근거로 보존하며 운영자 정지/권한 변경으로 재초기화되지 않음 |

AuthIdentity·Session·RoleAssignment/건물 범위·심사 상세는 해당 후속 기능에서 구체화한다. 회원 삭제·보존 기간을 임의 확정하지 않으며 이력 파기 기능은 범위 밖이다.

내부 `createPendingMember`는 email/name/department만 허용하고 status/role/hash 등 임의 필드를 거절한다. User와 생성 이력은 한 트랜잭션으로 저장한다. 비밀번호 계정 저장은 별도 자격 서비스로 분리한다. 공개용 회원 조회는 명시적 select로 인증 비밀을 제외한다.

재사용 권한 판정은 ACTIVE만 서비스 이용 가능, 관리 판정은 ACTIVE+SUPER_ADMIN만 허용한다. 신뢰 가능한 서버 내부 회원 조회 결과를 입력으로 사용하며 request body의 actor/role/status를 신뢰하지 않는다. 현재는 순수/DB 정책 검증이고 실제 세션·Guard 적용은 F06이다. 신규 HTTP 경로·응답 계약·프론트엔드 변경은 없다.

## 4. 비밀번호·최초 운영자 CLI

### 해시

Node24.22.2에서 `node:crypto.argon2` 존재를 읽기 전용으로 확인했다. 신규 의존성 없이 **비동기 Argon2id**, 무작위16byte salt, 메모리19456KiB·passes2·parallelism1·tag32byte를 제안한다. PHC 형식에 알고리즘/버전/매개변수/salt/hash를 저장하고 검증은 허용 형식·비용 상한 확인 후 timingSafeEqual을 사용한다. 비밀번호/해시는 로그·보고서·예외에 출력하지 않는다.

실제 설치 Node/@types에서 API·형식·다른 비밀번호 거절·서로 다른 salt·자원 비용을 승인 후 검사한다. 미지원이면 중단하고 보고하며 알고리즘/패키지를 조용히 교체하지 않는다. 일반 가입 비밀번호 정책을 무작위 초기 비밀번호로 대체하지 않는다. [OWASP 기준](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Node Argon2 API](https://nodejs.org/api/crypto.html#cryptoargon2algorithm-parameters-callback)

### 실행·비밀 설정

다음은 **승인 후 제공할 예정 명령**이다. 실제 구현된 package/script와 확인한 후 실행한다. 작업 디렉터리는 backend다.

| 예정 명령 | 책임 |
| --- | --- |
| `pnpm db:migrate:create -- f05_members` | 기존 안전 wrapper에 기능명 옵션을 추가, dev/shadow의 create-only로 신규 migration 작성 |
| `pnpm db:migrate -- dev` / `-- test` | 기존 대상 검증을 유지해 환경별 적용 |
| `pnpm bootstrap:prepare -- dev` / `-- test` | 기존 파일을 덮어쓰지 않고 0600 초기화 입력 파일 준비. 환경별 합성 운영자 이메일/이름·서로 다른 비밀번호·대상·생성/만료 시각. 값은 출력하지 않음 |
| `pnpm bootstrap:admin -- dev` / `-- test` | 명시 대상·파일/DB 신원·시간 창을 검증하고 최초 운영자 한 명을 트랜잭션으로 생성 |
| `pnpm test:f05` | backend 단위/합성 검증. 실제 DB 초기화 묶음과 구분 |

실제 파일은 비추적 `backend/.env.bootstrap.dev`/`.test`, 예시는 placeholder만 담은 `.env.bootstrap.example`이다. 시작 파일은 외부 임의 경로·환경 덮어쓰기·symlink·잘못된 권한·과도한/만료된 시간 창을 거절한다. 초기 이메일은 예약된 `.invalid` 도메인의 환경별 합성 값이며 사용자가 IntelliJ에서 로컬 비밀 파일을 직접 확인해 F06 테스트에 사용한다. 실제 개인/회사 이메일이나 SMTP는 필요 없다. 이메일 인증 완료로 가정하지 않는다.

CLI는 기존 `space_hub_migrator`의 해당 대상 `.env.migrate.*`를 사용한다. 새로운 PostgreSQL 관리자/서비스 역할이나 상시 bootstrap endpoint는 만들지 않는다. DB 신원·F01/F02 표식·dev15432/test15433 및 허용 DB를 검증하고, 웹 앱의 runtime 환경에는 bootstrap 입력·migration 자격을 로딩하지 않는다.

BootstrapState 행 잠금과 하나의 트랜잭션 안에서 미초기화·예상 빈 초기 계정 상태를 검사하고 User(ACTIVE/SUPER_ADMIN)·credential·초기화 이력·영속 완료 표식을 함께 기록한다. 동시 실행은 하나만 성공한다. 실패는 전부 롤백하며 임의의 기존 계정을 승격하거나 비밀번호를 재설정하지 않는다. 계정/권한이 이후 없어져도 완료 표식은 초기화하지 않는다. reset/reinitialize 옵션은 제공하지 않는다.

## 5. 마이그레이션·환경·복구

기존 create-only wrapper의 hardcoded foundation 이름만 검증된 기능명 옵션으로 확장한다. dev/test reset·db push·down-v·기존 migration 수정은 금지한다. 신규 SQL은 트랜잭션과 명시적 권한을 검토한다.

runtime 앱에는 신규 회원/자격 테이블의 필요한 SELECT/INSERT/UPDATE, 이력 INSERT만 부여하는 것을 기본으로 한다. BootstrapState와 migration 메타데이터에는 접근·수정 권한을 주지 않는다. migrator는 기존 범위 안에서 초기화 표식을 처리한다. 해시를 가진 테이블의 DB 접근과 API 공개 필드의 안전한 select를 별도로 검증한다.

실제 DB 검증은 QA15433을 우선한다. rollback 시나리오는 합성 입력을 쓰는 미커밋 transaction에서 검증하고, 동시 최초 초기화는 QA DB에서 한 번 실행해 F06용 계정을 남긴다. **성공 표식을 테스트 편의로 지우지 않는다.** 이미 초기화된 대상은 기존 실행 근거를 회수하고 반복 거절만 검증한다. 진짜 첫 초기화 재검증이 불가하면 미검증/추가 환경 필요로 보고하며 reset으로 재시도하지 않는다.

dev migration·단일 운영자 초기화도 승인 범위에 포함한다. 사용자 개발 프로세스를 임의 종료하지 않고 FoundationProbe와 public 표식 보존을 확인한다. 실패 시 이미 적용된 schema/표식을 보존·보고하고 자동 DROP/다운 마이그레이션을 하지 않는다. 사용자 원본 데이터가 있는 초기 계정 상태라면 초기화를 멈추고 보고한다.

## 6. 담당·파일·순서·사용량

예상 변경은 backend 약14~18개, QA 약3~4개 및 공통 문서다. 구현과 검증을 직렬 인계하므로 backend/QA 두 역할만 필요하다. 계획 작성에는 서브에이전트를 실행하지 않았다.

| 역할·예정 모델 | 소유권·산출물 |
| --- | --- |
| backend / GPT-6.1 Sol·high | `backend/prisma/schema.prisma`, 신규 migrations, `src/modules/members`, 인증 hash/policy 기반, app.module 연결, bootstrap/QA driver scripts, package·migration wrapper·해당 설정, 역할별 tests/docs·placeholder env |
| QA / GPT-6.1 Sol·high | `qa/tests/integration/`·`qa/tests/security/`의 F05 검사, `qa/fixtures/` 합성 입력, `qa/reports/F05/runs.md`. 실제 DB 검사 요청/안전한 stdout-only driver 호출, 출력은 qa 내부 |
| 오케스트레이터 / 현재 세션 상속 | 결정/계획·공통 문서·승인·통합 완료, 기존 사용량 CLI·Git 제외 분석 |

backend는 미리 빌드한 모듈과 **test 대상만 허용·민감값을 숨긴 stdout-only QA driver**를 준비한다. QA는 이 driver로 실제 DB 시나리오를 호출할 수 있으나 backend에 빌드·로그·캐시·비밀 파일을 쓰지 않는다. migration/비밀 준비/dev 초기화는 backend 소유자가 수행한다. driver가 내부에서 읽는 test 자격은 값으로 인계/보고하지 않는다. 프레임워크 설치·새 서버 시작은 불필요하다.

순서: 승인 기록 → 기존 사용량 도구로 F05 start/역할 register → 모델·migration·단위 검사 → QA 대상 적용·비밀 준비 → 단위 결과 인계·독립 QA·실제 QA bootstrap → dev 적용·단일 bootstrap → 결과/계정 확인 방법 인계 → F05 finish·분석·문서/체크리스트 갱신. 실제 담당 ID는 승인 후 기록한다. 관련 없는 F02/F03 전체 검사나 통과 범위를 반복하지 않는다.

## 7. 수용 기준·검증

| ID | 검사·기대 결과 |
| --- | --- |
| F05-AC01 | 회원 상태5종·초기 역할2종·정규화 이메일 UNIQUE/기본 PENDING·MEMBER, 가입 입력의 role/status/hash 주입 거절 |
| F05-AC02 | Argon2id 저장/검증·다른 salt·틀린 비밀번호/비정상 PHC 거절·자원 상한, stdout/로그/오류/공개 select에서 비밀 비노출 |
| F05-AC03 | 최초 운영자·credential·이력·영속 표식의 원자성, 실패 롤백, 동시 초기화 하나만 성공, 반복/만료/다른 대상/기존 계정의 조용한 승격 거절 |
| F05-AC04 | 실제 dev/test migration·서로 다른 합성 초기 운영자 준비, F01/F02 표식 보존·환경 분리·앱의 bootstrap/migration 메타데이터 접근 거절 |
| F05-AC05 | ACTIVE MEMBER 일반 권한/관리 거절, ACTIVE SUPER_ADMIN 관리 허용, 다른 상태의 서비스/관리 권한 거절. 실제 HTTP/세션 검증과 구분 |
| F05-AC06 | 신규 코드 typecheck/build·관련 단위·독립 경계/실제 DB 검사 결과, 자동 재시도0·회차 원본·남은 미정 명시 |
| F05-AC07 | 0600/Git 제외 비밀 파일·placeholder만 추적, CLI/IntelliJ 안내·F06 계정 인계, 로컬 사용량 분석·검증된 개선 반영 |

기존 명령 `pnpm typecheck`·`pnpm build`를 사용하며 F05 관련 단위/driver 명령은 구현 후 확인한다. 개발 결과는 QA가 재사용하고 독립 검증은 주입·동시성·권한·비밀 경계에 집중한다. 동일 범위 최초 포함 최대3회, 환경 실패 포함·자동 재시도0, 추가 실행은 기존 초과 승인 규칙을 따른다. 실행 원본은 `qa/reports/F05/runs.md`다.

## 8. 위험·승인 요청·기록

비밀번호용 Node API/타입 호환성, 초기화 완료 후 재시험 제한, 실제 환경 migration의 부분 완료가 주요 위험이다. 해시 방식·공개 API/DB 설계의 중요한 변경은 재승인받고, 사용자 미정 정책을 성공 상태로 덮지 않는다. 일반 가입 이메일 검증/복구·MFA·보존 기간은 후속 결정을 유지한다. 외부 OAuth/메일/Slack 설정과 인터넷 전송은 없다.

승인 요청: **PLAN-006 v1.0 F05** — 위 제안 기준과 backend 기반 구현·dev/test schema 변경·환경별 비밀 준비/최초 운영자 초기화·합성/실제 QA·사용량 분석.

계획 작성 당시: 사용자 결정 D-37/38 반영 / 상세 계획 승인 대기 / 코드·설정·DB 변경·계측 시작 미실행 / Git commit·push 미실행.

2026-11-17 KST 사용자 **“PLAN-006 v1.0 F05 승인합니다.”** 승인 기록. 위 제안과 backend 구현·dev/test migration·비밀 준비/최초 운영자·합성/실제 QA·사용량 분석 범위를 승인받았다. 승인 직후 오케스트레이터가 F05 시작 계측을 확보하고 구현을 시작했다. Git commit/push 승인은 포함하지 않는다.

### 완료 기록

2026-11-17 KST에 F05를 완료했다. backend `/root/backend_f05`, QA `/root/qa_f05`는 각각 GPT-6.1 Sol · high로 배정했다. [QA 실행·누적 회차 원본](../../qa/reports/F05/runs.md) · [구현·CLI·IntelliJ 계정 확인 안내](../../backend/docs/f05-members-bootstrap.md)

- User·PasswordCredential·MemberSecurityEvent·BootstrapState, 상태5종/역할2종, 이메일 정규화·중복/주입 방지, 내부 회원/권한·Argon2id, 원자적 최초 운영자 CLI를 구현했다. 공개 HTTP·프론트엔드·로그인/세션은 추가하지 않았다.
- 타입 검사1회 통과, 빌드1회 통과 후 만료 재검사 보강 중 문자열 치환 오류로2회 실패·정확 복원 후3회 통과했다. 최초 단위7개 통과, 관련 bootstrap3개만 선택2회차 통과했다. 빌드 성공 후 반복하지 않았다.
- create-only migration은 최초 Docker 소켓 권한 실패 후 승인된 권한 절차2회차 통과. test/dev deploy는 각1회 통과했고 F01/F02 표식을 보존했다. 기존 migration·사용자 프로세스·DB/볼륨 reset은 변경하지 않았다.
- 독립 실제 QA DB의 snapshot/rollback/members/race/postconditions 각1회 통과. 동시2건 중 하나만 생성됐고, 단일 ACTIVE/SUPER_ADMIN·credential·이력·영속 표식을 보존했다. 독립 입력/PHC/비밀 파일/CLI 경계4개도 최초 통과했다. 합성 데이터는 롤백/정리했고 영속 초기화 표식을 삭제하지 않았다.
- QA 완료 후 backend가 dev prepare/bootstrap을 각1회 수행했다. dev/test의 서로 다른 합성 이메일/비밀번호, 단일 계정/자격/이력, 실제 hash 검증, 앱의 bootstrap/migration 메타데이터 접근 거절, 0600·Git/Docker 제외를 확인했다. 실제 비밀은 출력하지 않았다.
- 사용자는 IntelliJ에서 `backend/.env.bootstrap.dev`의 `BOOTSTRAP_EMAIL`/`BOOTSTRAP_PASSWORD`를 직접 확인해 F06에서 사용한다. dev/test는 이미 초기화됐으므로 준비·초기화를 다시 실행할 필요가 없다. 현재 로그인 화면/API는 없다.
- F05의 start/register/finish로 등록 이후 사용량·누락 상태·원인/개선을 Git 제외 `.cache/usage/F05/`에 기록했다. 진행 중 루트는 잠정이며 역할 등록 전 초기 처리와 finish 이후 보고는 제외될 수 있다. 전체 합계/비용은 산출하지 않았다. 치환 오류·알려진 환경 제약·작성 중 파일 반복 조회의 개선을 분리했고 검증된 예방책만 Workflow/효율 문서에 반영했다.

최종: **F05 구현·QA·로컬 사용량 분석 완료 / Git commit·push 미실행(별도 승인 없음)**. MFA·메일 검증/복구·건물 관리자 미정은 유지하며 F06은 시작하지 않았다.
