# F07 누적 검증 원본

승인: PLAN-008 v1.0 F07, 2026-11-18 KST 사용자 **“PLAN-008 v1.0 F07 승인합니다”**. 작성자 `/root/qa_f06` · GPT-6.1 Sol/high · 쓰기 `qa/**`만. [계획 AC01~09](../../../docs/plans/PLAN-008-F07-direct-signup-pending.md), [가입 계약](../../../docs/contracts/F07-signup-api.md), [backend 실행 근거](../../../backend/docs/f07-verification.md), [frontend 실행 근거](../../../frontend/docs/f07-verification.md)를 따른다.

자동 retry0. 동일 검증 범위는 최초 실패 포함3회 상한이다. 성공 묶음은 반복하지 않았다. F06 build4/설정3 및 기존 성공 결과는 [F06 원본](../F06/runs.md)에 유지하고 F06 전체를 재실행하지 않았다. 이번 검증은 신규 가입 영향·실제 UNIQUE 경쟁·가입 호출 제한·Chrome 가입 흐름의 추가 범위다. 대상은 미커밋 F07 통합 working tree, API3001/웹5174/test PostgreSQL15433이다.

## 개발자 실행 인계

날짜는 모두 2026-11-18 KST이며 정확 시각이 없는 행은 소유자 인계에 초 단위 시각이 제공되지 않았다. backend 명령 cwd `backend/`, frontend 명령 cwd `frontend/`. 실패·미실행·모의/실제 근거를 구분한다.

| 범위 | 실제 명령 | 누적 회차·결과 |
| --- | --- | --- |
| F07 backend 통합 build/타입 | `node scripts/backend.mjs build` | #1 PASS, F07 새 통합범위. 별도 typecheck 반복 없음 |
| F07 policy/transaction/throttle/HTTP | `node scripts/backend.mjs test dist/tests/f07.test.js` | #1 PASS4/4. 14/15/128/129 code point·Unicode/공백원문·blocklist/NUL/surrogate·입력/notice, 모의rollback/UNIQUE/503, signup/login domain·한도분리, 인증중signup idle불변, HTTP201/noCookie/고정오류/parser/no-store·로그 |
| test migration·보존 | 안전 Node wrapper의 `node scripts/db.mjs deploy test` | #1 FAIL migration 단계. 원문 P코드 미수집. 자체 이동 후 빈 migration 디렉터리 잔존 확인, 기존 데이터 변경 미시작 |
| test migration·보존·CHECK | `node scripts/f07-migration-check.mjs test` | #2 PASS, 2026-11-18T03:33:36.094Z. 자체 빈 이전 디렉터리만 제거 후 실행. F01/F02/F05/F06/runtime권한 전후보존, 기존/신규허용·금지 reason7개 rollback probe/cleanup |
| 실제 최소 signup smoke | `node scripts/f07-qa-driver.mjs smoke test` | #1 PASS. 제출1회→PENDING/MEMBER·hash원문·noticeevent·공백부서생략·세션미발급→SELF_ONLY login→인증중signup409·기존session/idle불변→logout/소유합성cleanup |
| backend 문서 | 두 F07 문서 local link/code fence 검사 | #1 FAIL 미래 QA원본링크 미존재→미래경로를 코드문자열로 표시→#2 PASS. 앱검사 아님 |
| backend 실제 로그 | 안전 key allowlist 읽기 | #1 PASS. raw 로그 복사 없음 |
| F07 frontend 타입 | `pnpm typecheck` | #1 PASS |
| F07 단위/SSR·로그인/shared 영향 | `node --disable-warning=ExperimentalWarning --test tests/signup.test.ts tests/signup-ui.test.ts tests/auth-ui.test.ts tests/ui.test.ts` | #1 PASS10/10. 정책·payload·계정변경취소/late폐기·오류/중복submit·고지/필드·직접완료페이지 비보증 |
| 공통 transport 추출 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='authentication transport' tests/auth.test.ts` | #1 PASS1/1, F06 전체 미실행 |
| F07 frontend bundle | `pnpm build` | #1 PASS Vite8.3.8·103modules |
| frontend 공백 | `git diff --check -- frontend` | 소유자 #1 PASS. QA는 Git행위 없음 |
| dev CHECK migration·읽기 보존 | `node scripts/f07-migration-check.mjs dev` | #1 PASS, 2026-11-18T03:50:03.678Z. migration/기존데이터/runtime grants/F01F02/validated CHECK 모두true. constraintCases0·rollbackProbe NOT_RUN_DEV, dev합성probe 없음 |

transaction 실패·DB/해시 기반503·Guard의 PENDING 차단은 모의/기존 선택 단위 증거이며 실제 DB 장애를 주입한 것으로 보고하지 않는다. 실제 가입에서 정상 transaction commit·DB UNIQUE·event CHECK·실제 한도 동시성을 별도로 확인했다. 기존 ActiveMemberGuard는 ACTIVE만 허용하는 코드를 유지하고 SELF_ONLY 가입회원 로그인/대기 상태를 Chrome에서 연결 검증했다.

## 독립 QA 예산·순서

첫 읽기 `node backend/scripts/f07-qa-driver.mjs budget test` #1 PASS(2026-11-18T03:41Z): signup-IP1/10 남9, login-IP1/100 남99, reset03:45Z/KST12:45. fixture `budget()`는 HMAC 키/비밀을 출력하지 않고 count/remaining/resetAt만 반환한다. 소유자 다른 fixture와 동시에 데이터 변경하지 않고 순차 실행했다.

예약 전 잘못된 입력/Origin/CSRF로 예산소모0을 검증한 뒤, 같은 정규화 이메일3건 경쟁+네 번째 이메일429에4회, Chrome 실제가입에1회를 배정했다. 해당 창 최종 signup6/login2. 오류·계정변경은 CDP 대역으로 가입 예산을 사용하지 않았다. 자연스럽게03:45Z 창이 바뀌었으며 카운터를 삭제/초기화하거나 잠금 해제를 위해 재시도하지 않았다. 마지막 IP 검사는 새 창에서만 실행했다.

## 독립 실제 실행·누적 회차

아래 명령 cwd는 repository root. Node/CDP·기존 fixture만 재사용, 설치·서비스시작/종료·설정변경·타폴더쓰기·Git·별도사용량 수집0. Network/Chrome/DB는 알려진 sandbox 제약에 대해 도구 escalation을 거쳐 실행했고 실행 전 권한거절/환경실패는 없었다.

| 묶음·AC | 실제 명령 | 누적 회차·결과·안전 증거 |
| --- | --- | --- |
| API 보안/정규화경쟁/이메일한도 AC01~05/07 | `node qa/scripts/f07-http.mjs core` | #1 PASS, 03:42:36.945Z. [결과](http-core.json) |
| Chrome 빈폼 레이아웃·고지 AC06/07 | `node qa/scripts/f07-browser.mjs real` | #1 PASS, 03:43:58.797Z. 360/1440·레이블/자동완성·고지·선택부서·법적동의오표시없음. 아래 통합실패와 별도 성공범위로 종료. [결과](browser-real.json) |
| Chrome 실제가입·원문·완료·로그인 AC01/03/04/06 | 위 `real` 내부 실제가입 통합 | #1 FAIL, 가입 제출 전. signup5/login1 예산 불변. 당시 안전한 세부단계 미수집으로 상세원인 미확정 |
| 같은 Chrome 실제가입 통합 영향만 | `node qa/scripts/f07-browser.mjs real-signup` | 누적 #2 PASS, 03:44:44.244Z. 성공한 레이아웃 미반복. 당시 paste 편집명령/이벤트2회·원문일치·단1POST·DB/별도로그인/대기/완료refresh 비보증 확인. [결과](browser-real-signup.json). 실행수단/부작용은 아래 기록 참조 |
| Chrome 오류 AC05/06 | `node qa/scripts/f07-browser.mjs errors` | #1 PASS, 03:45:38.092Z. Network/CSRF/503/429/409 CDP 대역, 자동 POST 재전송0·고정안내/비밀번호정리. [결과](browser-errors.json) |
| Chrome 계정변경/late AC06 | `node qa/scripts/f07-browser.mjs race` | #1 PASS, 03:46:06.395Z. 중복POST1·변경시취소·late201폐기·직접완료경로 비보증. [결과](browser-race.json) |
| 실제 IP한도 경합/로그인분리 AC05 | `node qa/scripts/f07-http.mjs ip-limit` | #1 PASS, 03:46:39.698Z. [결과](http-ip-limit.json) |
| 실제 가입 후 로그 AC05/07 | inline Node read-only 로그 schema/민감레이블 검사 | #1 PASS, 03:47:22.621Z. signup 로그37개·모든 request key 허용목록·민감원문레이블/PHC/합성이메일 비노출. raw복사0. [결과](log-safety.json) |

HTTP core: dev/localhost/null/외부 Origin403·변조CSRF403, role/status/confirmation추가키·객체·배열·제어문자·notice불일치·14/129자·흔한비밀번호·NUL/surrogate400. 고정 code/requestId/no-store·입력반사없음, 예산/생성행 변화없음. trim/lowercase가 같은 이메일3concurrent는 정확1×201+2×409, PENDING/MEMBER·Argon2id 원문일치·부서없음·credential1·noticeevent1·session0·Set-Cookie없음·응답키status/nextAction만. 네 번째429·정수Retry-After, 생성된 계정불변·다른기존행 exact baseline보존·login domain불변.

Chrome #2: 앞뒤 공백·decomposed Unicode·emoji를 포함한 임의 합성 비밀번호와 입력부서로 실제 가입. DB의 원문 비밀번호 검증/Argon2id/trim된 부서일치·정확1event·세션0 확인. Tab/Enter·중복제출에도 signup POST1, 확인 비밀번호는 payload에서 제외·정확한 noticeVersion·허용키만 전송. 자동로그인없음→완료표시→refresh는 완료보증안함→별도 F06 로그인 원문일치→PENDING SELF_ONLY 안내→로그인중signup폼없음→logout. local/sessionStorage0·URL개인정보없음·HttpOnly·console비밀비노출. 실제 개인정보 화면의 스크린샷/HAR는 남기지 않았다.

Chrome 오류: 각 모드 signup POST1만, network실패는 이미접수가능성과 수동로그인 안내·자동재전송없음, CSRF실패는 readonly session1회만 준비, 503/429(Retry42)/409는 서버 unsafe message 미반사·고정한국어·완료페이지이동안함·password/confirmation 비움. CDP 입력은 Input.insertText로 모의 삽입이며 실제 OS붙여넣기로 보고하지 않는다.

Chrome 계정변경: pending signup을 CDP에서 보류하고 중복submit을 해도 POST1. BroadcastChannel을 통해 합성 SELF_ONLY 계정 응답으로 바꾸면 요청취소·입력제거·완료페이지이동안함·늦은201 무시. 폐기된 request의 fulfill 거절은 해당 Network.loadingFailed canceled=true가 확인된 경우에만 허용(F06 교훈), 아니면 실패 처리. 실제 계정/세션을 발급하지 않는 대역이며 이 시나리오로 서버 권한 변경을 완료했다고 주장하지 않는다.

IP최종: 새 창 signup0/login0에서8개 합성가입 허용→서로다른 후보4concurrent 중2×201/2×429. 정확10회 경계이며 login카운터는 그대로0. 같은 제한 중 별도login 요청은 INVALID_CREDENTIALS401로 정상 인증검증에 도달해 가입/로그인 domain분리 확인. 마지막 안전예산 **signup11(포화)/10·남0, login1/100·남99, resetAt2026-11-18T04:00:00Z / KST13:00**. 현재 testloopback 가입429는 예상 상태, 로그인은 별도 예산이다. 만료 후 서비스 bounded정리 대상이며 전체카운터삭제0·dev무변경.

## 실패·부작용·예방 기록

`F07-QA-INPUT-01` Chrome 실제가입 통합 #1은 POST 전 assertion실패, 상세단계가 없어 원인을 확정하지 못했다. OS 가상키 코드는 혼용하지 않았으나 headless Meta+V만으로 붙여넣기를 실행하지 못했을 가능성을 검토했다. #2에서 CDP editing `commands:['paste']`와 실제paste 이벤트/원문값일치를 함께 확인해 통합범위 PASS, 제품 수정0·레이아웃재실행0·최초실패도 같은 누적회차에 포함했다. #3 미사용.

중요 실행수단/부작용: #2가 끝나기 직전까지 브라우저 `navigator.clipboard.writeText`로 임의 **합성** 비밀번호를 OS 클립보드에 넣었다. 원래 클립보드는 읽지 않았고 복원할 원문은 없다. root의 **사용자 클립보드 읽기/변경 금지** 지시가 #2 종료 직후 도착했으며 root가 사용자에게 합성값 변경·원문 미열람·복원불가·이후접근중단을 알렸다. 이후 추가 삭제/복원/읽기/쓰기 시도0. 재사용 스크립트에서 writeText/clipboard permission을 제거했다. 이 예방수정 후 실제가입 통합은 재실행하지 않았고, 수정된 Input.insertText는 다음 예정 errors/race에서만 사용했다. Input.insertText를 실제 OS paste PASS라고 표시하지 않는다. 사용자 실제 붙여넣기는 AC08 IntelliJ 수동 확인에 포함한다.

검증된 교훈 제안: 사용자 OS클립보드는 QA에도 읽거나 바꾸지 않는다. 모의 text삽입과 native붙여넣기를 구분하고 native검증은 사용자에게 맡긴다. 비밀은 숨기되 실패단계/고정오류종류/취소boolean을 남겨 제품실패와 하네스실패를 구분한다. root가 공통 Workflow/개선 기록을 관리한다.

읽기 진단 중 최초 `rg`의 미존재 shell glob이 zsh에서 확장 거절되어 검색은 시작되지 않았다. 즉시 실제 파일목록을 조회한 뒤 디렉터리 rg로 필요한 logger 구간만 읽었다. 앱/로그검증 회차가 아니며 검색실패를 로그 비밀0건 근거로 삼지 않았다. 실제 로그 검사는 별도 위 #1 PASS다.

## AC 판정·남은 작업

| AC | 독립 판정·근거 |
| --- | --- |
| AC01 | PASS 실제API경쟁/실제Chrome·DB정확1세트·역할주입거절·부서없음/공백(개발smoke)/입력 |
| AC02 | PASS 실제 정규화이메일3경쟁 정확1성공·2중복409·기존baseline/계정불변. transaction 실패/일부생성없음은 개발모의 증거 구분 |
| AC03 | PASS. 개발 code point14/15/128/129·원문정책 + 실제HTTP14/129/NUL/surrogate/blocklist·실제Chrome Unicode/공백/hash원문/login. 실제 OS붙여넣기는 AC08 사용자수동확인으로 보완 완료 |
| AC04 | PASS 실제가입세션없음→별도SELF_ONLY로그인/대기·로그인중폼차단. 인증중API409/idle보존·ActiveMemberGuard 차단은 개발/기존단위 증거 재사용 |
| AC05 | PASS 실제 Origin/CSRF/no-store/오류/UNIQUE·계정/IP동시한도·domain분리·실제로그. 실제 DB outage는 주입하지 않았고503/rollback은 모의 |
| AC06 | 자동범위 PASS Chrome360/1440·실제Tab/Enter·가입/완료/login/대기·오류/중복/취소·스토리지/console·원문제외. #1하네스실패→같은통합 #2PASS 및 clipboard부작용 구분 |
| AC07 | dev/test PASS. 고지버전/정확event/로컬안내/소유인증미보증·표식/기존/권한보존·합성cleanup. backend dev CHECK 후속 #1 PASS 재사용, dev 합성probe 미실행 |
| AC08 | PASS(사용자 수동 확인). 2026-11-18 KST 사용자 “인텔리제이로 수동 확인 완료하였습니다.”. 직전 요청한 dev 합성정보 회원가입·실제붙여넣기·별도로그인·승인대기·logout의 완료확인. 자동검사와 구분하며 사용자생성dev회원 자동삭제금지 |
| AC09 | PASS. QA 계약/누적회차/모의·실제/미검증 기록과 root 공통Workflow 교훈·usage finish 1회·`.cache/usage/F07/analysis.md` 작성 완료 인계(2026-11-18 KST). 역할별 등록구간 기준, root 잠정·부모 포함관계 미확인으로 총합 보류·등록 전 누락 명시. 로컬 수치를 QA에 복사하지 않음 |

최종 F07 판정: **구현·검증 완료**(2026-11-18 KST). 실행한 제품 시나리오 PASS, 미해결 제품 결함0. dev/test 적용·AC08 사용자수동확인·AC09 root 사용량 분석/공통개선 반영까지 완료됐다. 테스트 도구의 clipboard부작용은 위 사실대로 보존하며 GitHub 전송 승인/상태는 기능 완료와 별도로 root가 관리한다. 실제 DB장애·메일발송·이메일소유인증·회사최종방침·공개HTTPS·운영자MFA는 이번 실제검증 완료로 표시하지 않는다.

## 환경·정리·소유권

- 테스트 서비스 종료 완료(소유자 인계 재사용): backend는 소유 API PID62188/exec99332를 TERM한 뒤 2026-11-18T03:50:16Z 3001 listener없음을 확인. frontend는 소유 웹 PID64528/exec26472를 TERM한 뒤 exit143·5174 listener없음을 확인. 로그는 기존 역할별 `.cache/f07/`에 보존. QA는 서비스시작/종료하지 않았다. 사용자3000/5173/9229 미접촉; dev CHECK적용은 backend 소유 실행만 수행.
- `createSignupFixture`는 test 소유권/F01/F02 검증 후 후보등록→API생성→자기후보 ID만 cleanup한다. 매 실행 기존 user/credential/event/bootstrap exact baseline보존과 close성공 PASS. F05 초기운영자/비밀/완료표식/다른회원·전체throttle 변경0. 동시에다른fixture변경0.
- Chrome 임시프로필은 `qa/artifacts/F07/chrome-*`에 생성 후 Browser.close로 삭제했다. 입력 전 빈폼360/1440 PNG2장만 비추적 보존해 QA가 시각검사(겹침/가로넘침/잘림없음)했다. 민감PNG·credential/CSRF/cookie/PHC/본문/HAR원문 산출물 없음. 실행 중 메모리의 합성자격만 사용했다.
- 마지막 가입창04:00Z/KST13:00까지 testloopback 가입429 예상, login남99. 카운터를 지우지 않고 만료를 인계했다. 성공묶음/카운터정리검사 반복은 필요하지 않다.

최종 문서/산출물 검사(2026-11-18 KST): 로컬 링크 누락0·code fence균형·임시Chrome프로필0·재사용스크립트clipboard접근코드0·텍스트후행공백0·결과JSON 민감원문필드0·artifact제외규칙 확인. 문서검사는 앱/DB/브라우저 재검증이 아니며 Git명령을 사용하지 않았다.

최종상태 후속 반영(2026-11-18 KST): backend dev 최초1회 결과와 API/웹 소유자 종료 인계를 재사용했다. 당시 root가 실제 붙여넣기를 포함한 IntelliJ 질문을 사용자에게 전달했고 아래 사용자 답변으로 AC08 확인이 완료됐다. 이번 갱신은 QA 문서만 수정했으며 앱·DB·브라우저 검사, 계측, Git 행위를 재실행하지 않았고 기존 회차·한도를 유지했다.

최종 사용자 확인·분석 반영(2026-11-18 KST): 사용자 **“인텔리제이로 수동 확인 완료하였습니다.”**를 직전 IntelliJ 가입/실제붙여넣기/별도로그인/대기/logout 요청의 수동 완료확인으로 기록했다. root usage finish 1회·로컬 분석 작성·공통Workflow 교훈 반영 완료 인계를 재사용해 AC09와 전체 F07을 완료로 갱신했다. 기존 clipboard부작용·실제/모의·미검증 경계·누적 회차는 유지했다. 이 갱신에서는 앱·DB·Chrome·계측·Git 검사를 재실행하지 않았고 qa 문서 밖에 쓰지 않았다.
