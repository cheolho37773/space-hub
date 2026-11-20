# F10 운영자 권한 지정·회수 QA 누적 원본

기준: [PLAN-013 v1.0](../../../docs/plans/PLAN-013-F10-role-administration.md), [API 계약](../../../docs/contracts/F10-role-administration-api.md), [QA Workflow](../../../workflows/qa-feature.md). 사용자 **“PLAN-013 v1.0 F10 승인합니다”**,2026-11-19 **17:33 KST(08:33 UTC)** 전체 승인. 담당 `/root/qa_f08`, GPT-6.1 Sol high, 쓰기는 `qa/**`뿐이다. 자동 retry0·동일 범위 최초 포함3회·성공 종료,4회 전 추가 승인. Git stage/commit/push0·별도 사용량 수집0.

**최종 판정: F10 구현·검증 완료. 실제 HTTP 추가 경계1회·Chrome REAL1회·독립 EDGES1회 및 test/dev migration·사용자 IntelliJ 확인·root 분석 회수 완료. 필수 미완료0·제품 결함0. API/QA웹 소유자 종료 확인, agent push 미실행. backend build3/3 한도와 실제/합성/모의·미주입 한계는 유지한다.**

## 준비·소유권·증거 재사용

- [backend 인계](../../../backend/docs/f10-role-administration.md), 비추적 `backend/.cache/F10/verification.json`, [frontend 인계](../../../frontend/docs/f10-verification.md)를 읽고 성공 검증을 재사용했다. **backend build는3회 사용 완료**이므로 QA에서 build/타입/source·기존 성공 unit/smoke/migration을 재실행하지 않았다.
- API3001은 backend 소유PID44251/session59968, 웹5174는 frontend 소유PID47924/session36934. 양쪽 readiness200 인계 뒤 실행했다. test15433/space_hub_test·기존 named volume만 사용했고 dev/사용자3000/5173/9229·실제 초기 운영자 state/role/MFA/credential 조작0. 서비스 시작/종료는 각 소유자 책임이다.
- `createRoleAdminFixture()`는 기존 F09/F17의 test identity·소유 합성 capability에 role event baseline/cleanup만 추가한 경로임을 읽기로 확인했다. 실제 사용한 create/inspect/identityDigest/ageFresh/holdUser/close는 소유 DB 자료/설정 읽기뿐이며 backend 파일/로그를 쓰지 않는다. offline/MFA 파일 생성 함수는 호출하지 않았다.
- **HTTP1→REAL1→EDGES1 직렬 fixture**, 전부 cleanup/기존 User·credential/MFA/session/bootstrap/상태/심사/역할 event baseline 보존 PASS. 전체 quota counter 삭제0, 실제 기존 회원/다른 fixture 수정0.
- 실행 전 F08/F09 검증된 전제 적용: native plain transport, ACTIVE/MEMBER·ACTIVE/SUPER_ADMIN+MFA 상태, roleReason과 상태 reason 구분, submit 활성·정확 고정 문구/예상 보호 redirect, `/session`200익명과 보호API401 구분, cookie name/host/path `/api` 및 count metadata, logout204/익명 session/UI 준비, 실제 cancel과 late fulfill 결과 구분. QR/OTP/seed/코드/CSRF/cookie·사유/프로필 원문 출력·민감 screenshot/HAR·OS클립보드 접근0. test seed/코드는 소유 합성 계정 메모리에만 유지했다.

## 개발자 검증 인계·회차

cwd는 각 역할 폴더, 아래는 기존 실행을 재사용한 회차다. QA가 같은 실행을 새 회차로 중복 계산하지 않았다.

| 범위 | 실제 명령 | 누적 결과·근거 |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1/3 PASS. schema 생성만/dev DB 변경0 |
| backend build 최초 | `node scripts/backend.mjs build` | 1/3 FAIL TS2322. validator 반환 객체 role literal이 string으로 widening |
| role 반환형 최소 수정 후 build | 동일 명령 | 2/3 PASS. MEMBER/SUPER_ADMIN union 반환형만 명시 |
| 새 F10 선택 unit/HTTP | `node scripts/backend.mjs test dist/tests/f10.test.js` | 최초3PASS/tx1FAIL. mock이 조회id와 무관하게 subject를 반환해 본인 차단 전제 오류 |
| F09 공통 영향만 | `node scripts/backend.mjs test --test-name-pattern='F09 status transactions\|F09 search/status throttles' dist/tests/f09.test.js` | 1/3 PASS2/2. 기존 전체 재실행0 |
| test 새 migration/보존/권한 | `node scripts/f10-migration-check.mjs test` | 1/3 PASS,2026-11-19T08:41:06.195Z. 기존 자료/version/CHECK/grants·F01/F02/bootstrap 보존·가짜event0·새 SELECT/INSERT·UPDATE/DELETE 거절·소유 probe rollback/cleanup |
| mock id 의미 수정 반영 build | `node scripts/backend.mjs build` | 3/3 PASS. test mock만 actor/subject 조회id 구분. **추가 build는 사용자 별도 승인 필요** |
| 실패 tx 항목만 | `node scripts/backend.mjs test --test-name-pattern='F10 role transaction shares' dist/tests/f10.test.js` | 해당 범위2/3 PASS1/1. 성공3항목/F09 영향/migration 재실행0 |
| 실제 HTTP/DB 통합 | `node scripts/f10-qa-driver.mjs smoke test` | 1/3 PASS,2026-11-19T08:45:10.124Z. 역할전이·500사유/DTO·세션/MFA/기존요소 보존·재지정 기존요소검증·페이지/actor/subject cursor·동시 정확1전이·F09상태 경합·상호 회수 한 명 유지 |
| backend 로그/정적 | 새 mjs 구문·고정 JSON허용필드/실제id/q 비노출·문서 | 1회 PASS. 제품 검증 대체0 |
| frontend 타입 | `pnpm typecheck` | 1/3 PASS |
| frontend F10 unit/SSR | `node --disable-warning=ExperimentalWarning --test tests/role-admin.test.ts tests/role-admin-ui.test.ts` | 1/3 PASS7/7. explicit history/페이지·payload/version/CSRF·중복/409/네트워크·fresh/제한·abort/late·회사전체/예외미포함/escape/roleReason label |
| frontend build | `pnpm build` | 1/3 PASS110modules. 첫 검사 전 root 표시검토 반영, 검사 뒤 source 변경0 |

개발 tx unit의 정렬 잠금/advisory 순서·actor/fresh·본인/마지막 운영자·감사 fault rollback·credential/세션 철회 일부는 mock이며 아래 실제 추가 검증과 구분한다. F09 fixture 수정은 상세 DTO 두 필드 추가뿐이며 기존 성공 F09 전체 검사를 반복하지 않았다.

## 독립 실제 HTTP/DB — 1회 PASS

[driver](../../scripts/f10-http.mjs), [결과](http-1.json). 실제 명령 **`node qa/scripts/f10-http.mjs 1`**, root cwd/권한 경로, 종료 **2026-11-19T08:58:00.150Z**. 실행 전 `node --check`는 구문 사전 확인이며 추가 API smoke가 아니다.

- 실제400: buildingIds/sensitiveAccess/permission/status/actorId/email 추가키, BUILDING_ADMIN/배열/객체/null role, history limit51/잘못된 cursor. 일반회원·미검증 MFA 운영자의 role-history403·CSRF누락403, no-store. 상세는 정확한 역할 가능 목록을 반환하고 authVersion/passwordHash/MFA·건물/민감 flag 원문없음, 대상 event0 보존.
- role-history GET 전후 소유 운영자 session lastSeenAt/idleExpiresAt 동일, 빈 기존 역할 이력은 items=[]/cursor=null. 읽기 동작이 유휴기한을 연장하거나 가짜 지정event를 만들지 않음.
- **실제 잠금 후 fresh/actor 재검사**: 소유 운영자 확인시각299초 전·본인 User 잠금 중 역할 요청을 시작해1.4초 뒤 release→403 MFA_FRESH_REQUIRED. 별도 소유 운영자 role을 미commit 상태로 MEMBER로 변경한 채 요청,300ms 뒤 commit→401/403. 대상 MEMBER/version1/role event0 보존. F09/F10 공통 advisory 이후 검증이 실제 대기 상태에서 동작함을 보완했다.
- **새 역할 quota 실제 동시100 경계**: 새 actor에서 현재와 같은 MEMBER 역할 요청98회409 후4개 동시 요청은 정확2×409/2×429, 정수 Retry-After. 총100개가 역할 사업 검증까지 허용됐고 초과2개 차단·event0. 이는 계획된 한 fixed-window 시나리오의 내부 반복이며 실패 재시도가 아니다. 제한된 actor의 검색200/상태변경200·별도 로그인200 및 다른 actor 역할변경200으로 기존 quota/actor 목적격리 확인. 전체 counter 삭제0.
- fixture close·기존 baseline 보존 PASS. 실제 DB outage·감사 쓰기 장애는 주입하지 않았다.

## 실제 Chrome REAL — 1회 PASS

[driver](../../scripts/f10-browser.mjs), [결과](browser-real-1.json). **`node qa/scripts/f10-browser.mjs real 1`**, root cwd/권한 경로, 종료 **2026-11-19T09:01:51.283Z**, 1/3 PASS. 소유 합성 운영자와 일반 회원은 각각 격리 Chrome 프로필, actor는 test HTTP MFA 사전조건을 정확 `/api` cookie로 주입하고 대상은 실제 UI로 로그인했다.

1. 검색/상세에서 **명시 행동 전 role-history GET0**, ‘권한 변경 이력 조회’ 후 GET1/빈 이력. 역할 사유 `roleReason` label/필수/빈값 버튼 비활성, 회사전체·비공개 상세/직접 연락처 예외 미포함 안내,360/1440 가로넘침0·입력 label1개.
2. 키보드 Tab/Enter·두 단계 확인으로 지정 POST1회. 고정 성공문구·열려 있던 역할 이력 갱신·사유 정확 text/rect>0/computed display/visibility·HTML b 요소 실행0. 기존 status/credential/identity 보존. 옛 일반 프로필은 protected account 경로→정상 `/login`·cookie0, 새 운영자 로그인은 `/security/mfa`, 미완료 role-history API403/관리 폼없음.
3. **실제 F17 UI 등록 연결**: 활성 현재 비밀번호 폼→합성 등록 seed를 메모리에만 읽어 OTP 생성→‘새 기기 등록 확정’→복구코드10개를 메모리에서 확인→‘안전하게 보관했습니다’ 명시 ack→추가 인증 완료. 그 뒤 회원 관리/role-history API200. 실제 개인 기기/QR/OTP를 대신하거나 수집한 것이 아니다. 등록 후 원문 seed/코드 DOM 제거 확인.
4. 최초 actor가 회수 사유/두 단계 키보드 POST1회, 고정 회수 문구/이력 확인. 등록 factor/credential/recovery identity digest 보존. 옛 운영자 프로필은 `/login`·cookie0, 새 MEMBER 로그인은 관리 UI없음/API403. ACTIVE/MEMBER/version3·password 원문 일치 boolean·GRANTED/REVOKED event2개만.
5. 두 프로필 URL query/fragment0·local/sessionStorage0·document.cookie의 HttpOnly token 원문0·관측 민감 console/외부 HTTP0, screenshot/HAR/clipboard0. 모든 Chrome 종료/프로필 삭제·fixture cleanup/기존 baseline 보존 PASS.

## 독립 Chrome EDGES — 1회 PASS

**`node qa/scripts/f10-browser.mjs edges 1`**, root cwd/권한 경로, 종료 **2026-11-19T09:02:49.116Z**. [결과](browser-edges-1.json). F09 기존 성공 검색/상태 경계가 아닌 **새 역할 이력/역할 변경** 경계를 추가했다. REAL/HTTP/build 성공 묶음은 반복하지 않았다.

- role-history는 명시 조회 전 GET0. 해당 GET를 CDP로 보류해 이력 버튼 비활성·대기 상태를 확인하고 합성 `{items:[],nextCursor:null}` 반환 뒤 빈 안내. 실제 DB 전체가 비었다는 증거로 표시하지 않는다.
- 역할 POST에 CDP 합성503 한 번 주입. 고정 오류/최신 상세·자동 POST 재전송0(1회)/성공 오인0·자기 DB inspect 불변. 실제 DB/감사 outage를 주입한 것은 아니다.
- 별도 합성 운영자 세션이 먼저 지정200, 옛 화면 지정 POST는 **실제409**·POST1회·최신 회수 가능폼/충돌 안내. 명시 역할 이력 조회로 선결정 사유·role event1개 확인.
- role-history GET를 보류한 상태로 logout→해당 실제 request의 `Network.loadingFailed(canceled=true)`→logout204/익명 session200/로그인 UI 준비→cookie0→다른 ACTIVE MEMBER 로그인/본인 계정·cookie1. 이전의 유효 role history DTO를 fulfill하려는 명령은 **관측된 취소 뒤 CDP에서 거절**됐다. 실제 늦은 DTO가 새 계정에 전달됐다고 과장하지 않는다. 이전 이메일/이름/사유·상세 미표시, 영속저장/URL0. 세대 폐기 mock과 함께 판정한다.
- cookie metadata·사유 text/rect/style·민감 console/외부 HTTP0·interception handler 오류0, 합성 cleanup/기존 baseline/프로필 삭제 PASS. 실제/합성 검증을 모두 최초1회 성공 종료했다.

## AC 최종 대조·미주입 한계·후속

| AC | 독립 QA 판정·근거 |
| --- | --- |
| AC01 | **test/dev PASS**. test migration/매 fixture baseline·cleanup과 backend dev migration1회 PASS(2026-11-19T09:04:32.333Z)를 재사용. 기존 User 상태/role/두 version·credential/MFA/session·전체 이력/grants/CHECK/F01F02/bootstrap 보존·가짜 role event0·새 SELECT/INSERT만 확인. dev합성probe/실제초기운영자변경0 |
| AC02 | **PASS·기존 공통 경계 재사용**. 개발 실제 최소DTO/페이지/actor·subject cursor/credential없는대상·추가키/500사유, 독립 unsupported flag/role/MFA이력거절·readonly, UI roleReason/평문. 미승인/정지/복구의 공통 Guard는 기존 F17/F09 통과 증거 재사용, 새 조합 전부 실제 재실행했다고 표시하지 않음 |
| AC03 | **PASS**. 개발 actual 역할/버전/event·모든 옛cookie401/새MEMBER403·identity보존, 실제 Chrome 지정/회수·두 사유/키보드·정상 `/session`200익명/redirect·factor/비밀번호 보존 |
| AC04 | **PASS**. 개발 credential없는지정거절·재지정시기존factor 다시검증 및 복구제한 공통 증거, 실제 Chrome 새운영자 MFA전403→F17UI등록/코드ack→관리200. MFA자동등록/인증0 |
| AC05 | **PASS·실제/모의 구분**. 본인/마지막 count1·rollback·순서 unit 재사용, 실제 상호 회수1명 유지/동일 version 정확1승자/F09상태 경합·정지 출처 유지·stale 재사용. 독립 실제 lock-wait fresh/actor철회와 Chrome409 추가. 기존 실제 운영자를 변경해 전체DB를 count1로 만든 검사는0 |
| AC06 | **PASS·실제/모의 구분**. 실제 사유 권한/최소DTO·Origin/CSRF/no-store·로그 경계·role100 동시quota/기존목적격리·identity보존, unit 감사 fault rollback/DB503 실패안전 재사용. 실제 DB outage/감사 쓰기 장애 미주입 |
| AC07 | **PASS**. REAL1/EDGES1 전체 역할/MFA/회수·키보드/3601440·명시 이력/로딩·빈/503/실409·late계정전환·POST1/저장소0. CDP합성 및 취소 후 fulfill 거절 한계 유지 |
| AC08 | **PASS·사용자 보고/root 인계 근거**. 자기합성 cleanup/baseline/프로필 삭제·원본 회차/권한/모의구분·API/QA웹 소유자 종료 확인 완료. 사용자 “IntelliJ에서 확인 완료하였습니다.”2026-11-20 09:36 KST 명시 보고로 수동 확인 완료. root usage finish1회(2026-11-20T00:36:20Z)·역할별 분석/공통 개선/최종 완료 인계 회수. QA 추가 실행으로 사용자 확인을 대신한 것이 아님 |

사용자 IntelliJ 보고·root 분석까지 회수해 승인 범위의 **F10 완료·필수 미완료0·제품 결함0**으로 판정한다. 건물 관리자/민감 예외권한·Google 전용 운영자 MFA·예약/Slack/메일·최종 보존/처리근거·공개배포를 완료했다고 표시하지 않는다. 실제 모든 장애/권한 permutation을 추가 실행하지 않는다. 향후 product/source 변경으로 build가 필요하면 기존 backend3/3 한도를 보존해 사용자 추가 승인을 먼저 받아야 한다. 기능 완료와 별도로 agent push는 미실행이며 push는 별도 사용자 승인 대상이다.

QA 변경: `qa/scripts/f10-http.mjs`, `qa/scripts/f10-browser.mjs`, 본 원본 및 `http-1.json`, `browser-real-1.json`, `browser-edges-1.json`. source제품/설치/schema/dev/서비스 조작·기존 성공검사/빌드 반복0, Git commit/push0. QA 종료·요청/Chrome/fixture 정리 완료를 backend/frontend에 알렸고 API44251/웹47924의 소유 종료를 요청했다.

문서 검사1회 PASS:6개 QA 산출물 후행 공백0·본 원본 로컬 링크 누락0·코드 블록 짝 정상. frontend는 PID47924/cwd/node Vite 확인 후SIGTERM1회·session36934 exit143·5174 listener 없음을 확인했다. QA의 추가 제품/브라우저/빌드/서비스 실행0.

최종 소유자 인계: [backend 문서](../../../backend/docs/f10-role-administration.md)와 비추적 `backend/.cache/F10/verification.json` devApplied=true를 근거로 위 dev 결과를 재사용했다. 동일 backend 실제1회 실행을 새 QA 회차로 중복 계산하지 않는다. API3001도 backend가 PID44251 명령/cwd 확인 후SIGTERM·session59968 종료·listener 없음을 확인했다.

최종 사용자/root 인계: 사용자 **“IntelliJ에서 확인 완료하였습니다.”**를2026-11-20 **09:36 KST**에 확인했다. root usage finish는 **2026-11-20T00:36:20Z**에1회 완료했고 비추적 `.cache/usage/F10/analysis.md`에4역할 등록 구간·root 잠정/등록 전 누락/총합 보류·밤사이 대기를 토큰으로 환산하지 않음과 재시도 원인/첫 UI 검토 효율을 기록했다. 수치·원문은 QA 문서에 복사하지 않았다. root는 [PLAN-013](../../../docs/plans/PLAN-013-F10-role-administration.md)·체크리스트F10 완료/README 다음F11 안내와 [공통 개선 기록](../../../docs/lessons-learned.md)의 F10-TYPE-MOCK-01·관련 Workflow를 반영했다는 인계를 받았다. 이 최종 원본 반영은 문서 기록만이며 source/test/서버/DB/사용량 수집/검사 반복0. 실제/합성/모의·미주입 한계, backend build3/3 한도, 서비스 종료와 agent Git commit/push0 상태는 유지한다.
