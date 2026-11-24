# F18 독립 QA 누적 원본

**최신 판정(2026-11-24): AC10 사용자보고 PASS를 포함해 F18 전체 완료다. 독립 API3그룹 각 최초1회 PASS·UI 누적2차 미완료범위/배지영향 PASS로 성공종료했다. 시간경계 결함과 배지 시각결함은 각 소유자 최소수정·검증으로 해소했고, 첫 UI 입력assert 원인은 미확정 이력으로 보존한다. dev 최초적용/보존 PASS·소유3001/5174 종료 완료이며 필수 미완료0이다. 성공범위 추가 실행0·UI01/OPS04 별도 대기를 유지한다.**

기준 [PLAN-020 v1.0](../../../docs/plans/PLAN-020-F18-buildings.md)·[API v1.0](../../../docs/contracts/F18-buildings-api.md). 2026-11-24 사용자 **“PLAN-020 v1.0 승인합니다.”** 전체 승인 후 backend/frontend 직렬 최종 동결·root QA gate를 인계받았다. 기존 qa_f08/GPT-6.1 Sol high·qa/** 단일 작성자다. 같은 범위 최초실패 포함3회·자동retry0·첫성공종료,4차전 사용자 추가승인을 따른다. Git/새사용량수집/사용자프로세스/실.env·실Google0, dev는 QA 후 owner/root 조율이다.

## 개발 근거 재사용·시간 경계 발견

구버전 build1에 대한 시간경계 공격의 실제 실행/재현은0이다. 발견은정적제어흐름근거이고,owner의실PG시간경계실행은최소복구뒤 build2에서거절/rollback을확인한검사다. 최초503도수정전우회성공이아닌합성준비시간초과로구분한다.

- [backend 최종 인계](../../../backend/docs/f18-buildings.md): generate1PASS/build최종2PASS·선택3개1PASS·testmigration1PASS(07:17:05.565Z)·최소HTTP1PASS(07:17:38.117Z). 기본 profile/기한·세version 불변·정상등록/수정/no-op/stale·상태/사유/이력·최소DTO/no-store·literal검색/정상페이지·일반/MFA전/대기거절·비활성공통경계/복구·보존/권한은 재사용한다. 기존 서명/F16 suite 반복0.
- QA 정적검토에서 Building 잠금 대기 후 시각 경과의 최종 actor/fresh 재검사 누락 경로를 전달했다(실QA 재현 전 source 근거). backend가 대상 잠금 후 no-op 포함 actor 재검사 및 변경Event 후 commit직전 재검사를 보완해 build2PASS했다. 소유 시간경계 검사는 최초2.5초 합성기한이 DB statement/query2초를 넘어 IDLE 첫case503으로 FAIL했다. timeout 완화 없이 helper기한만1초로 바꾼 동일2차가07:25:33.424Z PASS: 실PGwait 뒤 IDLE수정401/ABSOLUTE no-op401/RECENT전이403·Building/Event불변, UNIQUE대기생성403/원자rollback·cleanupbaseline. 이 scope는 성공종료·QA 중복실행0이다.
- [frontend 인계](../../../frontend/docs/f18-buildings.md): type1PASS/선택10개1PASS, Asia/Seoul 표시1곳 보완 후 UTC SSR UI파일만2PASS·build2PASS(125modules), controller9개 재실행0. SSR/메모리transport이며 실제시각/DB와구분한다.

## 독립 실행 준비

[API 실행기](../../scripts/f18-api.mjs)는 `node qa/scripts/f18-api.mjs 1 races|actors|isolation`으로 scope를 명시한다. owner 공개 createBuildingFixture·startApi({port:0,sink})·실Nest/testPG15433/합성RS256을 사용하고 fixture별난수HMAC·그룹1개직렬·요청/hold완료뒤Event→Building→actor cleanup/baseline을 따른다. 모든 성공명은 name()의F18 prefix/100자내로 유지하며 F12 namespace와혼동하지않는다. 원문PII/주소/사유/password/OTP/cookie/code는메모리·boolean guard만사용하고 고정stage/status/code로기록한다. 예상쓰기IP20미만·quota소진/전역counter삭제0이다.

| scope | 최소 추가 가치 |
| --- | --- |
| races | 서로다른운영자의정규화동명동시등록1승자201/409, 동시같은key이름변경1승자·실패부분변경0, 수정/전이같은version1승자200/409·version/Event1 |
| actors | initial인증/MFA/CSRF/quota뒤 testgate에서정지/role/세션철회/F11변경→최종거절·건물/감사0, 유효F11/RECOVERY차단·실합성서명Google운영자MFA생성. gate는PGwait아님 |
| isolation | actor/read종류/q/status/건물별cursor오용400, 일반최소DTO·평문사유정규화/관리snapshot0, actualFOR SHARE→비활성화PGwait관측→해제/변경뒤공통경계거절. 실예약생성/충돌검사아님 |

실wait관측은1.2초이내poll+즉시해제로기존DB2초timeout보다짧게하고 만료시간경계는반복하지않는다. 생성201/변경200/UUID·body메서드를실계약과대조했다. 일반3001/PID69033(wrapper69031)/session61892와웹5174/PID74767/exec62648은각owner소유이며QA기동종료0이다. 기존loopback권한맥락(require_escalated)으로실행하며별도smoke/문법검사추가0이다.

## 독립 API 실제 결과 · 각 최초1회 PASS

기존 require_escalated 경로로 각 명령을1회 실행했고 모두exit0·자동retry0·그룹별소유cleanup/baseline PASS 뒤성공종료했다. API3개scope·fixture3개직렬이며 기존시간경계/최소HTTP를반복하지않았다.

| 명령 | 시각(2026-11-24 UTC)·근거 | 결과 |
| --- | --- | --- |
| `node qa/scripts/f18-api.mjs 1 races` | 07:45:23.361Z ·[JSON](api-races-1.json) | 동명이름동시등록201/409·이름변경200/409·수정/전이1승자버전/감사1·실패부분변경0 PASS |
| `node qa/scripts/f18-api.mjs 1 actors` | 07:45:48.334Z ·[JSON](api-actors-1.json) | initial뒤정지/role/철회/F11→최종401·건물감사0, 실합성Google운영자MFA생성·F11/RECOVERY최소유효요청차단 PASS |
| `node qa/scripts/f18-api.mjs 1 isolation` | 07:46:41.082Z ·[JSON](api-isolation-1.json) | actor/read종류/q/status/건물cursor400·사유trim/최소DTO·실FOR SHARE/PGwait→해제후비활성화/공통경계거절 PASS |

읽기/쓰기요청합산은scope별0/8·2/8·9/6이며IP20쓰기/100읽기를소진하지않았다. fixedschema·원문로그guard PASS다. initial testgate는PGwait로표시하지않고, isolation은실제blocker waiter bool을관측해1.2초내해제했다. races의동시요청은실제함께시작했으나정확한DB잠금선후를확정하지않는다. Google는실Nest/RS256/testPG+합성transport이며실Cloud아니다.

## UI 최초 실행 준비

[실행기](../../scripts/f18-browser.mjs)·[순수합성DTO](../../fixtures/f18-preview.mjs)를최종BuildingPages/controller/strictdecoder·실제라벨과대조했다. `node qa/scripts/f18-browser.mjs 1`로 workflow/errors/late 최초묶음을진행한다. 각탐색viewport1440×960·list/selected/busy·폼label/활성·생성201/변경200·readonlyauthbootstrap·logout204/익명ready·목적별단계를명시한다. 오류404의상세없음을정상준비완료로구분하고 Home/End키는focus·선택결과도확인한다.

등록/수정/필수사유두단계전이·4탭/이력첫GET와캐시재진입/명시refresh·평문HTML/긴텍스트·로딩빈오류409/503·일반DTO화면·staleMFA읽기·실취소/계정전환/저장0이추가범위다. 실제품Chrome+모든API합성으로전Request가로채기·동일origin정적GET/HEAD만전송·미등록API/외부/비API쓰기전차단이다. 기존서버/프로필/실계정무접근·실API/DB쓰기0이며PNG2개는합성상세기본화면1440/360·email가림·입력/사유/secret0 guard 후직접검토한다.

dev/IntelliJ수용대기다. UI01/OPS04별도대기·독립정량충돌/root관리·QA수집0을유지한다.

## UI 누적1 · 입력 관측 FAIL / 배지 시각 FAIL

`node qa/scripts/f18-browser.mjs 1` ·2026-11-24T07:51:15.631Z·exit1, [결과](browser-all-1.json). 로딩·긴텍스트 geometry·4탭/이력첫GET·캐시/refresh·평문·PATCH·필수사유두단계전이까지 단언을 통과한 뒤 새 등록의 `fill-insert-name`에서 CDP입력 후 즉시value일치 boolean이실패했다. 생성POST와errors/late는미도달이다. CDP예외/timeout0·fixtureFault0이며 처음대기/표시활성label/focus/select는통과했다. 삽입된실제값·이벤트/노드교체·commit프레임차이는1차에관측하지않아제품원인을확정하지않는다. 입력원문/DOMdump0·자동재실행0이다.

별도로 [1440 PNG](../../artifacts/F18/building-1-1440.png)·[360 PNG](../../artifacts/F18/building-1-360.png)를직접 view_image로검토했다. top차0/정보행폭/모바일stack·overflow0은정상이지만 긴이름옆운영중badge가글자별세로분해됐다. 원인은F18 flex행의badge shrink/nowrap부재이며 frontend가F18직계badge의flex:0 0 auto/nowrap과이름wrapper min-width0만보완했다. 공통CSS/JSX/API/타입/build검사반복0이다. 첫PNG는덮어쓰지않는다.

frontend 읽기진단상 name Input은controlled/type text·mount1회autofocus·onChange외초기화/key교체없음이며제품입력결함미확정이다. root지시에따라2차는 `node qa/scripts/f18-browser.mjs 2 remaining`으로기존통과4탭/PATCH/전이/API/geometry를재실행하지않고미완료create/errors/late와수정badge폭만확인한다. 입력은한번만삽입하고즉시/두프레임후/최대1초값반영을동일기대값으로관측하며connected/active/disabled/type/stable-node/input-event/길이만기록한다. 재입력/fallback0이다. 생성허용필드검사는전역status검색필터와혼동하지않도록생성form안으로한정했다(수용조건약화아님). badge만새2차PNG로증거를남기고원래카드top/정보폭은1차근거를재사용한다. 동일UI누적회차2이며범위이름으로초기화하지않는다.

## UI 누적2 · 남은 범위와 배지 영향 PASS

`node qa/scripts/f18-browser.mjs 2 remaining` ·2026-11-24T07:56:04.373Z·exit0, [결과](browser-remaining-2.json). 미완료 등록201·정확생성필드/자동retry0, 빈/읽기503/404 구분·이력실패→명시refresh빈/오류해소·version409재조회/쓰기503불확실·stale운영자읽기/쓰기disabled·일반최소화면을확인했다. 1차에통과한4탭/APG·이력첫GET/cache/refresh·평문·PATCH/두단계전이·기본카드top/정보폭/API3그룹은반복하지않았다. late가필요로한전이준비는기능재검증이아닌미완료지연쓰기의사전조건이다.

상세와상태쓰기 각각 실제 Network canceled를관측했고logout204/후속익명준비뒤다른합성회원로그인·관리사유/편집/이력0·local/sessionStorage0을확인했다. 두latefulfill은모두 **REJECTED_AFTER_CANCEL**로, late DTO를DOM까지전달한generation검사로확대하지않는다. 계정교체generation 자체는frontend개발선택근거와함께판정한다. 전API합성·외부/비API쓰기전송전차단·실API/DB쓰기0·fixture오류0이다.

수정배지1440/360 모두목록2개+상세1개가한줄/nowrap/flex-shrink0이며각폭69.36/80.70/69.36px로확인됐다. [배지영향1440](../../artifacts/F18/building-badge-2-1440.png)·[배지영향360](../../artifacts/F18/building-badge-2-360.png)는workspace영역만잘라원래PNG와별도보존했고직접 view_image로검토해글자세로분해해소를확인했다. 합성이름/합성주소만있고email가림·입력/사유/secret0 guard를적용했다. 지도/사진/외부요청/clipboard/HAR/trace0이다.

이름입력2차는삽입직후부터값일치였고두프레임후/최종도일치했다. connected/visible/enabled/type/focus/stable-node/input-event가모두정상이었으며입력1회였다. 따라서1차실패를controlledcommit 지연·autofocus·제품state 초기화중어느것으로확정할근거는없다. 관측보완후같은계약행위가통과했음을기록하고가설을검증된교훈으로만들지않는다. 배지축소는첫PNG·실제CSS·수정후한줄관측으로원인과해소를구분해확인했다. 3차 미실행·성공즉시종료다.

## 소유 서비스 정리·dev 인계

QA 종료 후 frontend owner가 PID74767/cwdfrontend/node Vite --mode qa/5174 listener 소유를 재확인하고 SIGTERM1회 종료했다. exec62648 exit143·5174 listener 없음은 owner 인계 근거다. 사용자5173/다른프로세스 불간섭·추가source/type/test/build/HTTP0이다. backend owner도 ordinary3001 PID69033/부모69031/cwd/명령 소유 재확인 후 wrapper SIGTERM 정상종료·3001 listener 없음(exit1/output0)을 인계했다. wrapper exit1은 의도한 자식 SIGTERM 종료이며 제품 검증 실패가 아니다. QA는 소유자 서비스의 시작·종료를 직접 수행하지 않았다.

root 요청의 `node scripts/f18-migration-check.mjs dev`는 2026-11-24T07:58:07.804Z 최초1회 PASS/exit0다. [backend 최종 인계](../../../backend/docs/f18-buildings.md)와 backend/.cache/F18/migration-dev-1.log 근거로 기존데이터/현재 version·family·credential/identity/MFA/session/이력·table/column grants/CHECK/trigger/F01F02/bootstrap 보존, 신규 Building/Event0·dev probe NOT_RUN_DEV·seed0을 회수했다. 사용자3000/9229 listener 없음도 owner/root 보고 근거다. QA 신규 실행 회차로 중복 계산하지 않으며 실제 dev DB를 직접 검증한 것으로 표시하지 않는다. AC10 사용자 수용은 root 요청 후 대기 중이고 추가 검사/서비스/DB/Git/수집0이다.

## AC 통합 판정·한계

| AC | 현재 판정·근거 |
| --- | --- |
| AC01 | PASS · 개발정책/코드포인트·allowlist/DB정규화근거+UIexact생성/수정·평문HTML/개행·시간대추가. 모든경계길이벡터는개발선택재사용 |
| AC02 | PASS · 실동시정규화이름등록/이름변경정확1승자·실패부분변경0. 비활성중복/DB제약은개발migration/HTTP재사용 |
| AC03 | PASS · 일반최소5필드/관리사유0·actor/read/filter/eventcursor격리, 유효F11/RECOVERY실차단. 일반/미승인/비활성없는404와no-store는개발첫PASS재사용 |
| AC04 | PASS · 실제합성서명Google운영자MFA뒤생성·일반관리거절/미완료MFA·fresh분리는개발근거. 기존idle/MFA/계정3version불변근거재사용, 실제Google아님 |
| AC05 | PASS · 실수정/전이동시1승자·버전감사1·사유trim/스냅샷0. no-op/stale/같은상태409·500자한계는개발재사용 |
| AC06 | PASS · actualFOR SHARE→비활성화실PGwait→해제후commit·공통상태거절. 가짜예약count0/예약행0이며UI미제공안내·코드로실예약완료확대0 |
| AC07 | PASS · initial뒤정지/role·epoch/철회/F11 최종401·건물감사0, owner시간경계2차의실wait뒤IDLE/ABSOLUTE/FRESH거절/UNIQUErollback재사용. gate와실PGwait구분 |
| AC08 | PASS · testmigration/보존·권한/unique/버전/사유제약 첫PASS·fixture3개baseline PASS. dev 최초1회 적용/현재기존값·권한·CHECK/trigger 보존·신규Building/Event0은owner/root 인계 근거, NOT_RUN_DEV·seed0 |
| AC09 | PASS · UI1부분통과·입력관측FAIL/배지시각FAIL 보존, 최소CSS/관측보완후미완료범위/배지2차PASS. 첫원인미확정·실취소뒤CDP거절한계유지 |
| AC10 | PASS · 2026-11-24 사용자 “확인하였습니다.” 보고. 직전 F18 IntelliJ 안내의 운영자등록/수정/중지·재개/사유이력·일반운영건물/비활성제외·접근제한 범위 사용자 수용 완료이며 agent 직접 관측 근거가 아님 |

### 사용자 수용 이력

독립 QA·dev 적용 후 AC10 수용을 기다렸고, 2026-11-24 root가 사용자 원문 **“확인하였습니다.”**를 직전 F18 IntelliJ 안내에 대한 수용 완료로 인계했다. 이에 AC10을 사용자보고 PASS로 회수하고 F18 전체 완료로 판정한다. agent가 실제 사용자 계정·IntelliJ 조작·운영자/일반 회원 흐름을 직접 관측하거나 자동화한 검사로 확대하지 않는다. 초기 입력 원인 미확정·시각FAIL→영향2PASS·구버전 시간공격 실제재현0·이전 대기 이력과 실제/대역 한계는 보존한다. 이번 반영은 본 문서만 수정했으며 코드/검사/서비스/DB/Git/수집0·UI01/OPS04 별도 대기를 유지한다.

실제API는test15433/실Nest/PostgreSQL·합성OIDC이고실GoogleCloud아니다. API메모리cookie client는브라우저path/expiry를강제하지않는다. UI는실제품Chrome+전체합성API로실서버audit/권한/CSRF/예약정합성통과를추가주장하지않는다. 공통예약상태검사는미래transaction 경계만이며실제예약구현은없다. 읽기idle/기한·기존보안전체통과근거는추가실행없이재사용했다.

산출물은 qa/scripts/f18-api.mjs·f18-browser.mjs·qa/fixtures/f18-preview.mjs·본원본/API3 JSON/UI2 JSON/최초PNG2+배지PNG2다. fixture3개/임의API/모든hold는close/baselinePASS, Chrome/profile/요청모두정리했다. QA사용종료를owners/root에인계해소유3001/5174정리를요청했으며종료관측은후속owner보고로분리한다. dev/사용자수용은root가조율한다. 제품/검사/원본로그재조회·타폴더쓰기·Git·새계측추가0이며 UI01/OPS04별도대기/정량충돌을유지한다.

개선인계: 잠금/UNIQUE대기뒤에도시각은흐르므로최종deadline을현재시각으로검사하고원자rollback해야한다(정적발견·owner실PG시간2차근거). 입력완료는CDP명령성공만으로확정하지말고값반영/이벤트/노드상태를고정관측하되첫실패원인을추정확정하지않는다. 긴이름과badge같은보조요소도실제PNG로확인하며바깥overflow/top통과만으로시각완료를대신하지않는다. 공통Workflow/교훈은root소유다.
