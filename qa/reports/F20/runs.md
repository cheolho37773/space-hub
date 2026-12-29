# F20 독립 QA 누적 원본

## PLAN-024 v1.2 추가 승인 · 모바일 사진 누적5차 PASS

2026-11-26 사용자 최신 **“승인 합니다.”**는 직전 v1.2의 모바일 Dark 사진1장/QA helper 좌표계 최소 보완·같은 UI **누적5차 단1회** 승인이다. 기존4차 기능 PASS/API/공간 workflow/모든 원본·잘린 모바일 사진을 보존한다. 새 소유5174 PID87769/exec7380/cwdfrontend/Viteqa·ready56ms 인계, 제품/type/build/준비HTTP/backend 재기동0이다.

실제 명령은 `node qa/scripts/f20-browser.mjs 5 capture-mobile-dialog`다. 360×1000/Dark를 modal 열기 전에 맞추고 합성 건물 선택/상태 탭/preview만 준비한다. 현재 scrollX/Y·modal viewport rect·7count/버튼 표시·focus/overflow/token 비노출의 안전 수치를 먼저 확인하고, clip 생략/captureBeyondViewport:false의 현재 viewport PNG1만 새 revision에 남긴다. 키보드/CRUD/오류/late/API/DB/DEV02 health 검사는 반복하지 않는다. 자동retry0·성공 종료, 실패하면 추가6차 승인 전 중단한다. 당시4차 offset은 미관측 이력 그대로이며 이번 실제 수치로 덮어 추정하지 않는다.

2026-11-26T02:18:41.237Z · exit0 **PASS**, [사진 한정 실행 결과](browser-capture-mobile-dialog-5.json). 실제 viewport360×1000, scrollX0/scrollY733, modal rect는 left18/top151.6875/right342/bottom848.3125·크기324×696.625였다. modal이 viewport 안에 있고7count 값/표시·enabled 버튼2개 표시·취소 focus·Dark/가로 overflow0·token 비노출을 확인했다. 준비 요청은 합성 GET만이며 실제/합성 쓰기0·fixtureFault0이다. 당시4차 scroll/modal 수치는 여전히 미관측이며 이번5차 값으로 사후 확정하지 않는다.

[새 360 Dark viewport 사진](../../artifacts/F20/delete-dialog-viewport-5-360-dark.png)을 직접 `view_image`로 확인해 **시각 PASS**했다. 제목/대상/경고/7개 현재 건수·확인 기한·취소/최종 삭제와 focus가 전체 카드에 표시되고 버튼/텍스트가 잘리지 않는다. 사진1장만 새 경로에 저장했으며 기존 잘린 사진과 원본5차 전 증거는 덮어쓰지 않았다. 유효 대표6장+실패 보존1장 총7파일이다. 합성 이름/건물만 사용했고 이메일/비밀을 가렸으며 token/실PII/credential 원문0이다.

**최신 판정: F20 개발·독립 API/공간 workflow·수정 후 native 삭제/오류/late·대표 시각 필수 범위 PASS, 필수 자동/시각 미완료0이다. F20-08 실제 IntelliJ 사용자 수용 대기로 F20 전체 완료는 보류한다.** 동일 UI 누적5차 승인1회는 성공 종료했고 추가6차/기능 재검사0이다. DEV02 정적 연결 PASS/실제 IntelliJ 연결 수용 대기는 별도로 유지한다. 모든 Chrome/profile/대역 요청을 정리했다. frontend owner는 새 소유PID87769의 명령/cwdfrontend·5174 listener를 읽기 판단한 뒤 별도 SIGTERM1회 정상 종료·exec7380 exit143·5174 listener 없음을 인계했다. 이 종료 관측은 owner 보고 근거이며 QA가 직접 서비스 PID를 관리하지 않았다. 추가 제품/type/build/HTTP/API/DB/사진·사용자포트/backend 조작0이다.

## PLAN-024 v1.1 추가 승인 · UI 누적4차 결과

2026-11-26 사용자 최신 **“승인 합니다.”**는 직전 v1.1의 최소 dialog focus 수정·frontend type2/build2 각1회·같은 UI **추가4차 remaining 단1회** 승인이다. frontend는 DeletionDialog의 현재 enabled/visible/tabIndex/hidden/inert 후보를 매 Tab마다 계산해 마지막→첫/Shift첫→마지막·한 후보/후보0/현재후보밖을 처리했다. 기존 중간 native 이동·Escape/취소/backdrop/auth 폐기/API/token/스타일은 불변이다. 제품2파일 수정과 type2/build2 PASS는 [owner 인계](../../../frontend/docs/f20-spaces-and-deletion.md)를 재사용하며 QA 제품 수정0이다.

새 소유 웹5174 PID82195/exec85052/cwdfrontend/Viteqa·ready68ms, 준비 HTTP/종료된 backend3001 재기동0이다. `node qa/scripts/f20-browser.mjs 4 remaining`만 실행해 native Tab/ShiftTab 경계와 이전 미도달 deletion/errors/late를 확인한다. 각 Tab의 focus/blur/visibility/auth GET 진단과 원래 취소DELETE0·최종DELETE1/204 기준을 유지한다. 기존 workflow/API3 PASS/PNG4·DEV02 bind/health는 반복하지 않으며 새 dialog PNG2만 추가한다. 자동retry0·첫 성공 종료, 실패하면 추가5차 사용자 승인 전 중단한다. 아래 UI1~3 실패/미확정 이력과 원본은 보존하며 실제4차 결과는 후속 기록한다.

`node qa/scripts/f20-browser.mjs 4 remaining` · 2026-11-26T02:04:32.486Z · exit0 **기능 PASS**, [결과](browser-remaining-4.json). deletion/errors/late 모두 PASS·자동retry0·기존 workflow/API/공간PNG4 반복0이다. 실제 native Tab4회와 ShiftTab 첫→마지막/Tab 마지막→첫에서 document focus/modal 유지·focus카운트1/blur0·auth/session GET1 불변을 관측했다. 기존3차의 Tab2 실패가 수정된 대표 경계에서 재발하지 않았다. 중간 native 이동·Escape 취소/trigger 초점 복귀·취소/backdrop DELETE0·native Enter 최종 DELETE1/204·선택/자식 폐기를 확인했다. 비활성 부모의 층 삭제도 별도 허용됐다.

공간 empty/503/409/불확실·parentChanged, 일반3탭/비활성 공간 readonly, 삭제 stale의 새 preview/사용자 재확인·503 유실의 목록 명시 확인만·자동 DELETE 재전송0을 확인했다. 실제 GET 상세/preview 취소와 logout204·익명 ready 뒤 다른 합성 계정에서 이전 폼/token/저장소 부재를 관측했다. 취소 뒤 두 후기 응답 fulfill은 CDP에서 거절됐으며 DOM 도달 뒤 세대 방어만을 독립 실험했다고 확대하지 않는다. realApiWrites/실DB/remoteGoogle/fixtureFault0이고 모든 Chrome/profile/대역 요청은 정리했다.

### 4차 사진 직접 검토 · 모바일 촬영 준비 미완료

- [1440 Light dialog](../../artifacts/F20/delete-dialog-4-1440-light.png): 직접 `view_image` 확인 PASS. 대상/현재7count/관련 경고·확인 기한·취소/최종 삭제·초점이 전체 카드에 표시된다.
- [360 Dark 최초 dialog 사진](../../artifacts/F20/delete-dialog-4-360-dark.png): **직접 검토 FAIL**. 화면 하단에 대화상자 상단만 찍혔으며 전체 count/버튼이 사진에 없다. 이 파일을 보존한다.

modal capture가 현재 스크롤을 반영하지 않고 `{x:0,y:0,width,height:1000}` 문서 원점을 사용한 정적 코드와 사진의 위치는 정합한다. 따라서 제품 CSS 결함으로 확정하지 않고 QA 촬영 준비 실패로 분리한다. 기능/viewport document overflow0 PASS가 전체 모바일 dialog 시각 검토를 대신하지 않는다. 최소 보완 후보는 modal 촬영 원점을 현재 scrollX/scrollY로 맞춰 **같은 모바일 dialog 사진1장만** 새 경로에 남기는 것이다. 누적4차 승인1회는 소진됐으므로 코드 추가 수정/5차/재촬영은 하지 않았고 root에 다음 범위·추가 승인 판단을 요청했다. 기존4PNG+desktop dialog1은 수용 가능한 대표5장, 잘린 모바일 원본1은 실패 증거다.

읽기 전용 원인 대조에서 기존 PNG의 IHDR가360×1000임을 확인했다. 사진은 y약885부터 dialog 제목이 보이고1000에서 설명 중 잘리며7count/버튼을 담지 못했다. 실제4차 scrollX/scrollY·modal rect는 저장하지 않았으므로 정확값을 사후 추정해 확정하지 않는다. 코드상 비modal은 rect+scrollX/Y, modal만0원점이고 직전 pointer helper는 trigger.scrollIntoView를 사용한다. 다음 최소안은 승인 후360 Dark dialog 준비만 하고 rect가viewport 안인지/overflow·focus·비밀가림을 먼저 관측한 뒤 **clip 생략·captureBeyondViewport:false**로 현재 viewport PNG1을 새 revision에 저장하는 것이다. 기존 실패1을 보존하면 대표6+실패1 총7파일이 된다. native/CRUD/오류/late를 다시 실행하지 않는 촬영 한정안이며 아직 미승인/미실행이다.

**4차 시점 판정 이력: API/공간 workflow/수정 후 삭제·오류·late 기능 필수 범위 PASS, 기존 Tab 제품 결함은 대표 native 경계에서 해결됐다. 모바일 dialog 전체 시각 확인은 촬영 실패로 미완료여서 추가5차 승인과 F20-08 사용자 수용을 기다렸다.** 이후 승인5차 사진 PASS는 상단 최신 판정에 반영했다. frontend owner는 소유PID82195의 cwd/frontend·Viteqa·listener를 읽기 확인한 뒤 별도 SIGTERM1회 정상 종료·exec85052 exit143·5174 listener 없음을 인계했다. QA가 직접 서버를 관리하지 않았으며 모든 Chrome/profile/대역 요청도 정리했다. 사용자포트/backend·제품/type/build/HTTP 재기동0이다.

2026-11-26 사용자 ‘승인 합니다.’의 PLAN-024 v1.0과 후속 DEV02 PLAN-025 v1.0 승인·최종 source/웹 인계를 기준으로 한다. 기존 QA 담당/Sol high·qa/** 단독 작성, 같은 검증 최초 실패 포함3회/자동retry0/성공 종료·추가4차 이상 사용자 승인 전 중단이다. 실제 test15433 소유 합성 PG/API와 CDP API 대역 UI, 실제 사용자 IntelliJ 수용을 구분한다. dev 삭제/실계정·원격Google·다른 프로젝트3000 접근·Git/별도 계측0이다.

## 개발 PASS 재사용

[backend](../../../backend/docs/f20-spaces-and-deletion.md): generate1/build1/선택4건1/test migration1/최소HTTP1/dev migration1 모두 기술 PASS. 공간 기본 CRUD/유형/설비-only+1/no-op/stale/정렬/DTO·preview 정확8/cascade/독립회원·catalog 보존·직접 Space/Event DELETE 거절·deferred 최종 집합 검사는 재사용한다. dev 2026-11-26T01:05:40.776Z 보존 PASS/probe NOT_RUN_DEV·dev 삭제0. listener 결과 판단 전에 dev 명령을 실행한 절차 오류와 해당3000이 별도 프로젝트였다는 후속 정정은 기술 PASS와 분리해 원문 인계를 보존하며 QA 재검사로 지우지 않는다.

DEV02는 F20 뒤 build 누적2/config4건1·실제 read-only3100 AppModule bind/health1 PASS 후 owner 종료다. 일반 startdev 전체 lifecycle 성공이 아니며 [별도 원본](../DEV02/runs.md)을 참조한다. [frontend](../../../frontend/docs/f20-spaces-and-deletion.md)는 type1/선택12건1(F20 10+proxy2)/build1 PASS,532.67kB 권고경고만 있다. 같은 공동 실행을 두 기능에서 중복 집계하지 않는다. 기존 전체 auth/Google/F19/UI02/CSRF01·migration/3100 health를 반복하지 않는다.

## 독립 범위·실행 준비

- `node qa/scripts/f20-api.mjs 1 races-actors`: 서로 다른 유형 동명/설비·version 동시1승자와 final actor·F11/Recovery·일반 inactive/관계 추가.
- `node qa/scripts/f20-api.mjs 1 snapshot`: actor/session/target/변조 token, 같은 모든 impact 건수의 소유 child 교체 stale·설비 연결 변경 stale·현재 cascade와 독립 원본 보존. confirmationToken은 응답 즉시 메모리 secret guard에 등록한다.
- `node qa/scripts/f20-api.mjs 1 locks`: 실제 parent PG blocker 관측의 동시 생성/삭제 직렬 결과, 실제 DELETE 잠금 대기 후1초 ABSOLUTE 만료401/전체 rollback. TTL 순수 단위 전체는 재사용한다.
- `node qa/scripts/f20-browser.mjs 1`: 공간/삭제 dialog의 새 UI 범위·오류·late·1440/360 LightDark 대표 최대6PNG. 기존 실auth/테마/40route 전체를 반복하지 않는다.

각 API 그룹은 createSpaceFixture/startApi 임의포트1개 직렬·기존 quota20/DB2초 정책 유지·name prefix own부모만·close 소유 SpaceEvent/link/Space→Floor/Building/actor+baseline이다. API3001 PID49455(wrapper49453)/exec4212, 웹5174 PID62994/exec82135는 owner 준비를 재사용하며 QA가 관리하지 않는다. 전역counter삭제/권한약화/새helper0. 조회/PID 결과 판단과 의존 mutation은 별도 호출 경계를 유지하고 별도 프로젝트3000에는 조회·요청·조작하지 않는다.

## 실제 결과

| 독립 범위 | 실제 회차·시각 | 결과 |
| --- | --- | --- |
| races-actors | 최초1 · 2026-11-26T01:42:00.756Z | PASS/exit0, [결과](api-races-actors-1.json), 유형 간 동명/설비 version 동시1승자·링크/감사 원자성·initial 후role/status401·F11/Recovery 유효 요청403·일반inactive/foreign404, 쓰기12/20 |
| snapshot | 최초1 · 2026-11-26T01:42:38.735Z | PASS/exit0, [결과](api-snapshot-1.json), 타actor/같은actor 다른세션/target/변조400·모든 impact 건수 동일한 실제 child ID 교체409·설비 연결 교체409·현재 cascade/독립 부모/catalog/session 보존, 쓰기17/20 |
| locks | 최초1 · 2026-11-26T01:44:17.971Z | PASS/exit0, [결과](api-locks-1.json), 실제 parent blocker 관측 뒤 동시 생성/삭제의 직렬 결과·실제 DELETE 대기 후1초 ABSOLUTE 만료401/자식 보존 rollback, 쓰기8/20 |

세 그룹 모두 실제 test15433 합성 자료와 Nest/PG 사용, 그룹별1 fixture 직렬·close/baseline PASS·로그 원문 guard PASS·자동retry0·첫 성공 종료다. 같은 모든 impact 건수 비교와 child id 상이 비교는 메모리 boolean만 기록했고 토큰/원문을 출력하지 않았다. 연결 변경은 version/Event도 함께 바뀌므로 정확한 링크만의 독립 변화라고 주장하지 않는다. 순수 TTL300000ms·서명 purpose 전부와 기본 cascade/권한은 개발 근거를 재사용한다. 동시 요청 제출과 PG blocker는 관측했지만 모든 SQL 내부 순서를 재구성한 검사가 아니다. dev 삭제/실사용자/원격Google0이다.

UI는 실제 selector/폼/숫자 입력·native select option/index·dialog summary/44px·204와 익명 준비·마지막 logout 메뉴를 대조해 최초 실행 준비를 마쳤다. 별도 준비 HTTP/제품 타입/build/구문 재검사는 하지 않았다. 사용자 수용 F20-08 대기다.

### UI 최초1회 실패 · 선택 준비 경계

`node qa/scripts/f20-browser.mjs 1` · 2026-11-26T01:46:55.111Z · exit1 **FAIL**, [원본](browser-all-1.json). 첫 `select-native-spaceFloorId`의 expected value 대기에서 WAIT_TIMEOUT이었다. 실제 option/index 존재·활성은 먼저 확인했지만, Home/ArrowDown 키 뒤 값/변경 이벤트·OS dropdown 확정 상태는 관측하지 못했다. 따라서 키 원인이나 제품 결함으로 확정하지 않는다. SpaceGET0/쓰기0/PNG0·fixtureFault0, 모든 Chrome/profile/대역 요청은 finally 정리했다.

실제 onChange는 해당 value와 일치하는 현재 층을 선택하며 별도 비동기 필터가 없다. 준비 최소 보완은 같은 실제 option/value를 표준 HTMLSelectElement 값+change 이벤트의 **합성 입력**으로 제공하고 changedOnce/value/index/enabled/focus 고정 관측을 남기는 것이다. 이는 네이티브 select 키보드 PASS 근거가 아니며 해당 조작은 사용자 수동 범위로 남긴다. 이번 UI의 native dialog Tab/Escape/Enter 검증은 그대로 유지하고 기대 API/폼/삭제 단언은 변경하지 않는다. API PASS·타입/build·별도 진단 실행을 반복하지 않고 같은 UI 범위2차로 미도달 checkpoint만 진행한다.

### UI 누적2차 · 공간 workflow PASS/삭제 Tab 구간 중단

`node qa/scripts/f20-browser.mjs 2` · 2026-11-26T01:48:06.548Z · exit1 **FAIL**, [원본](browser-all-2.json). 층/유형의 합성 change는 실제 option/index/value·이벤트1·활성/초점/부모scope를 모두 관측했다. 공간6탭/층 선택 전GET0·상세/설비/평문 안내·exact PATCH/201·정원 변경/두단계 상태·빈폼POST0은 workflow PASS다. 대표4PNG도 직접 확인해 긴 이름/정원/설비·1440/360 Light/Dark 배치에 제품 시각 결함은 없었다. 아래 원본을 보존하며 이 workflow/촬영은 재실행하지 않는다.

- [1440 Light 상세](../../artifacts/F20/spaces-detail-2-1440-light.png)
- [1440 Dark 수정폼](../../artifacts/F20/spaces-form-2-1440-dark.png)
- [360 Dark 등록폼](../../artifacts/F20/spaces-form-2-360-dark.png)
- [360 Light 상세](../../artifacts/F20/spaces-detail-2-360-light.png)

삭제 dialog summary의 실제 modal/취소 focus/aria/정확7count/대상이름/관련경고/token 비노출은 모두 true였다. 그다음 native Tab4회와 dialog.contains(active) 구간에서 BROWSER_EVALUATION으로 중단했다. stage가 dialog-preview-ready에 남아 정확한 Tab 회차를 기록하지 못했다. catch 관측은 dialog/account false·fixtureFault false, 삭제 확인/취소/DELETE·dialog PNG/후속 errors/late는 미도달이다. DOM 소실 원인과 키/제품 인과는 **미확정**이며 소유자에게 읽기 대조를 요청했다. 마지막3차는 workflow를 제외한 미완료 범위만, 각 Tab의 고정 stage·nullable DOM/route/root/focus·고정 exception class를 추가해 같은 native 수용 기준을 확인할 계획이다. 기준 완화나 제품 수정·추가4차 승인은 없다.

root/frontend 소유자 읽기 대조: dialog는 Tab/blur로 닫지 않으며 기존 AuthProvider가 window focus/visibility 때 session.refresh를 수행하고 Shell이 busy/ready 전이에 보호 본문을 해제한다. 두 DOM 동시 부재와 이 경로는 정합하지만 실제 focus/GET 관측이 없어 **가설**이다. 마지막3차 관측은 Tab별 document.hasFocus/visibility·window focus/blur 카운트·auth/session GET수·auth-bootstrap/고정 안내·route/modal/activeTag를 함께 남긴다. dialog 부재는 nullable 진단 후 원래 기준대로 실패시킨다. 같은 UI 누적3차 `node qa/scripts/f20-browser.mjs 3 remaining`만 실행하며 workflow/기존PNG4/API PASS는 반복하지 않는다. 실패하면 추가4차 승인 전 중단한다.

### UI 누적3차 실패 · 기본 상한 중단

`node qa/scripts/f20-browser.mjs 3 remaining` · 2026-11-26T01:52:14.430Z · exit1 **FAIL**, [원본](browser-remaining-3.json). 자동retry0·workflow/기존PNG4/API PASS 재실행0, 새 PNG0이다. initial modal/취소focus/정확한 summary는 다시 정상 준비됐다. 실제 native Tab1은 최종 삭제 버튼으로 이동하고 modal/focusInside=true·session GET1을 유지했다. **Tab2에서** focus 카운트1→3/blur0→1·session GET1→2·activeTag BODY·auth-bootstrap=true·dialog/account=false를 관측했다. route는 `/admin/buildings`를 유지하고 root DOM/문서 ready/visible은 true였다. nullable 진단 뒤 원래 focus trap 기준이 BOOLEAN_ASSERTION으로 실패했다. fixtureFault/외부전송/realApiWrites0, 원문 exception을 출력하지 않았다.

이 관측은 기존 window focus→session refresh→busy Shell 보호 본문 해제 경로와 정합한다. **이번 headless Chrome/CDP에서 두 번째 Tab의 focus trap 실패는 확인**했으며 실제 사용자 IntelliJ의 같은 키 순서를 직접 관측한 것은 아니다. 2차 소실의 정확 시점은 당시 진단이 없어 별도로 확정하지 않는다. 최소 제품 대응 후보는 native modal을 유지하면서 dialog 내 Tab/ShiftTab의 첫/마지막 경계를 명시 순환해 브라우저 chrome로 초점이 나가지 않게 하는 것이다. 실제 auth 변화 시 폐기 정책은 유지해야 한다. 수정은 frontend 소유자/root가 판단하며 QA 제품 수정0이다.

기본 UI 누적3회 소진으로 **추가 수정·4차·별도 진단 실행을 중단**했다. 새 사용자 승인 전 재실행하지 않는다. native Escape/취소/backdrop DELETE0·최종 DELETE1/204·삭제 stale/유실·inactive 삭제와 일반/readonly·late 후반은 미도달 상태다. 같은 native 필수 기준을 합성 클릭/강제 열림으로 바꿔 PASS 처리하지 않는다. 최초4PNG와 각 실패 JSON을 보존하고 모든 Chrome/profile/합성 요청을 정리했다.

## AC 현재 판정

| AC | 판정·근거 |
| --- | --- |
| F20-01 | 기술 PASS · owner test/dev migration·권한/trigger/cascade 보존 재사용. dev 삭제0, 별도 gate 절차 오류 이력 유지 |
| F20-02 | PASS · owner 기본 API/DTO/설비/no-op/stale/cursor + QA 동명/설비 경합·UI 공간 workflow/PNG4 |
| F20-03 | PASS(추가 API 범위) · finalrole/status/F11/Recovery·관계·실제 삭제 wait ABSOLUTE 기한/rollback. 기존 auth/Origin/CSRF/fresh 정책 근거 재사용 |
| F20-04 | 서버 PASS · owner 정상 Floor/Building cascade/권한 + QA 같은건수 교체 후 현재 cascade·독립 부모/catalog/session 보존 |
| F20-05 | 서버 PASS · actor/session/target/변조·같은 전체 건수 교체/연결 snapshot·생성/삭제 경합·기한 rollback, TTL exact unit은 owner PASS 재사용 |
| F20-06 | PASS · 공간 workflow2차+승인4차의 native dialog 취소/확정·오류/uncertain/late·일반/비활성 예외를 통합. 실제 API와 UI 대역의 한계 유지 |
| F20-07 | PASS · 공간 PNG4/desktop dialog1+승인5차 mobile dialog1 직접 시각 PASS·수정 후 native Tab/ShiftTab/Escape/Enter PASS. 이전 잘린 사진1/실패 이력 보존 |
| F20-08 | 대기 · 사용자 실제 IntelliJ 공간/테스트용 부모 삭제 수용 미보고 |

**3차 시점 판정 이력: F20 전체 미완료. API3그룹 첫 PASS·공간 UI workflow/시각 PASS를 보존하되 native dialog Tab trap 필수 실패와 미도달 후반이 남아 UI 기본3회 소진·추가4차 승인 대기였다.** 이후 승인4차의 기능 PASS와 모바일 사진 실패는 상단 최신 판정에 반영했다. DEV02 설정/owner read-only bind와 사용자 실제 수용은 별도 원본대로이며, UI01/OPS04/CSRF01 상태는 변경하지 않는다.

## 변경·정리

3차까지 QA 작성은 `qa/scripts/f20-api.mjs`, `qa/scripts/f20-browser.mjs`, `qa/fixtures/f20-preview.mjs`, 본 원본·DEV02 원본·API JSON3/UI JSON3·공간 PNG4였다. 승인4~5차 뒤 같은 실행기/원본만 보완하고 UI JSON2·dialog PNG3을 추가해 현재 결과는 API JSON3/UI JSON5·유효 대표6+실패 사진1 총7파일이다. 제품/타 역할/설정·패키지·실env·DBschema/Git 수정0이다. 각 실제 fixture/hold/임의 API는 close/baseline PASS, 모든 Chrome/profile/대역 요청은 종료했다. ordinary API3001·웹5174 사용 종료를 owners/root에 통보하고 아래 각 당시 owner 종료 인계를 회수했다. 별도 프로젝트3000과 사용자5173/3100/9229를 조회·요청·관리하지 않았다.

frontend owner는 소유PID62994의 cwd/frontend·Viteqa·5174 listener를 확인한 뒤 SIGTERM1회 정상 종료·exec82135 exit143·5174 listener 없음을 인계했다. backend owner는 PID49455/부모49453의 cwdbackend·실제 start test·listener 판정을 회수한 뒤 별도 호출로 wrapper49453에 SIGTERM을 보내 exec4212 exit0·2026-11-26T01:47:28Z 3001 listener 없음을 확인했다고 root가 인계했다. 두 종료 관측은 owner 보고 근거이며 QA가 직접 서비스 PID를 관리하지 않았다. 승인 전 제품 수정/추가4차/준비 HTTP·서버 실행0을 유지한다.
