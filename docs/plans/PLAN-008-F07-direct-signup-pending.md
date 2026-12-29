# PLAN-008 — F07 직접 회원가입·승인 대기

버전 **v1.0** · 작성일 2026-11-18 KST · 작성자 orchestrator · 상태 **COMPLETED**

사용자 요청: “F07 ‘직접 회원가입·승인 대기’을 진행해주세요.” 정책 답변 후 사용자가 **“PLAN-008 v1.0 F07 승인합니다”**라고 명시 승인했다. 승인 전에는 문서 조사·계획 작성만 수행했으며 아래 승인 기록에 따라 구현을 시작한다.

기준: [체크리스트 F07](../11-implementation-checklist.md#f07-직접-회원가입승인-대기), AUTH-01/04, AC-A01, [F06 계약](../contracts/F06-auth-api.md), [계획 Workflow](../../workflows/plan-feature.md), [보안](../09-privacy-and-security.md), [비밀 관리](../12-environment-and-secrets.md).

## 1. 목표·현황·범위

이메일·비밀번호·이름으로 가입하고 부서를 선택 입력하면 서버가 PENDING/MEMBER로 신청을 생성한다. 가입 성공은 이용 승인이 아니다. 사용자는 기존 F06 로그인으로 본인 승인 대기를 확인한다.

F06은 구현·독립 QA·사용자 IntelliJ 확인까지 완료했다. 기존 app.users의 email/name/department/status/role, password_credentials, member_security_events, auth_throttles와 Argon2id·CSRF/Origin·상태별 세션/Guard를 재사용한다. Node24.22.2/Nest12.5.1/Prisma7.10.1, React19.3.1/Vite8.3.8/TS6.0.3과 기존 무의존 QA CDP를 유지한다.

포함: 가입 API/화면·입력/중복·비밀번호 정책·로컬 고지 버전·원자적 생성·가입 전용 호출 제한·승인 대기 연결·실제 DB/Chrome·IntelliJ 확인·종료 사용량 분석.

제외: 이메일 소유 인증/메일 발송, 운영자 심사·반려 후 재신청(F08), MFA(F17), 비밀번호 복구(F11), Google(F12), Slack, 공개 배포, 보존/파기 배치, Git commit/push. 기존 계정/비밀번호·F05 표식은 변경하지 않는다.

## 2. 확정 정책과 이번 승인으로 채택할 제안

| 구분 | 내용 |
| --- | --- |
| 사용자 확정 D-43 | 이메일·비밀번호·이름 필수, 부서 선택. 별도 로그인 ID/전화번호 수집 없음 |
| 사용자 확정 D-44 | F07은 로컬 가입·승인 대기만. 이메일 소유 검증은 공개 배포 전 별도 단계로 추가. 운영자 승인은 소유 인증을 대신하지 않음 |
| 사용자 확정 D-45 | 신규 가입 비밀번호15~128자, 공백·유니코드·붙여넣기 허용, 문자 종류 조합 강제 없음, 흔한 비밀번호 로컬 차단 목록. 기존 계정 변경 제외 |
| 제안: 가입 흐름 | 자동 로그인/세션 발급 없이 신청 완료 → 사용자가 로그인 → SELF_ONLY 본인 상태. 로그인 중에는 가입을 거절하고 기존 계정/세션을 바꾸지 않음 |
| 제안: 이메일 | F05 정규화(trim/lowercase·254자·ASCII 이메일·UNIQUE) 유지. F07에서 새 회사 도메인 제한을 도입하지 않음. 공개 전 소유 인증과 필요 시 회사 도메인 정책 별도 확정 |
| 제안: 중복 안내 | 단일 가입 제출에서만409 SIGNUP_UNAVAILABLE. 기존 회원 상태/역할/로그인 수단은 공개하지 않고 별도 이메일 존재 확인 API 없음. 중복 여부 추정 가능성은 남아 로컬 범위·호출 제한으로 관리하며 공개 전 재검토 |
| 제안: 개인정보 안내 | 아래 로컬 검증용 고지와 버전만 구현. 회사 최종 처리방침·법적 근거·보존 기간·권리 요청 창구를 임의 확정하거나 법적 동의 완료라고 기록하지 않음 |
| 후속 미정 | Q-04 소유 검증/복구 방식, Q-19 보존/처리 근거, Q-16 문의 창구·공개 운영 설정. 이 항목들은 공개 배포 차단 조건 |

신규 가입 정책의15자 기준·문자 조합 강제 제외는 [NIST SP800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)를 참고한다. 선택한 작은 로컬 차단 목록은 전체 유출 비밀번호 데이터 검증이나 NIST 전체 준수를 뜻하지 않는다.

## 3. 상세 설계·계약

### 입력·생성·데이터

- 이름/부서는 기존 member-policy의 trim·최대100 UTF-16 code unit·제어문자 금지 규칙 재사용. 부서 미입력/공백은 생략 처리하며 미입력으로 가입을 막지 않는다. 중첩 객체·배열·추가 키·role/status/userId 주입을 거절한다.
- 비밀번호 길이는 Unicode code point로 계산해15~128, 기존1024 UTF-8 byte 상한과 NUL 금지 유지, 잘못된 surrogate 입력 거절. 저장·로그인 때 trim/대소문자 변환/NFC 등 비밀번호 변환을 추가하지 않는다. 확인 입력은 UI에서만 비교하고 API에 보내지 않는다.
- 버전이 있는 작은 로컬 흔한 비밀번호 목록을 신규 가입에서만 비교한다. 비교용 대소문자 처리가 저장할 원문을 바꾸지 않게 한다. 목록은 출처/범위/유지 방법과 합성 검증을 backend 안에 둔다. 외부 유출 확인 API·비밀번호 전송·신규 패키지는 도입하지 않는다.
- 검증·CSRF/Origin·호출 허용 후 Argon2id(F05 동일 비용)로 해시, 트랜잭션으로 User(PENDING/MEMBER)+PasswordCredential+MemberSecurityEvent(MEMBER_CREATED)를 함께 생성한다. 성공 응답은 commit 이후에만 보낸다.
- 이메일 UNIQUE를 최종 중복 방어로 사용한다. 사전 조회만으로 결정하지 않고 동시 동일 이메일은 정확히1건 생성, 나머지409. 중복/실패 시 기존 계정·credential·event를 변경하지 않는다. DB/해시 장애는503, 일부 데이터만 남기지 않는다.
- 기존 테이블/열/Prisma 모델은 재사용한다. 이벤트 reasonCode `DIRECT_SIGNUP_LOCAL_V1`을 서버 고정값으로 기록해 해당 로컬 고지 버전과 생성 시각을 연결한다. 법적 동의 이력으로 해석하지 않는다. 구현 중 확인한 기존 SQL CHECK 보완을 위해 아래 최소 migration을 추가하며 Prisma 재생성은 불필요하다.

### 합의 API v1.0

원본은 [F07 가입 계약](../contracts/F07-signup-api.md)이다. 기존 F06 응답을 변경하지 않는다.

| 경로 | 요청/응답 |
| --- | --- |
| POST `/api/auth/signup` | JSON `{ email, password, name, department?, noticeVersion: "local-signup-v1" }`, Origin·X-CSRF-Token 필수 |
| 성공 | 201 `{ status: "PENDING", nextAction: "LOGIN" }`. 회원 ID/이메일/해시/CSRF/세션을 반환하거나 Session Cookie를 발급하지 않음 |
| 실패 | 기존 오류 envelope. 400 VALIDATION_FAILED/PASSWORD_POLICY_FAILED/NOTICE_VERSION_MISMATCH, 409 SIGNUP_UNAVAILABLE/SIGNUP_NOT_ALLOWED, 403 CSRF_INVALID/ORIGIN_FORBIDDEN, 429 AUTH_RATE_LIMITED+Retry-After, 503 SERVICE_NOT_READY |

400은 고정 메시지/허용 필드명만 사용하고 입력 값·금지 비밀번호·DB 예외를 반사하지 않는다. 모든 auth 응답 no-store. body 크기/JSON/로그의 F02·F06 규칙을 보존한다. GET session의 익명 CSRF 준비를 재사용하며 로그인 상태 판정은 idle을 늘리지 않는다. 유효 로그인 세션이 있으면 SIGNUP_NOT_ALLOWED, 기존 세션을 철회하거나 다른 계정으로 바꾸지 않는다.

### 호출 제한·보안

- F06 AuthThrottle을 사용하되 HMAC domain을 `signup-email`/`signup-ip`로 분리한다. 제안 한도는 이메일3회·IP10회/고정15분 창. 성공해도 가입 카운터는 초기화하지 않는다. 로그인 제한의 키/한도/초기화 동작은 바꾸지 않는다.
- 검증을 통과한 제출만 해시 전에 원자적으로 예약한다. 같은 순서로 키 잠금·bounded 만료 정리를 수행하고 DB 장애 시503으로 차단한다. 위조 X-Forwarded-For를 신뢰하지 않는다. 반복 회원 생성·Argon2 자원 소모를 제한한다.
- target별 AUTH_SECRET/쿠키/정확한 Origin은 F06 그대로다. 새 비밀·SMTP·외부 전송은 없다. 실제 `.env` 원문·자격/이메일/이름/부서·본문을 로그/보고/URL·브라우저 영속 저장소에 복사하지 않는다.
- PENDING은 F06 SELF_ONLY 세션으로 본인 상태·로그아웃만 허용한다. 실제 공간/예약/검색 API는 아직 없으므로 구현된 Guard의 거절을 검증하고 존재하지 않는 업무 API를 검증 완료라고 하지 않는다.

### UI·고지

- `/signup`: 기존 Input/Button/Feedback/디자인 토큰 재사용, 이메일·이름·선택 부서·비밀번호/확인. username/name/organization/new-password 자동완성, 레이블·오류 연결·키보드·붙여넣기, 360/1440px 지원. 선택 부서에는 ‘선택’ 명시.
- 제출 중 중복 방지, 400/409/429/503·네트워크 실패는 고정 한국어. 비밀번호를 자동 재전송하지 않으며 CSRF 재준비 뒤에도 사용자 재제출을 기다린다. 입력의 비밀번호는 완료/페이지 이탈 때 정리한다.
- `/signup-complete`: ‘가입 신청 후 운영자 승인이 필요합니다’와 로그인 버튼. 새로고침/직접 접근만으로 실제 계정 생성 성공을 보증하지 않도록 개인화된 완료 주장을 피하고 서버 생성 성공 안내는 일시 메모리로만 표시한다. 이메일/비밀번호를 URL/history state에 넣지 않는다.
- 기존 로그인 화면에 회원가입 링크 추가, 승인 대기는 기존 `/account-status`를 재사용한다. F08 전 반려 재신청/승인 버튼이나 가짜 메일·Slack 발송 안내를 표시하지 않는다.
- 수집 항목·계정/심사 목적·선택 부서 미입력 가능·소유 인증/심사 구분을 안내한다. `local-signup-v1`은 로컬 검증용이며 합성 정보를 쓰도록 안내한다. 최종 보존 기간·회사 문의처가 확정되지 않은 상태를 실제 운영 처리방침으로 표시하지 않는다. 필수 동의 체크박스를 근거 없이 추가하지 않는다. 제출된 고지 버전을 서버 허용값과 검사한다.

## 4. 역할·소유권·순서·도구

예상 생성/수정 약20~28개(코드/테스트/문서 포함, 생성물 제외). 인증과 가입 계약이 연결되므로 병렬 설계 없이 **계약 → backend → frontend → 독립 QA** 직렬 인계한다. 소유권 때문에 필요한 역할만 호출하며 단순 조회/한 줄 변경용 역할을 만들지 않는다. 현재 계획은 주 에이전트만 작성하고 서브에이전트는 실행하지 않았다.

| 순서 | 담당·예정 모델 | 쓰기 범위·산출물 | 완료/인계 |
| --- | --- | --- | --- |
| 1 | orchestrator·부모 상속 | docs의 계약/결정/계획, 기존 사용량 CLI 시작·역할 등록 | 사용자 명시 승인 후 시작 경계 확보 |
| 2 | backend·GPT-6.1 Sol high | backend/src/modules/auth 가입 정책/service/controller·고정 오류 처리, 필요한 공통 호출 제한 최소 추출, tests·test fixture·docs | 기존 회원/세션 보존·선택 검사, QA API3001 준비 |
| 3 | frontend·GPT-6.1 Sol medium | frontend/src/features/auth 가입 UI/transport·라우팅·tests·docs | 계약 연결·선택 검사·QA 웹5174 준비 |
| 4 | qa·GPT-6.1 Sol high | qa/scripts·tests·reports/F07/runs.md | 실제 DB/HTTP/Chrome·동시성/보안 추가 검증·누적 회차 통합 |
| 5 | orchestrator/사용자 | 공통 완료 기록·IntelliJ 안내/확인·usage finish/분석 | AC 충족 후 완료, 다음 기능/push 자동 실행 없음 |

각 담당자는 자기 폴더만 쓰고 같은 파일은 단일 작성자다. actual agent ID/모델은 승인 후 배정 시 기록한다. 기존 backend/frontend 담당자가 사용 가능하면 재사용하되 F06 회차/결과를 가져오고 F07의 새 검증 범위를 명확히 한다. 일반 공통 문서·workflows/tools는 root만 변경한다.

실제 배정: 기존 `/root/backend_f06`를 F07 backend 담당으로 재사용(GPT-6.1 Sol·high), backend 준비 후 기존 `/root/frontend_f06`를 frontend 담당으로 재사용(GPT-6.1 Sol·medium), frontend 준비 후 기존 `/root/qa_f06`를 독립 QA 담당으로 재사용(GPT-6.1 Sol·high). 기능 시작/역할 등록 경계를 확보했고 F06과 다른 F07 구간으로 기록한다.

기존 Tool: backend `pnpm build`(타입 검사 포함), `node scripts/backend.mjs test <실제 준비한 F07 대상>`; frontend `pnpm typecheck`, 선택 `node --disable-warning=ExperimentalWarning --test <F07 대상>`, `pnpm build`; QA 기존 CDP/Node와 준비할 F07 선택 driver. 명령은 구현 후 실제 파일/package.json을 확인한 뒤 실행한다. 새 npm 의존성/테스트 러너 설치는 기본 범위에 없다.

QA API3001·웹5174는 각 소유자가 listener/cwd/기존 실행 기록을 대조한 뒤 시작/종료하고 로그·캐시는 자기 폴더에 둔다. 개발 DB15432/테스트15433·기존 volume·bootstrap 표식 보존. 사용자3000/5173/9229는 임의 종료하지 않는다. QA는 test만 사용하고 초기 운영자를 변경하지 않는다. test fixture가 생성한 가입 합성회원/이벤트/credential/session만 소유 ID로 정리하며 실제 가입/다른 카운터를 일괄 삭제하지 않는다.

[사용량 Workflow](../../workflows/record-usage.md): 승인 후 F07 start, 실제 역할 register, 기능 종료 finish1회·로컬 analysis. `.cache/usage/F07/`만 저장, 원본 읽기 전용·본문/비밀 수집/외부 전송/상시 감시 금지. 늦은 등록·부모 포함 관계 불명은 측정 한계로 표시한다. finish 생성 분석 양식을 갱신하고 저장 report 구조를 확인한 뒤 읽는다.

F06 예방책 재사용: cwd/경로 대조 → 편집 성공 확인 → 검증 분리, 통과한 빌드/단위검사 반복 금지, 안전한 CDP 취소 진단. 계약/경로/회차/환경만 묶어 인계하고 작성 중 파일을 진행 확인 목적으로 반복 조회하지 않는다.

## 5. 검증·완료 기준

원본 `qa/reports/F07/runs.md`. 자동 retry0, 동일 범위 최초 실패 포함 최대3회(개발·QA 공유), 4회 이상은 횟수/원인/조치를 제시해 별도 승인. F06 build4/설정3 기록은 유지하며 관련 변경 없는 F06 전체 묶음은 다시 실행하지 않는다.

| ID | 검증·기대 결과 |
| --- | --- |
| F07-AC01 | 실제 test 가입 → PENDING/MEMBER·credential 해시·생성이벤트 정확1건. 부서 없음/공백/입력 정상, 권한 필드 주입 거절 |
| F07-AC02 | 정규화 이메일 동시 제출 정확1성공·나머지409, 기존 계정/비밀번호/역할/상태 불변. transaction 실패 주입은 모의로 일부 생성 없는지 별도 검증 |
| F07-AC03 | 비밀번호14/15/128/129 code point·공백/유니코드/붙여넣기·차단목록·NUL/surrogate·기존 로그인 원문 일치, password 확인은 UI만 |
| F07-AC04 | 실제 가입회원 F06 로그인 SELF_ONLY·본인상태·logout, ActiveMemberGuard 거절. 가입만으로 세션/업무권한 생기지 않음, 인증 회원의 가입 거절·기존 세션 유지 |
| F07-AC05 | Origin/CSRF/no-store·추가 키/객체·고정 오류/안전로그·이메일/IP 호출 제한 동시성, 로그인 throttle과 분리. 503 실패안전은 모의와 실제 범위 구분 |
| F07-AC06 | 실제 Chrome 가입→완료→로그인→대기, 중복제출/중복이메일/429/네트워크/CSRF 실패 시 자격 자동 재전송0, 360/1440·실제 키보드/레이블·저장소/로그 비노출 |
| F07-AC07 | 로컬 고지 버전 검사·이벤트 연결, 회사 최종 방침/소유 인증 완료로 오표시 없음. F05/F06/표식·DB권한·target격리 보존·합성 cleanup |
| F07-AC08 | 사용자 IntelliJ API start:dev/웹 dev로 합성정보 회원가입·로그인·대기·logout 확인. 사용자 생성 dev 회원은 자동 삭제하지 않음 |
| F07-AC09 | 계약/누적 회차/실제·모의/미검증 구분, 역할별 사용량 분석·검증된 교훈 반영·공통 문서 완료 |

개발 검증은 정책/트랜잭션/공통 보안 영향 범위, 독립 QA는 실제 DB UNIQUE 경쟁·권한/호출 제한·Chrome 추가 검증에 집중한다. 제한 검증은 이메일3/IP10 예산을 고려해 성공 흐름부터 실행하고 마지막에 한도를 검증한다. 잠긴 창을 지워 재시도하지 말고 만료 시각을 인계한다. 비밀번호/고지/서버 오류에 실제 값이 없음을 확인한다.

## 6. 위험·복구·후속 단계

위험: 계정 열거·대량 PENDING 생성·KDF 부하·부서 등 불필요한 수집·동시 중복·CSRF·의도하지 않은 계정 교체·보존 정책 미확정. 원자 생성/UNIQUE·입력/호출 제한·자격 비출력·기존 세션 보존으로 통제하며 공개 배포 적합성을 주장하지 않는다.

기존 migration/secret은 변경하지 않는다. 신규 CHECK 보완 migration은 test 먼저 적용하고 QA 후 dev에 적용한다. 자동 reset/drop/db push/volume 삭제·bootstrap 재실행 금지. 실패 시 해당 API/화면 적용을 멈추고 상태 보고, 테스트가 만든 데이터만 fixture로 정리한다. 실제 dev 가입정보를 일괄 롤백/삭제하지 않는다. 주요 API/DB·보안 정책/외부 서비스 도입이 달라지면 영향 작업을 중단하고 계획 수정·재승인을 받는다.

공개 전 별도 이메일 소유 검증 계획을 반드시 추가한다(F11 계정 복구 설계와 함께 배치 검토). 최종 회사 개인정보 고지·근거/보존/문의 창구, HTTPS/Secure/프록시/운영 Origin·MFA 등 기존 공개 전 조건을 해소해야 한다. 이번 계획은 법적 처리방침 작성/승인이나 배포 승인이 아니다.

## 7. 승인 요청·이력

요청: **PLAN-008 v1.0 F07 전체 범위** — 위 제안·계약, backend/frontend/QA 구현, test 합성 데이터 생성/정리, 확인된 QA 서비스 준비·정리, IntelliJ 수동 확인, 로컬 사용량 분석. 구현계획 승인 외 Git commit/push·공개 배포·메일 연동·보존 정책 확정은 포함하지 않는다.

승인 이력: 2026-11-18 KST 사용자 질문3건 답변 확보 → v1.0 계획/계약 작성 → 사용자 **“PLAN-008 v1.0 F07 승인합니다”**. 위 전체 범위·제안·가입 계약·역할별 구현/QA·로컬 계측을 승인받아 시작한다. Git commit/push·공개 배포·메일 연동은 승인 범위가 아니다.

실행 보완(2026-11-18): backend가 기존 F05 `member_security_event_reason` CHECK에서 MEMBER_CREATED의 reasonCode를 SIGNUP_PENDING_APPROVAL만 허용하는 제약을 발견했다. 승인된 DIRECT_SIGNUP_LOCAL_V1을 저장하기 위해 새 migration에서 해당 상수 하나만 추가한다. 기존 PENDING 조건·기존 reason·BOOTSTRAP_COMPLETED/ACTIVE 조건을 유지하고 단일 transaction으로 CHECK를 교체/검증한다. 테이블/열/수집/권한/계약/제품 정책은 확대하지 않는다. 계획의 ‘기본적으로 migration 불필요’ 가정을 정정하는 최소 구현 보완으로 판단했으며 새로운 사용자 승인을 받은 것으로 기록하지 않는다. test 선적용·기존 데이터/제약/권한 보존 검증 후 QA 성공 시 dev 적용한다.

중간 인계: backend build·선택 단위/HTTP4건·실제 signup smoke는 각각1회차 PASS. test migration1회차 실패 후 이동 전의 자체 생성 빈 migration 디렉터리를 확인·정리하고2회차 PASS(최초 원문 오류코드 미수집). F01/F02/F05/F06·runtime 권한과 기존/신규 reason·금지 조합7개를 rollback 시험으로 보존 검증했다. frontend 최종 타입·선택11건·build도 각1회차 PASS. 상세 명령/회차는 역할별 인계에서 QA 원본으로 통합한다. 독립 QA 진행 중이며 dev 적용·사용자 확인 전이다.

최종 자동 검증/개발 적용 인계: [QA 원본](../../qa/reports/F07/runs.md)에 실제 DB 경쟁/호출 제한·Chrome 가입/오류/경합·회차·모의/실제·정리 상태를 통합했다. 실행한 제품 시나리오는 PASS, 미해결 제품 결함0. Chrome 실제가입은 POST 전 최초 실패(상세 원인 미확정) 후2회차 PASS, 성공 레이아웃은 반복하지 않았다. 붙여넣기 자동화 중 사용자 클립보드에 합성 비밀번호를 써 원래 내용은 복원할 수 없으며 사용자에게 고지했다. 이후 접근 코드를 제거하고 모의 입력/실제 paste를 구분, 사용자 AC08에 실제 붙여넣기를 포함했다. 공통 Workflow/개선 기록에 재발 방지를 반영했다.

2026-11-18T03:50:03.678Z dev CHECK 적용·기존 데이터/권한/표식/검증된 제약 metadata 보존 최초1회 PASS. dev 합성 probe는 실행하지 않았다. QA API/웹은 소유자가 종료했고 사용자 dev 프로세스는 건드리지 않았다. 사용자 생성 dev 회원은 자동 삭제하지 않는다.

사용량 제한 후 재개: 사용자가 “사용량으로 중단되었다. 작업을 이어서 진행해줘.”라고 요청했다. QA 에이전트의 제한 오류 전에 최종 상태 갱신이 파일에 저장됐음을 확인했다. 완료된 앱/DB/Chrome 검사는 반복하지 않고 미실행이었던 공통 문서 검사만 완료했다(로컬 링크/코드 블록/공백 PASS). 사용자 수동 확인을 재개 요청으로 대신하지 않으며 AC08과 종료 분석은 계속 대기한다.

완료 기록(2026-11-18 KST): 사용자가 **“인텔리제이로 수동 확인 완료하였습니다.”**라고 답변했다. 직전 요청한 합성 정보 가입·실제 붙여넣기·별도 로그인·승인 대기·로그아웃의 사용자 확인으로 AC08을 충족했다. 역할별 로컬 사용량 finish1회·분석 및 검증된 개선 반영으로 AC09도 완료했다. 루트 사용량은 잠정, 자식 등록 전 누락과 부모/자식 총합 보류를 로컬 기록에 명시했다. **F07 구현·검증 완료 / commit·push 미실행 / push 별도 승인 필요**. 다음 후보 F17은 별도 사용자 선택·계획 승인 후 진행한다. 이메일 소유 검증·회사 최종 처리방침 등 공개 전 미정 조건은 완료 범위에 포함하지 않는다.
