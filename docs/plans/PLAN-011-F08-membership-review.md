# PLAN-011 — F08 운영자 가입 승인·반려·재신청

버전 **v1.0** · 2026-11-19 KST · 상태 **F08 구현·검증 완료 / GitHub push 미실행** · 작성자 orchestrator

요청: “다음을 진행해줘.”를 완료된 F07/F17/REF01 다음 순서인 F08로 해석했다. 정책3건 답변을 확보하고 [계획 Workflow](../../workflows/plan-feature.md)에 따라 문서만 작성했다. **상세 구현계획 미승인: 소스/테스트/설정 작성·설치·DB 변경·서버 실행·계측/서브에이전트 구현은 시작하지 않았다.**

기준: [F08 체크리스트](../11-implementation-checklist.md#f08-운영자-가입-승인반려재신청), AUTH-03/04·AC-A01/03/04/06, [회원 데이터](../05-domain-and-data.md), [F17 계약](../contracts/F17-mfa-api.md), [보안](../09-privacy-and-security.md), [F08 계약](../contracts/F08-membership-review-api.md).

## 0. 최종 결과 — 2026-11-19

F08 필수 수용 기준을 충족하여 **구현·검증 완료**로 판정한다. 아래 이전 승인 대기/미실행 문구는 당시의 경위이며 현재 판정은 이 절과 [QA 최종 원본](../../qa/reports/F08/runs.md)을 따른다.

- 신청/심사 차수·이력·중복 방지와 승인/반려/본인 재신청 API, 운영자·본인 화면을 구현했다. 이름·부서만 재신청 수정, 반려 사유 필수500자·이메일/비밀번호 유지·세션 철회 정책을 적용했다.
- backend 선택/영향 테스트·build, test/dev migration/기존자료·최소권한 보존, 실제 HTTP·Chrome REAL4회차와 경계 검증, 사용자 IntelliJ 직접 확인을 완료했다.
- 마지막 조건 누적3회차는 15:17:45 KST에 PASS. logout204/익명 session200·UI준비→cookie0→다른 계정 로그인/본인 이력·cookie1→실제 요청 취소 이후 늦은 응답 CDP 거절/이전 정보 미노출·영속 저장0을 확인했다. 통과한 앞 세 경계·REAL·HTTP·빌드를 반복하지 않았다.
- 실제/모의/합성의 한계를 유지한다. 503/빈 목록은 CDP 합성, 실제 DB outage/감사 장애 주입·모든 호출 한도 전량 실행은 하지 않았다. 취소 이후 늦은 응답은 CDP에서 거절됐으며 실제 서버 응답이 새 계정으로 전달됐다고 표시하지 않는다. 기존 공통 인증/경합·원자성 증거를 재사용했고 필수 QA 미완료·미해결 제품 결함은 없다.
- 자기 소유 합성 자료 정리·기존 baseline 보존·임시 Chrome 프로필 삭제 및 QA API3001/웹5174 종료를 완료했다. 사용자 서비스·실제 운영자 MFA는 조작하지 않았다.
- root가 사용량 finish를1회 실행하고 Git 제외 `.cache/usage/F08/analysis.md`에 역할별6개 등록 구간·누락/루트 잠정/부모자식 총합 보류·낭비 원인/개선안을 기록했다. 다음 QA 첫 실행의 native transport·쿠키·HTTP 완료 대기 전제 점검을 공통 Workflow에 반영했다.
- 주요 변경은 backend membership-review/공통 pending 생성·Prisma/migration/테스트, frontend membership 화면/전송·세션 연계/테스트, qa 경계 검증·회차 기록과 공통 기획/계약/교훈 문서다. [backend 인계](../../backend/docs/f08-membership-review.md), [frontend 인계](../../frontend/docs/f08-verification.md)의 명령·결과와 QA 원본을 참조한다.

**원격 상태:** Git stage/commit/push 미실행. push는 사용자의 별도 승인 전 실행하지 않는다. 다음 후보는 F09이며 이번 작업에서 구현하지 않는다.

## 1. 목표·현재 상태·포함/제외

운영자가 대기 신청을 조회해 승인/반려하고, 신청자는 반려 사유를 확인해 이름·부서를 수정하여 재신청한다. 모든 심사와 상태 전이를 신청 차수/버전 기준으로 한 번만 처리하고 과거 기록을 보존한다. 승인 결과는 ACTIVE/MEMBER이며 모든 건물 이용 대상이 된다. 공간/예약 API 자체의 구현을 포함하지 않는다.

현재 User 상태/역할·authVersion trigger·세션 철회·가입/본인 상태·TOTP·Admin/Fresh/Readonly Guard가 있다. 별도 신청/심사 이력 모델과 운영자 업무 API는 없다. F07 SignupService는 User/credential/MemberSecurityEvent를 한 transaction으로 생성한다. 여기에 신청1차 생성도 연결한다. REF01의 읽기 좋은 신규/수정 코드 기준을 적용하며 기능 변경은 이 승인 범위로 한정한다.

포함: 신청/심사·전이 감사 모델과 legacy 이관, 가입1차 생성 연결, 운영자 목록/상세/이력/결정, 본인 현황/이력/재신청, Guard·버전/동시성·캐시/개인정보 보호, React 화면·실제 DB/Chrome·IntelliJ·계측/개선.

제외: F09 회원 정지/재활성화·전체 회원 관리, F10 역할 변경, F11 비밀번호/F16 이메일 변경, Google/메일 소유 검증, 실제 공간/예약, 일괄 심사/다운로드·범용 회원 검색, Slack 발송(F38), 공개 배포·보존/파기 배치, dev 운영자 MFA 초기화, Git commit/push. 신규 패키지/비밀은 기본적으로 필요 없다.

## 2. 확정 정책·승인 시 채택할 제안

| 구분 | 기준 |
| --- | --- |
| 사용자 확정 D-49 | 재신청 시 이름·부서만 수정, 이메일·비밀번호 유지 |
| 사용자 확정 D-50 | 반려 사유 필수 직접 입력·최대500자, 해당 본인/심사 운영자에게 공개 |
| 사용자 확정 D-51 | 별도 업무상 횟수 제한/대기 기간 없음. 동일 상태 중복 제출 차단, 기술 호출 제한 적용 |
| 기존 확정 | 일반 가입은 MEMBER/PENDING, ACTIVE/SUPER_ADMIN+MFA가 심사. 관리 변경은 최근5분 MFA 재인증, 세션 절대8h/유휴30m 유지 |
| 제안: 상태 전이 | PENDING→ACTIVE(승인), PENDING→REJECTED(반려), REJECTED→PENDING(재신청)만 F08에서 허용. 대상은 MEMBER, 본인 심사/운영자 역할 부여·정지/탈퇴 복원 불가 |
| 제안: 입력 | 기존 이름/부서 규칙 재사용·공백 부서는 생략. 사유 trim/CRLF→LF 후 Unicode code point1~500, NUL/제어문자 거절(LF 줄바꿈 허용). 일반 text로 저장/출력, HTML 처리 없음 |
| 제안: 호출 제한 | 재신청 member3/IP30회·고정15분 창, 심사 변경 운영자100회/15분. 목적 HMAC 키를 login/signup/MFA와 분리. 업무상 재신청 제한과 구분 |
| 제안: 세션 | 전이 시 기존 authVersion 증가와 세션 철회를 유지. 승인/반려된 회원은 다시 로그인해 새 상태를 확인. 재신청 성공도 현재 세션을 종료하고 로그인 안내 |
| 미정/범위 제한 | Q-19의 심사/감사 보존·처리 근거, Q-22 회사 최종 방침/문의 창구는 별도 확정. 로컬 합성 자료로 검증하고 실제 운영 데이터 입력/공개 전 해결. 무기한 보존 정책으로 확정하거나 자동 삭제하지 않음 |

## 3. 데이터·마이그레이션·동시성

### 새 모델과 기존 가입 연결

| 모델 | 주요 필드/제약 |
| --- | --- |
| MembershipReview | id UUID, userId, round≥1, version≥1, PENDING/APPROVED/REJECTED, 이름/부서 snapshot, source(DIRECT_SIGNUP/RESUBMISSION/LEGACY_IMPORT), submittedAt/importedAt, reviewerId/reviewedAt/rejectionReason, legacyDecisionUnknown |
| MembershipReviewEvent | id, userId/reviewId/round, SUBMITTED/APPROVED/REJECTED/RESUBMITTED/IMPORTED 고정 kind, 이전/이후 회원 상태, actorId nullable, createdAt/requestId. 사유 원문/이메일·이름·비밀을 중복 저장하지 않음 |

Review는 userId+round UNIQUE, 회원별 PENDING1개 partial UNIQUE, 상태/정렬시각/id index를 둔다. 신규 row는 version1, 정상 심사 결정은 version2로 한 번만 바뀐다. snapshot/차수/source/제출시각은 불변이고 완료된 결정은 수정·삭제하지 않는다. 승인 사유는 null, 신규 반려 사유는 필수, 결정 처리자/시각은 서버가 정한다. 정상 생성/심사 상태의 필드 짝과 legacy 예외를 DB CHECK/transition trigger로 제한한다.

runtime은 Review SELECT/INSERT 및 심사 결과·처리자/시각·사유/version의 열 단위 UPDATE만, Event는 INSERT/RETURNING id SELECT만 허용한다. DELETE/완료 이력 재작성·migration/bootstrap/DDL 접근은 금지한다. FK는 기존 회원/처리자를 참조하되 자동 cascade 삭제로 과거 기록을 없애지 않는다. 기존 MemberSecurityEvent enum/CHECK와 F05/F07 기록은 바꾸지 않는다.

F07 SignupService 및 내부 MembersService.createPendingMember가 같은 신규 transaction helper로 User/credential(가입 경로에 해당 시)/기존 MEMBER_CREATED event/신청 round1/새 SUBMITTED event를 원자 생성하도록 연결한다. F05 ACTIVE 최초 운영자 생성은 이 대상이 아니다. 가입 응답/비밀번호/소유 검증 정책을 바꾸지 않는다. 후속 Google 가입은 공통 PENDING 생성 경계를 사용하도록 문서화하되 OAuth 자체는 구현하지 않는다.

### 기존 데이터 이관

새 migration을 test 먼저 적용하고 QA 성공 뒤 dev에 적용한다. 적용 전 상태별 건수/기존 baseline을 값 비출력으로 대조한다. 기존 MEMBER/PENDING·REJECTED만 round1 LEGACY_IMPORT로 한 번 이관하고 실제 상태/이메일/credential/MFA/세션은 보존한다. ACTIVE/SUPER_ADMIN·SUSPENDED/WITHDRAWN에 가짜 심사 기록을 만들지 않는다.

legacy의 원래 신청/반려 시각·심사자·사유는 기존 저장 정보가 없으므로 만들어내지 않는다. submittedAt=null/importedAt=이관 시각, 당시 현재 이름/부서 snapshot과 이관 표시를 둔다. 기존 REJECTED는 legacyDecisionUnknown=true로 사유/처리자/처리시각 null인 예외를 명시하고 화면에 ‘이관 전 심사 기록 없음’으로 표시한다. 신규 반려는 이 예외를 사용할 수 없다. 이관 PENDING은 정상 심사 가능하고 이관 REJECTED는 재신청 가능하다. Event.IMPORTED는 이관 작업의 사실만 기록한다.

### 잠금·버전·승인 시점

- 심사 서비스는 Review로 대상 userId를 확인한 뒤 actor/subject User를 **정렬된 ID 순서로 먼저 잠근다**. 이어 기존 F17 MFA/Session 잠금 순서를 유지하고 Review를 잠근다. 본인 재신청도 User→인증 요소/Session→Review 순서로 처리한다.
- HTTP Guard와 별도로 같은 transaction에서 최신 운영자 상태/역할·세션/authVersion·factorVersion·fresh5분을 다시 확인한다. 대상 MEMBER/PENDING·최신 차수·expectedVersion·미결 상태도 재검사한다. 오래된 화면/동시 승인·반려는 정확히 한 번만 성공, 나머지는409다.
- User 상태/이름/부서(재신청 시)/Review 결정 또는 새 차수/Event/대상 세션 철회는 한 transaction에 포함한다. 감사 저장 실패도 전부 rollback한다. 원래 이력이나 새 회원 상태만 일부 남기지 않는다.
- 재신청은 본인 REJECTED의 최신 applicationId/version에만 허용한다. 과거 반려 row를 수정하지 않고 round+1 PENDING을 만든다. 같은 요청 재전송은 새 차수를 연속 생성하지 않고409. 이메일/비밀번호/역할을 입력받지 않는다.
- 상태 전이 trigger의 authVersion 증가를 활용하고 현재/다른 세션을 철회한다. 쿠키 제거는 commit 후에만 한다. 상태/역할/비밀번호/로그아웃·심사 경합이 이전 세션/결정을 되살리지 못하게 한다. actor freshness는 대기한 잠금 획득 후 다시 확인한다.

이 순서/버전 설계는 [PostgreSQL18 locking](https://www.postgresql.org/docs/current/explicit-locking.html)과 [Prisma7 transactions/OCC](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions)를 참고한다. 자동 transaction/HTTP 재시도는 두지 않고409에서 최신 상태를 확인한 뒤 사용자가 다시 결정한다.

## 4. API·개인정보·화면

필드/오류/권한 원본은 [F08 API 계약 v1.0](../contracts/F08-membership-review-api.md)이다. 개별 ORM 객체를 그대로 반환하지 않는다. User.authVersion/credential/보안 event·MFA seed/코드·세션 hash는 제외한다. application.version은 공개 충돌 확인용이고 회원 내부 authVersion과 다르다.

| 경로 | 역할/동작 |
| --- | --- |
| GET `/api/admin/membership-applications` | MFA 운영자, 상태별 목록·cursor/limit. 기본 PENDING20·최대50, sortAt DESC/id DESC. 개인정보 키워드 검색/전체 export 없음 |
| GET `/:id`, GET `/:id/history` (같은 admin prefix) | MFA 운영자, 신청 상세·동일 회원 차수 이력. 사유는 상세/이력에서만, 처리자 id/name은 운영자 DTO에만 |
| POST `/:id/approve`, POST `/:id/reject` | fresh MFA 운영자, expectedVersion 필수·반려 reason 필수. 대상 상태/권한은 서버에서 판정 |
| GET `/api/membership/application`, GET `/api/membership/application/history` | 유효 회원 세션 본인만, 최신/이력·사유/수정 가능 정보. 다른 userId를 받지 않음. 운영자 개인 신상은 본인 DTO에서 제외 |
| POST `/api/membership/application/resubmit` | 본인 REJECTED, applicationId/expectedVersion/name/department만. 성공200 PENDING/새 차수/LOGIN 안내·기존 쿠키 종료 |

요청 body/query 추가키·배열·객체·유효하지 않은 UUID/version/status/cursor/limit을 거절한다. 변경 요청은 기존 정확한 Origin/세션 CSRF를 검사한다. 모든 F08 응답(오류 포함)은 no-store이며 기존 route pattern/requestId 고정 로그만 사용해 이름/이메일/부서/반려 사유·본문/검색값을 로그에 넣지 않는다. 상태 확인은 주기 polling/자동 재제출 없이 명시 행동/기존 readonly session 동기화를 사용한다. DB/감사 장애는503으로 실패 안전, 모의와 실제 장애를 구분한다.

화면은 기존 REF01 스타일/공통 UI/메모리 session·abort/세대 검사를 재사용한다.

- `/admin/membership-applications`: 운영자 목록/상태 필터·이력, 상세/차수 snapshot·확인 후 승인/반려. 반려500자 counter·민감 정보 미입력 안내, 제출 중 중복 방지. MFA 미완료/5분 만료 시 F17 등록/재인증으로 안내하며 결정을 자동 재전송하지 않는다.
- `/account-status`: 본인 대기/반려 사유/이력, 반려 시 이름·선택 부서 수정·재신청. 이메일은 변경할 수 없고 비밀번호를 보내지 않는다. legacy 미상 기록은 사실대로 표시한다. ACTIVE면 기존 승인 안내를 유지한다.
- 승인·반려 반영 또는 재신청 후에는 세션이 철회돼 다시 로그인해야 함을 안내한다. 네트워크 실패/응답 유실을 심사 완료로 표시하지 않고 현재 상태를 다시 조회하되 변경 POST는 사용자 재확인을 받는다.409면 최신 버전/결과를 보여준다.
- 운영자 메뉴는 서버 권한을 대신하지 않으며 일반/미승인/복구 전용 세션에 관리 정보를 표시하지 않는다. 늦은 다른 계정 응답/이전 차수·이전 상태의 내용은 폐기한다. 사유는 React text로만 렌더링하고 저장소/URL/history state에 개인정보를 넣지 않는다.
- 360/1440px·키보드/레이블/오류·로딩/빈 목록을 확인한다. 로그인 returnTo가 필요하면 정확한 내부 목록 경로만 허용하고 외부 URL/입력 기반 임의 경로를 받지 않는다. Slack/메일을 보냈다고 표시하지 않는다.

개인정보/보존은 Q-19/22의 미정 상태를 유지한다. 새 보존 기간·회사 최종 동의·처리 근거를 임의로 확정하지 않으며 로컬에서는 합성 신청자/사유만 사용한다. 새로운 비밀/외부 서비스/.env 변수·전송/비용은 없다.

## 5. 역할·순서·도구·효율

예상30~45개 파일(코드·Prisma/migration·생성 영향·테스트·문서, 생성물 대량 변경은 별도 표기). 인증/회원 상태가 연결되므로 계약을 통일하고 **backend → frontend → 독립 QA** 직렬 인계한다. 계획은 root 단독 작성, 구현 역할은 아직 실행하지 않았다. 폴더별 단일 작성자/타 역할 밖 쓰기 금지를 유지한다.

| 역할·예정 모델 | 범위/인계 |
| --- | --- |
| backend GPT-6.1 Sol high | backend의 membership-review 모듈·Signup/Members 연결·Prisma/migration/권한·HTTP no-store/오류·fixture/선택검사/docs·QA API3001 |
| frontend GPT-6.1 Sol medium | frontend의 운영자/본인 심사 UI·API/라우팅/메뉴·REF01 가독성 유지·선택검사/docs·QA웹5174 |
| QA GPT-6.1 Sol high | qa의 실제 DB/HTTP/권한·경계/Chrome 추가 검증·합성자료·reports/F08/runs.md 누적 원본 |
| orchestrator 부모 상속 | docs 계약/계획/결정/체크리스트·공통 개선·로컬 사용량·통합 보고 |

기존 담당자가 사용 가능하면 재사용하고 실제 배정/모델/파일을 승인 후 기록한다. 인계는 경로/계약·환경·누적 회차·산출물 중심으로 하며 전체 문서 재복사/무관한 검사/작성 중 파일 반복 조회를 줄인다. 신규/수정 모두2칸 들여쓰기·한 줄에 여러 문장 몰아쓰기 금지·긴 props/객체/조건/블록 간격을 처음부터 지킨다. 무관한 파일 포맷은 섞지 않는다.

승인 후: F08 계측 start/역할 register → backend 새 migration/test 적용·선택검사·서비스 → frontend·선택검사 → 독립 QA/필요 최소 수정 → dev 적용·IntelliJ 수동 → finish/분석·완료 기록. `.cache/usage/F08/`만 로컬 메타데이터, 원본 읽기 전용/본문·비밀 미수집/외부전송·상시감시0, 경계 누락·루트 잠정·총합 불명을 구분한다.

기존 Node24.22.2/TS6.0.3/Nest12.5.1/Prisma7.10.1/React19.3.1/Vite8.3.8과 Node/CDP를 유지한다. backend `pnpm build`(타입 포함)·새 F08 선택 `node scripts/backend.mjs test <실제 대상>`, db.mjs create/generate/deploy 및 준비할 migration 보존/합성 fixture, frontend 최종 `pnpm typecheck`·선택 Node 검사·`pnpm build`, QA F08 선택 driver를 사용한다. 실제 package.json/파일을 확인해 명령을 확정하며 존재하지 않는 명령을 실행했다고 하지 않는다. 새 dependency/공통 Tool은 기본 불필요하다.

test PostgreSQL15433의 별도 합성 운영자/신청자만 쓰고 F05 실제 초기 운영자·MFA·비밀/표식·기존 이력은 보존한다. QA서비스3001/5174는 각 소유자가 PID/cwd/실행 기록 확인 후 준비/종료하고 로그/캐시는 자기 폴더에 둔다. 사용자3000/5173/9229는 임의 조작하지 않는다. 테스트의 등록/재인증은 자체 TOTP seed/코드만 메모리로 사용하고 사용자 개인 앱/클립보드·QR/키/코드에 접근하지 않는다.

5~10파일 묶음과 내부 설계→정책/transaction→실제서비스 체크포인트를 사용한다. 첫 build 전에 actor/target 정렬 잠금·fresh 재검사·세션철회·snapshot/legacy·오류/범위와 fixture SQL 컬럼/값을 검토한다. 단위/타입/빌드 결과를 QA가 재사용하고 독립 QA는 실제 경합/권한/추가 경계와 Chrome을 보완한다. 기존 F17/REF01 성공 검사/한도를 새 이름으로 초기화하거나 반복하지 않는다.

## 6. 검증·완료 기준

원본 `qa/reports/F08/runs.md`, 자동retry0·동일 범위 최초 포함3회·성공 종료·수정 영향만 재검증·4회 이상 별도 사용자 승인. 기존 미해결 문제의 담당자/명령/파일명을 바꿔 상한을 우회하지 않는다.

| ID | 판정 가능한 시나리오 |
| --- | --- |
| F08-AC01 | 실제 가입→Review1/SUBMITTED/credential/기존event 정확1세트, 기존pending/rejected 이관1회·미상표시·F05운영자/기존status/계정/MFA/권한 보존 |
| F08-AC02 | MFA 운영자 목록/상세/상태필터·cursor20/최대50·최소DTO·타당한 이력, 일반/미승인/미등록·미검증MFA/복구/정지/탈퇴관리거절 |
| F08-AC03 | fresh 운영자 승인PENDING→ACTIVE/반려PENDING→REJECTED, 이유공백/501/제어문자거절·500codepoint 경계·plain text, 직접/중복/사유없는승인/role주입거절 |
| F08-AC04 | 승인↔반려 동시정확1성공/1결정event, stale version/과거차수409·배열/객체/UUID/cursor입력거절·최신결정보존·자동재시도0 |
| F08-AC05 | 본인만 사유/이력·재신청, 다른회원ID조회/권한우회거절. REJECTED→PENDING round+1/이름·부서만수정/기존반려snapshot보존, 동일재신청동시1성공·이메일/비밀번호불변 |
| F08-AC06 | 상태전이 old cookie철회/재로그인새상태·재신청commit후cookie종료, actor MFA5분정확경계·잠금대기후권한/fresh 재검사·상태/역할/비밀번호/logout경합으로증명/심사복원없음 |
| F08-AC07 | 심사/프로필/신청/event원자성·DB/감사장애503(모의/실제구분)·rollback, runtime이력/불변열/DELETE/기존bootstrap·metadata권한차단·SQL/template·개인정보로그비노출 |
| F08-AC08 | Origin/CSRF·no-store(오류포함)·fixed error/requestId·재신청/심사throttle동시성/격리·카운터일괄삭제없음·DB장애fail-safe |
| F08-AC09 | 실제Chrome 별도세션 운영자/신청자: 가입→반려사유→수정재신청→승인→재로그인ACTIVE,360/1440·실제키보드/레이블/빈·오류·stale/late/계정전환·자동 POST 재전송0·영속저장소/민감증거0 |
| F08-AC10 | dev/test 적용·보존/격리·합성cleanup, 사용자IntelliJ 본인운영자MFA+별도시크릿합성신청자로반려/재신청/승인확인. 실제dev운영자 상태/역할/MFA변경0 |
| F08-AC11 | 계약/회차/실제·모의/미검증·소유권기록, 사용량종료/분석·검증된예방반영·완료/push구분 |

실제 공간/예약 API·Slack·Google·이메일 소유 인증·개인정보 최종 방침을 검증 완료라고 표시하지 않는다. QA의 quota/기기 step·CSRF·상태 전이를 미리 계획하고 폼 표시/활성 조건을 기다린다. 테스트 프로그램/서비스를 다른 역할이 실행해 폴더 밖 로그/캐시를 쓰지 않게 한다. 기존성공결과와 실제추가가치를 구분한다.

## 7. 위험·복구·승인 요청

### 남은 독립 Chrome 경계 검증 마무리안 — 마지막 조건3회차 승인·준비

3회차 승인: 사용자 **“F08 마지막 조건 3회차 검증 1회 승인합니다”**를 2026-11-19 15:15 KST(06:15 UTC)에 확인했다. 아래 로그아웃 완료 대기 QA 최소 수정과 마지막 지연 응답/계정 전환 조건 누적3회차1회·QA 서비스 준비/종료·증거/완료 판정/사용량 분석을 허용한다. 앞선 통과 검증·제품 코드/빌드/DB 변경은 제외하며 이번1회 실패 시 다시 중단한다.

마지막 조건2회차 결과: 15:03 승인1회를 사용한 2026-11-19 15:05:53 KST 실행은 QA 쿠키 `/api`·중복없음 메타데이터 점검과 실제 요청 취소까지 PASS했지만 로그아웃 뒤 cookie0 즉시 점검에서 실패했다. 다른 계정 로그인과 늦은 응답 주입에는 미도달이다. 합성 cleanup/기존 baseline 보존·프로필 삭제 PASS, 수정·재실행을 중단했다.

원인 읽기 분석: `SessionController.logout()`은 개인정보를 즉시 숨기는 `auth:null/busy:true` 갱신 후 POST logout 응답과 refresh를 기다린다. QA는 `.current-user` 삭제와 상세 요청 취소만 기다려 이를 로그아웃 HTTP 완료로 잘못 간주했다. 실행 진단에서 아직 logout204 응답이 관측되지 않은 채 cookie0을 검사했고, 서버 고정 로그에는 logout204 완료가 남아 있다. 클라이언트 응답/쿠키 처리보다 앞선 점검이라는 근거이며 제품의 로그아웃 실패로 판정하지 않는다. 원문 쿠키 수집·새 재현0.

다음 최소 조치·승인 요청: 제품 변경 없이 QA가 클릭 이전부터 기록한 POST logout204와 익명 세션/로그인 폼 준비 완료를 기다린 다음 cookie0을 확인하도록 순서를 수정한다. 기대값/후속 새 계정 own-record·cookie1·실제 취소·유효 늦은 응답 차단/저장소0 검사는 유지한다. 앞선 조건/REAL/HTTP/빌드 반복 없이 **마지막 조건 추가1회(누적3회차)**·QA 서비스 준비/종료·증거/완료 판정/사용량 분석만 요청한다. 예상5~10분. 아직 미승인·미수정·미실행이며 실패하면 다시 중단한다. 단순 화면 숨김을 서버 작업 완료로 대신하지 않는다.

마지막 조건 승인: 사용자 **“F08 마지막 계정 전환 검증 1회 승인합니다.”**를 2026-11-19 15:03 KST(06:03 UTC)에 확인했다. QA 쿠키 주입 경로 `/api` 최소 수정·값 비출력 경로 사전 점검·지연 응답/계정 전환 조건만 추가1회(해당 조건 누적2회차)·서비스 준비/종료·증거/완료 판정/사용량 분석을 허용한다. 통과한 세 조건과 REAL/HTTP/빌드는 반복하지 않고 제품 코드는 변경하지 않는다. 실패하면 해당 루프를 다시 중단한다.

최초 실행 결과: 승인된 edges1회는 2026-11-19 14:55:34 KST에 종료했다. 목록 지연/합성 빈 응답, CDP503/POST1회/DB불변, 실제 선결정 후409/최신 표시의 세 조건 PASS. 네 번째는 실제 요청 취소 이벤트 확인 후 다른 계정 로그인200에 이어 본인 조회·세션401로 실패했다. 늦은 응답 주입 단계에는 도달하지 않았다. 합성 cleanup/기존 baseline 보존 PASS, 재실행·제품 수정0으로 루프를 중단했다.

읽기 분석: QA `admin()`의 CDP `Network.setCookie`는 `url: web`만 주고 path를 생략했으나 실제 서버 쿠키는 `/api`다. 로그아웃이 `/api`를 제거한 뒤 QA의 다른 경로 쿠키가 남으면 새 로그인 쿠키와 중복되고, 서버의 중복 쿠키 검사에서 `SESSION_INVALID`가 발생한다. 로그인200 직후 본인/세션401인 기존 로그와 정합하다. 실제 쿠키 원문 수집·새 브라우저 재현은 하지 않았으므로 정적 근거와 실행 관측을 구분한다. 제품의 늦은 응답 결함으로 확정하지 않는다.

추가 요청 범위: QA 쿠키 주입에 `path: '/api'`를 명시하는 최소 수정·쿠키 경로만 보는 값 비출력 사전 점검·실패한 **지연 응답/계정 전환 조건만 추가1회(해당 조건 누적2회차)**·QA 서비스 준비/종료·증거/최종 판정/사용량 분석. 앞서 통과한 세 조건과 REAL/HTTP/빌드는 반복하지 않고 제품·DB schema/dev 데이터는 변경하지 않는다. 기존 edges에 마지막 조건만 선택하는 최소 QA 분기를 추가할 수 있으나 기대 결과를 약화하지 않는다. 예상5~10분. 실패 시 다시 승인받기 전 해당 수정·재실행 루프를 중단한다. 이 추가 범위는 아직 미승인·미실행이며 기존14:51승인은 자동 재실행 허가가 아니다.

실행 승인: 사용자 **“F08 남은 경계 검증 1회 승인합니다.”**를 2026-11-19 14:51 KST(05:51 UTC)에 확인했다. 아래 네 조건의 QA 코드 최소 보완·QA 서비스 준비/종료·독립 edges 최초1회·최종 증거/완료 판정/사용량 종료 분석만 승인했다. 기존 역할 backend/frontend/qa 담당자를 재사용하며 모델·소유권은 유지한다. 실패 시 이 승인으로 재실행하지 않는다.

IntelliJ 수동 확인은 사용자 보고로 완료했다. 남은 AC04/AC09의 실제 브라우저 경계만 기존 `qa/scripts/f08-browser.mjs edges`를 재사용해 **한 묶음1회** 확인한다. 이 묶음은 아직 실행0회이며 기존 REAL4회차 결과를 새 이름으로 다시 실행하거나 회차를 초기화하지 않는다. 앞선 추가 승인에서 edges는 제외했으므로 이 실행 범위를 별도로 제시한다.

| 항목 | 기대 결과·방법 |
| --- | --- |
| 로딩·빈 목록 | 격리 브라우저에서 목록 GET 지연/빈 응답을 제어해 준비 상태·빈 목록 안내를 확인. 빈 응답은 합성 응답이며 실제 운영 DB에 자료가 없다는 증거로 표시하지 않음 |
| 결과 불명확 오류 | 승인 POST에 CDP로503 합성 응답을 주입. 성공으로 표시하지 않고 최신 확인 안내, 자동 POST 재전송0·DB 상태 불변을 확인. 실제 DB 장애 주입으로 표시하지 않음 |
| 오래된 화면의 심사 | 합성 신청을 별도 테스트 세션에서 먼저 처리한 후 오래된 화면에서 결정. 실제409·최신 결과 갱신·POST1회만 발생하는지 확인 |
| 늦은 응답·계정 전환 | 신청 상세 응답을 보류한 상태로 로그아웃/다른 합성 계정 로그인. 실제 요청 취소 이벤트와 이전 회원 화면 삭제·늦은 응답 미반영·영속 저장0을 확인 |

실행 전 QA가 기존 selector·입력/활성 상태·검증 기대값·단계 라벨을 정적으로 대조하고 위 네 경계에 필요한 QA 코드만 보완한다. backend/frontend 담당자는 자기 소유의 QA API3001/웹5174만 재시작·종료하며 사용자3000/5173/9229에는 접근하지 않는다. QA는 test DB15433의 소유 합성 자료만 쓰고 직렬 cleanup/baseline을 확인한다. 제품 코드·의존성·DB schema/dev 데이터 변경·전체 가입 흐름/HTTP/빌드 재검사는 하지 않는다.

승인 요청 범위: 위 QA 코드 최소 보완·QA 서비스 준비/종료·독립 edges 묶음 **최초1회**·증거/완료 판정/사용량 종료 분석. 예상10~15분. 실패하면 원인·최소 조치·추가 필요 횟수를 보고하고 이 승인으로 자동 재실행/제품 수정하지 않는다. 통과하면 기존 실제/모의 증거·사용자 수동 확인과 합쳐 AC를 최종 판정하고, 필수 미완료가 없을 때만 F08 완료 체크·사용량 분석을 마친다. Git commit/push는 포함하지 않는다. 아직 실행하지 않았다.

추가 승인 기록: 사용자 **“F08 최소 수정 및 추가 검증 1회 승인합니다.”**를 2026-11-19 14:16 KST(05:16 UTC)에 확인했다. 위에 제시한 최소 fetch 패치·수신자 회귀 단위1회·타입 누적3회차1회·빌드 누적2회차1회·Chrome 전체 흐름 누적4회차1회를 허용한다. Chrome 추가 한도는1회이며 실패하면 다시 승인받기 전 해당 루프를 중단한다. 원래 승인 범위의 나머지 작업·소유권·비밀 관리·push 별도 승인 규칙은 유지한다.

추가 승인 실행 결과: 최소 패치·회귀 단위1회·타입 누적3회차·빌드 누적2회차 모두 PASS. 실제 Chrome 누적4회차도 2026-11-19 14:18:37 KST에 PASS하고 종료했다. 가입→반려→재신청2차→승인→ACTIVE 재로그인/이전 쿠키 철회, 360·1440px·실키보드·각 POST1회·브라우저 영속 저장0·합성 cleanup/기존 baseline 보존을 확인했다. [QA 누적 원본](../../qa/reports/F08/runs.md)을 재사용한다. 독립 browser edges/일부 실제 장애·경합은 미실행으로 구분하며 전체 보안 상황을 모두 실제 검증했다고 표시하지 않는다. dev 이관·사용자 IntelliJ 확인은 아직 완료 판정 전이다.

dev 적용 결과: 2026-11-19 14:19:50 KST에 새 F08 migration1회 PASS. 기존 회원·credential·운영자/MFA·세션·bootstrap/F01/F02·기존 권한 보존 및 대상 이관/미상 null·새 최소 권한을 확인했다. dev 합성 probe/실제 운영자 상태·역할·MFA 변경은 실행하지 않았다. backend 증거 `backend/.cache/F08/migration-dev.log`와 인계 문서를 원본으로 둔다. 사용자는 “IntelliJ 수동 확인을 완료하였습니다.”라고 명시 보고했다(2026-11-19). AC10의 사용자 확인은 완료로 반영한다. QA 원본의 독립 browser edges는 미실행이므로 F08 전체 완료 체크와 사용량 종료는 아직 하지 않는다. Git commit/push0.

진행 요약: 백엔드 구현과 test DB 이관·보존·권한 및 실제 HTTP smoke 통과([백엔드 인계](../../backend/docs/f08-membership-review.md)). 프론트엔드 구현과 타입·선택검사·빌드 통과([프론트엔드 인계](../../frontend/docs/f08-verification.md)). `/root/qa_f08`(GPT-6.1 Sol high)의 독립 HTTP와 승인된 Chrome4회차, dev DB 적용·사용자 IntelliJ 확인을 완료했다. 상세 누적 회차는 QA 기록을 원본으로 유지한다. 독립 Chrome 빈/오류·stale/late·계정전환 경계와 최종 계측/전체 완료 판정은 남아 있다.

추가 승인 대기: 독립 HTTP 추가 경계는 누적3회차에 통과했다. Chrome 종단 묶음은 누적3회 모두 실패해 수정·재검증 루프를 중단했다. 로그인 성공 후 심사 GET 요청 미도달 및 고정 조회 오류 표시를 확인했으며 native fetch 수신자 바인딩이 원인 후보다. 초기 진단 단계 라벨이 갱신되지 않아 입력란 문제로 잘못 보고된 점도 정정한다. 승인 전에는 원인 분석·보고만 하고 제품 수정·재실행·dev 적용은 진행하지 않는다. 사용자에게 원인 확정 후 최소 패치와 Chrome 추가1회(누적4회), 영향 단위1회·타입3회차1회·빌드2회차1회의 승인을 요청한다. 원래 PLAN-011 승인은 이 추가 횟수를 대신하지 않는다.

원인 확정: [native fetch 최소 진단](../../qa/reports/F08/native-fetch-diagnosis.json)에서 빈 Chrome/data URL만 사용해 `{ transport: window.fetch }.transport(...)`는 `TypeError: Illegal invocation`, 지역 변수로 분리한 일반 함수 호출은200을 확인했다(API/DB/POST0). 최소 패치는 `ReviewController`의 공통 전송 함수에서 `const transport = this.transport`로 분리해 호출하는 두 줄이며 API·CSRF·abort·no-store·재시도 정책은 유지한다. 승인 요청 범위는 이 패치·수신자 회귀 단위1회·타입 누적3회차1회·빌드 누적2회차1회·Chrome 누적4회차1회, 예상15~20분이다. 추가 Chrome이 실패하면 또 다른 사용자 승인 없이 재실행하지 않는다. 현재 패치/해당 재검증은 미실행이다.

위험: 관리 권한 상실/5분 만료 뒤 결정, 동일 신청 중복 처리, 과거 사유 덮어쓰기, 다른 회원 사유 노출, unknown legacy 기록을 가짜 이력으로 채우기, 반려 text 민감정보·세션재사용. transaction/정렬 잠금/OCC·최소DTO/본인필터/평문렌더·append 감사·정확한 legacy 표시·세션철회로 방어한다.

기존 migration 수정·reset/drop/db push/volume삭제·bootstrap재실행 금지. 새 migration 실패는 상태/이관 전후 결과를 보고하고 자동 삭제/역이관하지 않는다. 실패 시 기능 쓰기를 차단하고 상태/원인을 분석하며 test 자체합성 데이터만 소유 ID로 cleanup한다. dev 수동 생성 신청/심사 기록은 자동 삭제하지 않는다. 중요 API/DB/권한/보안/외부 서비스 변경이 필요하면 영향 작업을 멈추고 수정 계획·사용자 재승인을 받는다.

승인 요청: **PLAN-011 v1.0 F08 전체** — 위 제안/계약·신규 DB/legacy 이관/권한·backend/frontend/QA·test 합성 운영자/신청자/심사·준비된 QA서비스 관리·dev 적용/사용자 수동·계측/개선. 실제 dev운영자 MFA초기화/상태·권한변경·외부발송·공개배포·Git commit/push·QA초과는 포함하지 않는다.

이력: 2026-11-19 사용자3정책 답변 확보 → v1.0 계획/계약 작성 → 사용자 **“PLAN-011 v1.0 F08 승인합니다.”**로 전체 범위 명시 승인. 승인 확인 시각 2026-11-19 12:04 KST(03:04 UTC). 구현 진행 중이며 Git commit/push·QA 초과는 승인 범위에 포함하지 않는다.

실제 배정: 기존 `/root/backend_f06`(GPT-6.1 Sol high) → `/root/frontend_f06`(GPT-6.1 Sol medium) → `/root/qa_f06`(GPT-6.1 Sol high)를 순차 재사용한다. 각 담당자는 자기 역할 폴더만 수정하고 root는 공통 문서·계측·통합을 담당한다.

재개 기록: 사용량 제한 중단 후 사용자 “토큰을 다소진하여 작업이 중지되었다. 이어서 작업 진행해줘.” 요청으로 재개했다. 이전 역할이 현재 런타임에 없어 `/root/frontend_f08_resume`(GPT-6.1 Sol medium)과 `/root/backend_f08_resume`(GPT-6.1 Sol high)을 새로 배정했다. 백엔드 통과 결과는 [인계 문서](../../backend/docs/f08-membership-review.md)에서 재사용하며 백엔드는 QA 서비스 준비·후속 결함/개발 DB 적용을 담당하고, 프론트엔드는 기존 작성 중 파일을 이어서 구현한다. 승인 범위와 검증 누적 회차는 유지한다.
