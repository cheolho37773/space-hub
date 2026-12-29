# PLAN-012 — F09 회원 조회·이용 정지·재활성화

버전 **v1.0** · 2026-11-19 KST · 상태 **F09 구현·검증 완료 / GitHub push 미실행** · 작성자 orchestrator

승인 기록: 사용자 **“PLAN-012 v1.0 F09 승인합니다.”**를 2026-11-19 15:43 KST(06:43 UTC)에 확인했다. 이 버전의 F09 전체 구현·검증·test/dev 새 migration·사용자 확인·계측을 승인했으며, 제외 범위·QA 초과·push 별도 승인 규칙은 유지한다. 문서 작성 당시의 미승인 문구는 이전 경위다.

실제 담당: `/root/backend_f08_resume`(GPT-6.1 Sol high) → `/root/frontend_f08_resume`(GPT-6.1 Sol medium) → `/root/qa_f08`(GPT-6.1 Sol high)을 재사용한다. 각 역할 폴더만 수정하고 root가 공통 문서·계약·사용량·통합을 담당한다.

사용자 요청: “F09 회원 조회·이용 정지·재활성화 진행해줘.” 정책3건 답변을 반영한 상세 계획이다. 계획 작성 당시에는 문서만 작성하고 구현을 시작하지 않았다. 이후 사용자 승인에 따라 구현했으며 현재 판정은 아래 최종 결과를 따른다. [계획 Workflow](../../workflows/plan-feature.md)와 [체크리스트](../11-implementation-checklist.md#f09-회원-조회이용-정지재활성화)를 따른다.

## 0. 최종 결과 — 2026-11-19

**F09 필수 수용 기준을 충족하여 구현·검증 완료**로 판정한다. [QA 최종 원본](../../qa/reports/F09/runs.md)의 실제/모의/합성 구분과 검증 한계를 유지한다.

- 회원 검색/상세/상태 이력·일반 회원 및 다른 운영자의 정지/재활성화 API·화면을 구현했다. 양 사유500자 필수, 본인/마지막 운영자 보호·현재 버전 정지 출처·MFA 재인증·세션 철회를 적용했다. 예약 자동 취소는 없으며 실제 영향 조회는 F33 후속이다.
- backend 생성/build/선택4건/test·dev migration/실HTTP 각1회 PASS. frontend 타입/선택8건1회 PASS·표시 검토 후 영향SSR/최종build2회차 PASS. 독립 HTTP1회·Chrome EDGES1회·REAL3회차 PASS. 두 REAL 초기 실패는 기대 리다이렉트/진단 라벨의 QA 오류로 제품 수정 없이 해결했다.
- 사용자 **“IntelliJ 수동 확인 완료하였습니다.”** 보고를 16:55 KST에 확인해 AC08 수동 확인 완료를 반영했다. 필수 QA 미완료·미해결 제품 결함0, 합성 cleanup/기존 baseline 보존·임시 프로필 삭제·QA API3001/웹5174 종료 완료. 실제 운영자·사용자 서비스는 조작하지 않았다.
- CDP 빈DTO/503은 합성 응답, 취소 뒤 늦은 응답 fulfill은 CDP에서 거절됐다. 실제 전체 DB outage/감사 쓰기 장애·상태 한도100 전량·기존 운영자를 단1명으로 만드는 조작은 하지 않았다. 기존 공통 Guard/세션·원자성 모의 증거를 재사용했고 이를 실제 주입으로 표시하지 않는다.
- root가 사용량 finish1회와 `.cache/usage/F09/analysis.md`의 역할별4개 등록 구간 분석을 완료했다. 등록 전 누락·루트 잠정·부모/자식 총합 보류를 명시하고, UI 검토를 첫빌드 전 수행·기대 최종URL/세션 계약을 대조하는 예방책을 Workflow에 반영했다.

주요 변경: backend member-administration 모듈·User.statusVersion/MemberStatusEvent·migration/권한/fixture/테스트, frontend member-admin 화면·검색 전송/상태 처리·테스트, qa 독립 HTTP/Chrome·회차 원본 및 공통 문서. 명령·파일·회차는 [backend 인계](../../backend/docs/f09-member-administration.md)·[frontend 인계](../../frontend/docs/f09-verification.md)·QA 원본을 참조한다.

**Git 상태:** stage/commit/push 미실행. push는 매번 별도 사용자 승인 필요. 다음 후보 F10은 이번에 구현하지 않았다.

## 1. 목표·현재 상태·범위

MFA를 완료한 전체 운영자가 최소 회원 정보로 검색·상세·상태 이력을 확인하고, 최근5분 추가 인증 후 일반 회원 또는 다른 운영자를 정지/재활성화한다. 정지 즉시 기존 세션과 신규 로그인을 차단하고, 재활성화는 옛 세션을 되살리지 않고 새 로그인부터 허용한다.

현재 F08·F17 완료. User 상태/역할·authVersion/세션 철회·MFA/Fresh Guard와 가입 심사/이력이 있다. 회원 관리 화면·검색·정지 이력 API는 없다. F08 심사 및 F05 MemberSecurityEvent의 기존 enum/CHECK/이력은 유지한다.

포함: 회원 최소 목록/검색/상세·정지/재활성화·상태 변경 감사, 운영자 보호·동시성·세션 철회, React 관리 화면, test/dev 새 migration·보존, 단위/실DB/독립 Chrome·IntelliJ·사용량 분석.

제외: F10 역할 부여/회수·운영자 신규 생성·건물 관리자, 가입 심사 재구현, 이름/이메일/비밀번호 편집·탈퇴/삭제/일괄 처리/내보내기, 예약/영향 목록 실제 구현·자동 취소, Slack/메일 발송·공개 배포·보존 파기 배치·Git commit/push. 추가 패키지·비밀·외부 서비스는 기본적으로 불필요하다.

## 2. 확정 정책과 승인 시 채택할 제안

| 구분 | 내용 |
| --- | --- |
| 사용자 확정 D-52 | 운영자 계정 정지도 포함. 초기 두 역할 MEMBER/SUPER_ADMIN 유지, 역할 변경은 별도 F10 |
| 사용자 확정 D-53 | 정지·재활성화 사유 둘 다 필수, 각각 최대500자. 관리 권한이 있는 운영자에게만 이력 표시 |
| 사용자 확정 D-54 / Q-14 | 향후 예약을 자동 취소하지 않고 운영자가 영향 목록을 보고 처리. F09 정책 확정, 실제 예약 영향·처리는 F33에서 연결 |
| 제안: 전이 | ACTIVE→SUSPENDED, SUSPENDED→ACTIVE만 허용. 재활성화는 가입 재심사 없이 원래 역할/비밀번호/MFA를 유지하고 새 로그인 요구. PENDING/REJECTED/WITHDRAWN 전이·승인 우회 불가 |
| 제안: 운영자 보호 | 본인 정지 금지. 처리 후 ACTIVE/SUPER_ADMIN이 최소1명 남아야 함. 운영자끼리 동시 정지해 모두 잠기는 상황을 직렬 잠금·transaction 내부 최신 권한 검사로 차단 |
| 제안: 미상 정지 | 기존 SUSPENDED에 F09의 ACTIVE→SUSPENDED 증거가 없으면 임의 승인으로 복원하지 않고 `STATUS_ORIGIN_UNKNOWN`으로 차단·미상 표시. 기존 데이터를 자동 보정하지 않으며 실제 대상 발견 시 별도 출처 확인/계획 보완 |
| 제안: 사유 | F08 검증 재사용: trim/CRLF→LF 후 Unicode code point1~500, LF 외 제어문자/잘못된 surrogate 거절·평문. 민감 개인정보 미입력 안내, 목록에는 사유 미표시 |
| 미정 유지 | Q-19/22 보존·처리 근거/회사 방침은 이번에 임의 확정하지 않음. 로컬 합성 데이터로 검증, 실제 운영/공개 전 별도 확정 |

## 3. 데이터·원자성·운영자 보호

**User.statusVersion**: 공개 상태 충돌 확인용 정수≥1을 추가한다. 기존 행은1, 기존 상태/credential/MFA/세션/authVersion은 그대로 둔다. 새 INSERT 기본1·상태/역할 변경 시 DB trigger로 old+1, 변경 없을 때 임의 version 변경 거절. authVersion은 기존 인증 무효화 내부 값이며 노출하지 않는다. F08 등 다른 정상 상태 변경도 새 version이 증가해 오래된 관리 화면이 유효해지지 않게 한다.

**MemberStatusEvent**: id/userId/actorId/action(SUSPENDED|REACTIVATED)/previousStatus/nextStatus/previousVersion/nextVersion/reason/createdAt/requestId. ACTIVE→SUSPENDED 또는 SUSPENDED→ACTIVE, version+1·actor≠subject·사유 필수 CHECK, FK RESTRICT, 회원/시각/id index. runtime SELECT/INSERT만 허용하고 UPDATE/DELETE 금지. 이력 API에 필요한 새 이력만 조회하며 기존 보안/심사 감사 테이블의 권한을 넓히지 않는다. 이메일/비밀번호·세션·MFA 정보를 중복 저장하지 않는다.

새 migration만 추가하고 test 먼저 적용한다. 기존 SUSPENDED에 가짜 정지 사유/시각/처리자를 만들지 않는다. 이관 전후 기존 회원·운영자·세션·MFA·credential·F01/F02·bootstrap·기존 grants/심사 이력을 값 비출력으로 대조한다. test 성공·독립 QA 후 dev 적용. reset/drop/db push/기존 migration 수정·운영자 재초기화 금지.

상태 변경 순서:

1. HTTP Guard/Origin/CSRF와 입력을 확인하고 목적이 분리된 호출 예산을 예약한다.
2. 같은 transaction에서 F09 관리 변경용 고정 advisory transaction lock을 **User보다 먼저** 획득한다. 세션 단위 잠금/자동 retry는 쓰지 않는다. 향후 F10 역할 변경은 이 순서를 재사용해야 한다.
3. actor/대상 User를 정렬된 ID 순서로 잠근 뒤 기존 MFA 요소→해당 Session 순서를 재사용한다. 기다린 뒤 현재 actor 상태/역할/세션/authVersion·factorVersion·MFA5분을 다시 검사한다.
4. 대상 최신 statusVersion/상태/역할·본인 여부·재활성화 정지 증거·마지막 운영자 조건을 검사한다. 다른 운영자의 동시 조치로 정지된 actor는 이후 작업을 수행하지 못한다.
5. 대상 상태 변경/새 event/모든 대상 세션 철회를 원자 commit한다. 감사 실패면 전부 rollback. 재활성화 때도 옛 세션은 복구하지 않는다. 전이는 역할·credential·MFA를 변경하지 않는다.

이 설계는 [PostgreSQL18의 transaction advisory lock과 일관된 잠금 순서](https://www.postgresql.org/docs/current/explicit-locking.html)를 사용한다. 보호 범위는 F09 서비스의 상태 변경이며 임의 DB 직접 변경·향후 미구현 관리 작업까지 통제한다고 주장하지 않는다. F17 사용자/MFA 잠금과 충돌하지 않게 첫 빌드 전에 순서를 검토한다.

## 4. API·검색·UI·개인정보

필드/오류 원본: [F09 회원 관리 API 계약](../contracts/F09-member-administration-api.md).

| 경로 | 동작 |
| --- | --- |
| POST `/api/admin/members/search` | MFA 운영자의 읽기 검색. 개인정보 검색어를 URL에 넣지 않도록 body 사용·Origin/CSRF 필수. 이름/이메일/부서·상태/역할 필터·cursor, 목록20/최대50 |
| GET `/api/admin/members/:id` | MFA 운영자 최소 상세·statusVersion·변경 가능 동작/차단 사유 |
| GET `/:id/status-history` | 같은 prefix, MFA 운영자·정지/재활성화 사유/처리자·시각의 페이지 이력 |
| POST `/:id/suspend`, POST `/:id/reactivate` | 최근5분 MFA 운영자, `{ expectedVersion, reason }`. 상태·역할·전이는 서버 결정 |

목록은 id/email/name/department/status/role/createdAt/statusVersion만. 상세에 사유 이력 원문·MFA/credential/session/security event payload를 섞지 않는다. 읽기 전용 MFA Guard 및 transaction 최신 actor를 재사용하며 검색 POST는 유휴시간을 갱신하지 않는다. 상태 변경은 명시 활동으로 처리하되 절대8h/유휴30m 정책은 변경하지 않는다.

검색 q는 빈 값 전체 조회 또는 trim 후2~254 code point·제어문자 거절. 이름/이메일/부서의 대소문자 무시 **리터럴 부분 일치**이며 SQL LIKE wildcard/SQL은 실행하지 않는다(매개변수 바인딩·wildcard escape). createdAt DESC/id DESC, 필터와 검색어 HMAC에 결합된 길이 제한 cursor를 사용한다. 검색어/이메일을 cursor에 원문 저장하지 않는다. 현재 규모 Q-02 미정이므로 전수 성능 목표나 새 검색 엔진/확장 설치를 약속하지 않는다.

기술 한도 제안: 검색 운영자60회/15분, 상태 변경 운영자100회/15분, 기존 DB HMAC counter의 분리 목적·원자 예약·장애503를 재사용. 임의 성공/일괄 카운터 삭제 없음. F08/login/MFA quota를 변경하지 않는다. 새 `/api/admin/members`도 parser/미등록 경로 오류 포함 no-store·고정 route/requestId/error 로그를 적용하고 검색/사유/본문/실제 URL 값을 로그에 남기지 않는다.

화면 `/admin/members`: 목록/검색 폼·필터·더 보기, 상세·차수와 구분한 상태 이력, 두 단계 확인+사유 입력·500자 counter, 변경 후 최신 상태/이력 표시. PENDING/REJECTED는 가입 심사 화면 링크만, 본인·마지막 운영자·미상 정지의 변경은 안내/차단한다. 없는 기능인 예약 영향 목록은 빈0건으로 표시하지 않고 “정지해도 예약은 자동 취소되지 않습니다. 예약 영향 조회 기능은 아직 제공되지 않습니다.”라고 안내한다. F33 같은 개발 단계 ID와 상태 버전 숫자는 사용자 화면에 노출하지 않고 문서/API 내부 계약에서만 사용한다.

기존 session/abort/계정 세대/native transport/공통 UI를 재사용한다. 409는 최신 조회 후 사용자 재결정, fresh 만료는 F17 재인증 안내·자동 POST 재전송0. 검색/프로필/사유를 URL/history·local/sessionStorage·콘솔/HAR에 넣지 않는다. React 평문 출력, 360/1440px·label/키보드·로딩/빈/오류·다른 계정의 늦은 응답 폐기를 확인한다. 공통 가독성 기준을 처음부터 적용하고 무관한 포맷 정리는 제외한다.

## 5. 역할·작업 순서·실행 경계

예상25~40개 논리 파일(Prisma 생성물은 별도 표기). 상태/인증 영향이 연결되므로 root가 계약을 조율하고 **backend→frontend→독립 QA**로 직렬 인계한다. 계획은 root 단독 작성, 승인 후 기존 담당자가 사용 가능하면 재사용한다.

| 담당·권장 모델 | 소유/작업 |
| --- | --- |
| backend GPT-6.1 Sol high | backend/**: members 관리 모듈·statusVersion/event·migration/DB권한·Guard/lock/throttle/DTO·선택검사·합성 fixture·API3001·역할 문서 |
| frontend GPT-6.1 Sol medium | frontend/**: 관리 화면/API/라우트·메뉴·선택검사·QA5174·역할 문서 |
| QA GPT-6.1 Sol high | qa/**: 독립 실제 경합/Chrome·단계별 고정 진단·reports/F09/runs.md 누적 원본 |
| root 부모 설정 | docs/** 계약/계획/결정/완료·Workflow/사용량 분석·통합 |

각 역할 밖 쓰기·같은 파일 동시 수정 금지. 5~10파일 설계/transaction/검증 체크포인트를 두고 경로/결과/회차만 인계한다. 기존 통과 F08/F17/F06 검사를 새 이름으로 반복하지 않으며 영향받은 범위만 검증한다.

승인 후 기존 사용량 CLI로 F09 start/register, 마지막 사용자 확인 뒤 finish1회와 `.cache/usage/F09/analysis.md` 분석. 본문/비밀·외부전송/상시감시0, 등록 전 누락/루트 잠정/총합 미검증을 구분한다.

현재 package 기준 backend `node scripts/backend.mjs build`, F09 신규 선택 `node scripts/backend.mjs test <실제 생성된 대상>`, `node scripts/db.mjs generate dev`/`deploy test|dev` 및 준비할 F09 보존 검사; frontend `pnpm typecheck`, 선택 Node 테스트, `pnpm build`; QA는 기존 CDP/fixture 도구로 F09 driver를 자기 폴더에 준비한다. 실제 파일/명령은 실행 전 다시 확인하며 존재하지 않는 예정 driver를 실행 완료라고 적지 않는다. test15433/dev15432, QA API3001/웹5174와 역할 내부 로그/캐시만 사용. 사용자의3000/5173/9229·실제 운영자 MFA는 조작하지 않는다.

## 6. 검증·수용 기준·낭비 방지

현재 결과: backend Prisma 생성·build·선택4건·test migration/자료 보존·실HTTP는 각 최초1회 PASS([backend 인계](../../backend/docs/f09-member-administration.md)). frontend 선택8건·타입·첫 build는1회 PASS, root UI 표시 검토 반영 후 영향 SSR만2회차·최종 build2회차 PASS([frontend 인계](../../frontend/docs/f09-verification.md)). 독립 HTTP1회·Chrome EDGES1회·REAL3회차 PASS. 두 초기 REAL 실패는 정상 로그인 리다이렉트를 탐색 helper가 기다리지 못한 QA 오류였으며 제품 수정 없이 기대 최종 경로/단계 라벨/세션 계약을 바로잡았다. 상세 실행·실제/모의 한계는 [QA 원본](../../qa/reports/F09/runs.md)을 따른다. 필수 자동 QA 미완료·미해결 제품 결함0이다.

dev15432 새 migration도 2026-11-19 16:26:00 KST에1회 PASS. 기존 회원·심사·credential/MFA/session/bootstrap/F01/F02·기존 권한/CHECK 보존, statusVersion초기1·가짜 상태 이력0·새 이력 SELECT/INSERT 최소 권한을 확인했다. dev transition probe/실제 운영자 정지·자격 변경은 실행하지 않았다. 소유 QA API3001/웹5174 정상 종료·합성 cleanup/기존 baseline 보존을 확인했다. 사용자는 “IntelliJ 수동 확인 완료하였습니다.”라고 명시 보고했다(2026-11-19 16:55 KST 확인). 기능 사용량 종료1회와 역할별 로컬 분석도 마쳤으며 F09 전체 완료로 판정한다. Git commit/push는 실행하지 않았다.

동일 범위 최초 포함 총3회·성공 종료·자동 retry0·4회 이상 사용자 명시 승인. 상세 실행/회차는 `qa/reports/F09/runs.md` 하나로 통합한다. 이번 계획은 검증을 무제한 허용하지 않는다.

| ID | 실행 가능한 기준 |
| --- | --- |
| F09-AC01 | test/dev 새 migration·기존 사용자/심사/credential/MFA/session/권한 보존, statusVersion 초기1·정상변경증가/위조차단·audit append-only. 미상 정지 이력 비조작 |
| F09-AC02 | MFA 운영자 최소 검색/필터/상세/이력, cursor/limit/q경계·리터럴 wildcard·본인/상태 구분. 일반/미승인/정지/미검증MFA/복구 접근 차단·no-store/고정 로그·CSRF |
| F09-AC03 | 일반/다른 운영자 ACTIVE→SUSPENDED→ACTIVE, 양 사유1/500/501·평문·필수/추가키/잘못된 상태 거절. 재활성화 role/password/MFA·심사 이력 보존 |
| F09-AC04 | 정지 후 기존 쿠키/신규 로그인 거절, 재활성화 후 옛 쿠키 계속 거절/새 로그인만 허용. 운영자는 새 로그인 후 MFA 요구 |
| F09-AC05 | 본인/마지막 운영자 보호, 두 운영자의 상호·동시 정지 후 적어도 한 이용 가능한 운영자 유지·늦은 actor 거절. 정렬잠금/현재 fresh 경계·잠금 대기 중 만료/권한회수 검사 |
| F09-AC06 | 중복 정지/재활성화·stale version 정확1전이/event, 감사 fault rollback/DB장애503(실제/모의 구분), throttle 목적격리. 원래 이력·이메일/비밀번호·MFA 미변경 |
| F09-AC07 | 실제 Chrome 검색→회원 상세→사유 정지→이전 세션 차단→사유 재활성화→새 로그인,360/1440·키보드/label·로딩/빈/503/409·POST자동재전송0·계정전환/late응답/저장소0 |
| F09-AC08 | 사용자 IntelliJ 본인 운영자 MFA·가상 일반 회원의 정지/재활성화 확인(실제 운영자 정지 불필요). QA 합성 cleanup/baseline·프로필 삭제/자기서버 종료·docs/사용량/개선 기록 |

최초 실행 전 **실제 transport 호출 수신자·fixture 상태/access/MFA·쿠키 이름/path/domain·logout204/익명 상태/폼 준비·selector/고정 단계 라벨**을 계획된 실행 안의 전제로 점검한다. UI 즉시 숨김을 서버 작업 완료로 대신하지 않는다. cookie 원문/민감 스크린샷·클립보드 접근0. 개발 검증을 QA가 재사용하고 실제 추가 가치가 있는 권한·경합·브라우저 조건만 실행한다.

## 7. 위험·복구·승인 요청

가장 큰 위험은 운영자 전체 잠김·승인 우회 재활성화·다른 회원 사유 노출·옛 세션 부활이다. 자기 정지/마지막 운영자 보호·직렬 잠금/tx 재인증·별도 statusVersion·정지 출처·append 이력·세션 철회/최소 DTO로 방어한다. 예약 자동 취소 없음은 데이터 동작이며 예약 영향0건이라는 뜻이 아니다. F33에서 정지 당시 예약자/참석자 영향과 운영자 처리 이력을 검증하도록 연결한다.

새 migration 실패 시 상태/보존 증거를 보고하고 자동 역이관/삭제하지 않는다. test 소유 합성 데이터만 cleanup하고 dev 사용자 자료/운영자 상태는 보존한다. 중요 API/권한/보안/제품 정책 변경이 필요하면 영향 작업을 중단하고 계획 수정·재승인을 받는다. 단순 승인 반영·문서 검사에는 구현 승인을 다시 요구하지 않는다.

승인 요청: **PLAN-012 v1.0 F09 전체** — 위 제안/계약·backend/frontend/QA·test/dev 새 migration·합성 정지/재활성화·QA 서비스/브라우저·사용자 확인·사용량/개선. 실제 dev 운영자 정지/권한·MFA/credential 변경, 외부 발송·공개 배포·Git commit/push·QA 초과 실행은 제외한다. 사용자 “PLAN-012 v1.0 F09 승인합니다.” 전체 승인 범위로 수행했으며 현재 구현·검증은 완료다. Git commit/push·QA 초과는 이 승인에서 제외했다.
