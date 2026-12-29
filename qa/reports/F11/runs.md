# F11 독립 QA 누적 원본

기준 [PLAN-016 v1.0](../../../docs/plans/PLAN-016-F11-password-reset.md)·[F11 계약](../../../docs/contracts/F11-password-reset-api.md). 사용자 **‘PLAN-016 v1.0 F11 승인합니다.’**(root 인계2026-11-23 09:45KST) 범위다. 기존QA/Sol high/thread재사용·쓰기qa/**만,staged/미커밋root문서·제품source보존이다. OPS04활성충돌로F11독립계측불가/root관리,QA별도수집0이다.

## 현재 상태·실행 제한

**F11 최종 완료.** 독립 HTTP 첫1회 PASS, Chrome 앞3 checkpoint 첫1회 PASS·마지막 checkpoint 누적9차 PASS, dev migration 첫1회 PASS 및 필터 시각 최초1PASS에 이어 2026-11-23 사용자 IntelliJ 최종 수동 수용을 수신했다. 마지막 추가승인 max3(8~10) 중8차는 QA email 선택 API 진단 오류로 FAIL, 최소수정 뒤9차 PASS하여 즉시 종료했고10차0이다. 필터 및 재발급 준비 native 키보드는 사용자 수동 보완 PASS이며 자동 native 검사로 바꾸어 표시하지 않는다. 기존 실제 HTTP/DB와 UI 합성 API의 범위·한계를 유지한다.

범위별 개발/QA/root 공유 최초 실패 포함 max3·자동 retry0·성공 즉시 종료다. HTTP는 1회 성공 후 종료했다. Chrome 2·3회차는 앞3개 PASS를 반복하지 않고 마지막 checkpoint만 실행했다. 임시 프로필은 각 실행 finally에서 종료/삭제 처리했다. 사용자 포트/프로세스 관리0·실 DB는 owner 합성 test15433만 사용했다.

## 최종 준비 코드·실제 의존성

- [F11 HTTP](../../scripts/f11-http.mjs)·[전용전송](../../scripts/lib/f11-client.mjs): 지정test API3001/Origin5174·testcookie/api metadata·CSRF·no-store/자동retry0. 모든body/비밀번호/쿠키는메모리만유지하고stdout에는고정단계/boolean만남긴다. bool assertion만사용하며원문객체를assert actual/expected에직접넣지않는다. 임시값수신즉시메모리가림guard에등록하고JSON/콘솔직전비밀포함0을검사한다.
- 실제 owner helper [f11-qa-fixture.mjs](../../../backend/scripts/f11-qa-fixture.mjs)의 createPasswordResetFixture/create/otp/ageFresh/expireTemporary/credentialMatches/inspect/budget/holdAdministration/close를 읽어 연결했다. inspect의 digest만 비교하며, holdAdministration의 release.waiting()으로 실제 advisory 대기를 관측한 뒤 소유 actor 역할을 변경한다. close가 소유 합성자료 정리와 기존 baseline 보존을 확인한다. QA가 backend 파일/cache나 범용 DB 도구를 생성하지 않는다.
- [브라우저](../../scripts/f11-browser.mjs)·[순수fixture](../../fixtures/f11-preview.mjs): 기존CDP/합성AuthState를재사용하고새임시자격/정상flag를추가했다. 명시loopbackorigin/전요청Request대역·외부/비APIwrite차단·격리profile/pipe·사용자context무접근을유지한다. 원문temp는실행메모리생성즉시가림guard등록/아티팩트출력금지다.
- 최종 request.target/reviewer·APPROVE/REJECT/REISSUE DTO 및 frontend 고정 문구·2단계 확인·identityConfirmed·secret pane 선택자를 읽어 대조했다. session cookie 이름 sh_session_test/sh_csrf_test와 Path=/api도 실제 AuthSecurity와 일치한다.

## 개발자 검증 인계 재사용

- [backend 인계](../../../backend/docs/f11-password-reset.md): build1·신규7·영향3·test migration/보존·실HTTP 최소 happy 각1회 PASS. 공개 동일202/floor, 최소 승인/최초·본인변경, 잘못된 현재값401의 세션 유지, no-store/로그 근거는 재사용한다. QA는 quota 소진이나 전체 happy를 반복하지 않는다.
- [frontend 인계](../../../frontend/docs/f11-passwords.md): 타입 최종2회 PASS(첫 타입도 PASS 후 Node 실행구문 교정), 신규 실패3파일은 1회차 FAIL 뒤 최소수정→2회차10/10 PASS. 기존 영향12건 첫 PASS 재사용·build 첫1 PASS다.
- API3001 PID37650/exec20113는 backend 소유, QA5174 PID46445/exec44809는 frontend 소유로 ready다. 사용자 포트/프로세스 관리0이다.

## 독립 시나리오·중복 방지

| 범위 | 작성한 핵심 흐름·추가가치 | 조건/한계 |
| --- | --- | --- |
| public | 자기운영자요청조회/3변경금지·일반/미MFA/fresh 만료 거절; 동일202/floor 개발 근거 재사용 | 실제서버/고유합성namespace. IP/이메일quota·CSRF세부개발선택검증은최종결과회수후중복제외 |
| 일회원문/유실 | 승인원문32문자메모리검사→응답업무state원문의도폐기→같은operation replay409/원문없음·credentialdigest불변→명시재발급 | 실제packet-loss를주입한것처럼주장하지않고commit응답의도폐기로기록 |
| 재발급/제한 | 옛임시값/제한세션폐기·동일기한재로그인·session/me만읽기·본인심사/관리/모든MFA endpoints defaultdeny | 30분정확경계/직접tx검사는개발자선택근거확인후미검증만추가 |
| 최초변경 | 확인불일치/다른userId거절(현재401·동일/짧은값 개발 근거 재사용)·동시최초변경정확1승자·모든logout | 원문/해시/cookie를도구로그에출력0,상태code+boolean만 |
| MFA보존 | 합성SUPER_ADMIN에기존factor준비후초기화·최초변경→digest불변/새정상로그인미MFA·ACTIVEfactorverify필요 | 기존F17전체암호회귀0,새기기삭제/복구초기화0 |
| 경합 | advisory scope보유→API→release시소유actor변경→최신권한거절/대상불변 | 단순actor User lock은Guard전차단가능하므로scopehelper최종signature와waiter관측helper를owner와조율. 관측없으면300ms대기만으로Guard후통과를확정하지않음 |
| native UI | 공개신청·현재401와세션오류구분·PASSWORD_CHANGE_ONLY우선/MFA자동호출0·변경후새로그인MFA·commit후503성공오인0/POST자동retry0·명시reissue/원문닫기/이탈폐기·늦은reissue응답logout204/익명ready·실cancel/다른계정·360/1440 | 순수CDP대역이며실API/DB완료근거와분리. 실임시값/QR/OTP/복구코드·clipboard/trace/HAR0 |

## 실제 실행·누적 회차

root가 최종 backend PASS/fixture 인계 및 frontend type2·실패3파일2차10PASS·build1PASS·QA5174 ready를 확인하고 독립 HTTP1·Chrome1을 인계했다. 권한은 기존 성공 `require_escalated` 경로를 사용했으며 별도 준비 HTTP/구문검사·서버 시작0이다.

| 범위/회차 | 실제 명령·대상 | 기록 시각(UTC)·결과 | 근거/해석 |
| --- | --- | --- | --- |
| HTTP 1/3 | `node qa/scripts/f11-http.mjs 1` · API3001/test15433 | 2026-11-23T01:44:18.228Z · exit0 PASS | [http-1.json](http-1.json), 세부7경계+소유 cleanup/baseline PASS. 이후 재실행0 |
| Chrome 1/3 | `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 1` | 01:44:49.130Z · exit1 FAIL | [browser-1.json](browser-1.json), 공개/현재401 구분·제한/MFA우선·불확실 승인/명시재발급/원문폐기 세 checkpoint PASS. 마지막 ISSUED 필터 준비 timeout |
| Chrome 2/3 | 같은 명령의 인자 `2` · 마지막 checkpoint만 | 01:45:57.172Z · exit1 FAIL | [browser-2.json](browser-2.json), ArrowDown 뒤 Enter 확정 추가 가설은 해결0. filterIssued=false/enabled=true/row=false/auth=true |
| Chrome 3/3 | 같은 명령의 인자 `3` · 마지막 checkpoint만 | 01:47:00.466Z · exit1 FAIL | [browser-3.json](browser-3.json), 기존 F03 portable rawKeyDown/windowsVirtualKeyCode40 재사용도 해결0. 같은 준비 상태 관측, 상한 중단 |

### 실제 HTTP와 대역 UI의 구분

실제 HTTP는 self 3행위 금지·일반/미MFA/fresh 거절, 응답 원문 의도 폐기 뒤 같은 operation의 같은/다른 행위 replay409 및 digest/epoch/event 불변, 명시 재발급·옛 임시값/세션 폐기·만료 fixture, 유효 body로 제한 capability의 모든 MFA/관리/본인심사 거절, 동시 최초변경 1승자·동시 승인 1승자, 반려시 기존 자격/세션 보존, NONE/ACTIVE/RECOVERY_REQUIRED MFA 보존 및 새 로그인 미인증, 실제 advisory waiter 관측 후 actor 역할 변경 거절을 검증했다. 기초 happy/공개 동일202·floor/입력·quota·CSRF·직접 tx 세부는 개발 근거를 재사용하며 전체 반복하지 않았다.

HTTP 응답 유실은 **commit 응답을 수신한 뒤 원문을 의도적으로 폐기한 것**이며 실제 패킷 유실 주입이 아니다. 만료는 owned fixture로 만료시각을 옮긴 경계이며 30분 실시간 대기가 아니다. 물리 session 행 개수로 epoch 철회를 대신 판정하지 않고 실제 old session HTTP 거절을 확인했다. request/action/change IP 소비는 8/13/5, 잔여22/17/25로 후속 quota 오염을 피했다. quota 전체소진 시험0이다.

Chrome는 실제 제품 UI/키 입력/라우팅과 **CDP 순수 합성 API** 조합이다. 실제 API POST/DB/계정 변경0, 전 요청 Request 가로채기·외부/비API write 전송전 차단, 대역 오류/차단 요청0을 기록했다. 현재값401 INVALID_CREDENTIALS는 화면/세션 유지·session 추가조회0, SESSION_INVALID는 refresh/익명화로 구분했다. PASSWORD_CHANGE_ONLY에서 MFA 자동호출0, 변경후 새 정상 로그인에서 기존 ACTIVE MFA 요구를 확인했다. 승인503은 합성 commit 후 오류이며 성공으로 표시/자동 POST 재시도하지 않았고 명시 최신조회→재발급만 허용했다. 원문 초기 DOM0→명시 표시→닫기/문서이탈 폐기와 영속 storage0도 PASS다.

**마지막 logout204/익명 ready·실 cancel·다른 계정 login·late 원문 차단은 모두 미도달/미검증이다.** 1회차 stale 단계명으로 다른 실패를 오인한 것은 아니며 2·3회차는 필터 대기 단계를 명시했다. 실제 option value/index·focus·initial search 완료·키 이벤트·change 이벤트의 추가 관측이 없어 macOS 키보드/초기 조회 race/제품 여부를 확정하지 않는다. Enter 보완 및 portable 키 형태 가설 모두 실패했다.

### PNG 직접 검토·원문 보호

- [모바일 공개 빈 폼](../../artifacts/F11/forgot-password-360.png): 360px, 폼/버튼/설명 잘림 없음. 입력값0·비로그인 상태다.
- [최초 변경 빈 폼](../../artifacts/F11/required-change-1440.png): 1440px, 제한 경고와 3개 비밀번호 필드가 읽히며 관리자 메뉴 없음. 합성 이름만 표시하고 로그인 이메일은 촬영 전 숨겼다.

두 PNG 모두 `view_image`로 직접 확인했다. 촬영 전 모든 input value 비움·MFA/임시 비밀번호 pane 없음·모든 메모리 secret의 body 노출0을 검사했다. 원문을 표시한 운영자 화면은 촬영0이며 clipboard/HAR/trace0이다. 생성된 모든 임시값/비밀번호/복구값을 메모리 가림 목록에 등록했고 결과 JSON/stdout 직전 원문 포함0을 검사했다. Chrome2/3은 캡처0이라 첫 PNG를 덮어쓰지 않았다.

## 중단 원인·다음 승인에 필요한 최소 범위

제품 source 수정0이며 원인 미확정 상태에서 추가 QA 패치도 중단했다. 추가1회가 승인된다면 기존 PASS3/HTTP를 제외하고 동일 마지막 경계만 대상으로 한다. 먼저 실제 select의 허용 status enum/selectedIndex·focus·초기 PENDING search 응답과 빈목록 완료를 안전 메타데이터로 관측하고, 준비된 native 선택 동작과 change/검색 요청 발생을 구분한 뒤 ISSUED 행 선택→reissue 지연→logout204+익명 ready→실취소→다른 합성계정 로그인→late 주입 수용/거절 및 이전원문/영속저장0을 확인하는 계획이다. 원문/PII DOM dump나 강제 제품 DOM 상태 변경은 하지 않는다. Chrome 준비·실행·정리 약3~5분, 별도 이전 성공 범위/준비 smoke/실 DB 반복은 요청하지 않는다. **아직 추가 승인/4차 코드 수정/실행은 없다.**

## AC 현재 판단

| AC | 판정·근거 |
| --- | --- |
| F11-AC01 | PASS · backend 신규선택/실HTTP 공개202·floor/기존 CSRF·quota 근거 재사용. 150ms floor를 시간 완전 동일성으로 확대하지 않음 |
| F11-AC02 | PASS · 개발 근거+HTTP1 self/미MFA/fresh/일반 거절·scope 대기 후 actor 역할 상실 재검사 |
| F11-AC03 | PASS · 개발 hash/no-store/로그 근거+HTTP1 one-time/replay/GET 원문0, UI3 원문 명시 표시·폐기. 실제 OS 클립보드 수동 전달은 미실행 |
| F11-AC04 | PASS · HTTP1 동시 승인/최초변경 정확1승자·실 scope waiter/actor변경 원자 거절, 나머지 상태/자격/제약 경합 개발 근거 재사용 |
| F11-AC05 | PASS · HTTP1 commit 응답 원문 의도폐기/replay·명시reissue/옛값·session 거절, UI 합성503 자동retry0. 실제 네트워크 패킷 유실은 미주입 |
| F11-AC06 | PASS · HTTP1 유효 body 모든 제한 capability 차단·만료/반복로그인 기한 불변, 개발 정확기한/tx 근거 재사용 |
| F11-AC07 | PASS · HTTP1 확인불일치/주입/동시변경·전체 session 거절/MFA보존, 잘못된 현재/정책 오류 개발 근거+UI 구분 재사용 |
| F11-AC08 | PASS · HTTP1 NONE/ACTIVE/RECOVERY_REQUIRED·RECOVERY_ONLY 변경 거절/보존, 기존 DEV01 근거 및 UI 제한우선 보존 |
| F11-AC09 | **독립 필수 경계 PASS** · Chrome 앞3 첫1PASS/360·1440·원문폐기, 마지막9차 logout204/익명 준비·실취소·다른계정·원문/storage0 PASS. late fulfill은 실제 cancel 후 CDP 거절이며 DOM에 늦은 DTO를 전달한 실험은 아님. generation 세부는 개발 근거 재사용. native 필터/재발급 준비 키보드는 자동 미검증·수동 보완은 AC11 사용자보고 PASS |
| F11-AC10 | PASS · test migration·보존 및 owner fixture cleanup/baseline PASS 재사용. backend 소유 dev15432 migration/보존 최초1회 2026-11-23T03:18:33.354Z PASS 인계, QA 중복실행0·dev probe/실계정변경0 |
| F11-AC11 | **PASS · 사용자 보고 근거** · 2026-11-23 “인텔리제이로 수동 확인도 완료하였습니다.” 최종 수용. 안내한 전체 F11 흐름 및 필터/재발급 준비 키보드 수동 보완 포함. agent 직접 관측·자동 native 검사 근거는 아님 |

실행/결과 원본 작성자는 QA 한 명이다. F11 전체 완료 아님·확인된 제품 결함0·추가 검증 승인 필요. Git commit/push0·패키지/설치/서버 시작0·실 사용자/dev 데이터 조작0이다. 서비스 종료는 backend/frontend 소유자에게 요청했으며 아래 인계로 최종 갱신한다. OPS04 충돌로 별도 F11 계측은 불가/root 관리이며 QA 수집0이다.

문서 검사 첫1회 PASS(exit0): Python pathlib/re 기반 로컬 링크15개 존재·코드 fence 균형·후행 공백0을 확인했다. 제품/구문/브라우저 재검사는 아니며 반복0이다.

서비스 종료 owner 인계: frontend PID46445/cwd·node Vite --mode qa 확인→SIGTERM1회, exec44809 exit143·5174 listener 없음. backend PID37650/cwd·실제명령 확인→SIGTERM, exec20113 종료·2026-11-23T01:50:54Z API3001 listener 없음. backend launcher exit1은 자식 SIGTERM에 따른 의도한 종료이며 제품 검증 실패가 아니다. 사용자5173/3000/9229 불간섭·추가 제품/fixture/DB 실행0이다. 종료 인계 반영 뒤 문서 검사 반복0이다.

## 추가 승인 · 마지막 Chrome 4회차

root가 사용자 **“마지막 브라우저 검증 1회(누적 4회차, 약 3~5분)를 승인 합니다.”** 명시 발언을 인계했다(2026-11-23). 마지막 checkpoint만 누적4차1회 허용이며 앞3PASS/HTTP/PNG 반복0·자동retry0·제품변경0·실DB0이다. 결과 실패 시 추가 수정/5차 실행은 새 사용자 승인 전 금지다.

기존 실행기에 arg4와 준비 관측을 최소 보완했다. 초기 PENDING 검색 수신+빈목록 렌더/활성 완료, 실제 허용 enum/selectedIndex·ISSUED option index를 먼저 확인한다. 실제 포인터로 native select를 열고 ArrowDown/Enter 입력 후 focus·trusted change1·ISSUED 검색·행 준비를 관측한다. 제품 DOM value를 강제로 바꾸지 않는다. 이어 기존 마지막 reissue 지연→logout204/익명 ready→실 cancel→다른 계정 login→late 주입 disposition/원문·영속 storage0 기대를 유지한다.

명령: `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 4`. frontend가 소유 QA5174 PID59509/exec63406 ready57ms를 인계했다. 제품/타입/test/build/준비HTTP/백엔드 재시작0이며 API는 전부 CDP 대역이다. 승인 후 실행 전 별도 구문/준비 smoke 검사0, 현재 코드 정적 읽기 대조 완료다.

### 승인4차 실제 결과 · 미도달 유지

위 명령을 기존 `require_escalated` 권한 경로로 누적4차 단1회 실행했다. [browser-4.json](browser-4.json) 기록 시각 2026-11-23T01:58:56.253Z, exit1 FAIL, 자동 retry0이다. 초기 PENDING 검색/빈목록 완료·실제6옵션 일치·selectedIndex0/ISSUED index1·focus=true를 확인했다. 실제 native pointer open→ArrowDown/Enter 후에도 selectedIndex0, changeCount0/trustedChange=false, 검색은 PENDING 1건뿐이다. timeout 지점은 native 선택 입력 뒤 change/ISSUED 검색 미발생이다. 초기 검색 미완료나 옵션 순서 착각은 이번 관측과 맞지 않으며, Chrome native 선택 입력/제품 원인 여부는 여전히 확정하지 않는다.

앞3 PASS/HTTP/기존 PNG 반복0·추가 캡처0·API 대역 오류0·실 API 쓰기/DB0·원문 artifact0이다. 마지막 재발급 POST/로그아웃204/익명 ready/실취소/다른 계정/late 비노출은 이번에도 미도달이다. 승인 추가1회 소진 후 QA 코드 수정·추가 진단/5차 실행0이다. dev migration/사용자 IntelliJ 후속 대기와 AC09 미완료를 유지한다. 위 기본3회 중단 당시 계획의 ‘추가승인 없음’ 문구는 과거 상태이며 이 후속 절이 최신이다.

원본 갱신용 Python heredoc1회가 stdin UTF-8 구문 오류로 문서 쓰기 전에 종료되어 apply_patch로 문서만 반영했다. 제품/브라우저 검증 추가 실행이 아니다. 문서 검사 첫1회 증거를 재사용하며 추가 문서검사0이다. 서비스 종료는 owner에게 요청했다.

frontend 종료 인계: 소유 PID59509/node Vite --mode qa/cwd/listener 재확인→SIGTERM1회, exec63406 exit143·5174 listener 없음. 사용자5173 불간섭·제품/검사 추가0이다.

### root 요청 대안의 정적 검토 · 누적5차 미승인

마지막 지연 경계의 사전조건을 native status 필터와 분리하는 안은 계약상 타당하다. 순수 합성 request를 PENDING/APPROVE 가능 상태로 시작하고 기존 UI의 승인 준비→사유/신원확인→내용 확인→승인 확정을 수행한다. 합성200 응답은 ISSUED/version증가/REISSUE 가능 상세를 반환하고 ResetController.decide가 그 상세를 선택 상태로 유지하므로 검색/필터 변경이 필요 없다. 초기 임시원문은 기본 DOM에 표시하지 않고 ‘임시 비밀번호 닫기’로 폐기한 뒤 기존 재발급 hold를 시작할 수 있다.

승인된 경우에만 이 사전조건을 마지막 checkpoint 전용 분기에 최소 연결한다. 초기 승인 POST1은 경계 준비이며 이전3 checkpoint 전체를 재검사하지 않는다. 이후 재발급 POST1→응답 hold→logout204 및 익명 ready→해당 실 Network 취소→다른 합성계정 UI 로그인→late fulfill accepted/rejected 구분·이전 모든 원문/영속 storage0의 기존 기대를 유지한다. native select 동작은 우회하여 PASS로 주장하지 않고 별도 미검증 및 IntelliJ 사용자 수동 확인 대상으로 남긴다. 실제 제품 select/DOM value를 강제로 변경하지 않는다.

요청할 추가 범위는 같은 마지막 경계 누적5차 단1회, 예상3~5분이다. 추가 PNG/HTTP/실DB/전체 이전 PASS 반복0·API 전부 대역·backend/dev 보류를 유지한다. 현재는 정적 계획만 기록했으며 누적5차 코드 수정/실행0·새 사용자 승인 대기다.

## 추가 승인 · 마지막 Chrome 5회차

root는 사용자의 최신 **“승인 합니다.”**가 직전 제시한 PENDING 승인→ISSUED 상세 준비→초기원문 닫기→재발급 hold→logout/계정전환 마지막 경계의 누적5차 단1회 승인임을 명시 인계했다(2026-11-23). 앞3 checkpoint/HTTP/PNG 반복0·backend/DB0·제품수정0이며 자동6차 금지다. native 필터 키보드는 별도 미검증/IntelliJ 수동 대상으로 유지한다.

실행기의 마지막 분기에서만 arg5와 PENDING 사전조건을 연결했다. 기존 승인 UI 두 단계와 합성200을 통해 선택 상세를 ISSUED로 만들고 초기원문 미표시/닫기 후 재발급 지연을 시작한다. 승인 POST1은 사전준비이며 기존 성공 checkpoint의 전체 재검사가 아니다. 명령은 `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 5`다. frontend 소유5174 최종 ready 인계 전 실행하지 않는다.

### 승인5차 실제 결과·읽기 분석

frontend 소유5174 PID62133/exec71061 ready64ms 인계 후 위 명령을 기존 require_escalated 경로로 누적5차 단1회 실행했다. [browser-5.json](browser-5.json) 시각2026-11-23T02:03:27.185Z·exit1 FAIL이다. PENDING 승인 POST1→ISSUED 선택상세 준비·초기원문 미표시·닫기는 PASS했다. native 필터 사용0이다. 이후 ‘재발급 준비’ 버튼 helper가 반환한 뒤 `input-reason`에서 실패했다. 지연 재발급 POST/logout204/익명 ready/실취소/새계정/late 검증은 이번에도 미도달이다. API 대역 오류0·실 API쓰기/DB0·추가 PNG0·자동retry0, 격리 Chrome close/프로필 정리 처리다. 실패 이후 QA 코드 수정/추가 진단실행/6차0이다.

기존 catch는 failure.name/message/stack을 저장하지 않고 BROWSER_OR_FIXTURE 고정 범주만 남겼다. `input-reason`은 wait(존재·활성·rect·labels1)→inspect focus/select→CDP Input.insertText 세 구간을 함께 가리킨다. 따라서 실제 예외가 Browser condition timed out인지 Browser inspection failed인지 Runtime.evaluate/Input.insertText CDP 오류인지 기존 JSON/stdout에서 복원할 수 없다. 고정 함수명/stack도 수집하지 않았다. 실행 시간만으로 timeout이라고 확정하지 않는다. **확정된 QA 문제는 안전한 오류 분류·정확 단계·해당 폼 준비 관측의 부족이며 제품 원인은 미확정이다.**

정적 대조: Button 기본 type=button, ResetDecision key=id/version이므로 승인 성공의 새 version에서 action=null로 재마운트된다. REISSUE 허용/비본인/fresh/!uncertain/!busy 조건에서 준비 버튼이 나오고 클릭은 setAction(REISSUE)다. reason은 textarea지만 fill은 [name]을 사용해 태그 불일치가 아니며, textarea disabled=busy||confirming·중첩 label1개다. clearSecret은 temporaryPassword만 null로 만들고 selected/버전/action을 직접 지우지 않는다. 첫 회 통과 경로는 합성503→명시 select→재발급, 이번은 합성200 승인→원문 닫기→재발급이라는 차이가 있으나 읽기만으로 missing/disabled/rect/labels/입력 단계 어느 실패인지 확정할 수 없다. frontend 소유자의 독립 정적 검토도 같은 한계를 확인했다. 제품 수정0이다.

재발방지 인계는 오류 메시지 원문/본문/값을 출력하지 않고 허용된 Error 종류·고정 CDP method/stack 함수명 분류, fill-wait/focus/insert 단계 분리, 목표 form의 존재/표시/disabled/labels 수·작업 제목을 고정 enum/부울로 남기는 것이다. 이를 이번에 패치하거나 새 실행으로 확인하지 않았다. 원인 파악 전 추가 승인 요청을 반복하지 않고 현재 증거의 한계로 보고한다.

서비스 종료: frontend가 소유 PID62133/cwdfrontend/node Vite --mode qa를 재확인해 SIGTERM1회, exec71061 exit143·5174 listener 없음을 인계했다. backend 재시작0·사용자5173/3000/9229 불간섭이다. 최신 AC09는 앞3PASS/마지막 지연계정전환 미완료, native 필터 키보드 별도 미검증/IntelliJ 수동 대상으로 유지한다. AC10 dev migration/AC11 사용자 확인 대기이며 전체 F11 완료가 아니다. 기존 문서검사 증거 재사용·추가 문서검사0이다.

## 추가 승인 · 진단보강/마지막 Chrome 6회차

사용자 **“PLAN-016-F11-password-reset.md 의 진단 보강·마지막 검증 1회 범위를 승인합니다.”**를 root가 명시 인계했다(2026-11-23). 같은 마지막 경계 누적6차 단1회이며 실패 후 수정/7차 금지다. PENDING 승인→ISSUED 상세/원문닫기 사전조건·후속 재발급 hold/logout204/익명 ready/실취소/다른 계정/late 원문·storage0 기대는 유지한다. 기존 PASS3/HTTP/PNG/DB/타입/build 반복0, backend 재시작0이다.

승인된 진단은 fill의 요소 존재/표시·활성/label/포커스·선택/CDP 입력 단계별 부울, 실제 목표 textarea/decision form/고정 승인·재발급 제목 일치 여부만 기록한다. 입력값/예외 원문/DOM dump는 기록하지 않는다. 오류는 고정 WAIT_TIMEOUT/BROWSER_EVALUATION/BOOLEAN_ASSERTION/CDP_TIMEOUT/CDP_COMMAND/TYPE_ERROR/UNCLASSIFIED와 허용 CDP method·고정 helper 함수명만 추출한다. 예외 stack 원문은 출력하지 않는다. 명령은 `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 6`, frontend 최종 ready 인계 전 실행0이다.

### 승인6차 실제 결과 · 요소 존재 대기 실패 확인

frontend 소유5174 PID78180/exec1793 ready105ms 인계 후 위 명령을 기존 require_escalated 경로로 누적6차 단1회 실행했다. [browser-6.json](browser-6.json), 시각2026-11-23T03:02:22.224Z·exit1 FAIL·자동retry0이다. PENDING 승인 사전조건은 PASS했다. 승인용 reason은 존재/표시활성/label1/textarea·승인form/포커스선택/CDP입력 값일치 부울 모두 PASS였다. 초기 원문 미표시/닫기도 PASS했다.

재발급 준비 버튼 helper 반환 뒤 `fill-element-presence-reason`에서 **WAIT_TIMEOUT**, 고정 stack 함수명 wait/fill/scenario로 분류했다. 최종 reason exists=false·textarea=false·decisionForm=false이며 재발급 reason의 표시활성/label/포커스/CDP입력 단계에는 도달하지 않았다. 따라서 label 개수/disabled/selection/insertText 실패를 이번 실제 원인으로 삼지 않는다. 최종 메타에는 row/auth 존재·select 활성만 있고, 재발급 버튼의 실제 trusted click 발생이나 선택상세 유지 자체를 관측하지 않아 **폼 미출현의 근본 원인이 native 버튼 활성화인지 제품 상태 전이인지 확정하지 않는다.**

정적 최소 조치 분석: 현재 button helper는 버튼 존재/활성/rect→focus→Enter 전송만 수행하고 실제 click 수신/해당 작업 form 출현을 별도 확인하지 않는다. 제품은 onClick setAction(REISSUE) 뒤 textarea를 렌더하도록 되어 있다. 따라서 제품 동작 수정부터 시작할 근거는 없다. 다음 원인 분석이 허용된다면 먼저 값 없는 trusted click 수신·대상 버튼 focus·선택상세/작업 form의 고정 부울을 분리해 native 활성화와 상태 폐기를 구분하는 것이 최소 진단이다. 이벤트 미발생 근거 없이 입력 방식만 바꾸거나 제품 코드를 고치는 안은 확정 수정안으로 제시하지 않는다. **이번 실패 이후 이 보완을 구현/실행하지 않았다.**

마지막 재발급 hold/logout204/익명 ready/실취소/새계정/late 비노출은 미도달이다. 이전 PASS3/HTTP/PNG 반복0·추가캡처0·실API/DB쓰기0·대역오류0·원문 artifact0, 임시 프로필 close/정리 처리다. 승인1회 소진 즉시 수정/추가 진단실행/7차0으로 중단했다. 필터 native 키보드는 별도 미검증/IntelliJ 수동 대기로 유지한다. AC09 미완료·AC10 dev 적용보류·AC11 사용자확인대기, 전체 F11 미완료다. 소유5174 종료를 요청했으며 기존 문서검사 증거 재사용/추가검사0이다.

### 종료 회수·추가 정적 발견

frontend 소유 PID78180 SIGTERM1회·exec1793 exit143·5174 listener 없음 인계를 수신했다. 사용자 포트 불간섭·추가실행0이다. frontend 읽기 검토에서 ResetPages.tsx의 형제 ResetDecision/TemporaryPassword가 동일한 id/version key를 사용하는 정적 결함을 확인했다. 초기 원문 닫기로 TemporaryPassword를 제거하는 전이와 관련될 수 있으나 이번 reason 소실의 인과는 실증하지 않았으며 패치/재실행0이다. 이전의 ‘확인된 제품 결함0’ 표기는 이 발견 전 시점의 상태다. root/소유자에게 구조적 결함과 인과 미확정을 구분해 인계했다.

## 추가 승인 · key 최소수정/포인터 진단·마지막 Chrome 7회차

사용자 **“수정·검증 1회를 승인합니다.”**를 root가 직전 PLAN-016의 key 두곳 최소수정+포인터진단+같은 마지막 경계 누적7차 단1회 승인으로 인계했다(2026-11-23). 제품 key 수정은 frontend 소유자가 수행하고 QA는 최종 source/5174 ready 인계 후에만 실행한다. 기존 PASS3/HTTP/PNG/DB/타입/build 반복0·fallback/자동retry0·실패 후 수정/8차0이다.

QA 실행기의 마지막 경계에서만 재발급 준비를 CDP 포인터 down/up 단1회로 바꿨다. 실제 focus·trusted click1·선택 상세 유지·재발급 form 출현을 고정부울로 관측하며 click이나 form 대기를 실패해도 다른 입력으로 fallback하지 않는다. 이 버튼의 native 키보드 검증은 미검증/수동 별도다. 기존 PENDING 승인→ISSUED/원문닫기→재발급 hold→logout204/익명 ready/실cancel/다른계정/late 원문·storage0 기대를 유지한다. 명령은 `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 7`이다. 원문 예외/DOM/입력값/추가캡처0을 유지한다.

### 승인7차 실제 결과 · 로그아웃 준비 대기에서 중단

frontend의 key 두곳 `decision/${id}/${version}`·`temporary/${id}/${version}` 변경을 실제 source 읽기로 확인했다. 다른 제품 변경/타입/build/test 반복0이다. 소유5174 PID81086/exec37967 ready58ms 인계 후 위 명령을 기존 require_escalated 경로로 누적7차 단1회 실행했다. [browser-7.json](browser-7.json), 시각2026-11-23T03:08:42.533Z·exit1 FAIL·자동retry0이다.

승인/원문닫기 사전조건, 재발급 버튼 unique/enabled/focus·trusted click1·선택상세 유지·재발급 form 출현, 재발급 reason 입력 전5단계 모두 PASS했다. 재발급 응답 hold와 해당 networkId 확인에도 도달했다. 따라서 이번에는 5·6차의 재발급 폼 미출현을 관측하지 않았다. key/포인터를 함께 변경했으므로 어느 하나만으로 이전 현상을 해결했다고 단일 인과를 확정하지 않는다.

이후 `button-로그아웃` 준비 대기에서 WAIT_TIMEOUT(고정 함수 wait/button/scenario)이 났다. helper는 textContent.trim 일치·!disabled·getClientRects>0 전체를 기다리며 이번 결과에 로그아웃 요소별 부울은 수집하지 않았다. auth/선택상세/재발급form은 유지되고, formBusy=true/사유 disabled는 지연 POST 중 정상 상태다. 로그아웃 버튼에 실제 키/클릭을 보내기 전 실패이므로 logout204/익명 ready/실cancel/새계정/late 검증은 미도달이다.

정적 분석: 실제 logout은 AuthNavigation의 `.navigation-logout`이고 disabled는 auth.busy뿐이며 Icon은 텍스트가 없다. 마지막-only 분기는 viewport를 명시하지 않는 반면, 앞 checkpoint를 수행한 첫 회는 layout helper가1440으로 설정한다. Shell은768px 이하에서 기본 닫힌 `.sidebar-content`를 display:none으로 만들어 그 안 logout을 숨긴다. **실제7차 innerWidth/menu/버튼rect는 기록하지 않아 반응형 메뉴 숨김을 확정 원인으로 삼지 않는다.** 확인된 QA 준비 차이는 독립 checkpoint에 명시 viewport가 없고 logout 표시 조건 관측이 빠진 점이다. 최소 보완 후보는 desktop1440 명시와 logout 존재/활성/rect·메뉴 상태의 고정부울 확인이다. 이를 승인 없이 구현/실행하지 않았다.

API 대역 오류0·실 API/DB 쓰기0·추가 PNG0·기존 HTTP/앞3 반복0, 프로필 close/정리 처리다. 승인1회 소진 즉시 수정/추가진단/8차0으로 중단하고 소유5174 종료를 요청했다. 필터 및 이번 재발급 준비 버튼 native 키보드는 별도 미검증/수동 대상으로 유지한다. dev/사용자 확인 대기·F11 전체 미완료이며 기존 문서검사 증거를 재사용해 추가검사0이다.

서비스 회수: frontend 소유 PID81086 SIGTERM1회·exec37967 exit143·5174 listener 없음 인계를 반영했다. frontend도 logout의 SessionController.busy와 ResetController.view.busy가 분리됨, 모바일 메뉴 닫힘에서 rect0이라는 정적 조건을 확인했다. 실제 viewport/sessionbusy 관측이 없어 이번 인과는 미확정으로 유지했다. 추가 제품수정/검사0이다.

## 추가 승인 · QA viewport/로그아웃 관측·누적8~10차

root는 사용자 **“네 승인합니다.”**가 직전 PLAN-016 QA viewport/로그아웃관측 보완과 같은 마지막 경계 추가 최대3회(누적8~10차)의 명시 승인임을 인계했다(2026-11-23). 최초 성공 즉시 종료·자동11차0이며 제품 변경은 미포함이다. 제품 결함이면 멈추고 root에 보고한다. 실패 후에는 관측 근거에 따른 QA 준비/관측 오류 최소 수정만 잔여 한도 안에서 허용한다. 기존 PASS3/HTTP/PNG/타입/build/실API·DB0을 유지한다.

lastOnly8차부터1440×960을 명시하고 실제 innerWidth/innerHeight를 확인한다. logout의 존재/unique/text/enabled/rect·menu 표시·session busy(실제 logout disabled와 동일 source) 부울을 분리해 기록한다. 로그아웃도 CDP 포인터1회/trusted click1/포커스를 관측하며 fallback0·키보드 PASS 주장0이다. 기존 재발급 포인터 및 PENDING 승인/원문닫기 사전조건을 유지한다.

후반 정적 대조: ResetController의 session subscribe가 clear/abort를 호출하고 logout은 즉시 auth null 뒤 POST204→refresh를 수행한다. 합성 logout204와 session 익명 DTO/CSRF를 응답하고 UI 익명 준비까지 기다린다. 지연 결과는 유효한 request/version 증가·temporaryPassword32의 합성200이며 실 Network cancel과 late fulfill 수용/거절을 구분한다. 다른 합성 MEMBER 로그인은 API 요청필드·CSRF를 검사하고 해당 이름의 실제 current-user 표시를 확인한다. 모든 이전원문 DOM/input0·local/session storage0·재발급 POST1 기대를 유지한다. 원문·DOM dump/추가캡처0이다.

frontend 소유5174 PID84342/exec30725 ready58ms 인계를 받았다. backend/준비HTTP/제품검사 재시작0이다. 첫 명령은 `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 8`이며 실행 전 최종 source/후반 DTO를 정적으로 대조했다.

### 추가범위 첫 실행 · 누적8차

위 명령 누적8차1회, [browser-8.json](browser-8.json) 시각2026-11-23T03:16:24.079Z·exit1 FAIL이다. 1440×960 실제적용·재발급 준비/입력/hold·logout 존재/unique/enabled/rect/메뉴표시/sessionbusyfalse·포인터 trusted click1·logout204·익명 session/UI 준비·지연 요청 실제 Network cancel까지 PASS했다. 7차의 로그아웃 준비 실패는 명시 viewport/포인터 보완 뒤 재현되지 않았지만 이전 실제 viewport 미수집으로 이전 원인의 단일 인과는 확정하지 않는다.

새 계정 로그인 이메일의 `fill-focus-select-email`에서 BOOLEAN_ASSERTION이 발생했다. 존재/표시/활성/label1은 PASS, 실제 focused=true였다. frontend LoginPage는 type=email이며 새 진단은 selectionStart/selectionEnd 숫자 범위를 모든 input에 필수로 단언했다. email의 선택 범위 API 미지원(null)에 대한 QA 진단 오류로 판단했다. 제품 변경 없이 지원 여부를 부울로 기록하고 지원되는 textarea/password 등에만 범위 단언을 유지하도록 최소 보완했다. 이메일 포커스 및 CDP 입력 후 값일치 단언은 유지하므로 로그인 검증 기대를 약화하지 않는다. 실패 직전 진단도 assertion 전에 기록하도록 옮겼다. 승인된 잔여2회 안에서 다음 명령은 인자9이며 새 기능/제품/HTTP/DB/캡처0이다.

### 추가범위 둘째 실행 · 누적9차 PASS/즉시 종료

`F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-browser.mjs 9`를 기존 require_escalated 경로로 단1회 실행했다. [browser-9.json](browser-9.json), 시각2026-11-23T03:17:25.728Z·exit0 PASS·자동retry0이다. 이번 추가 승인범위의 첫 성공이므로 잔여10차를 실행하지 않았다.

1440×960 실제적용, 초기승인 POST1/ISSUED 상세·원문 미표시닫기, 재발급 포인터 trusted click1/상세 유지/form, 모든 reason 입력 단계, 재발급 POST1/hold, logout 존재/unique/enabled/rect/메뉴표시/sessionbusyfalse·포인터 trusted click1, logout204·익명 session/UI 완료, 해당 Network 요청 실제 canceled=true, 다른 합성 MEMBER의 이름이 표시된 새 로그인, 이전 모든 원문 DOM/input0·local/session storage0을 PASS했다. 이메일은 selectionSupported=false지만 focus/CDP입력 값일치 PASS, password/textarea는 selectionSupported=true/범위 PASS이므로8차 QA 진단 오류의 원인을 실제 관측으로 확인했다.

late fulfill disposition은 **REJECTED_AFTER_OBSERVED_CANCEL**이다. 실제 취소를 먼저 관측한 뒤 유효한 request/version/32자 임시값의 합성200을 주입하려 했지만 CDP가 거절했다. 따라서 원문이 다른 계정에 표시/저장되지 않은 결과와 실제 abort 동작을 입증하며, 늦은 DTO가 DOM까지 전달된 뒤 generation guard가 차단한 동적 실험으로 주장하지 않는다. 해당 세대/버전 보호는 기존 frontend 선택 unit 근거를 재사용한다.

최종 제품은 frontend 승인 key prefix 두곳 최소수정 이후 고정 source이며 이 source로7~9차 실제 Chrome 검증을 수행했다. 기존 type 최종2PASS·신규 실패3파일2차10PASS·기존 영향12 첫PASS·build 첫1PASS를 재사용했고 key-only 수정 후 타입/build/SSR 반복0이다. backend는 변경 없이 HTTP1/선택/실DB 근거를 재사용했다. 앞3 checkpoint/HTTP/기존 PNG 반복0·추가 PNG0·실 API/DB쓰기0·대역오류0·원문 artifact0·Chrome 프로필 close/정리 처리다. 10차 및 추가 진단/제품검사0이다.

소유5174 종료를 요청했고 root는 backend 소유자에게 dev15432 migration/보존 최초1회 후속을 인계했다. QA가 migration이나 서버를 직접 실행하지 않는다. AC10 결과 수신/서비스 회수 및 AC11 사용자 수동 확인은 별도 상태로 갱신한다. native 필터/재발급 준비 버튼 키보드는 이번 pointer 성공으로 대체해 PASS 처리하지 않는다. 사용량 계측은 OPS04 충돌로 독립 F11 집계 불가/root 관리·QA 수집0, Git commit/push0이다.

서비스 회수: frontend가 PID84342/명령/cwd/listener를 재확인해 SIGTERM1회 정상종료, exec30725 exit143·5174 listener 없음을 인계했다. 사용자 포트/프로세스 불간섭·제품/검사/HTTP 추가0이다. API3001은 앞선 owner 종료 상태이며 이번8~9차에 재시작하지 않았다.

검증된 QA 예방 인계: 독립 checkpoint는 이전 흐름에서 암묵적으로 설정한 viewport를 의존하지 않고 명시한다. 요소 준비·입력 단계와 고정 예외 분류를 분리하고, email 등 숫자 selection API 미지원 타입은 capability를 관측해 지원되는 범위만 단언한다. trusted click/목표 form 출현으로 입력 전이와 업무 결과를 구분하고, 실제 cancel 뒤 late 주입 거절을 DOM 도달 실험으로 표시하지 않는다. 초기 필터1~4의 native 입력 원인 및 key/포인터 중 단일 원인 여부는 여전히 미확정이라 확정 교훈으로 만들지 않는다. 공통 Workflow/교훈 반영은 root 소유이며 QA는 수정하지 않았다.

## dev migration 최종 인계 · AC10 PASS

root가 backend 소유자의 `node scripts/f11-migration-check.mjs dev` 최초1회 PASS를 인계했다(2026-11-23T03:18:33.354Z·exit0). owned space-hub-local/PostgreSQL18.7·F01F02 identity 확인, 기존 baseline/grants/CHECK/User authVersion·status·role/credential/MFA/session/전체 이력/bootstrap 보존, 신규 false/null·가짜 reset0·최소 runtime 권한을 확인했다. dev probe/실계정 변경0이다. 전후3000/9229/3001 listener 없음을 owner가 확인했다. [backend 인계문서](../../../backend/docs/f11-password-reset.md)를 근거로 재사용하며 같은 실행을 QA 추가 회차로 중복 계산하지 않는다.

사용자는 IntelliJ에서 직접 재시작할 수 있는 준비 상태다. AC11 합성 분실 요청→타운영자 승인/안전 전달→임시 로그인/최초 변경/재로그인 및 본인 변경, native 상태 필터·재발급 준비 키보드 수동 확인은 root 안내/사용자 보고 대기다. 독립 QA와 dev 적용이 끝났다고 사용자 수동 확인을 대신 PASS 처리하지 않는다. QA/서비스/DB/타입/build/문서검사 추가 실행0·Git push0을 유지한다.

## UI 수용 결함 · 별도 최초 범위 F11-UI-FILTER

사용자 수동 피드백으로 요청 상태 select 디자인 누락/버튼 세로 배치가 보고됐다. root와 frontend는 기존 승인 F11 UI 수용 결함의 최소 수정으로 ResetPages.tsx 한곳 `membership-toolbar review-toolbar`를 `membership-toolbar review-actions`로 교체했다. 기존 공통 flex/select CSS를 재사용하며 새 CSS/로직/타입/build/test 반복0이다. 이 필터 시각 범위는 기존 late checkpoint9차/미실행10차와 별개인 최초 검증이며 실패 포함 max3·자동retry0·첫 성공 즉시 종료다. 작성자/쓰기 소유권은 기존 QA·qa/**만 유지한다.

새 [필터 실행기](../../scripts/f11-filter.mjs)는 기존 CDP/순수 합성 fixture를 재사용한다. 1440 select44px·border1px solid #8A91A2/radius8px·버튼 가로/하단 정렬, 360 overflow0/각 요소 화면 내 배치와 원래 PENDING 빈 검색/refresh 합성 요청만 검증한다. native select 키 입력은 반복하지 않으며 수동 미검증 상태를 유지한다. 기존 전체 F11/late/HTTP/DB/실계정/타입/build/설치/준비HTTP0이다. 모든 API 대역·외부/비API쓰기 전송전 차단·격리 profile·이메일 가림/비밀빈 화면 PNG최대2를 유지한다.

frontend 소유5174 PID91309/exec70557 ready68ms 인계와 실제 수정 source/CSS를 읽어 대조했다. 첫 명령은 `F11_WEB_ORIGIN=http://127.0.0.1:5174 node qa/scripts/f11-filter.mjs 1`이며 전체 F11 제품 수동 확인은 별도 대기다.

### F11-UI-FILTER 최초1회 PASS · 성공 종료

위 명령을 기존 require_escalated 경로로 최초1회 실행했다. [filter-1.json](filter-1.json), 시각2026-11-23T03:32:15.786Z·exit0 PASS·자동retry0이다. 2·3회차를 실행하지 않았다. 1440/360 모두 select 높이44px·border1px solid rgb(138,145,162)·radius8px·flex 가로 배치·버튼과 select 하단 차이0px·overflow0/요소 화면 내 배치를 확인했다. 초기 PENDING 빈목록과 ‘목록 새로 확인’ 포인터1회가 동일 PENDING/limit20/CSRF의 합성 POST를 각각1번씩 보내 총2회임을 확인했다. 실제 API/DB쓰기0·대역오류0·외부/비API쓰기 전송0이다.

- [1440 필터 이미지](../../artifacts/F11/filter-1440.png): 공통 스타일이 적용된 select와 새로 확인 버튼이 나란히 하단 정렬되어 있다.
- [360 필터 이미지](../../artifacts/F11/filter-360.png): 두 요소가 화면 내 가로 배치되고 빈 목록/상세 카드가 자연스럽게 쌓인다.

두 PNG 모두 view_image로 직접 검토했다. 데이터는 순수 합성 빈 목록이며 로그인 이메일을 촬영 전 숨겼다. 입력값0·임시원문/MFA/복구 pane 없음·메모리 secret body노출0 guard를 확인했다. 원문/clipboard/HAR/trace0, 기존 PNG는 덮어쓰지 않았다. 원본 F11 Chrome9/10 회차에 섞지 않고 이 시각 범위 최초1PASS로만 기록한다. native select 키 입력 및 재발급 준비 키보드 수동 대기는 유지하며 이번 검증을 실제 서버 정합성이나 전체 F11 사용자 확인 PASS로 확대하지 않는다.

임시 profile close/정리 처리·소유5174 종료 요청을 완료했다. 추가 제품/타입/build/test/문서검사/HTTP/DB 실행0이다. 전체 F11은 독립 QA/dev 적용 PASS·사용자 IntelliJ 수동 재확인 대기 상태를 유지한다.

필터 QA 서비스 종료 인계: frontend 소유 PID91309/명령/cwd/listener 재확인→SIGTERM1회·exec70557 exit143·5174 listener 없음. 사용자 포트 불간섭·제품/검사/HTTP 추가0이다. 성공 범위 재실행 없이 원본 기록만 마감했다.

## 최종 사용자 수용 · F11 완료

2026-11-23 root가 사용자의 최신 원문 **“인텔리제이로 수동 확인도 완료하였습니다.”**를 F11 최종 수동 수용으로 인계했다. 직전 root가 이력 UI만 확인 완료/F11 전체 수동 확인 별도임을 명확히 구분한 뒤 받은 답변이다. 이력 CSS 후속은 앞선 사용자 **“확인하였습니다”**로 수용됐으며, 이번 원문은 전체 F11 IntelliJ 확인을 완료했다는 별도 보고다.

AC11은 안내한 F11 전체 수동 흐름과 필터/재발급 준비 키보드 수동 보완을 포함해 사용자보고 PASS로 반영한다. agent가 사용자 IntelliJ를 직접 관측하거나 자동 native 검사를 추가 수행한 것으로 표시하지 않는다. 앞선 수동 확인 대기 문구는 당시의 이력이며 이 최종 상태가 우선한다. 기존 QA 실패/승인/회차와 실제 HTTP/test DB·합성 UI·실취소 후 late fulfill CDP 거절의 한계는 그대로 보존한다.

AC01~11 근거를 합쳐 **F11 최종 완료·필수 미완료0**으로 판정한다. QA 소유 합성자료/프로필 정리와 소유 서비스 종료 근거를 유지한다. 이번 반영은 qa/reports/F11/runs.md 문서만 수정했으며 제품/스크립트/서비스/DB/HTTP/Chrome/문서검사/Git 추가 실행0이다. UI01 및 OPS04는 별도 미완료 상태이며 F11 완료로 닫지 않는다. OPS04 충돌에 따른 F11 독립 정량 계측 불가는 유지하고 QA 별도 수집0·agent Git push0이다.
