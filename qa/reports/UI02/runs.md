# UI02 독립 QA 누적 원본

## 최종 사용자 수용 · UI02 완료

2026-11-25 사용자 **“네 확인하였습니다.”**를 v1.3 계정 메뉴 로그아웃 최종 화면 확인에 대한 수용 완료로 root가 인계했다. **AC12 PASS · UI02 전체 완료**로 판정한다. 이 수용은 사용자 보고 근거이며 agent가 IntelliJ 화면을 직접 관측한 검사가 아니다. 기존 자동/시각 검증 결과와 누적 회차·실제 UI/API 대역의 한계는 그대로 유지한다. 이번 마감은 문서만 갱신했으며 테스트/스크린샷/서비스/명령 재실행·Git push0이다. CSRF01/UI01/OPS04 상태는 변경하지 않는다. 아래의 수용 대기 표기는 당시 이력이다.

## v1.3 로그아웃 팝업 통합 · 승인된 popup 누적4차

2026-11-25 사용자 **“승인 합니다.”**로 PLAN-021 v1.3의 로그아웃 팝업 이동과 기존 popup/header 누적3차 뒤 **추가1회(누적4차)** 검증을 승인했다. frontend의 type3/nav 선택3(1건) PASS와 기존 build2를 재사용한다. 외부 `.top-logout` 제거·열린 메뉴 링크 다음 마지막 `.account-menu-logout`만 변경됐으며 인증/불확실 로그아웃/테마 정책은 불변이다. 소유5174 PID20270/exec42678/cwdfrontend/Viteqa·ready67ms 인계, 별도 HTTP 준비0이다.

실행 명령은 `node qa/scripts/ui02-browser.mjs 4 popup menu-logout-only`다. 기존 실행기/합성 fixture의 한정 분기로 1440 Light·360 Dark 두 조건만 실행했다. 기존 인증10종/40route/테마 동기화/CSRF01·실API/DB/Google은 실행하지 않았다. 자동retry0·승인4차1회 성공 종료, 추가5차는 별도 승인 전 금지다.

2026-11-25T05:01:49.065Z · exit0 **PASS**, [실행 결과](popup-4.json). 두 조건 모두 닫힌 DOM/Tab 제외·외부 로그아웃0·팝업 링크 뒤 마지막 버튼1/구분선/높이44px·팝업 viewport 내/overflow0·현재 링크1을 확인했다. 실제 native Tab으로 마지막 버튼 초점/3px focus-visible, Escape 닫기/trigger 복귀를 확인한 뒤 데스크톱 Enter·모바일 Space의 trusted click이 각1회 발생했다. 합성 로그아웃 POST를 지연한 동안 메뉴 폐기/POST1을 관측하고, 대역204와 후속 익명 session/로그인 링크 준비 완료 후에도 POST1임을 확인했다. 이 결과는 실제 제품 UI와 CDP API 대역이며 실제 서버 세션 철회/CSRF 쿠키 동기화 검증은 아니다. 전송 전 API 가로채기·외부/비API쓰기 차단, fixtureFault0·realApiWrites0이다.

PNG 2장을 직접 `view_image`로 확인했다. 로그아웃이 링크 아래 구분선 뒤에 놓이고 초점 테두리가 보이며, 긴 이름/모바일 팝업의 줄바꿈과 수평 overflow0이 정상이다. 팝업 요약 이메일은 가렸고 배경 계정 본문의 주소는 `.invalid` 합성 데이터뿐이다. 실개인정보/입력 비밀/QR/OTP/복구코드는 없다. 이전 PNG를 덮어쓰지 않았다.

- [1440 Light](../../artifacts/UI02/menu-r4/menu-logout-1440-light.png)
- [360 Dark](../../artifacts/UI02/menu-r4/menu-logout-360-dark.png)

Chrome/profile/대역 요청을 모두 정리했다. frontend owner는 소유 PID20270의 cwd/frontend·Viteqa·5174 listener를 확인한 뒤 SIGTERM1회 정상 종료·exec42678 exit143·5174 listener 없음을 인계했다. 종료 관측은 owner 보고 근거이며 QA가 서버를 직접 관리하지 않았다. 사용자5173/3000/9229 불간섭·추가 검사/build/HTTP0이다. 변경 파일은 기존 `qa/scripts/ui02-browser.mjs`의 승인4차 한정 분기·본 원본·결과 JSON/새 PNG2이며 제품 코드 직접 수정0이다.

**최신 판정: v1.3 로그아웃 통합의 승인 popup/header 누적4차 단1회 PASS와 2026-11-25 사용자 보고 AC12 PASS를 합쳐 UI02 전체 완료로 판정한다. 기존 인증/테마/화면/불확실 로그아웃 근거를 재사용하며 필수 미완료0·추가 제품결함0이다. UI01/OPS04·CSRF01 잔여 경계는 별도로 유지한다. 추가5차/HTTP/DB/Git push/계측0이다.**

## 상단 간소화 후속 · popup 누적3차 PASS

2026-11-25 사용자 **“추천한 내용으로 수정해주세요.”** 요청과 [PLAN-021 §1 후속 설계](../../../docs/plans/PLAN-021-UI02-account-navigation.md)에 따라 frontend가계정trigger의시각email제거/원문접근이름유지·열릴때만전체이름/email요약·icon-only theme·44px/radius9/테두리간소화만보완했다. [frontend 후속 인계](../../../frontend/docs/ui02-account-navigation.md)의type2/nav영향test2(1건)/build2 PASS를재사용하며기존theme5건/40route·인증/CSRF01은반복하지않는다. 소유5174 PID95732/exec70346/cwdfrontend/Viteqa·ready66ms, 준비HTTP재검사0이다.

기존popup기능1/촬영2에이어 `node qa/scripts/ui02-browser.mjs 3 popup header-only`를**누적3차한정1회**로준비했다. 자동retry0·실패시수정/4차전root경유사용자승인으로중단한다. 실제최종AccountControls/ThemeSwitch·CSS직계구조와요약조건/라벨/title을대조했다. 각1440/360·light/dark에서긴이름원문/ellipsis·시각email0·접근이름유지·closed요약0/open전체요약wrap·currentaccount1·icon-only44×44·세버튼44px/radius9·투명triggerborder/부드러운logoutborder·hover/focus/Enter/Escape/outside를한정검증한다.

사진은새 qa/artifacts/UI02/header-r3/경로4개로상단/팝업영역만남기고기존사진을덮어쓰지않았다. full-name/email은마스킹전메모리boolean과폭을확인한뒤합성이메일만숨기고focus를그대로유지해촬영했다. 전API합성/외부쓰기전차단·backend/DB/Google/CSRF01/사용자포트/추가계측/Git0이다. 아래이전QA기록은그대로보존한다.

### 누적3차 실제 결과·원본 이미지

`node qa/scripts/ui02-browser.mjs 3 popup header-only` ·2026-11-25T03:31:19.248Z·exit0 PASS, [결과](popup-3.json). 자동retry0·단1회성공종료·popup 기본3회한도소진으로추가4차전사용자승인이필요하다. 이전인증/40route·테마동기화/초기paint/CSRF01검사는반복하지않았다.

1440/360×light/dark 네조건모두아이콘버튼44×44·세컨트롤높이44/곡률9px,시각이메일제거/접근이름의전체이름·이메일유지·긴이름원문/ellipsis·닫힌요약0/열린전체요약wrap·현재account링크1개·viewport/가로overflow0을확인했다. 실제hover상태와기존hover CSS, nativeTab으로trigger :focus-visible/3px outline, Enter/Space열림·Escape초점복귀·바깥theme버튼초점보존을검증했다. hover색상의새전면대비검사로확대하지않고기존토큰/색상PASS를재사용한다.

아래새PNG4개를모두 view_image로직접확인했다. 상단에서한줄이름만말줄임되고팝업에는긴전체이름이줄바꿈돼표시되며,icon-only theme·직접logout과focus가겹치지않는다. 이메일영역은촬영마스킹으로비어보이지만마스킹전에전체값/줄바꿈과영역폭을boolean으로확인했다. 촬영시blur0·입력/secret0·실제개인정보0이며새경로만사용했다.

- [후속 상단1440 · light](../../artifacts/UI02/header-r3/header-1440-light.png)
- [후속 상단1440 · dark](../../artifacts/UI02/header-r3/header-1440-dark.png)
- [후속 상단360 · light](../../artifacts/UI02/header-r3/header-360-light.png)
- [후속 상단360 · dark](../../artifacts/UI02/header-r3/header-360-dark.png)

상단 후속 변경으로 영향받은 AC01/02/04/06/07/08/11을 위 한정 범위에서 PASS로 회수했다. 나머지 기존 AC 근거/한계는 재사용하며 AC12 사용자 IntelliJ 수용 대기다. 모든 Chrome/profile/합성 API 요청을 정리했다. frontend owner는 소유 PID95732의 cwd/frontend·Viteqa·5174 listener를 확인한 뒤 SIGTERM 1회 정상 종료·exec70346 exit143·5174 listener 없음을 인계했다. 종료 상태는 owner 보고 근거이며 QA가 직접 서버를 관리하지 않았다. 사용자5173/3000/9229 불간섭, 추가 제품/검사/build/HTTP0이다. 추가 제품결함0·QA 제품 직접 수정0·후속4차/원래 scope 재실행0이다.

**v1.3 전 판정 이력: 사용자 추천안 상단 후속도 popup 누적3차 한정 PASS로 성공 종료했다. 기존 popup 기능1PASS/촬영2PASS·auth 실패 기대 보정 tail2PASS·theme/coverage 각 첫 PASS는 재사용하며 필수 자동/시각 미완료0·추가 제품결함0이다. 후속 소유5174 종료 인계를 회수했다. 사용자 IntelliJ 수용 AC12 대기로 UI02 전체 완료는 보류했다. backend/DB/실Google/실API·CSRF01 추가 실행0, UI01/OPS04 별도 대기를 유지했다.**

기준 [PLAN-021 v1.2](../../../docs/plans/PLAN-021-UI02-account-navigation.md), 2026-11-25 사용자 **“PLAN-021 v1.2 UI02 승인합니다.”** 전체 승인 후 frontend source 동결·root 실행 gate를 회수했다. 기존 qa_f08/GPT-6.1 Sol high·qa/** 단일 작성자다. scope별 최초 실패 포함3회·자동retry0·성공종료/4차전 추가승인, 사용자 프로세스/실.env/Git/사용량수집/실DB·실Google0이다. UI01/OPS04별도대기·독립정량충돌/root관리 유지다.

## 재사용·환경·정적 대조

[frontend 인계](../../../frontend/docs/ui02-account-navigation.md): type1PASS·신규선택6건1PASS·build1PASS(128modules), QA웹 최초준비/login200·source동결. 선택SSR/VM/대표토큰대비는재사용하고기존auth/보안/기능전체suite·backend검사는반복하지않는다. 소유5174 PID36723/exec66169/cwdfrontend/Viteqa이며종료는frontend owner가담당한다. backend/DB기동0·API3001전송0이다.

App/AuthPages/AccountControls·ThemeSwitch/theme.ts/public/theme-init.js/index.html·의미CSS토큰과실제DOM 인계를읽어 [실행기](../../scripts/ui02-browser.mjs)·[순수fixture](../../fixtures/ui02-preview.mjs)를작성했다. popup은controls/useId·닫힌nav미렌더/일반링크, 보안별칭Link/현재명시·methods완료별칭을대조했다. pending/rejected의기존account/PW링크·F11상태/최초변경·RECOVERY수단숨김을임의변경하지않는다. ready/busy/uncertain은기존user유무보다우선한다.

초기blocking `/theme-init.js`는module `/src/main.tsx`보다앞서단일키 `space-hub.theme`/light|dark·기본light/OS무시를적용하며runtime과배경/meta/color-scheme가같다. 실제초기관측은module request를보류한시점/attribute·DOMContentLoaded·FCP 샘플로한정하고모든실기기flash100%보장아니다. 다른탭은격리Chrome에서same-origin about:blank peer를실제열어trusted storage event를관측하고닫는다. 저장소getter/getItem/setItem차단은테스트대역이며앱인증정책을바꾸지않는다.

## 최소 독립 scope·예정 명령

기존성공 require_escalated 경로로 `node qa/scripts/ui02-browser.mjs 1 <scope>`를각각직렬1회실행한다. 모든Request는가로채동일origin정적GET/HEAD만전송·API전부합성/미등록fail closed·외부/비API쓰기전차단이다. 각실행은새Chrome/profile·finally종료/삭제, 원문credential/OTP/QR/복구/PII로그·캡처0이다.

| scope | 추가검증 |
| --- | --- |
| popup | nativeEnter/Space/Tab/ShiftTab/Escape·outsidefocus·직접route닫힘/current1개·sidebar중복0·360긴계정/44px/팝업경계·모바일상호닫힘, popup light/darkPNG2 |
| auth | 실제strict상태10종과익명·heldbootstrap/logoutbusy·503불확실단일요청/명시재시도·401경계·204익명ready·다른계정닫힘·선호유지 |
| theme | OSdark/무선호light·키보드전환/유효값재방문·module전/초기paintdark·실peer-tabstorage동기화·invalid/getter/method예외fallback/수동전환 |
| coverage | 구현20route×2mode의실제computed텍스트/배경·대표4.5:1(큰글씨3:1)·필터없음·폼색상, 대표6PNG·Google무반전/QR안전대역DOM만검사 |

대표PNG는전체최대8개(팝업2+로그인light/dark2·관리건물formdark·회원목록dark360·verifiedMFAdark·상태오류dark)만남기고직접검토한다. 나머지는실제DOM/contrast결과로기록하며전면WCAG인증이아니다. 실제QR단계는대역1pixel PNG/메모리키로배경·필터만읽고촬영하지않는다. 현재실행전이며AC12사용자IntelliJ수용은후속root대기다.

## 실제 실행·공유 회차

각 명령은 기존 require_escalated 권한 경로로 실행했고 자동 retry0이다. 같은 scope의 실패/촬영 불충분도 최초 실행에 포함했으며 scope명이나 helper 변경으로 회차를 초기화하지 않았다.

| 명령 | 시각(2026-11-25 UTC)·근거 | 결과·반복 범위 |
| --- | --- | --- |
| `node qa/scripts/ui02-browser.mjs 1 popup` | 00:22:27.254Z ·[JSON](popup-1.json) | 자동 기능 PASS/exit0. nativeEnter/Space/Tab/ShiftTab/Escape·별칭current1/닫힘·outsidefocus·sidebar중복0·360/44px/상호닫힘. 촬영helper blur가팝업을닫아 열린대표사진불충분 |
| `node qa/scripts/ui02-browser.mjs 1 auth` | 00:24:00.536Z ·[JSON](auth-1.json) | FAIL/exit1. 상태10종조건 각PASS 뒤 후반로그아웃대기TIMEOUT. 이전포인터stage라정확한첫응답단계관측이부족했음 |
| `node qa/scripts/ui02-browser.mjs 2 auth auth-tail` | 00:25:42.393Z ·[JSON](auth-2.json) | PASS/exit0. 401도기존logoutUncertain이라는계약으로실패기대보정·그경계/미도달다른계정/선호만. 상태10종·기존앞부분반복0 |
| `node qa/scripts/ui02-browser.mjs 2 popup capture-only` | 00:25:57.862Z ·[JSON](popup-2.json) | PASS/exit0. focus보존+촬영전후expanded/nav확인, 열린팝업2장만보완·기능전체반복0 |
| `node qa/scripts/ui02-browser.mjs 1 theme` | 00:26:08.206Z ·[JSON](theme-1.json) | 첫PASS/exit0. module전/FP/FCP dark·OSdark무선호light·실탭trusted storage·저장소오류/수동전환 |
| `node qa/scripts/ui02-browser.mjs 1 coverage` | 00:26:26.984Z ·[JSON](coverage-1.json) | 첫PASS/exit0. 구현20route×2mode+건물상태form1회(총41관측), 실제DOM246샘플·대표색·Google/안전QR·PNG4장 |

popup/auth 3차와 theme/coverage 2차는 모두미실행이다. coverage JSON 출력이커서tool결과가잘렸고기존저장JSON을고정필드로투영해집계만했다. 앱/브라우저 검증 재실행은아니다. 다음동일업무에는 전체상수대비배열을표준출력에반복하지말고파일원본/짧은요약을분리하는개선안을root에전달한다.

## QA 오류·정정과 제품 판정 구분

첫 popup 사진에서촬영helper의 `activeElement.blur()`가정상 onBlur 닫힘을일으켰다. 제품닫힘동작은정상이고대표촬영준비가부정확했다. 원래사진2개를보존하고2차는focus를유지하며촬영전후열림을확인했다. 기능판정을재실행하지않았고사진만보완했다.

auth1의후반 QA 코드는 logout401 뒤익명로그인링크를기대했지만 기존 SessionController.logout은401도완료불확실/개인정보숨김+명시재시도로남긴다. 하네스 기대와기존계약의불일치이며제품정책을바꾸지않았다. 1차 safe stage가오래된포인터라벨이어서동적정확단계/응답코드를그결과만으로확정하지않는다. 2차는safe HTTP401/고정대기단계를추가해불확실안내·상단정보숨김과새계정닫힘/다크선호유지를관측했다. 기존state10종/heldbootstrap·204/503 앞부분근거와합쳐판정하며같은정상흐름전체를반복하지않았다.

다크로그인원본을첫시각판독에서Google버튼이빈것으로읽어font/자산준비가설을보고했으나, owner와QA가**정확히같은 원본**을다시 view_image로확인해색로고/검은문구가정상임을확인했다. 첫시각판독오류로정정했고font원인가설도철회했다. coverage1후해당PNG덮어쓰기/추가촬영0이며예정했던coverage2는실행하지않았다. 관측불일치를제품결함이나검증된폰트교훈으로기록하지않는다.

## 실제 관측·대표 이미지

테마 scope는저장다크 상태의module 요청을보류한시점에서root비어있음/data-theme=dark·배경rgb(18,21,29)·color-scheme=dark·theme-color=#12151D를확인했다. attribute/first-paint/DOMContentLoaded/first-contentful-paint 샘플도모두dark였다. 모든실기기/브라우저chrome의flash100%제거를보장한검사가아니다. 실제같은origin의별도about:blank peer탭에서enum을바꿔main의trusted storage event와색상변경을관측하고peer를닫았다. 이벤트를직접dispatch해동기화를가짜로만들지않았다.

OSdark·저장없음은light, 손상값/Storage getter·getItem/setItem 예외도light이며수동dark전환은계속동작했다. 유효선호재방문/키보드Space전환·로그아웃/계정교체후dark·localStorage 단일UIenum키/sessionStorage0을확인했다. invalid값은테스트가주입한사전조건이며앱이새인증/개인정보를저장한것이아니다.

coverage는현재구현20경로의light/dark를실제로탐색하고선택된큰제목/도움말/label/input/textarea/select/버튼/badge/테마·로그아웃/feedback/servicecard의computed foreground와조상배경합성을계산했다. 총246 DOM샘플최소5.62:1, 의미토큰조합최소4.72:1이며기준은일반4.5/큰글씨3이다. 노출된대표요소샘플이며모든본문·hover/focus·모든오류조합의전면WCAG인증은아니다. 각경로입력바탕·루트/body filter없음·가로overflow없음도관측했다. 실제focus이동은popup scope에서검증했고outline/hover전체색조합은소스/개발토큰근거와구분한다. Google버튼흰바탕/이미지필터없음, QR은대역1pixel data이미지의흰바탕/filter없음만DOM으로확인했으며QR/OTP/복구코드사진0이다.

최종대표6장을모두직접 view_image로검토했다. 합성이메일은촬영전숨기고입력빈값/메모리secret·QR/복구pane0 guard를적용했다. 긴이름은상단안에서말줄임되고모바일팝업은viewport안에있으며theme/avatar/logout은44px조작영역을유지한다. 1차닫힌사진2개를더해실제보존PNG총8개이며불필요한추가촬영은하지않았다.

- [모바일 열린 계정메뉴 · light](../../artifacts/UI02/popup-open-360-light-2.png)
- [모바일 열린 계정메뉴 · dark](../../artifacts/UI02/popup-open-360-dark-2.png)
- [로그인 · light](../../artifacts/UI02/login-1440-light-1.png)
- [로그인 · dark](../../artifacts/UI02/login-1440-dark-1.png)
- [건물 관리 상태폼 · dark](../../artifacts/UI02/building-state-1440-dark-1.png)
- [MFA 완료/보안관리 · dark](../../artifacts/UI02/mfa-verified-1440-dark-1.png)

보존한첫닫힘사진은 [light](../../artifacts/UI02/popup-360-light-1.png)·[dark](../../artifacts/UI02/popup-360-dark-1.png)이며최종열린팝업대표로사용하지않는다.

## AC 통합 판정

| AC | 판정·근거 |
| --- | --- |
| AC01 | PASS · 상단disclosure/native이동·사이드계정그룹/요약/logout중복0, 운영관리/도움말유지 |
| AC02 | PASS · 실제직접account닫힘·별칭current1개/route이동/outside/Escape·소스/개발직접경로SSR재사용 |
| AC03 | PASS · PASSWORD/GOOGLE/dual/admin/Googleadmin/pending/rejected/F11/MFA전/RECOVERY10종실popup조건·익명. 기존redirect/capability는source/선택근거재사용,실authsuite반복0 |
| AC04 | PASS · 상단직접logout1개·sidebar사용자0·모바일닫힌사이드바에서도trigger/logout·긴문자말줄임/44px |
| AC05 | PASS · 기존단일controller callback·busy숨김/204익명·503불확실/명시확인·401기대정정2차·다른계정팝업폐기. 첫stage관측한계보존 |
| AC06 | PASS · nativeEnter/Space/Tab/ShiftTab/Escape·controls/닫힌nav0·Escape복귀/outsidefocus유지·모바일메뉴상호배타 |
| AC07 | PASS ·1440대표실시각/360geometry·overflow0/긴계정/팝업범위·관리/지원탐색보존,닫힘사진보완2차 |
| AC08 | PASS · OSdark무선호light·키보드/수동전환·익명/제한/보호bootstrap테마유지 |
| AC09 | PASS · valid선호재방문/logout·계정교체·trusted다른탭·invalid/getter/method오류·UIenum외저장0 |
| AC10 | PASS · 20route×2mode/대표DOM246대비·이미지6장시각·Google/안전QR배경무반전,전면WCAG아님 |
| AC11 | PASS · module전/FP/FCP샘플data-theme·배경·color-scheme/meta일치·모바일상단overflow0,모든실기기flash보장아님 |
| AC12 | 미검증 · 사용자 IntelliJ의상단계정/로그아웃·모바일·두모드/새로고침/로그인전후선호 수용대기 |

제품source/API/DB수정0이다. 새작성파일은 qa/scripts/ui02-browser.mjs·qa/fixtures/ui02-preview.mjs·본원본/결과JSON6개/PNG8개다. 모든Chrome/profile/peer탭/합성요청사용을종료했다. frontend owner가소유 Vite PID36723/cwdfrontend/명령Viteqa/5174 listener를재확인한뒤 SIGTERM1회 정상종료·exec66169 exit143/5174 listener없음을인계했다. 이종료관측은owner보고근거이며QA가서버를직접관리하지않았다. 실제backend/DB/Google/실사용자0·사용자5173/3000/9229불간섭·원문로그/HAR/trace/clipboard0·Git/새계측수집0이다. 종료이후 제품/type/test/build/HTTP/추가검사0이며AC12사용자보고대기다.
