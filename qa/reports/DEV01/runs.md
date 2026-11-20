# DEV01 독립 QA 누적 원본

기준 [PLAN-015 v1.0](../../../docs/plans/PLAN-015-DEV01-development-mfa-session.md)·[계약](../../../docs/contracts/DEV01-mfa-freshness.md). 사용자 ‘PLAN-015 v1.0 DEV01 승인합니다.’(root 확인2026-11-20 17:01KST) 범위다. 담당기존QA/Sol high/thread재사용,쓰기qa/**만·OPS05독립계측0(root가OPS04활성한계관리)이다.

## 범위와 한도

새DEV01의독립HTTP/브라우저각최초포함max3·자동retry0·성공즉시종료다. UI01기존한도/성공범위를초기화하거나전체F17/APG를반복하지않는다. 환경실패도실행시작후는회차소비,4차전추가사용자승인이필요하다. **독립HTTP1/3PASS·브라우저1/3PASS·AC06사용자보고PASS로DEV01최종수용완료다.**

독립HTTP는 [dev01-http.mjs](../../scripts/dev01-http.mjs), 실제Nest/Express/Guard/AuthService/actorInTransaction·AppModule를기존build산출물에서재사용한다. 합성runtime/auth/mfa설정3인자명시+PrismaProvider메모리override로실DB/실env/키읽기0이다. configureHttp안전sink·임의loopback listener를실행중에만소유/종료하고backend밖쓰기/실사용포트관리0이다. 실제논리dev설정검증을통과시키지만test15433을devDB로위장하지않으며어떤DB에도접속하지않는다.

F08승인경로는실Guard→실authenticate→실transaction actor→현재정책을관측하고통과직후후속read에서의도중단한다. policy observer/counter는원래메서드를호출하며인증을무조건허용하는mock으로바꾸지않는다. 업무쓰기observer0/후속read도달과거절을기록한다. 의도중단503은정책경계도달근거이며실제승인성공/commit/DB정합성PASS가아니다. Guard후증명/인증버전변경의tx재검사는추가가치다.

브라우저는 [dev01-browser.mjs](../../scripts/dev01-browser.mjs), 기존CDP/순수Authfixture만재사용한다. explicitloopback origin·격리profile/pipe·전요청Request가로채기·동일originAPI전부대역·외부/쓰기/미등록API전송전차단이다. 실제5173프로세스/설정/사용자context무접근·서비스시작/준비HTTP0이다. DEV_SESSION/RECENT대표PNG최대2,모든입력빈값·QR/seed/codes없음·로그인이메일가림guard를둔다.

## 개발 근거 재사용

- [backend 인계](../../../backend/docs/dev01-mfa-freshness.md): build1은테스트transport타입TS2352실패,NodeHTTP구체대역최소수정후build2PASS. 새설정/정책/직접경계5건첫1PASS,영향F08/F09/F10/F17선택4건첫1PASS. 각설정행렬/모든tx/MFA비밀번호·새기기proof를QA에서전체재실행하지않는다. dev옵션true반영은소유자확인,실프로세스재시작/적용은미확인이다.
- [frontend 인계](../../../frontend/docs/dev01-mfa-session.md): type최초1PASS,정책/기존MFA선택11건최초1PASS,build최초1PASS. decoder누락/unknown/null/타입·동일시각/expiry/일반보호·폼/SSR/기존codes/취소/중복메모리검사는재사용하고QA는네이티브브라우저API응답→표시/guard연결만확인한다.

## 실행 준비·정확 명령

root가backend/frontend최종source고정과type/tests/buildPASS를확인한뒤최초HTTP→Chrome순서의실행을허용했다. 알려진loopback sandboxEPERM을default로반복하지않고이전성공require_escalated도구맥락을사용한다. 구문검사/새build/별도HTTP준비/패키지설치는추가하지않는다.

1. `node qa/scripts/dev01-http.mjs`: 최초1회. RECENT299999/300000실HTTP,DEV_SESSION6분초과의state/security일치·Guard/tx경계도달,절대/유휴/철회/authversion/기기/미인증/복구거절,Guard후증명/버전변경tx거절,off새provider로같은기존proof즉시RECENT복귀. 예정http-1.json.
2. `DEV01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/dev01-browser.mjs`: 최초1회. DEV_SESSION실표시/반복폼숨김·교체password유지,RECENT/누락폼표시,미인증/복구제한,unknown/expiry불일치AuthState거절·unknownSecurity오류. 최초DEV안내assert가현재앱마커/ready판정이다. 예정browser-1.json·dev-session-1440.png/recent-policy-1440.png.

최종source와route/필드/고정문구·간접쓰기/설정loader회피를정적대조했다. 현재실행PASS를주장하지않는다. 실제결과/회차/AC판정은첫실행후아래기록한다. 실제5분경과·IntelliJ재시작확인은사용자후속이며대역으로대체하지않는다. DB/schema/migration/실계정/비밀/Git/개별사용량수집0이다.

## 실제 실행 결과·누적 원본

frontend최종type/선택11건/build최초PASS와backend최종source/dist고정확인후root가원PLAN-015범위의HTTP→Chrome최초실행을허용했다. 준비코드/정적검토를완료한뒤기존성공require_escalated권한경로로아래각1회만실행했다. 별도구문/빌드/서비스/준비HTTP검사0이다.

| 범위 | 실제 명령·대상 | 누적/결과 |
| --- | --- | --- |
| 격리HTTP | `node qa/scripts/dev01-http.mjs`·기존backend/dist·진짜Nest임의loopback+가짜Prisma | 1/3PASS·exit0·2026-11-20T08:22:46.194Z·[http-1.json](http-1.json) |
| 정책UI | `DEV01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/dev01-browser.mjs`·현재frontend소스·신규격리Chrome/CDP대역 | 1/3PASS·exit0·2026-11-20T08:23:06.638Z·[browser-1.json](browser-1.json) |

### 실제 HTTP·메모리 provider 구분

HTTP는실제Nest/Express라우팅·Guard·Origin/CSRF·AuthService·transaction actor검사·현재정책이실행됐다. Prisma만메모리대역이며실DB커넥션/실사용자/키/환경파일접근0이다. request sink는내용을저장하지않고결과에는고정단계/HTTPcode/카운터만남겼다.

- RECENT299999ms는Guard1+tx1모두정책통과해의도된후속read1회에서도달했다.300000ms는Guard에서403 MFA_FRESH_REQUIRED/tx0으로거절했다. Guard당시299999→잠금후300000으로바뀐proof는tx에서403/후속read0이었다.
- DEV_SESSION의6분proof는Guard/tx각1회통과·후속read1이었다. GETsession/security는둘다DEV_SESSION/동일freshUntil=절대만료를반환했다.
- 절대/유휴만료·철회·authVersion불일치는401 SESSION_INVALID,기기버전/미인증은403 MFA_REQUIRED,복구전용은403 MFA_RECOVERY_RESTRICTED였다. 실제authenticate를허용mock으로대체하지않았고만료가sessiontouch로되살아나지않았다.
- DEV_SESSION Guard통과후issuedVersion이바뀐경우tx의실actor조회에서401/정책직접호출0/후속read0으로거절했다. 정책메서드observer는원래메서드를그대로호출했고Guard/tx위치를구분했다.
- 새RECENT provider에같은기존6분proof를넣자session/security는RECENT/만료된5분시각으로일치했고중요작업은403으로즉시복귀했다. 실제설정파일을변경하거나실backend를재시작한것이아니다.

후속read에서의도중단한503 SERVICE_NOT_READY는**정책경계통과/도달증거**다. 실제승인/업무commit·DB정합성성공으로간주하지않는다. businessWrite observer0이며sessiontouch는가짜SQL반환/카운터만존재한다.임의listener는각provider종료후닫혔고프로세스exit0으로마쳤다.

### 실제 Chrome·합성 API 구분

현재5173의첫DEV_SESSION안내가보여최종코드반영을확인했고별도준비HTTP/서버실행은하지않았다. 모든API18회는Request단계대역/forward0·쓰기/외부/미등록차단을유지했고예상밖요청/POST/영속저장0이었다. 기존사용자프로세스/설정/context/9229는접근·변경하지않고신규profile/pipe만사용해종료/임시profile삭제했다.

- verified DEV_SESSION은정확한개발용안내·반복재인증form/input0이고,기기교체를펼치면현재password필수는유지됐다. 입력/제출은하지않았다.
- 명시RECENT와정책누락AuthState/security는기존5분문구·password/OTP재인증폼을표시했다. 누락의strict기본이실제nativefetch응답→decoder→UI에서적용됐다.
- DEV_SESSION이어도미인증은최초번호확인/관리메뉴0,RECOVERY_ONLY는새기기등록전용/관리메뉴0이며개발verified안내로승격되지않았다.
- unknown정책과verified DEV_SESSION expiry불일치AuthState는bootstrap오류/로그인user0·관리화면/폼0으로거절됐다. unknownSecurity요약도오류표시/복구코드요약0으로성공을오인하지않았다. null/타입/동일시각표기등세부decoder행렬은개발선택검사근거를재사용했다.

대표 [DEV_SESSION1440](../../artifacts/DEV01/dev-session-1440.png)·[RECENT1440](../../artifacts/DEV01/recent-policy-1440.png) 두장을각각 `view_image`로직접확인했다. 개발안내와폼유무/오른보안카드가정책별로구분되고UI01카드정렬·잘림없는표시를보존했다. 모든입력빈값·QR/seed/원문codes없음·로그인이메일가림guard뒤에저장했다. 화면의이름/복구코드남은개수도합성이다. 실제MFA/DB/시간경과운영검증이아니다.

## AC 통합 판단·후속

| AC | 판단·근거 |
| --- | --- |
| AC01 | PASS·backend설정행렬/loader경계첫PASS재사용,QA실제검증된dev true/false provider구성. 설정unit전체중복0 |
| AC02 | PASS·선택개발정책+실HTTP정확시각/세션·인증거절경계 |
| AC03 | PASS·실HTTP Guard→F08tx관측/경합·쓰기0,다른직접정책7곳/현재password·새기기proof·회전은backend선택개발근거재사용.업무commit/실DB검증아님 |
| AC04 | PASS·실HTTPstate/security일치+실Chrome대역정책표시/엄격기본/unknown보호,세부decoder11건개발근거재사용 |
| AC05 | PASS·기존proof를off새provider에서RECENT즉시재평가.실env해제/실프로세스재시작미실행 |
| AC06 | **사용자보고PASS**·2026-11-20 17:30KST경사용자 ‘인텔리제이에서 정상 확인하였습니다.’ 발언을root가AC06요청에대한정상확인으로인계.에이전트직접관측아님 |

DEV01제품결함발견0·자동retry0·성공후반복0. AC01~05검증근거와AC06사용자보고로 **DEV01전체완료**를기록한다. UI01은별도미완료이며회차/수동확인을reset하거나DEV01확인으로대체하지않는다. HTTPlistener/Chrome/profile정리완료·추가소유서버없음/사용자포트관리0이다. root가OPS04혼입/OPS05집계불가를관리하며QA는수집/원본열람/usage실행0·Gitcommit/push0이다. 변경파일은두QA실행기/본원본/비추적결과JSON과PNG2개다.

원본의로컬링크/fence/후행공백문서검사최초1회PASS·exit0,추가제품/브라우저/서버검사반복0이다.

## 사용자 최종 확인·종료 기록

root가2026-11-20 17:30KST경사용자의원문 **‘인텔리제이에서 정상 확인하였습니다.’** 를AC06요청에대한최종정상확인으로인계했다. 이근거로AC06을사용자보고PASS로수용했고DEV01필수미완료0이다. 에이전트가사용자IntelliJ/실backend동작을직접관측한것이아니며실제5분정밀측정·옵션해제/복귀·실DBmutation을새로직접검증했다고확대하지않는다. 기존HTTP/Chrome대역범위와AC05모의provider한계는그대로다.

이번마감은본원본문구만갱신했다. 링크구조변경없음·추가제품/서버/HTTP/Chrome/문서검사실행0,실환경/사용자프로세스/DB변경0이다. UI01별도미완료·OPS05독립집계불가·Gitpush미실행상태도유지한다.
