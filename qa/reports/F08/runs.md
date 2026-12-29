# F08 실행·QA 누적 원본

기준: [PLAN-011 v1.0](../../../docs/plans/PLAN-011-F08-membership-review.md), [API 계약 v1.0](../../../docs/contracts/F08-membership-review-api.md). 사용자 “PLAN-011 v1.0 F08 승인합니다.”(2026-11-19 12:04 KST), 중단 후 “이어서 작업 진행해줘.” 범위. 작성자 `/root/qa_f08`, 독립 QA. 자동 재시도0. **최종 판정: F08 구현·검증 완료. 승인된 구현·HTTP/DB·Chrome 핵심/경계·dev 적용·사용자 IntelliJ 확인과 root 통합/분석 증거로 AC01~11 충족. 필수 미완료0·미해결 제품 결함0. 마지막 조건은 사용자 추가 승인 누적3회차에 PASS·성공 종료했으며 QA 서비스는 각 소유자가 종료했다. Git push 미실행. 실제/합성/모의·실제 미주입 경계는 유지한다.**

제품/계약/수용 기준을 바꾸지 않았다. QA 쓰기는 `qa/**`에 한정했다. backend fixture·환경 loader·Prisma를 사전 읽어 이 사용 경로가 backend 파일/로그를 쓰지 않고(log:[]) test 합성 DB 자료만 취급함을 확인했다. 서비스 시작/종료·설치·migration·Git commit/push·별도 사용량 수집0. 실제 개인 MFA/기존 회원·클립보드·QR을 조회하지 않았다.

## 대상·서비스·증거 재사용

- API `127.0.0.1:3001`, PID78971/session84986, backend 소유. DB test15433/space_hub_test. API 소유자가 준비한 최종 F08 build를 이용했다.
- QA 웹 `127.0.0.1:5174`, PID53600/session17785, frontend 소유. 마지막 whitespace 보완은 TS AST/leaf token·raw literal/JSX text/공백제거 원문 동일 검사를 통과한 뒤 Chrome을 실행했다. Vite HMR 반영 대상이며 기능 변경0.
- 사용자3000/5173/9229 조작0. test fixture를 서로 겹쳐 실행하지 않았고 기존 baseline 보존·소유 자료 cleanup을 매 실행 종료 시 확인했다. 기존 회원·전체 throttle counter 삭제0.
- [backend 인계](../../../backend/docs/f08-membership-review.md), backend 비추적 `.cache/F08/verification.json`, [frontend 인계](../../../frontend/docs/f08-verification.md)의 통과 결과를 재사용했다. 통과 검사를 QA 이름으로 다시 실행하지 않았다.

## 개발자 실행 회차 인계

아래 명령 cwd는 해당 역할 폴더다. 별도 실패 재시도0. 원래 실행 증거의 회차이며 QA에서 재실행한 것이 아니다.

| 검증 범위 | 명령·대상 | 누적 결과·근거 |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1/3 PASS. schema 생성만, dev DB 변경0 |
| backend 통합 build | `node scripts/backend.mjs build` | 1/3 TS2345 실패 → helper `requestId: string` 명시 → 2/3 PASS |
| F08 정책·공통 생성·HTTP/tx 모의 | `node scripts/backend.mjs test dist/tests/f08.test.js` | 1/3 PASS4/4. 감사 fault rollback·fresh/OCC/정렬잠금 일부는 **모의** |
| 영향 기존 생성/가입 | `node scripts/backend.mjs test --test-name-pattern='F05 member creation\|F07 atomic creation\|F07 HTTP contract' dist/tests/f05.test.js dist/tests/f07.test.js` | 1/3 PASS3/3 |
| test migration/legacy/기존보존/권한 | `node scripts/f08-migration-check.mjs test` | 1/3 PASS, 2026-11-19T03:22:46.572Z. 6개 합성 상태 중 PENDING/REJECTED만 이관, 미상 null·계정/MFA/session/권한/기초표식 보존·열권한/삭제/불변결정 차단 |
| 실제 HTTP/DB smoke | `node scripts/f08-qa-driver.mjs smoke test` | 1/3 PASS, 2026-11-19T03:26:02.099Z. 가입→반려→프로필 재신청→승인→ACTIVE 재로그인·사유 최소DTO·일반회원 관리거절·stale409·승인/반려 동시 정확1승자 |
| frontend 타입 | `pnpm typecheck` | 1/3 합성 fixture `access: ADMIN` 실패(중복cwd 편집 실패 포함) → fixture 수정 → 2/3 PASS |
| frontend 선택검사 | `node --disable-warning=ExperimentalWarning --test tests/membership.test.ts tests/membership-ui.test.ts tests/auth.test.ts tests/auth-ui.test.ts` | 1/3 17PASS/1FAIL. PENDING fixture에 운영자 access/MFA를 상속한 오류 |
| 위 실패 항목만 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='pending/rejected missing current' tests/membership.test.ts` | 유효 SELF_ONLY/PASSWORD_ONLY fixture로 수정 후 해당 범위2/3 PASS. 제품 수정0 |
| frontend build | `pnpm build` | 1/3 PASS107modules |
| 승인 후 fetch receiver 회귀 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='native-style fetch' tests/membership.test.ts` | 사용자14:16KST 추가 승인1회 PASS1/1. function transport의 this===undefined와 목록 성공 검증 |
| 승인 후 frontend 타입 | `pnpm typecheck` | 승인1회·누적3회차 PASS |
| 승인 후 frontend build | `pnpm build` | 승인1회·누적2회차 PASS107modules. 최종 소스는 fetch receiver 최소 수정 포함 |
| frontend whitespace 보완 | TS AST/leaf token/raw literal/JSX text/공백제거 원문 비교·`git diff --check -- .` | 각각1회 PASS. 타입/build 재실행0 |
| QA웹 서비스 준비 | `pnpm dev:qa` | 1회 sandbox listen EPERM → 권한 경로2회 성공. 준비 확인 curl1회 loopback거절 → 권한 경로2회200. 기능 시나리오 통과로 계산하지 않음 |
| root diff 공백 확인 | root의 `git diff --check` | 1회 FAIL: `backend/src/generated/prisma/**` 생성기 기본 출력의 후행 공백. 수동 source 결함으로 판정하지 않으며 다른 소유 폴더 자동 정리/재빌드0 |

## 독립 실제 HTTP/DB 추가 검증

명령 cwd는 저장소 루트. [driver](../../scripts/f08-http.mjs), [1회 결과](http-1.json), [2회 결과](http-2.json), [3회 결과](http-3.json). 처음 setup 실패까지 같은 묶음 총3회에 포함했다. 아래 성공 범위는 즉시 종료했고 3회차에서 이미 성공한 앞2범위를 반복하지 않았다.

| 회차·종료 UTC | 실제 명령 | 결과·변경 근거 |
| --- | --- | --- |
| 1/3 ·05:01:44.936 | `node qa/scripts/f08-http.mjs 1` | setup 환경/fixture 실패0.02초. 시나리오 미도달이지만 회차에 포함. 원문/비밀 출력0, 세부 errno 미확정. 기존 알려진 loopback/Docker 제약을 고려해 권한 경로로 전환 |
| 2/3 ·05:02:07.852 | `node qa/scripts/f08-http.mjs 2`(권한 경로) | 검증/Origin·CSRF/parser no-store, cursor·self isolation PASS. 다음 묶음의 타회원 applicationId 재신청에서 QA가409를 기대했으나 실제404여서 중단. 소유 자료 정리·기존baseline PASS |
| 3/3 ·05:03:18.213 | `node qa/scripts/f08-http.mjs 3`(권한 경로) | 계약상 권한밖404/서버소유필터에 맞게 잘못된 기대값 정정, 성공한 앞2범위 제외. 남은4범위 PASS·cleanup/baseline PASS. 이 루프 종료 |

2회 실패는 제품 결함이 아니라 테스트의 오류 기대값이었다. 계약 오류표는 `APPLICATION_NOT_FOUND/404`를 권한밖 신청에 적용하고 service의 `anchor.userId !== actor.id` 필터는404로 거절한다. 타회원 정보를 숨기는 이 경계를 409로 강제하지 않았다. 자동 승인 검토는 처음에 이 정정/이미 통과한 범위 제외를 검증 약화로 보아 실행을 거절했다. **해당 거절은 프로세스 시작 전이므로 추가 회차0**이다. 계약55행·service의 소유필터·[QA Workflow](../../../workflows/qa-feature.md)의 통과 검사 반복금지를 읽기 증거로 제시한 안전 재검토1회가 승인된 뒤3회차를 실행했다. 거절을 우회한 실행0.

통과한 추가 가치:

- 실제400 경계: limit0/51/소수, status/cursor/추가키/UUID, 배열/객체/누락·0 version/role 주입, 빈/공백·501 astral Unicode·NUL/tab 사유. CSRF누락·정확하지 않은 Origin403. 잘못된 JSON/미등록 경로도 no-store·고정오류/requestId, 응답에 실제 신청 ID 반사0.
- limit1 cursor 다음 페이지 중복0·다른 상태 필터 cursor400·본인 userId주입400·본인 history에 다른 신청 ID 노출0.
- 500 Unicode code point 사유 저장/자기 조회 원문 일치·타회원 재신청404. 동일 자기 재신청2동시 정확1건200, 다른 응답은 인증/버전 충돌로 거절(검사는401/409 허용), 새 신청은 round2 한 개·RESUBMITTED event1개만. 과거 snapshot/사유·원래 비밀번호 보존·공백 새 부서null.
- **실제 DB 잠금 대기 후 freshness**: 소유 운영자 `mfaVerifiedAt`을299초 전으로 두고 소유 User 잠금을 잡은 채 승인 요청,1.4초 뒤 해제. 요청은403 MFA_FRESH_REQUIRED, 대상 PENDING 보존. 고정 시계 모의 결과로 대신하지 않았다.
- **실제 DB 잠금 대기 후 role 철회**: 소유 운영자 User 잠금 transaction에서 MEMBER로 변경 중 승인 요청을 대기시켜 commit. 요청401/403 거절, 대상 PENDING/version1/SUBMITTED만 보존·결정 event0.
- 소유 반려 회원의 잘못된 version3회409 후4번째429/정수 Retry-After. 해당 회원 재로그인200·다른 회원 요청은 상태오류409로 처리돼 개별 member throttle이 다른 회원/login을 막지 않음. IP 예산 잔여 양수. 전체 카운터 삭제0.

실제 DB outage·실제 감사 저장 fault rollback·logout/password와의 추가 경합·운영자100/IP30 한도 전량 소모·throttle DB outage를 실제로 재현한 것은 아니다. 기존 모의/구현 검토 증거와 구분한다.

## 실제 Chrome 실행·차단 결함

명령 cwd 저장소 루트. [driver](../../scripts/f08-browser.mjs). 기존 CDP transport를 재사용해 headless Chrome의 별도 임시 프로필2개를 사용했다. 합성 MFA 운영자는 실제 HTTP 사전조건으로 생성/등록하고 완료 세션을 메모리에서 운영자 프로필에만 주입했다. 신청자는 실제 Chrome signup/login을 사용했다. OS 클립보드·개인 앱·실제 QR·민감 screenshot/HAR0. 프로필 종료 삭제·각 fixture cleanup/baseline PASS.

| 회차·종료 UTC | 명령 | 관측 |
| --- | --- | --- |
| 1/3 ·05:06:06.518 | `node qa/scripts/f08-browser.mjs real 1` | timeout, stale 단계라벨 `input-email`만 있어 실제 실패 지점 판별 불충분. 제품 결함 위치로 단정하지 않음 |
| 2/3 ·05:07:10.733 | `node qa/scripts/f08-browser.mjs real 2` | 민감정보 없는 route/활성상태 진단 보강. 운영자 관리화면과 신청자 `/account-status` 모두 currentUser=true. 여전히 label이 input 단계에 고정돼 세부 위치 판별 불충분 |
| 3/3 ·05:10:14.211 | `node qa/scripts/f08-browser.mjs real 3` | 버튼·선택·조건별 단계라벨/GET상태/고정문구 boolean 보강. **wait-first-pending-record** timeout 확정. 실제 signup201/login200 후 selfHeading=true, reviewError=true, reviewRecords0. 운영자도 reviewError=true/listButtons0. 양쪽 F08 GET0, auth GET200. 해당 루프 즉시 중단 |
| 추가 승인4회차/허용1회 ·05:18:37.872 | `node qa/scripts/f08-browser.mjs real 4` | frontend 최소 fetch 수정/승인 검사 완료 인계 뒤 실행. 핵심 실제 흐름4묶음 PASS·소유 fixture 정리/기존baseline/프로필 삭제 PASS. 추가 승인 한도1회 사용 후 성공 종료 |

[1회](browser-real-1.json)·[2회](browser-real-2.json)·[3회](browser-real-3.json)·[추가 승인4회차](browser-real-4.json). 처음 보고한 “input 이메일 준비 실패”는 진단라벨이 후속 대기에서도 남아 있던 하네스 오류이며, 실제 입력/가입 실패 근거가 아니었다. “first-pending-login” phase도 첫 묶음 전체에 유지되어 처음에는 세부 실패 지점 확정에 쓸 수 없었다.3회차 세분화 증거로 이를 정정했다.

3회차는 원인 확정 전 이미 실행 중이었고 native fetch 수신자 가설의 팀 메시지가 뒤늦게 도착했다. 메시지 시점에 중단을 소급했다고 표시하지 않는다. **최초 상한3회를 소진한 시점부터 사용자14:16KST 추가 승인 전까지 제품 재실행0**이다. 재시도 전에 요청/화면의 안전한 고정 진단을 충분히 남기지 않은 비용을 교훈으로 기록한다.

4회차 실제 통과 범위: 서로 다른 Chrome 프로필의 신청자 signup→로그인PENDING·운영자 목록/상세→실키보드 반려 확인/필수사유→신청자 old session 철회·재로그인·HTML형 사유 평문(실제 img/onerror 실행0)→이름/부서 수정·두 단계 키보드 재신청·세션 종료→재로그인round2 PENDING·과거 반려 사유/snapshot·원래 비밀번호 보존→실키보드 승인→old session 철회·재로그인ACTIVE. 본인·관리 상세·사유/재신청 폼에서360/1440px 가로 넘침0·각 입력 label1개. 정상 흐름 반려/재신청/승인 POST는 각각1회. 최종 두 프로필의 localStorage/sessionStorage0·document.cookie의 세션 토큰0·검색/fragment0·관측한 민감 콘솔/외부 HTTP 요청0. 오류응답/네트워크에서 자동 POST 재시도0은 기존 mock 증거이며 이번 정상 흐름 결과와 구분한다. 민감 스크린샷/HAR/OS클립보드 접근0.

### F08-QA-FETCH-01 — 실제 브라우저 F08 요청 전 Illegal invocation

- 재현: 유효 합성 회원의 `/account-status` 또는 MFA 운영자의 가입 심사 화면. 기대는 신청 조회/목록 GET와 내용 표시, 실제는 “처리 결과를 확인하지 못했습니다”·요청 미발생·레코드0. 신청/로그인 자체는201/200.
- 원인 경계: frontend `ReviewController.get`의 `this.transport(path, settings)`가 기본값 native `window.fetch`를 controller 객체 receiver로 호출한다. Node mock arrow transport/SSR 검사는 이 browser receiver 조건을 실행하지 않았다.
- **원인 분석 증거**: [engine-only driver](../../scripts/f08-native-fetch-diagnosis.mjs), [결과](native-fetch-diagnosis.json), `node qa/scripts/f08-native-fetch-diagnosis.mjs`1회(05:10:51.440Z). 빈 Chrome about:blank에서 data: URL만 사용했다. 객체 member 호출은 `TypeError: Illegal invocation`, 같은 함수를 local 변수에 받아 plain 호출하면200. 제품 flow/API/DB/POST 각각0. 이는 상한 이후 허용되는 원인 분석이며 제품4회차로 위장한 재검증이 아니다.
- 최소 수정안: frontend 소유자가 get 경계에서 `const transport = this.transport`로 꺼내 `transport(path, settings)`로 호출한다. 공통 인증 정책/기존 세션/API 변경은 불필요하다. receiver 회귀 검사는 mock transport의 `this`를 검사하도록 좁힌다.
- 조치: root/프론트엔드에 전달하고3회 소진 시 수정/재검증을 중단했다. 사용자14:16KST 추가 승인 뒤 frontend 소유자가 local transport plain 호출만 최소 수정했고 승인 receiver 단위1회·타입3회차·build2회차 PASS. Chrome 추가 승인4회차에 실제 GET·전체 핵심 흐름 PASS로 **F08-QA-FETCH-01 해결**. 독립 browser `edges`는 실행 전이며 같은 결함 예산을 새 ID로 초기화하지 않았다. QA의 dev migration0.
- root가 요청할 추가 범위: 위 최소 패치/receiver 회귀 항목1회, frontend 타입은 기존2회 사용 후3회차1회·build 기존1회 후2회차1회, 실제 Chrome 전체 흐름 추가1회(누적4회). 예상15~20분. 독립 edge 묶음은 이 추가 요청에 포함하지 않으며 미검증으로 유지한다. 승인 내용/허용 횟수는 root가 사용자에게 명시적으로 받아 기록한다. 승인 전에는 이 표를 허가로 사용하지 않는다.

## AC 판정·독립 미완료 범위

| AC | 판정 | 근거·남은 범위 |
| --- | --- | --- |
| AC01 | test 실제 통과 | backend 실제 가입/이관/보존을 재사용. 실제 Chrome signup/후속 심사 통과. dev 적용은 QA 인계 시 미실행 |
| AC02 | PASS·기존 경계 재사용 | F08 실제 MFA목록/상세/DTO/cursor/self격리·일반회원 관리거절, frontend 권한 mock/SSR 및 재사용한 F17 Guard/복구·상태 제한 증거. 모든 제한상태의 실제 F08 조합을 새로 전부 실행했다고 주장하지 않음 |
| AC03 | API·핵심 UI 통과 | 정상 심사/500경계/유효성 실제. 실제 Chrome 필수사유·키보드 결정·사유 평문 렌더 통과 |
| AC04 | PASS | 실제 동시 심사 정확1승자/버전충돌 재사용. 독립 edges 최초1회에서 별도 운영자 세션 선결정 후 실제409·최신 반려 결과·브라우저 POST1회 통과. 계정전환 마지막 조건도 아래 AC09의 승인3회차 PASS |
| AC05 | API·핵심 UI 통과 | 실제 동시재신청·차수/snapshot/credential/타회원격리와 실제 Chrome 프로필 수정·확인·재신청 통과 |
| AC06 | PASS·실제/모의 구분 | F08 old-cookie/재로그인·실제 lock-wait fresh/role 철회·unit 잠금순서/actor재검사, 기존 F06/F17의 동일 세션 기반 상태/역할/암호/logout 경합 통과를 재사용. F08 결정과 password/logout 각각의 실제 경합 조합을 추가 실행한 것은 아님 |
| AC07 | PASS·실제/모의 구분 | 실제 migration/runtime 열권한·append-only/기존자료 보존·정상 전이/원자 event, unit 감사 fault503/전체 rollback/순서 확인을 합쳐 판정. 실제 DB outage/감사쓰기 장애 주입0 |
| AC08 | PASS·실제/모의 구분 | F08 실제 입력/Origin/CSRF/no-store·member3/429·login/타회원격리·동시 전이 요청, 분리 목적키/DB 원자 예약·실패503 코드 및 기존 F06/F17 실제 원자 제한을 재사용. F08 운영자100/IP30 동시 전량·실제 DB장애는 추가 미주입 |
| AC09 | **PASS·실제 Chrome와 CDP 합성 구분** | 핵심 REAL4회차/360·1440/실키보드·label/POST1/영속저장소0, edges1회의 로딩/합성 빈 DTO·합성503/DB불변/실제 stale409·최신반영, 마지막 조건 추가 승인3회차의 logout완료/cookie0·다른 계정 own-record/cookie1·실제 request취소 뒤 유효 late DTO fulfill 거절·이전 상세 미표시/저장소0를 합쳐 충족. 두 하네스 실패 회차는 그대로 보존 |
| AC10 | PASS·사용자 수동 확인 완료 | backend 소유 dev15432 F08 migration1회 PASS(2026-11-19T05:19:50.352Z), 기존 credential/운영자/MFA/session/bootstrap/F01/F02/grants 보존·legacy미상null·최소권한 확인. dev합성probe/운영자변경0. 사용자 “IntelliJ 수동 확인을 완료하였습니다.” 명시 보고를 근거로 IntelliJ 수동 확인 완료. 에이전트의 추가 실행으로 판정한 것이 아님 |
| AC11 | PASS·root 인계 근거 | 본 원본의 계약/승인·회차·실제/합성/모의·미주입/소유권/정리·서비스 종료와 root usage finish1회(2026-11-19T06:21:08Z)·로컬 분석/공통 교훈/Workflow 예방·계획/체크리스트 최종 완료 인계를 회수. 사용량 수치 원문 복사·QA 별도 수집0, push 미실행 |

## 추가 승인·후속 책임

사용자 **“F08 최소 수정 및 추가 검증 1회 승인합니다.”**를 2026-11-19 **14:16 KST(05:16 UTC)**에 확인했다. root의 [계획 추가 승인 기록](../../../docs/plans/PLAN-011-F08-membership-review.md)을 대조했다. 최소 fetch 패치·receiver 회귀 단위1회·타입 누적3회차1회·build 누적2회차1회·실제 Chrome 전체 누적4회차1회만 허용한다. Chrome 실패 시 같은 결함/범위의 수정·재실행은 다시 승인받기 전 중단한다. 독립 `edges`/기존 성공 HTTP 재실행/제품 범위 확장 승인으로 사용하지 않는다.

| 승인 발언·참조 | 추가 허용 범위·횟수 | 상태 |
| --- | --- | --- |
| 사용자 “F08 최소 수정 및 추가 검증 1회 승인합니다.”, 2026-11-19 14:16 KST | 최소 fetch 패치·receiver 단위1회·타입3회차1회·build2회차1회·Chrome REAL4회차1회 | 각 허용1회 사용·전부 PASS. Chrome 추가 한도 소진 후 성공 종료 |
| 사용자 “F08 남은 경계 검증 1회 승인합니다.”, 2026-11-19 14:51 KST | [PLAN-011 §7](../../../docs/plans/PLAN-011-F08-membership-review.md)의 QA 코드 최소 보완·QA 서비스 준비/종료·독립 edges 최초1회·최종 증거 판정 | 허용1회 사용.3조건 PASS/마지막 조건 FAIL 후 수정·재실행 중단. 추가 사용자 승인 없음 |
| 사용자 “F08 마지막 계정 전환 검증 1회 승인합니다.”, 2026-11-19 15:03 KST | QA cookie path `/api` 최소 수정·값 비출력 metadata 사전 점검·실패 마지막 조건만 추가1회(누적2회차)·서비스 준비/종료·최종 증거 판정 | 허용1회 소모·logout 완료 전 cookie0 assertion FAIL. 수정/재실행 중단. 앞3조건/REAL/HTTP/빌드 반복0 |
| 사용자 “F08 마지막 조건 3회차 검증 1회 승인합니다”, 2026-11-19 15:15 KST | logout204·익명 session/로그인 폼 준비 완료 대기 QA 최소 수정·마지막 조건 누적3회차1회·서비스 준비/종료·최종 판정 | 허용1회 사용·마지막 조건 PASS·성공 종료. 이전 성공 범위 반복0 |

15:15KST 승인 준비: 네트워크 응답에 허용된 고정 route 분류(auth-logout/session/login/other)·GET/POST/other·상태만 기록한다. logout 클릭 전 index 뒤의 **POST logout204+GET session200+익명 로그인 안내 준비**를 모두 기다린 다음 기존 cookie0 기대값을 확인한다. 로그인 폼의 email뿐 아니라 submit이 활성화된 조건을 기다리고 기존 own-record/current-user·cookie1·유효 late DTO/실제 취소·영속저장0 기대값을 그대로 유지했다. fulfill 명령 accepted/rejected는 관측된 취소와 구분해 기록한다. `node --check qa/scripts/f08-browser.mjs` 구문 사전 확인 PASS, 실행 전 제품/source/빌드/DB 변경0. 소유 서비스 backend3001 PID88773/session19315, frontend5174 PID88754/session69422의 준비200 인계를 받았다.

### 마지막 조건 누적3회차 — PASS·성공 종료

실제 명령 `node qa/scripts/f08-browser.mjs edges 3`(root cwd/권한 경로), 종료 **2026-11-19T06:17:45.637Z**, [결과 원본](browser-edges-3.json). 승인1회만 사용했다. 초기 cookie name/path/domain/count1 metadata 정상→보류 상세 logout의 실제 `Network.loadingFailed(canceled=true)`→클릭 후 POST logout204·익명 session200·로그인 안내 준비→cookie0→다른 합성 계정의 활성 폼 로그인/본인 신청·현재 계정 이메일·cookie1을 확인했다. 메타데이터는 값 제외 즉시 투영/boolean만 남겼으며 쿠키값 수집·출력0.

보류했던 유효 admin DTO를 fulfill하려는 명령은 **이미 관측된 취소 이후 CDP에서 거절**됐다. 따라서 늦은 DTO를 실제 네트워크로 새 계정에 전달했다고 주장하지 않는다. 실제 취소 및 별도 frontend 세대 폐기 mock 증거와 함께, 새 계정 화면에 이전 신청자 이메일/이름·상세가 복원되지 않고 새 계정 본인 record만 표시됨을 확인했다. localStorage/sessionStorage0·URL query/fragment0·관측 민감 console/외부 HTTP0·interception handler 오류0. 기존 REAL4회차/앞3조건/HTTP/빌드 반복0. 자기 fixture cleanup·기존 baseline 보존·임시 프로필 삭제 PASS. **F08-QA-COOKIEPATH-01/F08-QA-LOGOUT-READY-01의 하네스 보완 검증 완료**, 제품 수정0·재실행0으로 종료했다.

서비스는 QA의 모든 요청/fixture/Chrome 종료 인계 뒤 각 소유자가 종료했다. backend PID88773/cwd 확인 후SIGTERM·session19315 종료·3001 listener 없음, frontend PID88754/cwd 확인 후SIGTERM1회·session69422 exit143·5174 listener 없음. 사용자3000/5173/9229 조작0.

최종 증거 대조에서는 [F06 QA의 세션/권한·logout/password 경합 및 DB 원자 제한](../F06/runs.md), [F17 QA의 Guard/복구 제한·상태/role/암호 경합·원자 제한](../F17/runs.md)을 공통 기반의 통과 증거로 재사용했다. F08의 변경 전용 actual/unit/Chrome 결과와 겹치는 성공 검사는 다시 실행하지 않았다. 감사 저장 실패/전체 rollback·DB 실패안전 일부는 unit/mock, 빈 목록/503은 CDP 합성, 실제 DB outage·감사쓰기 장애와 F08 모든100/IP30 조합은 미주입으로 유지한다. 이 구분을 보존한 승인 범위 내 AC01~10에는 남은 필수 QA 미완료가 없으며 root의 AC11 통합/사용량·공통 개선 기록 완료 후 기능 완료 판정 가능하다. 모든 보안 상황을 실제 장애로 전수 시험했다고 주장하지 않는다.

15:03KST 추가 승인 준비: `admin()`의 CDP cookie에 `path:'/api'`만 명시해 서버 설정과 맞췄다. `edges 2`는 앞3조건을 실행하지 않는 마지막 조건 전용 최소 분기다. 격리 test profile cookie의 name/path/domain만 즉시 투영해 세션 cookie 개수·허용 경로/도메인 boolean을 확인하며 cookie 값은 기록/출력하지 않는다. 주입 직후1개·로그아웃 후0개·다른 계정 로그인 후1개를 검사한다. 로그인 폼 활성/label·고정 단계·현재 native transport plain 호출·유효 late DTO·자기 fixture cleanup 경계를 정적 대조했고 `node --check qa/scripts/f08-browser.mjs` 구문 사전 확인 PASS(시나리오 실행0)다. 이번 소유 서비스는 backend3001 PID83126/session74164, frontend5174 PID83207/session2676, 양쪽 준비200이다. 두 번째 서비스 PID77817/77871은 각 소유자가 종료 확인한 뒤 이 서비스를 준비했다.

### 마지막 조건 누적2회차 — logout 완료 전 하네스 점검 실패

실제 명령 `node qa/scripts/f08-browser.mjs edges 2`(root cwd/권한 경로), 종료 **2026-11-19T06:05:53.925Z**, [결과](browser-edges-2.json). 승인한 마지막 조건만1회 실행했다. 최초에 주입한 cookie name/path/domain/count1 metadata 점검 PASS, 보류 상세 logout 시 실제 request 취소event 관측. 이어 UI currentUser=false라는 조건만 기다린 직후 cookie0 검사가 실패했다. **다른 계정 로그인·late DTO fulfill 단계에는 도달하지 않았다.** 다른3성공조건/REAL/HTTP/빌드/제품source/설치/schema/dev 추가 실행0. fixture cleanup·기존 baseline 보존·Chrome 프로필 삭제 PASS. 추가 승인 없이 하네스 수정/재실행하지 않았다.

**F08-QA-LOGOUT-READY-01**: frontend SessionController.logout는 `auth:null,busy:true,ready:false`를 먼저 알린 후 POST/logout 응답과 익명 session refresh를 기다린다. 이 순서에서 `.current-user` 소멸과 조회 request 취소는 **로그아웃 시작**의 신호이므로 서버204/브라우저 cookie 반영/익명 session 준비 완료의 증거가 아니다. 이번 CDP response 배열에는 실패 시점까지 auth204가 없었고 cookie0 assertion이 먼저 실행됐다. backend 소유자가 읽은 기존 고정 로그에는06:05:53.820 admin/:id GET200→53.834 logoutPOST204(duration7.77ms) 뒤 요청0으로 확인된다. 서버204 완료는 확인되지만 브라우저 응답 수신/cookie 반영 시각을 이 로그만으로 단정하지 않는다. 제품 logout/경로 정책 결함으로 판정하지 않는다.

이 두 번째 실패 당시 제안은 logout 클릭 전 응답 index 뒤 auth204·익명 로그인 UI 준비 완료를 기다리고 기존 cookie0/새계정·유효 late DTO/취소·저장소0 기대값을 유지하는 최소 QA 보완이었다.15:15KST 사용자 승인 뒤 위 누적3회차에 반영해 PASS했다. 실패 당시 중단/추가 승인 절차를 생략한 것으로 표시하지 않는다.

서비스 소유자에게 cleanup/요청/프로필 종료를 알리고 종료를 요청했다. frontend는 PID83207/cwd 확인 후SIGTERM1회·session2676 exit143·5174 listener 없음을 확인해 종료했다. backend도 PID83126 명령/cwd 확인 후SIGTERM·session74164 종료·3001 listener 없음을 확인했다. 두 종료는 각 소유자 보고 근거이며 QA의 재시작/종료 조작0. 민감 cookie값/본문/스크린샷/HAR/클립보드 기록0.

14:51KST 승인 대상은 목록 GET 지연/합성 빈 DTO의 로딩·빈 안내, CDP 합성503/POST1회·DB불변, 별도 합성 운영자 세션 선결정 뒤 실제 stale409·최신반영, 보류 상세의 로그아웃/다른 합성 계정 로그인·실제 취소event/유효 늦은 DTO 미반영·영속저장0의 네 조건이다. 실제 DB 장애를 주입하거나 기존 가입 전체/HTTP/빌드를 반복하지 않는다. 기존 `edges` 분기만 최소 보완했으며 request/response DTO·fixture 소유권/baseline·순서·활성조건·고정 메시지를 정적 대조했다. 수신자 최소 수정 최종 source/기존 통과 증거는 재사용한다. 최초1회 실패 시 수정/재실행을 중단하고 원인·최소 조치·추가 횟수를 root에게 보고한다.

이번 서비스 준비 인계: backend API3001 PID77817/session17335/readiness200, frontend QA웹5174 PID77871/session35513/준비HTTP200. 각 소유자가 기존 명령으로 준비했으며 QA가 서버/source/build/migration/dev/설치를 변경하지 않았다. test15433의 소유 합성 fixture는 QA만 직렬 사용한다.

### 독립 edges 최초1회 — 3조건 통과·마지막 계정 전환 중단

실제 명령 `node qa/scripts/f08-browser.mjs edges 1`(저장소 root cwd, 알려진 권한 경로), 종료 **2026-11-19T05:55:34.045Z**, [결과 원본](browser-edges-1.json). 허용1회만 사용했으며 REAL/HTTP/빌드 재실행0, 자동 retry0. 소유 fixture 정리·기존 baseline 보존·임시 Chrome 프로필 삭제 PASS. source제품/DBschema/dev/의존성 변경0.

| 범위 | 판정·실제/합성 구분 |
| --- | --- |
| 목록 지연/빈 상태 | PASS. 실제 Chrome의 목록 GET를 CDP로 보류해 로딩 문구/새로고침 비활성·이전 상세 없음 확인, 합성 `{items:[],nextCursor:null}` 반환 후 빈 안내/목록0/새로고침 활성 확인. 실제 DB가 비었다는 증거가 아님 |
| POST503·재전송/성공 오인 | PASS. CDP 합성503 한 번 주입, 오류 문구·후속 실제 detail/history GET 최신 확인·POST1회·성공 문구0·자기 대상 DB 전체 inspect 불변 확인. 실제 DB 장애/감사 fault를 주입한 것이 아님 |
| 별도 세션 선결정/stale | PASS. 다른 합성 운영자·서로 다른 세션으로 먼저 반려200, 오래된 화면의 승인 POST는 실제409·POST1회. 최신 반려 사유/차수·충돌 안내·결정 폼 없음, DB REJECTED/version2/결정event 정확1개 |
| 상세 보류/계정전환/late | **FAIL·미완료**. CDP 상세 보류 후 로그아웃204·해당 request의 실제 `Network.loadingFailed(canceled=true)` 관측. 다른 합성 계정 로그인200까지 도달했지만 self/current·history401과 session401 발생, `/account-status` currentUser=false/authUncertain=true·기록0로 `wait-alternate-account-own-record` timeout. 이후 유효 late DTO fulfill 시도·이전 상세 없음/최종 저장소 검사는 미도달. 취소event 관측을 전체 계정전환 통과로 바꾸어 표시하지 않음 |

**F08-QA-COOKIEPATH-01(하네스 설정 불일치)**: frontend 소유자와 root의 정적 분석에서 `admin()`의 CDP `Network.setCookie`는 `url:web`/path 생략으로 루트 경로 cookie를 주입한 반면 서버 `AuthSecurity.options()`는 `path:'/api'`이며 set/clear 모두 같은 `/api` 범위를 사용함을 확인했다. 로그아웃으로 `/api` cookie만 지워진 뒤 새 로그인에서 `/api` 동명 cookie가 생기면 남은 루트 cookie와 중복될 수 있다. 서버 `cookie()`의 `seen.has(key)` 검사는 중복을 SESSION_INVALID401로 거절한다. 이는 보안 정책의 정상 방어와 일치한다. **실제 cookie 원문/메타데이터를 추가 수집하거나 새로 재현하지 않았으므로 중복 cookie 자체를 직접 관측했다고 주장하지 않는다.**

backend 소유자의 기존 고정 로그 읽기 증거는05:55:24.391 admin/:id GET200→24.401 logout204→24.407/24.506 session200→24.543 login200→24.563 본인 current/history401 SESSION_INVALID→24.569 session401 SESSION_INVALID다. logout 이후 늦은 admin/detail401은 로그에 없다. 따라서 앞서 제기한 “늦은401 응답이 새 cookie를 지움”은 확인된 원인이 아니며 이 가설은 철회한다. 서버 로그에는 cookie/응답헤더가 없고 값도 출력하지 않았다.8시간/30분/5분 만료·429가 실제 관측된 실패 원인도 아니다.

이 최초 실패 당시 최소 다음 조치는 QA cookie `path:'/api'` 명시와 마지막 조건 추가1회였고,15:03KST 승인 뒤 위 누적2회차에 반영했다. 기존3조건/REAL/HTTP/빌드 재실행0. 누적2회차의 새 하네스 준비조건 실패는 위 절에서 별도 증거로 기록했으며 현재 다음 추가 승인은 없다.

두 번째 QA웹5174는 frontend가 소유PID77871/cwd 확인 후 SIGTERM1회·session35513 exit143·listener 없음을 확인해 종료했다. edges 결과 반영 후 QA 문서 검사3회차 PASS(13개 산출물 후행 공백0/로컬 링크 누락0/코드 블록 짝 정상). 제품 검사를 반복하지 않았다.

추가 실행 전 정적 검토에서 QA의 `select` 대기함수에 email 인자가 inspect가 아닌 wait의 사용하지 않는 인자로 전달된 오류를 발견해 바로잡았다(기존 실패3회는 해당 지점 이전에 중단되어 영향 없음). 상태 필터의 일반 문구와 결정 결과를 혼동하지 않게 반려/승인 후 대기를 서버 결정 성공 메시지로 특정했고, 원래 업무 assertion을 유지했다. 입력란 label/활성 상태·두 단계 확인·최종 source의 정확한 고정 문구·프로필 payload/fixture·최소 DTO/세션 전이와 selector를 대조했다. 사용자 승인 전4회차 실행0, 성공 HTTP 재실행0이다.

QA 최종 인계 판단: 실제 Chrome 핵심 흐름·dev·사용자 IntelliJ 확인과 독립 빈/오류/stale3조건, 마지막 계정전환·late3회차까지 모두 해당 승인 범위에서 통과했다. root의 AC11 최종 인계를 회수해 **F08 완료·필수 미완료0·제품 결함0**으로 판정한다. 실제/합성/모의·미주입 범위는 본 원본대로 유지하며 통과한 범위는 반복하지 않는다.

root 최종 인계: usage finish는2026-11-19T06:21:08Z에1회 완료했고 비추적 `.cache/usage/F08/analysis.md`에 역할별6개 등록 구간·root 잠정/등록 전 누락/총합 보류와 실제 재시도 원인·개선을 기록했다. 사용량 수치/원문을 이 문서에 복사하지 않았다. [공통 개선 기록](../../../docs/lessons-learned.md)의 F08-QA-COOKIE-01과 [QA Workflow](../../../workflows/qa-feature.md)에 native fetch receiver·cookie 경로·HTTP 완료 전제 예방을 반영했고 [계획](../../../docs/plans/PLAN-011-F08-membership-review.md)·체크리스트·README의 완료/다음F09 안내를 갱신했다는 root 인계를 근거로 한다. 이 최종 문서 반영에서 source/새검증/빌드/DB/사용량 수집 실행0·추가 원본 검사 반복0. QA API3001·웹5174 종료 확인 유지, Git commit/push0이며 push는 별도 사용자 승인 대상이다.

QA 문서 자체 검사는 최초 원본1회 PASS, 추가 승인/4회차 결과 반영 후2회차 PASS였다. 당시12개 QA 산출물의 후행 공백0·본 원본 로컬 링크 누락0·코드 블록 짝 정상. 관련 문서/결과 변경을 반영하기 위한 두 번째 확인이며 통과한 제품 검사를 반복한 것이 아니다. backend 소유자에게 모든 QA 요청/fixture/Chrome이 종료되어 API3001이 더 필요 없음을 인계했다.

backend API3001 종료 책임은 backend, QA웹5174 종료 책임은 frontend다. QA는 서비스를 종료하지 않았다. 사용자 “IntelliJ 수동 확인을 완료하였습니다.” 보고를 근거로 수동 확인 대기를 해제했다. 이 문서 반영 과정의 source/test/브라우저/서버/DB 추가 실행0이며 기존 dev·Chrome4회차 통과 증거를 재사용했다. 실제 공간/예약·Google·Slack·메일 소유 인증·최종 회사 방침은 이번 검증 완료 주장에 포함하지 않는다. Git commit/push0.

첫 QA 종료 소유자 인계 반영: [backend 인계](../../../backend/docs/f08-membership-review.md)와 `backend/.cache/F08/verification.json`의 devApplied=true에 따라 위 dev migration 결과를 재사용했다. backend의 실제1회 실행이며 새 QA 실행/회차로 중복 계산하지 않는다. API3001은 backend가 소유PID78971에 SIGTERM 후 listener 없음을 확인해 종료했다. [frontend 인계](../../../frontend/docs/f08-verification.md)에 따라 QA웹5174도 frontend가 소유PID53600 SIGTERM 종료를 확인했다. 당시 QA의 source 수정·통과 검사/브라우저 추가 실행0. 사용자3000/5173/9229 조작0. 이후 별도 승인으로 준비한 두 번째 QA 서비스와 edge 결과는 위에 따로 기록했다.

검증된 예방 교훈을 root에 전달했다: 브라우저 기본 native 함수의 receiver 차이는 arrow mock만으로 검증되지 않으므로 실제 transport 경계를 확인한다. 실패 증거는 input helper의 마지막 라벨에 의존하지 않고 대기하는 요청/화면 조건의 고정 단계·HTTP상태를 첫 실행부터 분리한다. 계약과 다른 실패 기대값을 바꾸기 전 계약/소유권 필터를 읽기 증거로 남긴다. 미확정 운영/보존 정책을 QA 결과로 확정하지 않는다.
