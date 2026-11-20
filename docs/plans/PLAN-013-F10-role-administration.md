# PLAN-013 — F10 관리자 권한·담당 범위 관리

버전 **v1.0** · 2026-11-19 KST · 상태 **F10 구현·검증 완료 / GitHub push 미실행** · 작성자 orchestrator

승인 기록: 사용자 **“PLAN-013 v1.0 F10 승인합니다”**를 2026-11-19 17:33 KST(08:33 UTC)에 확인했다. F10 전체 구현·검증·test/dev 새 migration·가상 대상 역할 변경·사용자 확인·계측을 승인했으며, 제외 범위·QA 초과·push 별도 승인 규칙은 유지한다. 아래 미승인 문구는 계획 작성 당시의 경위다.

실제 담당: `/root/backend_f08_resume`(GPT-6.1 Sol high) → `/root/frontend_f08_resume`(GPT-6.1 Sol medium) → `/root/qa_f08`(GPT-6.1 Sol high)을 재사용한다. 역할 폴더 밖 쓰기와 같은 파일 동시 수정은 금지하고 root가 공통 문서·계약·계측·통합을 담당한다.

요청 “F10 관리자 권한·담당 범위 관리 진행해줘.”와 정책3건 답변을 반영한 상세 계획이다. 계획 작성 당시에는 문서만 작성했다. 이후 사용자 승인으로 구현했으며 현재 판정은 아래 최종 결과를 따른다. [계획 Workflow](../../workflows/plan-feature.md) 및 [F10 체크리스트](../11-implementation-checklist.md#f10-관리자-권한담당-범위-관리)를 따른다.

## 0. 최종 결과 — 2026-11-20

**F10 필수 수용 기준을 충족하여 구현·검증 완료**로 판정한다. 현재 판정과 [QA 최종 원본](../../qa/reports/F10/runs.md)을 기준으로 하며 아래 구현 전/진행 경위와 구분한다.

- 다른 ACTIVE 회원의 운영자 지정/회수·사유/역할 이력·기존 회원 상세 UI를 구현했다. 두 역할·회사 전체 관리 범위만 유지하며 건물 관리자/담당 지정(H09)·민감 예외 열람 권한은 추가하지 않았다.
- F09 공통 잠금·두 버전/운영자 보호·F17 MFA를 재사용했다. 직접 credential이 있는 대상만 신규 지정하고, 역할 변경/이력/모든 기존 세션 철회를 원자 처리한다. 본인 변경 금지·마지막 운영자 보호·MFA/credential 보존·지정 후 새 로그인/MFA 관리 경계를 검증했다.
- backend build누적3회차 PASS, unit첫3건/실패tx만2회차 PASS·F09 영향2건/test·dev migration/실HTTP 각1회 PASS. frontend는 첫검사 전 표시 검토를 반영해 type/선택7건/build 각1회 PASS. 독립 HTTP·Chrome REAL·EDGES도 각1회 PASS, 성공 범위 반복0.
- 사용자 **“IntelliJ에서 확인 완료하였습니다.”** 보고를 2026-11-20 09:36 KST에 확인했다. AC08 수동 확인 완료·필수 QA 미완료/미해결 제품 결함0. 합성 cleanup/기존 baseline 보존·임시 프로필 삭제·QA API3001/웹5174 종료를 완료했다. 초기 운영자 역할/정지·자격/MFA 및 사용자 서비스를 에이전트가 조작하지 않았다.
- CDP 빈DTO/503은 합성 응답, 취소 뒤 유효한 늦은 응답 fulfill은 CDP에서 거절됐다. 실제 DB/감사 장애·기존 운영자를 전체 DB에서 단1명으로 만드는 조작은 하지 않았다. 공통 Guard/원자성 모의 증거를 재사용했고 실제 주입으로 표시하지 않는다. Google 전용 운영자 MFA·예약/Slack·최종 보존/처리 근거·공개 배포는 완료 범위가 아니다.
- root가 finish1회와 `.cache/usage/F10/analysis.md`에 역할별4개 등록 구간 분석을 완료했다. 루트 잠정·등록 전 누락·부모/자식 총합 보류를 유지하며, 경계 union 반환형/조회 대역 ID 점검과 첫빌드 전 UI 검토·기존 브라우저 전제를 재사용하는 예방책을 반영했다.

주요 변경은 backend 역할 service/controller·MemberRoleEvent/migration·공통 lock/상세 DTO/fixture/테스트, frontend 역할 폼·이력/decoder/선택검사, qa 독립 HTTP/Chrome·회차 원본과 공통 문서다. 실제 명령·회차·파일·한계는 [backend 인계](../../backend/docs/f10-role-administration.md)·[frontend 인계](../../frontend/docs/f10-verification.md)·QA 원본을 따른다.

**Git 상태:** 에이전트 stage/commit/push 미실행. 사용자 직접 push는 확인하지 않았다. push는 별도 사용자 승인 전 실행하지 않는다. 다음 후보 F11은 이번에 구현하지 않았다.

## 1. 목표·현재 상태·범위

전체 운영자가 다른 활성 회원을 전체 운영자로 지정하거나 일반 회원으로 회수하고 사유/처리 이력을 남긴다. 역할 변경은 모든 기존 세션을 철회하며, 새 운영자는 새 로그인 후 MFA를 완료해야 관리 기능을 이용한다. 건물별 담당 범위는 이번에 만들지 않고 전체 운영자의 관리 범위를 회사 전체로 유지한다.

현재 F09/F17 완료: 회원 검색/상세/상태 변경·statusVersion/이력·운영자 보호용 advisory lock·authVersion/세션 철회·MFA 등록/추가 인증이 있다. User.role은 MEMBER/SUPER_ADMIN이며 역할 변경 API/이력은 없다. F09 statusVersion trigger가 역할 변경도 이미 증가시키므로 새 공개 버전 필드는 추가하지 않는다.

포함: 운영자 지정/회수·역할 변경 이력·최소 DTO/UI·권한 상승/회수 즉시 서버 반영·MFA 연결, F09와의 동시성, test/dev 새 migration/보존·단위/실DB/독립 Chrome·IntelliJ·사용량 분석.

제외: BUILDING_ADMIN·건물 관계/담당 지정·건물 등록(F18)/합성 건물 생성, 예외 열람 권한/민감 정보 API, 새 운영자 가입/초기화·자격/MFA 초기화·이메일/비밀번호 변경·계정 삭제, 예약/Slack/메일·공개 배포·Git commit/push. 새 의존성/비밀/외부 서비스는 필요하지 않다.

## 2. 확정 정책·승인 시 채택할 제안

| 구분 | 내용 |
| --- | --- |
| 사용자 확정 D-56 / Q-05 | 전체 운영자·일반 회원만 유지. 건물 관리자는 고도화 H09. 승인 회원의 모든 건물 이용은 유지 |
| 사용자 확정 D-57 / Q-18 | 초기 예외 열람 권한 없음. 관련 기능 단계에서 별도 결정. 전체 운영자라도 비공개 상세/직접 입력 연락처 열람을 자동 허용하지 않음 |
| 사용자 확정 D-58 | 운영자 지정 후 새 로그인·MFA 등록, 완료 전 관리 기능 차단. 사전 MFA 등록 절차는 추가하지 않음 |
| 기존 확정 | ACTIVE 전체 운영자+MFA가 관리하고 변경은 최근5분 MFA 필요. 절대8h/유휴30m·이메일 식별·예약 즉시 확정/자동 취소 없음 등 기존 정책 유지 |
| 제안: 대상 | 다른 ACTIVE 회원만 MEMBER↔SUPER_ADMIN. 본인 역할 변경 금지, PENDING/REJECTED/SUSPENDED/WITHDRAWN 변경 거절·가입 승인/정지 복원 우회 없음 |
| 제안: 로그인 가능성 | 운영자 지정 시 현재 직접 로그인 credential이 있는지 최소 존재 확인. 없으면 등록/재인증을 완료할 수 없으므로 지정 차단. Google 전용 계정의 운영자 MFA 연결은 F12/F15 후속 설계, 지금 비밀번호 생성/노출 안 함 |
| 제안: 보호 | 변경 후 ACTIVE/SUPER_ADMIN 최소1명 유지. F09 정지와 같은 직렬 잠금으로 상호 회수·정지 경합을 처리. 동시 작업에서 권한을 잃은 actor는 이후 조치 불가 |
| 제안: 사유 | 지정·회수 모두 필수 직접 입력1~500 Unicode code point·LF 허용/그 외 제어문자·잘못된 surrogate 거절·trim/CRLF 정규화·평문. 변경 이력은 MFA 전체 운영자만 조회 |
| 제안: MFA 보존 | 역할 변경은 기존 MFA 요소/복구 코드·credential을 수정/삭제하지 않음. 신규 운영자 factor없으면 등록, 기존 factor있으면 새 로그인 후 검증. 회수 후 일반 회원 로그인은 운영자 MFA를 요구하지 않으며 다시 지정되면 기존 factor를 검증 |

Q-19/22 보존 기간/처리 근거/회사 방침은 여전히 미정. 로컬 합성 계정으로 검증하고 기간/파기·실제 운영 정책을 임의 확정하지 않는다.

## 3. DB·서비스·동시성

**MemberRoleEvent**를 추가한다: id/userId/actorId/action(GRANTED|REVOKED)/previousRole/nextRole/memberStatusAtChange(ACTIVE)/previousVersion/nextVersion/reason/createdAt/requestId. 역할 두 값의 올바른 전이·version+1·actor≠subject·사유 제약, FK RESTRICT·userId/시각/id index·회원/nextVersion UNIQUE. runtime SELECT/INSERT만, UPDATE/DELETE 없음. 기존 MemberSecurityEvent/MemberStatusEvent/심사 이력·CHECK는 바꾸지 않는다.

기존 역할에 가짜 부여 시각/사유/행위자 이력을 만들지 않는다. 초기 운영자의 기존 bootstrap 증거는 유지하고, 새 역할 이력이 비어 있으면 “권한 변경 이력이 없습니다”라고 표시한다. 기존 User status/role/statusVersion/authVersion·credential/MFA/session·모든 이력·grants·F01/F02를 migration 전후 값 비출력으로 대조한다. 새 migration만 test15433 먼저·독립 QA 후 dev15432 적용, reset/drop/기존 migration 수정/운영자 재초기화 금지.

변경 경계:

1. Guard·Origin/CSRF·입력 확인 및 별도 역할 변경 HMAC quota 예약.
2. transaction의 첫 잠금은 **F09와 동일한 advisory key `(193674,9)`**. 이어 actor/subject User 정렬→MFA 요소→정렬 Session 순서. F09 잠금 helper를 필요한 범위에서 공통화해 잠금 순서를 중복 설계하지 않는다.
3. 잠금 후 최신 actor ACTIVE/SUPER_ADMIN·세션/authVersion·factorVersion·최근5분 MFA를 재검사. subject ACTIVE·다른 계정·expectedVersion·실제 역할 차이·마지막 운영자와, 지정 시 현재 지원하는 직접 로그인 자격 존재를 검사한다(비밀번호 해시를 DTO/로그로 읽어내지 않음).
4. User.role만 변경하고 기존 DB trigger로 statusVersion/authVersion 증가. 새 역할 event와 모든 subject 세션 철회를 같은 transaction으로 commit. 감사 실패 시 전부 rollback. 대상 상태/이메일/credential/MFA는 그대로 둔다.
5. F09 정지/재활성화와 경합하면 먼저 완료된 조치 뒤 최신 권한/버전으로 판단한다. SUSPENDED 대상의 역할은 변경하지 않아 F09의 정지 출처 버전 증명을 깨뜨리지 않는다. 오래된 화면/중복 지정·회수는409, 자동 transaction/HTTP retry0.

잠금 primitive는 현재 설치 PG18/F09의 검증된 transaction lock을 재사용한다([F09 설계](PLAN-012-F09-member-administration.md)). 역할 회수는 다음 서버 요청부터 옛 세션을 거절한다. 이미 정상 완료된 응답을 원격 삭제한다고 주장하지 않으며, UI는 세션 갱신/실패 시 개인 상태를 비우고 늦은 다른 계정 응답을 폐기한다.

## 4. API·UI·보안

원본은 [F10 역할 관리 API 계약](../contracts/F10-role-administration-api.md). 기존 F09 검색/상태 전이·DTO와 버전 의미를 유지하고 상세에 역할 변경 가능 목록/차단 사유만 추가한다.

| 경로 | 동작 |
| --- | --- |
| GET `/api/admin/members/:id` | 기존 MFA 운영자 조회, `allowedRoleChanges`/`roleRestrictionCode` 추가. 역할/범위 정보는 기존 최소 필드로 표현 |
| GET `/:id/role-history` (같은 prefix) | MFA 운영자의 역할 이력 페이지·limit20/최대50·시각 DESC/id DESC·actor/subject에 결합된 cursor |
| POST `/:id/role` (같은 prefix) | fresh MFA 운영자 `{ expectedVersion, role, reason }`→200 `{ member: MemberDetail }` |

추가키/배열/객체·잘못된 UUID/version/role/query/cursor/사유 거절. BUILDING_ADMIN·buildingIds·민감 열람 flag를 받지 않는다. 기존 MFA/CSRF/Origin·no-store(오류 포함)/고정 route·requestId·비밀 없는 오류 로그를 재사용. 역할 변경 quota 제안 운영자100회/15분·별도 HMAC 목적/DB 원자 예약·장애503, 기존 검색/상태/login/MFA 예산과 분리한다.

`/admin/members`의 기존 상세에 **운영자 권한** 영역과 두 단계 지정/회수+사유 입력, 별도 권한 이력 조회를 추가한다. 상태 사유 `reason`과 새 역할 사유 `roleReason` 등 폼/label을 구분하고 키보드 선택자를 명확하게 한다. 권한 이력은 명시 조회 시 읽어 불필요한 조회를 늘리지 않는다. 사용자 화면에 statusVersion·개발 단계 ID는 표시하지 않는다.

확인 문구는 역할 범위가 회사 전체이며 비공개 상세 예외 열람을 포함하지 않는다는 점, 대상이 새 로그인/MFA를 해야 한다는 점을 알린다. 본인/비활성 대상은 동작을 숨기거나 차단 사유를 안내한다. 건물 선택/담당 범위 입력·예외 열람 체크박스는 만들지 않는다.

신규 운영자: 옛 일반 세션 무효→새 로그인→기존 F17 등록/검증→완료 후 관리 메뉴. MFA 미등록·미검증·복구 전용 세션은 관리 API 거절. 회수 대상: 옛 운영자 세션 무효→새 로그인은 일반 회원·관리 API 거절. authVersion/세션 hash/MFA secret·코드는 DTO/로그에 넣지 않는다.

검색/사유/PII는 URL/history/영속 저장소·콘솔/HAR에 남기지 않는다. React 평문·abort/계정 세대·기존 plain transport 호출을 재사용한다. 409/503/응답 유실은 최신 조회 후 사용자 재확인, 변경 POST 자동 재전송0. UI 문구/가독성/미구현 안내를 첫 타입·빌드 전에 검토한다.

## 5. 담당·도구·순서

예상20~35개 논리 파일, Prisma 생성물 별도. 상태/권한이 연결되므로 root 계약 조율 아래 **backend→frontend→독립 QA**로 직렬 처리한다. 현재 계획은 root 단독 작성, 구현 역할은 미실행.

| 역할·권장 모델 | 소유/작업 |
| --- | --- |
| backend GPT-6.1 Sol high | backend/**: 역할 service/controller·새 audit/권한/migration·상세 DTO·공통 lock·단위/fixture/HTTP·API3001·문서 |
| frontend GPT-6.1 Sol medium | frontend/**: 기존 회원 상세의 역할 폼/이력·API decoder·세션 안내·선택검사·웹5174·문서 |
| QA GPT-6.1 Sol high | qa/**: 실제 동시 권한/정지·브라우저/오류/late 경계·회차·reports/F10/runs.md |
| root 부모 설정 | docs/** 계획/계약/결정·Workflow·로컬 사용량·통합/완료 |

기존 담당자가 사용 가능하면 재사용하고 실제 배정은 승인 후 기록한다. 역할 폴더 밖 쓰기/같은 파일 동시 수정 금지·5~10파일 체크포인트·결과/경로/회차 중심 인계를 유지한다. F09/F17 성공 검사는 재사용하고 공통 잠금/상세/인증 영향 범위만 추가 검증한다.

기존 Node/Nest/Prisma/React/TS·역할별 scripts/package를 재사용한다. backend `node scripts/backend.mjs build`·생성된 F10 선택 test·기존 db.mjs generate/deploy 및 준비할 F10 보존 driver, frontend `pnpm typecheck`·선택 Node 검사·`pnpm build`, QA 기존 CDP/합성 fixture를 F10에 확장한다. 실행 전 실제 파일/스크립트 확인, 존재하지 않는 예정 명령을 실행 완료로 적지 않는다. 새 도구/러너 설치는 불필요하다.

test DB15433·QA3001/5174는 owner가 내부 로그/캐시로 준비/종료, 사용자3000/5173/9229 조작0. 실제 dev 초기 운영자는 actor로만 사용하고 역할 회수/정지/MFA·자격 변경하지 않는다. test/dev 가상 대상의 역할 지정·회수는 승인 범위다. 기능 승인 뒤 F10 start/register, 최종 사용자 확인 뒤 finish1회·`.cache/usage/F10/analysis.md`, 원본 읽기 전용/본문·비밀·외부전송0·누락/잠정/총합 한계를 명시한다.

## 6. 검증·수용 기준

현재 인계 결과: backend build누적3회차 PASS(1회 반환 union widening 실패→명시형2회 PASS→test mock 수정 컴파일3회 PASS), F10 unit 첫3건 PASS/실패 transaction만2회차 PASS, F09 영향2건·test migration/보존·실HTTP 각1회 PASS([backend 인계](../../backend/docs/f10-role-administration.md)). frontend는 root UI 검토 뒤 최종 type/선택7건/build 각1회 PASS([frontend 인계](../../frontend/docs/f10-verification.md)). 독립 HTTP1회·Chrome REAL1회·EDGES1회가 모두 PASS했고 제품 결함은 보고되지 않았다. 성공한 검사는 재실행하지 않았다. 상세 원본은 [F10 QA 기록](../../qa/reports/F10/runs.md)을 따른다. dev 새 migration도 2026-11-19 18:04:32 KST에1회 PASS했다. 기존 User 상태/역할/두 version·credential/MFA/session·모든 심사/상태/보안 이력·권한/CHECK/F01/F02/bootstrap 보존, 가짜 역할 event0·새 이력 SELECT/INSERT만 허용을 확인했다. dev probe/초기 운영자 변경은 하지 않았다. 소유 QA API3001/웹5174 정상 종료·합성 cleanup/기존 baseline 보존·임시 프로필 삭제를 완료했다. 사용자는 “IntelliJ에서 확인 완료하였습니다.”라고 명시 보고했다(2026-11-20 09:36 KST 확인). 사용량 종료1회·역할별 분석까지 마쳐 F10 전체 완료로 판정한다. 에이전트 Git commit/push는 실행하지 않았다.

같은 범위 최초 포함 총3회·성공 종료·자동 retry0·4회 이상 사용자 명시 승인. 원본 `qa/reports/F10/runs.md`에 개발자 검사까지 통합한다. 이전 실패를 새 이름으로 초기화하지 않는다.

| ID | 기대 결과 |
| --- | --- |
| F10-AC01 | test/dev migration·기존 User/role/두 version·credential/MFA/session/상태·심사/권한/F01/F02/bootstrap 보존·가짜 부여 event0·새 audit SELECT/INSERT만 |
| F10-AC02 | MFA 조회/이력·최소 DTO/페이지·actor cursor/범위, 일반/미승인/정지/미검증/복구 세션 거절. BUILDING_ADMIN/buildingIds/예외 flag·추가키/사유1/500/501·UUID/version 검증 |
| F10-AC03 | ACTIVE MEMBER→SUPER_ADMIN→MEMBER, 양 사유·event/version·status/credential/MFA 보존·옛 일반/운영자 쿠키 모두 무효·새 일반 로그인은 관리 불가 |
| F10-AC04 | 신규 운영자 새 로그인/MFA 미완료 관리403→F17 등록/검증 후 관리 가능. 직접 로그인 자격 없는 계정 지정 차단·기존 factor 재지정 시 기존 요소 검증 요구·복구 전용은 관리 불가·MFA 자동 등록/인증0 |
| F10-AC05 | 본인/마지막 운영자 보호, 상호 회수·F09정지와 역할 변경 동시성·stale version·정지 출처 유지·actor 권한/fresh 대기 후 재검사·정확1전이/event |
| F10-AC06 | 사유 권한·평문/개인정보 로그0·CSRF/Origin/no-store·별도 quota/DB장애 fail-safe·감사 rollback(실제/모의 구분)·기존 이력 불변 |
| F10-AC07 | 실제 Chrome 지정/새 로그인/MFA/관리·회수/옛 세션 차단/일반 로그인,360/1440·실키보드/label·빈/로딩/503/409·POST1회·late 계정 전환/저장소0 |
| F10-AC08 | 사용자 IntelliJ 본인 초기 운영자로 가상 회원 지정→해당 가상 회원 새 로그인/MFA→관리 기능→초기 운영자로 회수→기존 관리 세션 차단·새 일반 로그인 확인. 민감 QR/OTP/복구코드 채팅 전송0·소유 합성 cleanup/서비스 종료·docs/사용량 개선 |

검사 전 native receiver·실제 fixture access/MFA·쿠키 name/path/domain·logout204/익명 ready·요청 URL/기대 최종 리다이렉트·각 helper 단계명·정확한 API 상태 코드를 대조한다. 단순 화면 숨김을 서버 완료로 대체하지 않는다. 실제 response/DOM의 허용 boolean만 진단하고 비밀·사유 원문/OS 클립보드·민감 캡처는 사용하지 않는다.

## 7. 위험·복구·승인 요청

전체 운영자 상실·승인 우회·옛 세션 권한 유지·민감 권한 자동 부여를 self/마지막 운영자 보호·F09 공통 lock·활성 대상/버전·tx 재인증·세션 철회/이력·예외 권한 미생성으로 막는다. MFA 없는 신규 운영자는 “지정 완료”와 “관리 접근 가능”을 구분하고 등록 경로로 안내한다.

중요 설계/API/보안/범위 변경 시 영향 작업을 멈추고 재승인. migration 실패는 상태/기존 보존 결과를 보고하고 자동 삭제/역이관하지 않는다. test 소유 합성 자료만 정리하고 dev 사용자/초기 운영자를 자동 변경하지 않는다. 새 역할 이력 보존·파기는 Q-19/22를 임의 확정하지 않는다.

승인 요청: **PLAN-013 v1.0 F10 전체** — 두 역할 지정/회수·이력/서버 권한·MFA 연결·상기 test/dev migration/가상 대상/QA서비스/브라우저·사용자 확인·사용량/개선. 건물 관리자/담당 지정·예외 열람·실제 초기 운영자 역할 회수/정지·외부발송/배포·Git commit/push·QA 초과는 제외. 사용자 “PLAN-013 v1.0 F10 승인합니다” 전체 승인 범위로 수행해 구현·검증 완료했다. 원래 제외 범위·QA 초과·push 별도 승인 규칙은 유지한다.
