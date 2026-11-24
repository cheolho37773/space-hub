# F16 독립 QA 누적 원본

**최신 판정(2026-11-24): AC10 사용자보고 PASS를 포함해 F16 전체 완료다. 독립 API 3그룹 각 첫PASS·UI 첫자동3 checkpoint PASS, 직접 시각검토 결함은 최소 scopedCSS 수정 후 UI 누적2차 영향검증 PASS로 해소했다. dev 최초적용/보존 PASS·소유3001/5174 종료 완료이며 필수 미완료0이다. 성공 범위 추가 실행0·UI01/OPS04 별도 대기를 유지한다.**

기준 [PLAN-019 v1.2](../../../docs/plans/PLAN-019-F16-account-and-sessions.md)·[API 계약](../../../docs/contracts/F16-account-api.md). 2026-11-24 사용자 **“PLAN-019 v1.2 승인 합니다.”** 전체 승인 후 root가 backend/frontend 최종 PASS·source 동결을 확인하고 독립 QA를 인계했다. 담당은 기존 GPT-6.1 Sol high/qa_f08 단일 작성자이며 qa/**만 수정한다. 별도 계측은 OPS04 충돌로 root가 관리하고 QA 수집0·Git0이다.

## 한도·환경·재사용

각 동일 scope는 최초 실패 포함 최대3회·자동 retry0·성공 즉시 종료, 4차 전 사용자 추가 승인이 필요하다. product source/dist를 직접 수정하지 않는다. 실제 API는 owner 공개 createGoogleAuthFixture/startApi({port:0,sink})·소유 test15433·실 Nest/PostgreSQL이며 fixture별 난수 HMAC으로 예산만 격리하고 실제 한도/전역 counter를 바꾸지 않는다. fixture는 그룹별 하나씩 직렬·finally close/baseline으로 정리한다. ordinary API3001/PID11971(wrapper11969)은 backend 소유이며 QA가 관리하지 않는다. dev15432/실제Google/실사용자/실.env 값 접근0이다.

- [backend 근거](../../../backend/docs/f16-account.md): generate/build/선택3(test F16 2+공유 입력1)/test migration/최소HTTP 각각 첫1PASS·실패0. migration 2026-11-24T05:23:17.210Z, HTTP 05:24:20.668Z. profile 증가/no-op/stale-no-op·읽기 idle/두epoch 보존·최소DTO/정상서명페이지·others count/타인204/no-audit·현재/전체4쿠키삭제/bootstrap/newlogin·Google MFA family/방법/최초absolute 보존과 fresh 쓰기를 재사용한다. 기존 정상/서명/F11/F15/F17 전체 재실행0.
- frontend root 인계: type 첫1PASS·선택11개 첫1PASS·build 첫1PASS(123 modules). 실제 DOM/서비스 최종 인계 후 최소 UI를 연결한다.

## 독립 API 준비·최초 실행 계획

[실행기](../../scripts/f16-api.mjs)는 `node qa/scripts/f16-api.mjs 1 profile|actors|families`로 각 scope를 명시한다. 기존 성공 권한 경로(require_escalated)를 사용하며 별도 구문검사/중복 smoke를 추가하지 않는다. 원문 password/email/cookie/OTP/recovery/temporary 값은 메모리 guard에만 두고 고정 단계·status/code·boolean만 저장한다. 실패 예외/응답 전체 출력0이다.

| scope | 추가 가치·정적 대조 |
| --- | --- |
| profile | 실제 GET profileVersion으로 동시PATCH 2개→정확1승자/409·이력/버전1, 타인cursor/변조400. cursor TTL은 계약에 없으므로 임의 만료정책을 기대하지 않음 |
| actors | initial auth/MFA/CSRF/quota 완료 gate 뒤 상태/role·현재family만료/선택철회/F11 초기화→final SESSION_INVALID·profile 무변경, 유효 F11 제한·RECOVERY_ONLY 본인 account 차단 |
| families | 조회한 family를 유지한 MFA회전 뒤 final종료, 실제 동시 회전/종료와 새login/전체종료·결과 불변식. gate는 PG잠금대기 증거가 아니며 Promise.all은 정확 DB 선후관측으로 확대하지 않음 |

GET 읽기100/쓰기 user·IP20 공유 예산 아래로 요청을 합산하고 quota 소진검사는 하지 않는다. 빈 DELETE/204와 body없는 GET, revoke-all `{}`/204, old cookie 보호API401과 session200익명을 구분했다. create가 profile을 보완하므로 version1을 가정하지 않는다. helper accountState의 timeValidNonrevoked는 epoch포함 인증결과가 아니므로 실제 me 응답과 함께 판정한다.

## 독립 API 실제 결과 · 각 최초1회 PASS

실행은 기존 require_escalated 경로·자동 retry0이며 모두 exit0·소유 cleanup/baseline PASS 후 종료했다. 개발 통과 범위나 다른 독립 scope를 반복하지 않았다.

| 명령 | 시각(2026-11-24 UTC)·근거 | 결과 |
| --- | --- | --- |
| `node qa/scripts/f16-api.mjs 1 profile` | 05:49:24.029Z ·[JSON](api-profile-1.json) | 동시PATCH 정확1승자/409·profileVersion/이력1, 타인/변조cursor400 PASS |
| `node qa/scripts/f16-api.mjs 1 actors` | 05:49:40.594Z ·[JSON](api-actors-1.json) | initial gate 뒤 상태/role·만료/철회/F11 최종401·profile무변경, 유효 F11 제한/RECOVERY_ONLY account 차단 PASS |
| `node qa/scripts/f16-api.mjs 1 families` | 05:50:02.230Z ·[JSON](api-families-1.json) | 조회한family 회전뒤 새행까지철회, 실제 동시회전/종료에서 verify401·target잔존0, 새login/전체종료후 새family1·me200/old401 PASS |

account 읽기/쓰기는 scope별5/2·12/9·2/3이며 실제 공유IP 읽기100/쓰기20보다 작다. 로그 고정schema/원문 guard PASS·quota소진0이다. gate는 initial 완료 후 finaltx 전의 owner test hook이며 PG wait는 아니다. 실제 두 경합은 요청을 함께 시작하고 결과·DB메타·me를 확인했으며 정확한 lock 선후는 관측하지 않았다. 만료family 메타에는 epoch 판정이 없어 실제 보호API 결과와 함께 판단했다.

## UI 최초 실행 준비

[frontend 최종 인계](../../../frontend/docs/f16-account.md), 실제 AccountPages/controller·AuthState decoder를 읽어 [실행기](../../scripts/f16-browser.mjs)와 [순수 DTO](../../fixtures/f16-preview.mjs)를 연결했다. 소유5174 PID18982/exec28426·최초준비GET/account200이며 사용자 포트 불간섭이다. `node qa/scripts/f16-browser.mjs 1`로 workflow/errors/late 첫 묶음을 실행한다. 각 분기viewport1440×960/폼ready·고유활성selector·빈204·readonly session성공이름갱신·logout204/익명준비·최소필드/CSRF를 대조했다.

실제품 Chrome+전체 API 대역이며 모든 Request를 가로채 동일origin 정적GET/HEAD만 전송한다. API는 전부 합성·미등록fail closed, 외부/비API쓰기 전송전차단·실API/DB쓰기0·격리profile이다. 최초 로딩과 빈목록, current페이지밖요약, profile성공/409/503 재전송0·서버count/선택·전체종료확인focus, stale운영자읽기·Google전용링크·F11/RECOVERY privacy, 실제취소/계정전환/storage0을 확인한다. 다른 정상 보안suite는 반복하지 않는다. PNG최대2는 기본합성화면1440/360·email가림·입력/secret0 guard 후 촬영하고 직접 확인한다.

당시 준비 단계에서는 dev 적용/IntelliJ 수용을 후속 root 인계로 기다렸다. 이후 적용·사용자 수용 결과는 최신 판정과 아래 이력에 반영한다. UI01/OPS04 별도 상태는 유지한다.

## UI 누적2 · CSS 영향만 PASS·성공 종료

frontend는 F16 페이지 안 `.application-fields`를 전체폭 단일 grid로, 직접 div를128px label/잔여value로 수정하고480px이하에서 label/value를 세로배치했다. 공통스타일·JSX·이벤트·API·DTO는 변경하지 않았다. sourceCSS 인계 후 `node qa/scripts/f16-browser.mjs 2 layout`을 require_escalated 경로로 단1회 실행했다. [결과](browser-layout-2.json)·2026-11-24T05:57:20.006Z·exit0 PASS·자동 retry0이다. type/test/build/기존UI3 checkpoint/API를 반복하지 않았다.

1440의 외곽 카드top차0px·모든 정보행 카드폭 사용·email label/name value각1줄·값폭363px,360의 자연stack/값폭278px·각1줄·가로overflow0을 확인했다. [수정 후1440](../../artifacts/F16/account-v2-1440.png)·[수정 후360](../../artifacts/F16/account-v2-360.png)를 직접 view_image로 검토해 잘못된82px 내부열 줄바꿈이 제거되고 label/value 구분과 반응형 배치를 확인했다. 두 PNG는 합성·email가림·입력/secret0이며 기존1차 PNG는 보존했다. 최초 시각FAIL→소유자 최소CSS수정→영향2차PASS의 같은 누적회차로 종료한다. 3차는 미실행이다.

교훈 제안: 카드 바깥top·가로overflow만으로 내부정보 가독성을 판정하지 않는다. 공통 grid를 재사용할 때 실제 직접자식이 dt/dd인지 div인지 정적 대조하고, 대표이미지의label/value폭을 직접 확인한다. 이 원인·해소는 실제 시각/geometry 근거로 확인했고 공통 교훈/Workflow 수정은 root 담당이다.

## AC 통합 판정·남은 사용자 단계

| AC | 판정·근거와 범위 |
| --- | --- |
| AC01 | PASS · 개발 memberText/추가필드/입력 정책·실profile수정 재사용, 독립 동시수정·UI exact name/빈department=null·email편집0 추가. 과거심사 snapshot은 account서비스가User name/department만갱신하는 소스·보존근거와 구분 |
| AC02 | PASS · 실동시PATCH 정확1승자/409·profile/event1·두epoch 유지. no-op/stale-no-op·MFA/기한 보존은 개발 첫PASS 재사용 |
| AC03 | PASS · 개발 최소DTO/유효family/안정페이지·읽기idle불연장 재사용, 독립 actor별cursor400/변조400·UI current페이지밖요약 추가. cursor TTL은 계약에 없음 |
| AC04 | PASS · 조회했던family가회전뒤생긴행까지종료·old/new me401·실동시회전/종료후잔존0. Google방법/최초absolute·타인/없음/종료204는 개발 첫PASS 재사용 |
| AC05 | PASS · 실동시 새login/전체종료후새family/me일치·기존actor401, others현재/MFA유지·현재/전체4쿠키정리/새bootstrap은 개발 근거 재사용. UI확인제목focus/다른항목DELETE204·서버others count·all후login 추가 |
| AC06 | PASS · initial완료 gate뒤상태/role·epoch/만료/철회/F11 최종401·profile무변경, 유효PASSWORD_CHANGE_ONLY/RECOVERY_ONLY read/write차단. profile과종료의공유최종actor 소스 대조, F15실변경을각account endpoint와전조합실경합한것으로확대하지 않음 |
| AC07 | PASS · 기존 F11/F15/F17 연결/제한 source·개발 선택 근거 재사용, UI stale운영자쓰기disabled/Google전용보안링크·제한privacy의accountAPI0/문의문구·링크0/미확정고지 확인. 전체F17·목적증명 suite 반복0 |
| AC08 | PASS · test migration·backfill/기존token·trigger/grants/보존 첫PASS 및 독립 fixture3개 cleanup/baseline PASS. dev 최초1회 적용/기존baseline·grants/CHECK·default/backfill·AccountEvent0 보존 PASS는 owner 인계 근거, dev probe NOT_RUN_DEV |
| AC09 | PASS · UI 첫3자동 checkpoint,1차시각FAIL은 최소CSS수정뒤 영향2차/직접PNG검토 PASS로 해소. 로딩/빈/오류·409/불확실/중복재시도0·실취소/다른계정/storage0·1440/360/Enter·확인focus |
| AC10 | PASS · 2026-11-24 사용자 “확인 하였습니다.” 보고. 직전 안내한 IntelliJ의 직접/Google·운영자MFA·정보수정·두브라우저 개별/다른전체/전체종료와 재로그인 범위의 사용자 수용 완료이며 agent 직접 관측 근거가 아님 |

### 사용자 수용 이력

독립 QA·dev 적용 완료 후에는 AC10 사용자 IntelliJ 수용을 기다렸다. 2026-11-24 root가 사용자 원문 **“확인 하였습니다.”**를 직전 F16 IntelliJ 수동확인 안내에 대한 수용 완료로 인계했다. 이에 AC10을 사용자보고 PASS로 회수하고 F16 전체 완료로 판정한다. agent가 실제 사용자 계정·Google 인증·두 브라우저 조작을 직접 관측하거나 자동 검증한 것으로 확대하지 않는다. 기존 시각FAIL/영향2PASS·실제 API와 모의 UI·late CDP 거절 한계와 누적회차는 그대로 보존한다. 이번 반영은 본 문서만 수정했으며 검사/서비스/DB/Git/추가 사용량 수집0·UI01/OPS04 별도 대기다.

API는 소유 실test PG/실제품 Nest이며 실제 Google은 아니다. 이번 API 흐름에서 새 Google protocol검사는 하지 않고 개발자 합성서명·MFA회전 근거를 재사용했다. UI는 실제품 Chrome+전체 API 대역이므로 실서버 audit/CSRF/cookie경로/기한 보존의 추가 실관측으로 확대하지 않는다. API 메모리 cookie client는 실제 Chrome의path/expiry를 강제하지 않는다. 늦은 응답2건은 실제 Network취소 뒤 CDP fulfill거절이므로 late DTO가DOM에도달한검사가 아니다. exact DB잠금선후/PGwait도 관측하지 않은 범위를 명시한다.

산출물은 `qa/scripts/f16-api.mjs`, `f16-browser.mjs`, `qa/fixtures/f16-preview.mjs`, 본 원본/API3 JSON/UI2 JSON/원래PNG2+수정PNG2다. QA fixture/임의API/Chrome/profile/요청은 모두 종료·정리했고 baseline3PASS다. 소유 ordinary3001/QA5174 사용종료를 owners/root에 알렸으며 서비스 종료 관측은 후속 owner 인계로만 기록한다. root가 dev최초보존 적용을 조율한다. 제품/서비스/DB/원본로그·성공검사 추가 실행0·Git/새수집0·OPS04 정량충돌/UI01 별도 상태 유지다.

### 소유 서비스 정리 인계

frontend owner가 소유 PID18982의 node Vite --mode qa/cwd/frontend/listener를 재확인한 뒤 SIGTERM1회 정상종료했고 exec28426 exit143·5174 listener 없음을 인계했다. 사용자5173 불간섭·제품/검사/HTTP 추가0이다. backend owner도 ordinary3001 PID11971/부모11969/cwd/명령 재확인 뒤 wrapper SIGTERM 정상종료·listener 없음(exit1/output0)을 인계했다. 의도한 자식 SIGTERM에 따른 wrapper exit1이며 제품 검증 실패가 아니다. 이 종료는 owner 관측 근거이며 QA가 다른 역할 서비스를 관리하지 않았다.

### dev 최초1회 적용·보존 인계

root 요청으로 backend owner가 수행한 `node scripts/f16-migration-check.mjs dev`는 2026-11-24T05:58:32.285Z 최초1회 PASS/exit0다. [backend 인계](../../../backend/docs/f16-account.md)와 backend/.cache/F16/migration-dev-1.log를 근거로 기존자료/두버전·credential/MFA/identity/session·심사/이력/grants/CHECK/F01F02/bootstrap 보존, profileVersion1/family=row.id·신규 AccountEvent0 및 dev probe NOT_RUN_DEV를 회수했다. 사용자3000/9229 listener 없음도 owner/root 인계 근거다. QA가 같은 실행을 신규 회차로 중복 집계하거나 실제 dev DB를 검증한 것으로 표시하지 않는다. 이 적용 인계 당시에는 사용자 IntelliJ 수용 AC10만 대기했다. 이후 사용자보고 수용 결과는 위 최신 판정에 반영했으며 새 검사/서비스/DB/로그 재조회0이다.

## UI 누적1 이력 · 자동3 checkpoint PASS / 직접 시각 검토 FAIL

`node qa/scripts/f16-browser.mjs 1` ·2026-11-24T05:54:09.503Z·exit0, [JSON](browser-all-1.json). workflow/errors/late 각 첫PASS·자동 retry0이다. 실제 portable Enter로 편집form을 열고 exact PATCH/null부서·추가 readonly session1회/헤더이름갱신, body없는DELETE/204·확인제목focus·서버count3·전체종료bootstrap/login을 확인했다. current없는페이지요약/로딩·빈·읽기오류분리,409/503명시조회·자동재전송0, fresh만료운영자읽기/쓰기disabled·Google전용비밀번호링크0·F11/RECOVERY privacy에서accountAPI0도PASS다. 실제 profile/sessions취소 뒤logout204/익명ready/다른계정·이전이름/편집/storage0을확인했다. latefulfill은두경우모두 REJECTED_AFTER_CANCEL이며 DOM에도달한late generation검사로확대하지 않는다.

전체API대역·실제서버쓰기/외부Google0·미등록/외부차단대상발생0·fixture오류0, Chrome/profile정리완료다. 측정은1440cardtop차0px/overflow0,360자연stack/overflow0이었다. 그러나 [1440 PNG](../../artifacts/F16/account-1440.png)와 [360 PNG](../../artifacts/F16/account-360.png)를 직접 view_image로 검토해 **AC09 시각결함**을 발견했다. 기본정보이메일제목 마지막글자와 합성이름이1440에서도좁게줄바꿈되고값이왼쪽82px에몰렸다. capture는합성자료·email가림·입력/secretpane0 guard후생성했으며A1을덮어쓰지않는다.

원인: AccountPages의 dl.application-fields 안 div(dt/dd묶음)가공통 styles.css의82px/잔여열grid 직접자식이돼첫div전체가82px만사용한다. 기대는각정보행이카드폭을쓰며label/value를구분하는것이다. frontend/root에최소F16 scopedCSS수정을요청했고root가인계후레이아웃영향만누적2차를지시했다. 기능/API/type/test/build/자동3 checkpoint는반복하지않는다. 최종소스인계전실행0이며준비명령은 `node qa/scripts/f16-browser.mjs 2 layout`이다. 1440/360 row폭·label/value줄바꿈·카드top/stack/overflow와새PNG2개만확인한다. 기존UI1 자동PASS와시각FAIL은한회차의구분된결과이며새scope로회차를초기화하지않는다.
