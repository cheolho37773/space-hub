# F09 회원 조회·정지·재활성화 QA 누적 원본

기준: [PLAN-012 v1.0](../../../docs/plans/PLAN-012-F09-member-administration.md), [API 계약](../../../docs/contracts/F09-member-administration-api.md), [QA Workflow](../../../workflows/qa-feature.md). 사용자 **“PLAN-012 v1.0 F09 승인합니다.”**2026-11-19 **15:43 KST(06:43 UTC)** 전체 승인. 담당 `/root/qa_f08`, GPT-6.1 Sol high, `qa/**`만 수정. 자동 retry0·동일 범위 최초 포함3회 상한·성공 종료. Git stage/commit/push0·별도 사용량 수집0.

**최종 판정: F09 구현·검증 완료. HTTP 추가 경계1회·Chrome EDGES1회·Chrome REAL누적3회차 및 test/dev migration·사용자 IntelliJ 확인·root 분석 회수 완료. 필수 미완료0·미해결 제품 결함0. API/QA웹은 각 소유자가 종료했고 Git push는 미실행이다.** 모의/실제·미주입 한계는 아래에 유지한다.

## 준비·소유권·증거 재사용

- [backend 인계](../../../backend/docs/f09-member-administration.md), 비추적 `backend/.cache/F09/verification.json`, [frontend 인계](../../../frontend/docs/f09-verification.md)를 읽고 개발 통과 검사를 재사용했다. F08/F17 전체·개발 smoke/build/타입을 QA가 다시 실행하지 않았다.
- API `127.0.0.1:3001`, backend 소유PID3946/session97391, test15433/space_hub_test. QA웹 `127.0.0.1:5174`, frontend 소유PID8840/session69030, API3001 proxy. 사용자3000/5173/9229 조작0, QA 서버 시작/종료0. QA 종료·cleanup 뒤 각 소유자에게 서비스 종료를 요청했다.
- `createMemberAdminFixture()`/browser의 실제 경로를 사전 검토했다. 사용한 create/inspect/identityDigest/ageFresh/holdUser/close는 소유 합성 DB 자료와 설정 읽기만 수행하고 backend 파일/로그를 쓰지 않는다. F17 offline 파일 생성 함수는 호출하지 않았다. DB identity/F01/F02·합성 소유권 검증을 유지했다.
- test fixture는 서로 겹치지 않게 **HTTP→REAL1→REAL2→EDGES1→REAL3** 직렬 실행했다. 모든 실행 종료에서 자기 자료 정리·기존 사용자/credential/MFA/session/bootstrap/심사 및 상태 event baseline 보존을 확인했다. 실제 회원·운영자/MFA·전체 throttle counter 변경/삭제0. test quota는 자연 만료하며 일괄 초기화하지 않았다.
- F08 교훈을 최초 전제에 반영했다: native transport local 함수 호출, ACTIVE/MEMBER 또는 ACTIVE/SUPER_ADMIN+실제 test MFA 조합, CDP cookie 이름/host/path `/api` 일치·중복없는 metadata, logout204+익명 session/UI 준비, submit 활성, 실제 request 취소event와 fulfill 결과 구분. 쿠키값/OTP/seed/CSRF·본문/사유/개인정보 원문은 stdout/문서/스크린샷/HAR에 남기지 않았다. 임시 프로필은 종료 삭제, OS 클립보드 접근0.

## 개발자 검증 인계·누적 회차

명령 cwd는 각 역할 폴더. 아래는 기존 실행 회차이며 독립 QA에서 중복 실행/집계하지 않았다.

| 범위 | 실제 명령 | 누적 결과 |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1/3 PASS. schema 생성만/dev DB 변경0 |
| backend build/타입 | `node scripts/backend.mjs build` | 1/3 PASS |
| F09 선택 unit/HTTP | `node scripts/backend.mjs test dist/tests/f09.test.js` | 1/3 PASS4/4. strict검색/cursor·사유, advisory/User/MFA/Session 순서·fresh/OCC·본인/마지막 운영자/미상 출처, 감사 rollback·throttle DB 실패안전·namespace parser/no-store/로그 **모의 포함** |
| test migration/보존/권한 | `node scripts/f09-migration-check.mjs test` | 1/3 PASS, 2026-11-19T06:52:39.510Z. 새 version1/상태·역할 증가/위조차단·기존자료/심사/MFA/session/bootstrap/F01/F02/grants/기존CHECK 보존·append-only·합성 probe rollback/cleanup |
| 실제 HTTP/DB 통합 | `node scripts/f09-qa-driver.mjs smoke test` | 1/3 PASS, 2026-11-19T06:56:28.888Z. 실제 literal wildcard/필터/cursor·최소DTO/권한, 본인/미상/PENDING 차단,500사유·history, 정지/재활성화/세션/identity, 동시 정확1전이, 다른 운영자 MFA보존·상호 정지 한 명 유지, F08 정상 상태 변경 뒤 F09 stale 충돌 |
| backend 로그·정적 | 기존 API JSON 허용7필드/고정 route 검토·새 mjs 구문/문서 | 각1회 PASS. 로그55요청에서 실제 UUID/검색값 노출0, 원문 출력0 |
| frontend 타입 | `pnpm typecheck` | 1/3 PASS |
| frontend unit+SSR | `node --disable-warning=ExperimentalWarning --test tests/member-admin.test.ts tests/member-admin-ui.test.ts` | 1/3 PASS8/8. receiver/입력/payload·fresh·409/네트워크 재시도0·계정/늦은401/abort·미상/표시·escape |
| 표시 검토 후 SSR만 | `node --disable-warning=ExperimentalWarning --test tests/member-admin-ui.test.ts` | 변경 UI 범위2/3 PASS1/1. 기존 통과unit7개 재실행0 |
| frontend build | `pnpm build` | 최초1회 PASS→표시 문구 수정 후2/3 PASS109modules. 로직/타입 변화0이라 타입 재실행0 |

frontend의 최초 Python 편집 stdin 인코딩 오류는 source 변경 전 종료됐고 검사도 실행하지 않았다. 이후 apply_patch/내용 확인 후 검사를 분리했다. 검사 실패로 새 회차를 만들지 않았다.

## 독립 HTTP/실제 DB 추가 경계 — 1회 PASS

[driver](../../scripts/f09-http.mjs), [결과](http-1.json). 실제 명령 **`node qa/scripts/f09-http.mjs 1`**, root cwd/권한 경로, 종료 **2026-11-19T07:10:46.375Z**, 1/3 PASS. `node --check`는 실행 전 구문 확인이며 별도 DB/HTTP smoke를 반복하지 않았다.

- 실제400 경계: search q1/255 Unicode/제어문자/객체·배열·추가키·잘못된 limit/status/role, URL query 검색 주입/상세 query/변경 query, 사유 누락/501·actor/role/status 주입·version 객체. CSRF누락403·잘못된 JSON400/no-store. 미검증 MFA 운영자·일반회원의 본인/다른 회원 이력403. 정상 대상 event0 보존.
- 검색 POST 전후 소유 운영자 session의 lastSeenAt/idleExpiresAt를 직접 비교해 **유휴시간 연장0**. 검색 cursor를 다른 합성 운영자에게 재사용하면400. 상세에 reason/authVersion 원문 필드없음.
- **실제 잠금 대기 후 freshness**: 소유 운영자 확인시각299초 전, 본인 User lock을 잡고 상태변경 요청을 대기시키다1.4초 뒤 release.403 MFA_FRESH_REQUIRED·대상 event0. 별도 소유 운영자 role 변경을 미commit 상태로 잠근 채 요청을 시작해300ms 뒤 commit,401/403·대상 event0. advisory→User 이후 현재 actor 재검사를 실제 DB로 보완했다.
- **과거 정지 이력만으로 최신 출처 위조 불가**: 소유 ACTIVE를 실제 정지(version2/event1)한 뒤 fixture가 그 대상의 role을 변경해 version3이 되게 했다. 상세 UNKNOWN/allowedActions0·최신 version 재활성화409 STATUS_ORIGIN_UNKNOWN, history의 과거 event nextVersion2/사유는 보존·originKnown=false. 일반회원 이력403·검색 결과에 사유 원문없음. 이 역할 조절은 소유 test 사전조건이며 F10 역할 API 구현이 아님.
- **검색 quota 실제 동시 경계/목적격리**: 새 운영자의 한 고정 창에58회 허용 후4개 동시 요청은 정확2×200/2×429(총60 허용), 정수 Retry-After. 이는 계획한 한 한도 시나리오 내부 반복이며 실패 재시도가 아니다. 같은 운영자의 상태변경200·다른 운영자 검색200·별도 로그인200·기존 F08 관리 조회200으로 목적/actor/login 격리 확인. 전체 카운터 삭제0.

## 실제 Chrome REAL — 누적3회차 PASS

[driver](../../scripts/f09-browser.mjs)의 `real` 범위. 운영자·일반회원·같은 일반회원의 옛 세션 보존용 프로필을 각각 격리했다. 운영자는 소유 test MFA HTTP 사전조건·정확 `/api` cookie 주입/metadata를 사용하고 일반회원은 실제 UI 로그인했다. 매 실패 후 프로필/합성 자료를 정리하고 다음 회차에 필요한 전제를 다시 만들었으며, 별도 성공 기능 검사를 새 이름으로 반복하지 않았다.

| 회차·종료 UTC | 실제 명령(root cwd/권한 경로) | 결과·근거 |
| --- | --- | --- |
| 1/3 ·07:15:58.804 | `node qa/scripts/f09-browser.mjs real 1` | 검색/두 세션·레이아웃/필수사유 전제 PASS. 정지 POST200·최신GET2개200 뒤 timeout. 마지막 label이 성공문구/사유 대기에 남아 실제 위치를 처음에 특정하지 못함. cleanup/baseline PASS |
| 2/3 ·07:20:00.286 | `node qa/scripts/f09-browser.mjs real 2` | root/owner 정적 대조 후 사유를 정확 text node+rect 기준으로 직접 검사·안전진단 보강. timeout 시 성공문구true·사유 node1/정확일치true·오류0·회원 프로필 `/login` 확인. label이 여전히 직후 navigation 내부 실패를 표시하지 못해 사유 geometry 문제로 처음 추정했지만 그 가설은 철회. cleanup/baseline PASS |
| 3/3 ·07:24:52.276 | `node qa/scripts/f09-browser.mjs real 3` | root/owner 정적 원인 확인 후 보호 경로의 정상 `/login` redirect를 탐색 helper 기대경로로 명시·helper 단계 즉시 갱신·기존 F06 `/session`200익명 계약 정합. 사유 text/rect>0/computed display·visibility 기준 모두 유지/true. 전체 미완료 흐름 PASS·cleanup/baseline/프로필 삭제 PASS·성공 종료 |

[1회](browser-real-1.json)·[2회](browser-real-2.json)·[3회](browser-real-3.json). 제품 코드 수정0, 자동 retry0,4회차/추가 승인 요청0. API/개발/F09 HTTP/EDGES 성공 묶음은 재실행하지 않았다.

**F09-QA-NAV-01 — 정상 보호 redirect를 하네스가 timeout로 오판**: 회원을 정지한 뒤 `navigate('/account-status')`의 내부 대기는 pathname이 계속 `/account-status`여야 한다고 요구했다. 무효 회원 세션은 계약대로200 익명 상태를 받아 `/login`으로 이동하므로 이 대기가 끝나지 않았다. 호출 뒤에서만 다음 label을 설정해 실패 위치가 이전 reason 검사로 잘못 보였다. 이 증거는 두 실패 결과의 실제 회원 `/login`/개인표시0와 일치한다. root와 frontend는 success 문구/DTO/렌더가 정상임을 읽기로 대조했고3회차에서 사유 text/rect/style 동시 boolean 모두true로 확인했다. 또한 `/api/auth/session`의 무효 세션 처리는200 익명/쿠키 제거이며401을 기대하는 미도달 assertion도 원계약에 맞췄다. `/me`401과 혼동하지 않았다. 보호 navigation의 예상 redirect를 명시하고 helper 진입 시 고정 단계를 기록하는 예방책을 root에 전달했다. 최초 원인 미확정 단계·오진은 결과에서 지우지 않았다.

최종 실제 REAL 통과:

1. ACTIVE 회원의 별도 두 기존 세션 확보, 운영자 실제 검색 POST→상세,360/1440px 가로 넘침0·input/textarea/select label1개, 빈 사유 버튼 비활성·필수 사유, 예약 자동 취소 없음/영향 조회 미제공 안내·F33 ID 비노출.
2. 실 Tab/Enter·확인2단계로 정지, POST1회·최신 이력/사유 text 정확일치/실제 layout box 및 visible style·HTML형 사유의 img/onerror 실행0. 옛 프로필은 `/login`·session200익명·개인표시0/cookie0, 새 로그인 시도403 고정 안내.
3. 실키보드 재활성화 POST1회, 별도로 보존한 옛 프로필도 `/login`·session200익명/cookie0으로 계속 차단. 새 로그인만 ACTIVE 성공. 원래 password/identity digest 보존·상태 version3·event2개(SUSPENDED/REACTIVATED)만. 두 사유는 이력 평문으로 보존.
4. URL query/fragment0·localStorage/sessionStorage0·document.cookie에 HttpOnly session 원문없음, 관측 민감 console/외부 HTTP0. 검색 transport는 POST body 허용키만/검색 query URL 없음. 민감 screenshot/HAR/clipboard0.

## 실제 Chrome EDGES — 1회 PASS·재실행0

실제 명령 **`node qa/scripts/f09-browser.mjs edges 1`**, root cwd/권한 경로, 종료 **2026-11-19T07:22:16.748Z**. [결과](browser-edges-1.json). 이 범위는 최초 계획부터 분리한 로딩/오류/stale/계정전환의 추가 가치이며 REAL의 실패한 정지 후 navigation을 새 예산으로 재실행한 것이 아니다.

- 검색 POST를 CDP로 보류해 로딩/검색 버튼 비활성, 합성 빈 DTO `{items:[],nextCursor:null}` 뒤 빈 안내/목록0 확인. 실제 DB가 비었다는 증거로 표시하지 않는다.
- 상태변경 POST에 CDP 합성503을 한 번 주입, 고정 오류·최신 detail/history 확인·POST1회/성공 오인0·자기 DB inspect 불변. 실제 DB outage 또는 감사 장애를 주입하지 않았다.
- 별도 운영자 세션으로 같은 회원을 먼저 정지한 후 오래된 화면에서 정지 확정→**실제409**·POST1회·최신 상태/사유 반영·event1개. 성공한 동시 전이 backend 검사를 반복하지 않고 브라우저 stale 처리를 추가했다.
- 다른 상세를 보류한 상태로 로그아웃, 해당 실제 request의 `Network.loadingFailed(canceled=true)`·POST logout204·익명 session200·로그인 UI 준비를 모두 확인한 뒤 cookie0. 다른 ACTIVE 일반회원 UI 로그인/본인 계정·cookie1 확인. 기존의 유효한 상세 DTO를 늦게 fulfill하려는 명령은 **관측된 취소 뒤 CDP에서 거절**됐다. 실제 늦은 응답이 새 계정에 전달됐다고 과장하지 않는다. 이전 이메일/이름/상세 미표시·URL/영속저장0·관측 민감 console/외부 HTTP0. 기존 frontend 세대 폐기 mock과 함께 판단한다.
- 매 fixture cleanup·기존 baseline 보존·프로필 삭제 PASS. 운영자/실제 개인 MFA 변경0·민감 캡처/쿠키값 저장/클립보드 접근0.

## AC 판정·한계·후속 소유자

| AC | 독립 QA 판정·근거 |
| --- | --- |
| AC01 | **test/dev PASS**. 개발 실제 migration/권한/보존·statusVersion 위조 차단 재사용. 독립 실제 role 변경 version3에 과거 정지 출처 매칭 불가까지 확인. backend의 dev 새 migration1회 PASS(2026-11-19T07:26:00.208Z)·기존자료/심사/credential/MFA/session/bootstrap/F01/F02/권한/CHECK 보존·statusVersion 초기1/가짜event0/runtime 최소SELECT·INSERT 권한 확인. dev합성probe/실운영자변경0 |
| AC02 | **PASS(실제/기존 공통 경계 재사용)**. 개발 literal검색·최소DTO/필터/페이지, 독립 actor-bound cursor·readonly idle/lastSeen·strict query/body/parser·일반/미MFA 이력거절, 실제 Chrome body검색/빈 상태. F17 복구/미승인/정지 Guard 기반 증거는 기존 통과 재사용 |
| AC03 | **PASS**. 개발 실제 일반/다른 운영자·500사유/미상/PENDING 차단·MFA보존, 독립501/추가키/최신증거 mismatch 차단·사유 접근·실Chrome 평문/두단계 전이 |
| AC04 | **PASS**. 개발 실제 old-cookie401/새로그인403/재활성화 뒤 old 계속401·새로그인MFA 필요, Chrome 무효 session200익명·login redirect·정지시신규403/재활성화 뒤 새 로그인만 성공. 서로 다른 endpoint 계약을 구분 |
| AC05 | **PASS·실제/모의 구분**. 본인/마지막 운영자 count1 보호는 개발unit·실제 본인거절/두 합성 운영자 상호 동시정지 한 명 유지 재사용. 독립 lock-wait fresh 경과/role 회수 실제 거절. 실제 기존 운영자를 변경해 전체 DB를 한 운영자로 만든 검사는0 |
| AC06 | **PASS·실제/모의 구분**. 실제 중복 전이/event·identity 보존·stale/권한/current-origin proof·검색quota 동시정확60/목적격리, unit 감사 fault rollback·throttle DB503 실패안전 재사용. 실제 DB outage/감사쓰기 장애 및 상태100 전량소모는 미주입 |
| AC07 | **PASS**. 실제 REAL3차+EDGES1차의 전 흐름·keyboard/360/1440·로딩/빈/503/실409·계정전환/실cancel·저장소0. CDP 합성 응답/취소 후 fulfill 거절의 한계를 위에 유지 |
| AC08 | **PASS·사용자 보고/root 인계 근거**. 자기 합성 cleanup/baseline/프로필 삭제·원본 회차/한계/소유권·API/QA웹 소유자 종료 확인 완료. 사용자 “IntelliJ 수동 확인 완료하였습니다.”16:55 KST 명시 보고로 수동 확인 완료. root usage finish1회(2026-11-19T07:55:51Z)·역할별 분석/공통 개선·최종 완료 기록 인계 회수. QA의 추가 실행으로 수동 완료를 대신한 것이 아님 |

승인된 backend dev migration·사용자 IntelliJ 보고·root 분석/최종 확인까지 회수해 **F09 완료·필수 미완료0·제품 결함0**으로 판정한다. 실제/모의 허용 경계를 유지하며 모든 장애/권한 조합/100개 조합을 실제 검사했다고 표시하지 않는다. QA의 신규 설치/제품 코드/DBschema/dev/보안 정책/공개 배포/외부 전송0. 기능 완료와 별도로 Git push는 미실행이며 별도 사용자 승인 대상이다.

QA 변경 파일: `qa/scripts/f09-http.mjs`, `qa/scripts/f09-browser.mjs`, 본 원본 및 `http-1.json`, `browser-real-1/2/3.json`, `browser-edges-1.json`. 실행 로그는 고정 상태/boolean만 남기고 원문 자격/사유를 복사하지 않았다. 성공한 범위는 반복하지 않으며 서비스 종료는 각 소유자 결과로 추가 반영한다.

문서 자체 검사1회 PASS:8개 QA 파일의 후행 공백0·본 원본 로컬 링크 누락0·코드 블록 짝 정상. frontend 소유자는 QA 종료 인계 후 PID8840/cwd/node Vite 명령 확인→SIGTERM1회·session69030 exit143·5174 listener 없음을 확인했다. QA가 서비스나 제품을 재실행하지 않았다.

최종 backend 인계: [backend 문서](../../../backend/docs/f09-member-administration.md) 및 비추적 `backend/.cache/F09/verification.json`의 devApplied=true를 근거로 위 dev 결과를 재사용했다. backend의 실제 migration1회이며 새로운 QA 실행/회차로 중복 계산하지 않는다. backend 소유PID3946 SIGTERM·session97391 종료·3001 listener 없음도 확인 인계받았다.

최종 사용자/root 인계: 사용자 **“IntelliJ 수동 확인 완료하였습니다.”**를2026-11-19 **16:55 KST**에 확인했다. root usage finish는 **2026-11-19T07:55:51Z**에1회 완료했고 비추적 `.cache/usage/F09/analysis.md`에4역할 등록 구간·root 잠정/등록 전 누락/총합 보류와 재시도 원인·효율 개선을 기록했다. 수치·원문은 QA 문서에 복사하지 않았다. root는 [PLAN-012](../../../docs/plans/PLAN-012-F09-member-administration.md)·체크리스트F09 완료/README 다음F10 안내, [공통 개선 기록](../../../docs/lessons-learned.md)의 F09-QA-NAV-01·[QA Workflow](../../../workflows/qa-feature.md) 및 UI 첫 build 전 검토 규칙을 반영했다는 인계를 받았다. 이 최종 원본 반영은 문서 기록만이며 source/test/서버/DB/사용량 수집/검사 반복0. 기존 실제/합성/모의·미주입 한계와 서비스 종료·Git commit/push0 상태는 유지한다.
