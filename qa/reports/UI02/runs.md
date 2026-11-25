# UI02 독립 QA 누적 원본

**최신 판정: 독립 QA 완료·필수 자동/시각 미완료0·제품 수정0이다. popup 기능1PASS/촬영만2PASS, auth 첫QA기대불일치FAIL→실패·미도달만2PASS, theme/coverage 각첫PASS로 성공종료했다. 소유 QA5174 종료도 회수했다. 사용자 IntelliJ 수용 AC12는 root 후속 대기이며 UI02 전체 완료는 보류한다. backend/DB/실Google/실API 전송0이다.**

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
