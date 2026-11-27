# UI03 독립 QA 누적 원본

## PLAN-026 v1.4 승인 · 공개 위치 안내 시각 누적4차 PASS

2026-11-27 사용자 **“승인 합니다.”**의 [PLAN-026 v1.4 §13](../../../docs/plans/PLAN-026-UI03-resource-details-and-state-policy.md) 전체 승인 root 기록과 frontend 최종 source 동결 인계를 기준으로 한다. 같은 `qa_ui03_gap`(GPT-6.1 Sol high)이 qa/**만 작성했다. 공개 호출부의 별도 위치 안내 section을 기존 BuildingInformation의 선택 자식 행으로 옮긴 표시 변경이며 관리6행·공통CSS·API/안전DTO·권한·폼/탭 변경은 없다. [frontend 인계](../../../frontend/docs/ui03-resource-details.md#v14-공개-위치-안내-행-통합)의 `pnpm typecheck`·`pnpm build` 각누적5 PASS는 재사용하고 재실행0이다. 기존 관리v1.3·screen4/bulk1/dialog1/API3·상태/삭제/refresh/UI04/권한/native키 전체suite와 새 표시 복제 테스트도 반복0이다.

기존 UI03 대표 시각 scope를 이어 **사용자 승인 추가1회·누적4차 단1회**를 수행했다. 실제 명령은 `UI03_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui03-browser.mjs 4 capture v14`, 기존 성공한 loopback/Chrome 권한 경로다. `2026-11-27T03:27:35.415Z` · exit0 **PASS**, 자동retry0·성공 종료·추가5차0. [원본 JSON](browser-capture-4.json)에 촬영 직전 viewport/scroll/card·각 행 rect/styles·준비 boolean과 결과를 보존했다. 이전 실패/회차/JSON/PNG를 덮지 않고 새JSON1·PNG2만 추가했다.

기존 ui03-browser.mjs/fixture/CDP를 재사용하고 명시v14 분기만 최소 추가했다. 실행 전 공개 DOM의 선택 상세/건물 안내 활성 탭·busy=false/4행 조건, 일반 ACTIVE MEMBER의 access=MEMBER·PASSWORD_ONLY와 full AuthState의 loginMethods/passwordChange/MFA/session 필드, 안전 공개 projection의 id/name/address/locationGuide/timeZone5키를 실제 parser/controller와 대조했다. 공개 `/buildings`에서 일반 회원 대역으로 조회하고 공개 Building DTO만 반환했다. 1440 Light에는 짧은 합성 주소와 태그 모양 평문/명시2줄, 360 Dark에는 주소/위치 안내 null의 기존 빈 값 문구를 사용했다.

자동·직접 시각 결과는 **한 dl의 직접4행이 건물명→주소→시간대→위치 안내 순서**이며 별도 위치 안내 section0이다. 행 사이 gap은 모두0px이고 각 행 위아래padding12px·solid 하단구분선1px가 같다. 시간대→위치 안내 경계도 동일하다. desktop 태그 모양 문구는 HTML 요소로 해석되지 않았고 pre-wrap/명시2줄을 보존했다. mobile은 주소/위치 빈 값 문구·label/value 세로 배치가 보이며 수평overflow0이다. 상태/삭제/예약/폼 동작은 실행하지 않았다.

QA가 다음 새 PNG2 원본을 직접 `view_image`로 확인하여 요청한 표시 범위를 **시각 PASS**로 판정했다.

| 화면·PNG | 실제 viewport/scroll | 공개 상세 카드 rect | 결과 |
| --- | --- | --- | --- |
| [1440 Light](../../artifacts/UI03/v14-basic-4-1440-light.png) | 1440×1100, scrollX0/scrollY0 | left719.1875/top363.59375/right1408/bottom768.96875 | 전체 카드 표시·gap0/overflow0/skip-link 겹침0 |
| [360 Dark](../../artifacts/UI03/v14-basic-4-360-dark.png) | 360×1100, scrollX0/scrollY141 | left20/top585.640625/right340/bottom1063.828125 | 전체 카드 표시·gap0/overflow0/skip-link 겹침0 |

카드 전체가 현재 viewport 안에 있음을 사전 단언한 뒤 **clip 생략/captureBeyondViewport:false**로 촬영했다. fixed 본문 바로가기와 대상 카드 겹침0·가려진 변경 행0이다. 합성 이메일은 촬영 전 숨겼고 비밀/실개인정보 원문 저장0이다. 짧은 합성자료의 두 viewport와 현재 공개 정보 카드에 한정한 판정이며 장문 mobile 안내나 전체 페이지/IntelliJ 사용자 실제 데이터 수용을 추가 검증한 것으로 주장하지 않는다.

frontend 소유 Viteqa5175 PID79957/exec41964/frontend cwd의 준비1회 ready57ms·준비 GET `/buildings` HTTP200은 owner 인계 근거다. QA는 이 웹만 사용했고 추가 준비GET/서비스 기동·종료·EPERM 반복0이다. API GET은 Fetch request-stage에서 전송 전 합성 대역으로 응답하고 외부/비API 쓰기·v14 API nonGET은 전송 전 차단 경계에 뒀다. 실행상 blocked0/fixtureFaultfalse/interceptionErrorfalse, preview/confirm POST0·DELETE0·실API/DB/외부 요청0이다. 실제 backend/DB·외부 연동 성공으로 해석하지 않는다.

Chrome/profile/합성 요청은 finally 정리했고 사용 종료를 root와 frontend_ui03_gap에 통보했다. frontend owner가 PID79957의 frontend cwd/Viteqa5175 명령/127.0.0.1:5175 listener를 별도 판정한 뒤 다음 호출에서 해당 PID만 SIGTERM 정상 종료했다는 root 인계를 회수했다(exec41964 exit143, lsof 출력0/exit1로5175 listener 없음). 이는 owner 보고 근거이며 QA 직접 서비스 관리0이다. root도 동일 원본 PNG2를 직접 확인해4행 간격 PASS를 회수했고 재촬영0이다. QA 직접 PID 조작·타5174/사용자5173·3100·9229/제품source·env·키·설치·Git·별도collector0이다. 정량 메타데이터 집계 불가 상태를 유지한다. **UI03-05/07의 v1.4 공개 표시 영향 scoped PASS, UI03-08 IntelliJ 사용자 수용 대기·전체 완료 보류**다. 아래 v1.3 이하 완료/최신 표현은 당시 이력으로 보존하며 현재 공개 표시 결과는 이 절이다.

효율 관측: 기존 한정 촬영·GET 대역·좌표 준비를 재사용하고 source에 맞는 공개 ready 조건만 사전 대조하여 추가 실패/재촬영 없이 승인된1회를 성공 종료했다. 기존 성공 suite를 반복하지 않았으며 정량 토큰 절감 수치는 측정하지 않았다.

## PLAN-026 v1.3 승인 · 행 간격 시각 누적3차 PASS

2026-11-26 사용자 최신 **“승인 합니다.”**로 [PLAN-026 v1.3 §12](../../../docs/plans/PLAN-026-UI03-resource-details-and-state-policy.md)의 간격 보완·type/build 각추가1회(각누적4)·시각3차가 승인됐다는 root 기록과 source 동결 인계를 기준으로 한다. 이전 역할 세션 종료 후 실제 QA 작성자는 `qa_ui03_gap`(GPT-6.1 Sol high), 쓰기는 qa/**만이다. frontend의 `pnpm typecheck`·`pnpm build` 각누적4 PASS를 [소유자 인계](../../../frontend/docs/ui03-resource-details.md#v13-건물-정보-행-간격-보완)로 재사용했으며 재실행0이다. 기존 screen4/bulk1/dialog1/API3/대표capture1·v1.2capture2도 재사용하고 새 표시 복제 테스트·기능/API/auth/controller/실DB/설치/env/Git/사용량 수집은0이다.

시각 scope는 기존 누적1·2를 이어 **누적3차 단1회**다. 실제 명령은 `UI03_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui03-browser.mjs 3 capture v13`, known loopback/Chrome 권한 경로로 실행했다. `2026-11-26T08:06:48.357Z` · exit0 **PASS**, 자동retry0·성공 종료·추가4차0. [원본 JSON](browser-capture-3.json)에 직전 viewport/scroll/카드·행 rect, style, 빈 값/평문/버튼 준비 boolean과 결과를 보존한다. source의 선택 children·단일dl 직접6행 구조와 CSS(행padding12/구분선1), DTO·비동기 busy/버튼 활성·기존 fixture 대역 경계를 실행 전 대조했고 기존 헬퍼의 명시 v13 분기만 추가했다.

검증 결과는 하나의 `dl.building-fields` 직접6행이 건물명→주소→시간대→위치 안내→등록 시각→최근 수정 순서이고, **행 사이 gap은 모두0px**, 모든행 위아래padding12px·하단solid1px다. 시간대→위치 안내 경계도0px로 다른 경계와 같으며 이전의 추가36px가 없다. 주소·두 시각의 Asia/Seoul 표시, desktop의 태그 모양 합성 문구가 요소로 해석되지 않는 평문·명시2줄, mobile의 주소/위치 빈 값 안내·label/value 세로 배치·수평overflow0, 수정 버튼 표시/활성·높이44px를 확인했다. 폼을 열거나 동작을 변경·재검증하지 않았다.

새 PNG는 최대2장으로 한정했고 QA가 **두 원본을 직접 view_image로 확인하여 요청한 간격 시각 PASS**로 판정했다.

| 화면·PNG | 촬영 직전 현재 viewport/scroll | 건물 정보 카드 rect | 확인 |
| --- | --- | --- | --- |
| [1440 Light](../../artifacts/UI03/v13-basic-3-1440-light.png) | 1440×1100, scrollX0/scrollY220 | left744.1875/top318.3125/right1383/bottom781.6875 | 카드 전체·6행/주소/평문2줄/시각·수정 버튼 표시 |
| [360 Dark](../../artifacts/UI03/v13-basic-3-360-dark.png) | 360×1100, scrollX0/scrollY912 | left41/top258.359375/right319/bottom841.546875 | 카드 전체·빈 값·세로 배치/좁은폭·버튼 표시 |

두 촬영 모두 card rect가 viewport 내부임을 사전 저장·단언한 뒤 **clip 생략, captureBeyondViewport:false**로 현재 화면만 촬영했다. fixed 본문 바로가기와 대상 카드 겹침0이다. 사용자가 제공한 원본 파일 `clipboard-2026-11-26-165654-4CA3089F.png`도 파일 view로만 비교했고 OS clipboard 조작0·원본 덮어쓰기0이다. 원본의 시간대/위치 사이 과도한 분리는 새 두 화면에서 보이지 않았다. 합성 짧은 데이터·정해진 두 viewport의 대상 카드 한정 판정이며 장문 전체 페이지나 IntelliJ의 사용자 실제 데이터 수용 완료를 주장하지 않는다. desktop 평문2줄·mobile 빈 값/세로 배치를 각각 확인했고 장문 mobile 안내 자체는 새로 반복하지 않았다.

소유 웹은 frontend가 준비한 loopback5175 PID57862/exec91639(Viteqa/frontend cwd)만 사용했다. 서비스 최초 sandbox listen EPERM 실패→기존 권한 경로 준비2PASS 및 권한 경로 GET200은 **frontend 준비 인계 근거**이며 QA가 재기동/추가준비GET을 하지 않았다. API GET은 요청 전 Fetch 대역으로 합성 응답했고 모든 외부·미등록 쓰기 및 v13의 API nonGET은 전송 전 차단 경계에 뒀다. 실행에서 blocked0/fixtureFaultfalse/interceptionErrorfalse, preview/confirm POST0·DELETE0·실API/DB·외부 전송0이다. 합성 이메일은 촬영 전 숨김 처리했고 비밀 원문은 저장하지 않았다. 실제 backend/DB/외부 연동 성공으로 해석하지 않는다.

Chrome/profile/합성 요청은 finally 정리했고 QA 서비스 사용 종료를 root와 frontend_ui03_gap에 통보했다. frontend owner가 PID57862의 Viteqa 명령/frontend cwd/127.0.0.1:5175 listener 일치를 별도 판정한 뒤 다음 호출에서 해당 PID만 SIGTERM 정상 종료했다는 인계를 root로부터 회수했다(exec91639 exit143·5175 listener 없음). 이는 owner 보고 근거이며 QA 직접 PID/사용자5173·3100·9229/타 프로젝트5174 조작0이다. root도 동일 PNG2 원본을 직접 확인해 간격 PASS를 회수했으며 재촬영0이다. 정량 메타데이터 집계 불가 상태를 유지한다. 기존 실패·PNG7장·JSON10개는 보존하고 새PNG2/JSON1만 추가했다. **UI03-05/06/07의 v1.3 간격 영향 scoped PASS, UI03-08 IntelliJ 사용자 수용 대기·전체 완료 보류**다. 아래 v1.2·기존 최종 회수 문구는 당시 이력이며 최신 간격 결과는 이 절이다.

효율 교훈: 변경된6행 카드에만 짧은 합성 자료를 사용하고 현재 viewport/rect를 먼저 단언하면 불필요한 전체 페이지 촬영과 fixed요소 crop 혼입을 피할 수 있다. 이번2장은 실제 겹침0으로 확인했으며 과거 artifact의 원인을 확정하거나 전체 화면 무결점을 주장하지 않는다. 이미 통과한 type/build/기능 scope 재실행0을 유지했고 정량 토큰 절감 수치는 측정하지 않았다.

## PLAN-026 v1.2 승인 · 대표 시각 누적2차 scoped PASS

2026-11-26 사용자 **“승인 합니다.”**의 v1.2 전체 화면 조정 승인·최종 source 동결 인계 기준이다. frontend type누적3/기본구획SSR 해당항목2/build누적3 PASS를 재사용하고 다시 실행하지 않는다. 기본 정보2카드/주소·위치 통합·작업행/대상별 활성화 새 문구만 기존 대표 시각 scope **누적2차**에서 확인한다. 기존 screen4/상태bulk/dialog/API 성공·native 삭제·확정 쓰기/DB/DEV02 health는 반복하지 않는다.

기존5174는 타 프로젝트이므로 요청/조작하지 않는다. 이번 실행만 owner의 임시 loopback5175/PID93234/exec3529/cwdfrontend/Viteqa·ready200 인계를 사용한다. QA의 명시 `UI03_WEB_ORIGIN=http://127.0.0.1:5175`와 동일 원점 API 전송 전 대역/외부·비API write 차단을 맞췄으며 제품 설정/env/포트는 변경하지 않았다. 준비/중복 HTTP0이다.

명령은 `UI03_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui03-browser.mjs 2 capture v12`다. 기본1440 Light·주소/위치 빈값과 건물 새 폼360 Dark·층 새 폼360 Light를 최대3새PNG로 확인한다. preview는 합성 사유/정확4count 표시만 POST하고 confirm/DELETE0을 단언한다. 실제 form/label/async mount·활성/focus·좌표/가로 overflow와 비밀 마스킹을 먼저 확인한다. 이전 이미지/회차는 보존하며 자동retry0·첫 성공 종료, 실패 시 같은 시각3차까지만 근거 있는 보완 후 가능·4차 전 사용자 승인이 필요하다. 사용자 IntelliJ 수용은 별도 대기다.

2026-11-26T05:24:27.128Z · exit0 **자동 표시 PASS**, [결과](browser-capture-2.json). 기본 정보2카드·주소/위치 안내 각1회·평문/빈값·별도 삭제 카드0, 운영 관리 안 상태→전체 층 활성화→건물 삭제 순서/위험색/gap12/높이44px를 확인했다. 1440에서는 작업행1줄·360에서는2줄로 wrap되고 수평 overflow0이었다. 건물 ‘전체 층 활성화’/층 ‘전체 공간 활성화’의 form aria-label·제목·사유·조회/확정/취소 문구와 각 범위 경고·정확4count·token 비노출·취소 focus를 확인했다. 합성 preview 표시만 사용했고 confirm POST/DELETE0·실API/DB/외부 전송/fixtureFault0이다.

QA와 root가 같은 새 PNG3장을 직접 확인해 **요청 변경 요소의 시각 범위 PASS**로 수용했다. desktop는2카드/통합 정보·가로 작업행, 모바일은 빈 주소/위치 안내·줄바꿈 작업행·새 대상별 폼/경고/4counts가 식별된다. **촬영 한계:** full-document crop의 모바일2장에 고정 ‘본문 바로가기’ 링크가 일부 기존 설명/시각 영역과 겹쳐 찍혔다. 변경 요소가 가려진 부분은0이며 화면 전체 무결점이나 skip-link 발생 원인을 확정한 것으로 주장하지 않는다. 당시 scrollY2202/2005와 document clip·고정 off-viewport CSS는 촬영 artifact 가설과 정합하지만 별도 live 진단/원인 확정은 하지 않았다. root 판단에 따라 추가 capture3/새 PNG/QA helper 수정 없이 원본3장을 보존해 성공 종료했다.

- [v1.2 1440 Light 통합 기본 정보/작업행](../../artifacts/UI03/v12-basic-2-1440-light.png)
- [v1.2 360 Dark 빈값/건물 활성화 preview](../../artifacts/UI03/v12-building-preview-2-360-dark.png)
- [v1.2 360 Light 층 활성화 preview](../../artifacts/UI03/v12-floor-preview-2-360-light.png)

기존 기능/화면4차·native dialog/일괄 확정/API·타입/build는 재사용하며 반복하지 않았다. 이 실행은 대표 시각 누적2차이고 같은 scope를 새 이름으로 초기화하지 않았다. 최신 UI03-05/06/07의 v1.2 변경 영향은 scoped PASS·UI03-08 사용자 IntelliJ 수용 대기로 전체 완료 보류다. 모든 Chrome/profile/합성 요청을 정리했다. frontend owner는 소유5175 PID93234의 명령/cwd/listener 일치를 별도로 확인한 뒤 다음 호출에서 SIGTERM 정상 종료·exec3529 exit143·5175 listener 없음을 인계했다. owner 보고 근거이며 QA 직접 서비스 관리0이다. 기존5174 타 프로젝트·사용자 포트/프로세스/Git/계측·추가 검사/HTTP 조작0이다.

## PLAN-026 v1.1 추가 승인 · screen 누적4차 PASS

2026-11-26 사용자 최신 **“승인 합니다.”**는 직전 v1.1의 QA 비동기 선택 helper 최소 보완과 미도달 refresh/페이지 밖 선택/부분실패·404/late의 **screen 추가1회(누적4차)** 승인이다. 기존 구조/명시 초점 후 접힘/API/bulk PASS는 재사용하고 제품 source/type/build/설치/env/Git을 변경하지 않는다. 원래 승인된 독립 dialog1/capture1은 screen4 성공 뒤 직렬 연결한다. 실패하면 추가5차 승인 전 중단한다.

비파괴 listener 조회에서 기존 소유 API39133/3001·웹49465/5174를 확인했다. 다른 사용자 포트 조회/요청·서비스 재기동/준비 HTTP0이다. helper는 실제 option/활성/change1을 먼저 확인하고 즉시 값은 진단만 기록한다. busy 완료 뒤 기대 층 단건과 공간 목록의 **실제 Network200 응답 완료**·controlled select value 일치를 확인한다. 기대/계약은 유지하며 잘못된 상태를 강제 성공으로 처리하지 않는다.

승인 명령은 `node qa/scripts/ui03-browser.mjs 4 screen refresh-only`다. 이전 구조/접힘 검사는 실행하지 않고 미도달 refresh/actor late만 실행한다. 기존 screen1~3 실패·관측 한계와 회차를 보존한다. 자동retry0·성공 종료, 실제 결과는 아래 후속 기록한다.

2026-11-26T04:48:09.510Z · exit0 **PASS**, [screen4 결과](browser-screen-4.json). immediateValueMatched=false였지만 change1·기대 단건/공간 Network200 완료·busy 종료 뒤 valueMatched=true를 관측했다. 단일 refresh의 부모/층 첫페이지/선택단건/공간 첫페이지 각1요청·설비 캐시 재조회0, 페이지 밖 유효 option·탭/부모 최신 메타 유지, partial 실패의 성공 오인0·층404 선택/공간 비움·부모404 상세 비움·일반 단일 refresh를 확인했다. actor 변경 때 refresh 요청을 실제 취소하고 logout204/익명 ready 뒤 다른 합성 계정에 이전 editor/저장소가 없음을 확인했다. 후기 fulfill은 실제 cancel 뒤 CDP에서 거절돼 DOM 도달 뒤 세대 방어의 단독 실험으로 확대하지 않는다. screen2 구조/screen3 명시 초점 후 접힘·기존 API/bulk PASS는 재사용했다.

## 최신 통합 판정

**개발 및 승인된 독립 API·UI 자동/시각 필수 범위 PASS, 필수 자동/시각 미완료0·확정 제품 결함0이다. UI03-08 실제 IntelliJ 사용자 수용 대기로 UI03 전체 완료는 보류한다.** screen1~3 실패/준비·관측 한계는 보존하며 추가4차는 명시 승인 후1회 PASS로 종료했다. API 두 scope는 공유3차 PASS·추가4차0, bulk/dialog/capture는 각 최초1회 PASS·반복0이다. source/빌드/설치/env/Git/새 계측 수집0, 기존 F20/DEV02·CSRF01/UI01/OPS04 상태는 임의 마감하지 않는다.

## 독립 dialog·대표 시각 결과

`node qa/scripts/ui03-browser.mjs 1 dialog` · 2026-11-26T04:48:45.547Z · exit0 PASS, [결과](browser-dialog-1.json). INACTIVE 건물/층/공간의 SPACE target과 impact8(부모0/space1)·token DOM 비노출·기존 native modal을 확인했다. 실제 Tab/ShiftTab4키의 modal 내 focus/document focus·window focus1/blur0·auth GET1 불변, Escape/취소/backdrop DELETE0·native Enter 최종DELETE1/204·선택 폐기/부모·형제 보존이 PASS다. API는 전부 CDP 대역이며 실제 삭제 원자성/권한은 별도 PG 증거다.

`node qa/scripts/ui03-browser.mjs 1 capture` · 2026-11-26T04:49:11.715Z · exit0 PASS, [결과](browser-capture-1.json). 기본4카드·층 accordion·모바일 공간·SPACE 삭제창 대표4PNG를 각각 직접 `view_image`로 확인했다. 긴 이름/평문 안내·정원/설비·행 바로 아래 상세와 내부 actions·Light/Dark 구분이 보이고 수평 overflow/버튼 겹침은 없었다. 일반 영역은 실제 rect+scroll의 문서 clip, modal은 **clip 생략/captureBeyondViewport:false**의 현재 viewport를 사용했다. SPACE modal 실제360×1100/scrollY1592, rect left18/top190.4375/right342/bottom909.5625·324×719.125로 viewport 안에7count/버튼이 모두 표시됐다. 이 실수치는 UI03 해당 실행만의 값이다.

- [1440 Light 통합 기본정보](../../artifacts/UI03/basic-1-1440-light.png)
- [1440 Dark 층 상세 accordion](../../artifacts/UI03/floor-accordion-1-1440-dark.png)
- [360 Light 공간/단일 refresh](../../artifacts/UI03/spaces-1-360-light.png)
- [360 Dark SPACE 삭제창](../../artifacts/UI03/space-dialog-1-360-dark.png)

캡처는 합성자료만 사용하고 이메일을 가렸으며 token/비밀번호/OTP/복구코드/QR/실개인정보0이다. 사진 scope는 GET 준비/좌표·비밀 guard만 수행했고 기능/상태/삭제를 다시 실행하지 않았다. 이전 실패는 사진 생성 전이라 실패 PNG0이며 모든 실패 JSON을 보존했다. 전체 접근성/대비/실기기/성능 인증을 주장하지 않는다.

## AC 통합

| AC | 최신 판정·증거 |
| --- | --- |
| UI03-01 | PASS · owner test/dev migration·허용 legacy 정합화/INITIALIZED·권한/SYSTEM 위조·보존 근거 재사용. QA dev 변경0 |
| UI03-02 | PASS · owner 실제 cascade/상위only·이미 중지 불변 + QA 동시 전이/시간 거절 후 전 상태·감사 불변과 UI2단계/설명 |
| UI03-03 | PASS · owner 정상/no-op/token policy + QA bulk1승자/finalactor·기한·samecount 교체 stale·UI 정확4counts/취소/0건/stale·유실 |
| UI03-04 | PASS · owner SPACE기본관계/권한·정상삭제 + QA 관계/audit snapshot stale·경합/기한·부모형제 보존·inactive SPACE dialog |
| UI03-05 | PASS · screen2 구조/최신 header·editor 폐기 + screen3 명시 focus 후 native 접힘 + 승인screen4 통합refresh/partial/404/actor late. v1.2 기본2카드/주소·위치1회/작업행 영향은 capture2 scoped PASS |
| UI03-06 | PASS · bulk1 상위/개별/일괄 분리/POST 자동재송0 + dialog1 SPACE native키/취소DELETE0·최종1. v1.2 대상별 새 문구/경고/4count preview 표시 PASS·확정 기능 반복0 |
| UI03-07 | PASS · capture1 대표4PNG + v1.2 capture2 새3PNG의 요청 변경요소 직접 시각 scoped PASS. 모바일2장 skip-link 겹침 촬영 한계/변경요소 가려짐0 유지, native focus는 기능 scope 근거 재사용 |
| UI03-08 | 대기 · 사용자 IntelliJ 실제 화면/상태 전파·상위 단독/일괄·테스트 공간 삭제 수용 미보고 |

## 한계·정리·낭비 예방

- 실제 PG 시간 거절 뒤 행/감사 불변은 관측했지만 일부 UPDATE 뒤 의도 실패를 별도 주입한 실험은 아니다. 내부 모든 SQL 순서를 관측한 검사로 확대하지 않는다. SYSTEM_MIGRATION 행을 새로 주입/변조해 stale를 만드는 동적 검사는0이며 full Event snapshot/source·owner migration/policy 근거를 재사용했다. USER operation과 부모 status/version 변경의 stale는 실제 확인했지만 각 변경 필드 하나의 기여를 분리하지 않았다.
- 화면 선택 조회 중 focus 자체가 유지됐다고 주장하지 않는다. 명시 focus 준비 후 trusted Enter/click과 접힘을 확인했다. select는 합성 value/change setup이며 native OS select 키보드 조작은 별도 사용자 확인 영역이다. 후기 응답 cancel/CDP 거절과 DOM 도달 실험의 차이를 유지한다.
- 확인된 QA 준비 개선: accordion은 아무 region이 아니라 **기대 행의 expanded/직후 region/요청 완료**를 기다린다. async select는 setter 직후값 대신 **실제 응답 완료·busy 종료 후 controlled value**를 검증한다. native key 전에 enabled/현재 active·키/후속 click·고정 stage를 기록한다. 실제 실패 위치 미관측 시 가설을 확정하지 않는다. 동일 PG client inspect는 후속 도구 작성 시 순차 조회해 deprecation read queue를 피하고 이미 PASS한 검사는 반복하지 않는다. 이 개선안은 root 공통 문서 반영용이며 QA가 Workflow를 수정하지 않았다.
- v1.2 촬영 한계는 같은 원본을 QA/root가 직접 확인해 변경 요소가 가려졌는지 먼저 구분했다. 이번에는 변경 요소의 수용 근거가 충분해 추가 촬영/새 helper 수정 없이3장으로 종료했다. 이를 화면 전체 무결점이나 고정 요소 촬영 원인의 확정 규칙으로 확대하지 않는다.
- 변경은 `qa/scripts/ui03-api.mjs`, `qa/scripts/ui03-browser.mjs`, `qa/fixtures/ui03-preview.mjs`, 본 원본이며 v1.1 마감 결과는 JSON9개(API2/UI7)·PNG4였다. v1.2 뒤 같은 실행기·원본만 보완하고 JSON1/PNG3을 추가해 현재 총JSON10개(API2/UI8)·PNG7이다. 모든 실제 fixture/hold/임의 API는 close/baseline PASS, Chrome/profile/대역 요청도 정리했다. 각 owner 서비스 정리 상태는 상단v1.2/하단 회수 기록을 따른다. 사용자3000/3100/5173/9229·실env/다른폴더/Git/별도 계측0이다.

2026-11-26 사용자 ‘승인 합니다.’의 PLAN-026 v1.0 전체 승인·최종 backend/frontend source 인계를 기준으로 한다. 기존 Sol high/qa/** 단독 작성, 자동retry0·성공 종료. 같은 API 상태/일괄 및 관계·SPACE scope는 개발 최초 실패 포함누적2 PASS를 이어 **추가3차가 마지막 기본1회**다. 실패하면 이름/명령/담당자로 초기화하지 않고4차 사용자 승인 전 중단한다. UI 화면·refresh/상태·bulk/SPACE dialog/대표 시각은 계획에서 실행 전에 독립 정의한 최초1회 범위다.

## 재사용 증거·개발 회차

[backend 인계](../../../backend/docs/ui03-resource-state.md): generate1/build1·2/정책선택1(2건)/test migration1/dev migration1 PASS. API state1은 test guide 누락400 FAIL→driver만 수정2PASS, relations1은 새 오류 allowlist 누락으로 HTTP_ERROR FAIL→최소 source/build2 뒤2PASS. 정상 상태 전파/상위 단독 활성화·기본bulk/no-op·기본SPACE삭제/purpose/관계/보존은 반복하지 않는다. dev03:35:30.948Z 보존 PASS·기존Floor 초기화2/legacy Space 변경0·probe NOT_RUN_DEV, QA dev 변경0이다.

[frontend 인계](../../../frontend/docs/ui03-resource-details.md): type1→층 최신header 최소보완 뒤2PASS/build1→2PASS. 신규11건 첫9PASS/2test대역 기대FAIL→실패2만2PASS, 층 단건/header영향1건만2PASS. signal 객체 동일성 오기대/사유 오타와 실제층header 제품 보완을 구분하고 통과 검사는 재사용한다. JS550.55kB 권고 경고·전체 접근성/성능 미인증을 유지한다. API3001 PID39133/exec23458·웹5174 PID49465/exec46886 준비 인계, 각 owner가 종료한다.

## 추가 독립 범위

- `node qa/scripts/ui03-api.mjs 3 state`: 같은층 전이/일괄 실제 동시1승자·감사 원자성, initial 뒤actor role 변경, 실제Space blocker 후RECENT만료/전체 전파 rollback. 기존 state 누적2를 이어3차1회다.
- `node qa/scripts/ui03-api.mjs 3 relations`: 같은impact건수 Space ID교체/층 상태·USER operation 이력의 preview stale·SPACE edit/delete 경합·실Space wait 후ABSOLUTE기한 rollback. SYSTEM_MIGRATION 이력 자체를 QA가 생성/변조하지 않고 full manifest source/policy·owner migration 근거를 재사용한다. 기존 relations 누적2를 이어3차1회다.
- UI는 기존 CDP/합성 fixture를 재사용하며 전송 전 API 전부 대역·외부/비API write차단·격리profile이다. 화면/refresh, 상태bulk, SPACE native dialog, capture를 각각 명시 선택 실행하고 첫성공 종료한다. native select는 합성 value/change setup임을 구분하고 native 키 검증은 실제Tab/ShiftTab/Escape/Enter·초점/인증조회로 관측한다.

actual helper의 createResourceStateFixture/startApi/inspectResource/holdSpace.waiting/holdBuildingAction.entered와Event/link/Space→Floor/Building/actorclosebaseline을 읽기 대조했다. 각 API fixture는1개 직렬·난수HMAC/기존쓰기20·DB2초/기한1초 유지, name() 소유 부모만/전역counter삭제0. holdFloorParent.release({status}) raw주입은 새 불변식과 충돌하므로 사용하지 않는다. 토큰/OTP/비밀번호/실PII는 메모리만·고정부울 assertion/코드만 출력한다. 실제test PG/API·합성서명OIDC/UI대역·사용자수용을 분리한다. 실Google/사용자서버·env/설치/Git/계측0이다.

## 실행 결과·판정

| 실제 범위 | 누적 시각 | 결과 |
| --- | --- | --- |
| API state | 공유3차 · 2026-11-26T04:03:45.643Z | PASS/exit0, [결과](api-state-3.json), 동시층전이·bulk1승자/감사1·finalrole401·실Spacewait 후RECENT403·전체 전파 행/감사 rollback. 쓰기18/20·close/baseline PASS |
| API relations | 공유3차 · 2026-11-26T04:04:23.827Z | PASS/exit0, [결과](api-relations-3.json), 같은impact ID교체 stale·층 상태/USER operation 이력 stale·SPACE수정/삭제 직렬 경합·실Spacewait 후ABSOLUTE401/보존. 쓰기17/20·close/baseline PASS |

각 API 범위는 개발 최초 실패/2PASS를 그대로 이어3차에 추가 경계만 실행했다. 모두 성공 종료·추가4차/정상전체 반복0이다. 실제 test15433/Nest/PG·난수HMAC/owner fixture·원문 로그 guard PASS이며 dev/원격Google0이다. state의 fixture inspect를 Promise.all로 같은 PG 연결에 보낸 read queue deprecation 경고1은 관측 준비 경고·제품 실패가 아니며 재실행하지 않았다. SYSTEM_MIGRATION 자체를 새로 만들거나 기존 시스템 행을 변경한 동적 검사는0이며 full resourceManifest Event 전체/source와 owner migration/policy 근거를 재사용한다.

UI 실제 명령은 `node qa/scripts/ui03-browser.mjs 1 screen|bulk|dialog|capture`를 각각 명시 선택해 최초1회 직렬 실행한다. screen은4탭/accordion·최신 단건header/통합refresh·페이지밖선택/부분실패/404/actor late, bulk는상위only/층상태/별도일괄취소·exact4count·0건/stale/유실·탭late, dialog는inactive상위SPACE target의native키/DELETE0·1, capture는대표4PNG/실rect·viewport좌표/마스킹만이다. 네 scope는 실행 전 PLAN-026에서 독립 정의했고 사후 실패를 옮겨 상한을 초기화하지 않는다. 실제select는표준 value/change 합성setup이며native키보드 성공으로 표시하지 않는다. UI03-08 사용자 IntelliJ 수용 대기·전체 완료 미판정이다. 기존 F20/DEV02/CSRF01/UI02 전체 suite를 반복하지 않는다.

### 화면·refresh 최초1회 실패

`node qa/scripts/ui03-browser.mjs 1 screen` · 2026-11-26T04:10:36.691Z · exit1 FAIL, [원본](browser-screen-1.json). accordion1/account true 상태에서 BOOLEAN_ASSERTION, fixtureFault/쓰기/PNG0이었다. generic pointer-click-control stage가 남아 최신 header/구조 assertion인지 두 번째 행 전환 후 assertion인지 당시 관측으로 확정하지 않는다. 준비 helper가 다른 행 클릭 뒤 ‘아무 region 존재’만 기다려 이전 상세를 완료로 볼 수 있는 누락을 정적으로 발견했다. 제품 원인은 미확정이다.

최소 QA 보완은 기대 행의 aria-expanded·바로 다음 region·header enabled(단건 조회 완료)를 기다리고 각 assertion을 고정 stage/구조별 boolean으로 분리하는 것이다. native Enter 접힘도 조건 완료를 기다린다. 기존 기대를 약화하지 않고 같은 screen2만 재검증하며 다른 UI scope는 최초1을 유지한다. 모든 Chrome/profile/대역 요청은 정리했다. 제품 수정/API 성공 재실행0이다.

### 화면·refresh 누적2차 · 구조 PASS/키 준비 중단

`node qa/scripts/ui03-browser.mjs 2 screen` · 2026-11-26T04:12:36.097Z · exit1 FAIL, [원본](browser-screen-2.json). 최신 단건 header/one region/직후 region/내부 action·중첩 button0, 두 번째 행 전환 후 이전 editor 폐기/one expanded가 모두 true로 확인됐다. 그 뒤 screen-native-floor-collapse에서 WAIT_TIMEOUT이었다. Enter 전 actual focus를 관측하지 않아 정확 원인은 확정하지 않는다. source상 조회 중 header가 disabled가 되므로 enabled 복귀만으로 focus를 보장할 수 없다는 준비 누락을 분리한다.

마지막 screen3는 `node qa/scripts/ui03-browser.mjs 3 screen refresh-tail`로 이미 PASS한 구조 검사를 재사용하고, 기대 header의 enabled/visible·명시 focus/active를 관측한 뒤 실제 native Enter/key/click과 접힘·미도달 refresh/late만 확인한다. 명시 focus는 QA 준비이며 ‘층 선택 조회 중 focus 유지’가 검증됐다고 확대하지 않는다. 제품코드/다른scope/API 성공 반복0, 실패하면 screen4 승인 전 중단한다.

### 화면·refresh 누적3차 · 접힘 PASS/비동기 선택 준비 실패·상한 중단

`node qa/scripts/ui03-browser.mjs 3 screen refresh-tail` · 2026-11-26T04:14:08.269Z · exit1 FAIL, [원본](browser-screen-3.json). header는 명시 focus 전 initiallyFocused=false, 이후 enabled/visible/targetFocused/documentFocused=true였다. 실제 Enter trustedKey/trustedClick=true·click1과 접힘은 PASS했다. 따라서 명시 초점 후의 키 활성은 확인했으며 조회 중 초점 유지 성공으로 확대하지 않는다. 이전 구조 PASS는 반복하지 않았다.

다음 페이지 밖 층 select setup에서 ready=true/optionIndex3/scope=true이나 즉시 valueMatched=false로 BOOLEAN_ASSERTION이었다. 완료 후 refresh/선택 상태는 아직 관측하지 못했다. 읽기 근거: UI03 refresh는 change 직후 view.floor/floors를 null/busy로 만들어 controlled select가 일시 placeholder가 될 수 있다. F20의 동기 setSelection을 전제로 한 즉시 value 일치 기대가 새 비동기 lifecycle과 맞지 않는다. 제품 동작 실패로 확정하지 않으며, 최소 보완은 change 전 실제 option·dispatch1을 확인하고 즉시 값은 진단만 기록한 뒤 busy 완료/실제 selected 단건·공간 응답 이후 expected value를 단언하는 것이다.

같은 screen 기본3회 소진으로 helper 추가 수정·screen4·해당 helper에 의존하는 dialog/capture 실행을 멈췄다. root가 PLAN-026 v1.1 추가승인안으로 정리한다. 이미 승인된 독립 bulk1은 이 select 준비를 사용하지 않으므로 진행하고 API 성공/구조/키 PASS·전체 기능은 반복하지 않는다. 새 Chrome/profile/대역 요청은 정리했다. 제품 수정/빌드/설치0이다.

### 상태·일괄 UI 최초1회 PASS

`node qa/scripts/ui03-browser.mjs 1 bulk` · 2026-11-26T04:15:10.324Z · exit0 PASS, [원본](browser-bulk-1.json). 건물 중지/상위만 활성화 뒤 하위 중지 표시 유지·층만 활성화의 별도 두 단계 UI를 확인했다. 별도 일괄은 개별 중지 대상 포함 경고/사유·정확4count·취소 시 confirm0/명시 확정1, 변경 예정0/no-op 안내·stale 뒤 새 preview/유실 뒤 명시 대상 조회·자동 POST 재전송0이 PASS다. 층 target의 두 floor count0을 확인하고, pending bulk preview에서 탭 변경의 실제 요청 cancel/token 폼 폐기와 후기 fulfill 거절을 관측했다. 거절된 응답이 DOM까지 도달한 실험으로 확대하지 않는다.

이 scope는 최초1회 성공 종료·반복0이며 중단된 select 준비를 호출하지 않았다. API/실DB/원격Google 요청0·모든 Chrome/profile/대역 요청 정리, PNG0이다. **당시** 남은 것은 추가 승인 전 screen helper 대기 보완/미도달 refresh·actor late와 원래 승인된 dialog/capture 연결이었다. 이후 승인/성공 결과는 문서 상단 최신 절에 반영했다. 기존 API 두 scope3PASS/층 구조·명시 초점 후 Enter PASS/상태bulk1PASS는 재사용했다.

## 최종 회수 상태

상단 v1.2의 scoped 표시 PASS·[최신 통합 판정](#최신-통합-판정)·[AC 통합](#ac-통합)이 현재 기준이다. API 두 scope 공유3PASS·screen 승인4PASS·bulk/dialog 각1PASS·capture1 및 v1.2capture2 PASS를 회수했고 총10JSON/7PNG를 보존했다. UI03-01~07 PASS, UI03-08 사용자 수용 대기로 전체 완료는 보류한다. 위 screen1~3/일괄1 직후의 대기 문구는 과거 이력이며 현재 미실행 상태가 아니다.

backend owner는 소유API39133/wrapper39131의 ownership/cwd/명령을 재확인한 뒤 정상 종료·exec23458 exit0·2026-11-26T04:52:01Z 3001 listener 없음을 인계했다. frontend owner는 PID49465의 명령/cwd/5174 listener 일치를 확인한 뒤 별도 SIGTERM 정상 종료·exec46886 exit143·5174 listener 없음(lsof 출력0/exit1)을 인계했다. 두 종료 관측은 owner 보고 근거이며 QA가 직접 PID를 관리하지 않았다. 사용자5173/타 프로세스·추가 API/DB/build/검사 조작0이다. 모든 fixture/Chrome/profile/합성 요청은 정리했고 추가 검증/Git/계측0을 유지한다.

v1.2 임시 소유5175/PID93234도 owner의 명령/cwd/listener 별도 판정→다음 호출 SIGTERM으로 exec3529 exit143·listener 없음 인계를 회수했다. 타 프로젝트5174/사용자 포트 추가 접촉0, 추가 capture3/제품·HTTP 검사0으로 마감한다.
