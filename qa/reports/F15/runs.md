# F15 독립 QA 누적 원본

기준 [PLAN-018 v1.0](../../../docs/plans/PLAN-018-F15-login-methods.md)·[F15 계약](../../../docs/contracts/F15-login-methods-api.md). 사용자 **“PLAN-018 v1.0 F15 승인합니다.”** 전체 승인 후 backend 최종 build3·frontend 최종 PASS/source 동결을 root가 확인하고 독립 QA 구현·실행을 인계했다(2026-11-23). 기존 GPT-6.1 Sol high/QA 단일 작성자·qa/**만 쓰며 다른 역할 source/설정·실사용자값·Git·별도 사용량 수집0이다.

## 회차·환경·보안

동일 범위 최초 실패 포함 최대3회·자동retry0·성공 즉시 종료,4차는 사용자 명시 추가승인 전 중단이다. backend build/schema 준비는 각각3회 상한이며 QA가 source/dist/build/generate를 변경·실행하지 않는다. 최소 네 변경 happy·기존 서명/정책·Google admin MFA 전체 PASS는 반복하지 않는다.

actual protocol은 owner 공개 createGoogleAuthFixture/startApi({port:0,sink})·실 Nest/openid-client/RS256·소유 test15433이며 원격 Google이 아니다. 그룹별 난수 AuthConfig HMAC·fixture1개 직렬/closebaseline을 적용한다. F15 start/reauth 합산 user/IP10·callbackIP30·applyuser10·read100이며 기존 budget()은 F15 예산을 제공하지 않는다. 호출을 직접 합산해 그룹9이하로 준비하고 quota 소진/전역counter삭제0이다. 경합 그룹은 예산 때문에 concurrency와 actors 두 fixture로 직렬 분리한다.

owner ordinary API3001 PID23655/exec48206은 Googlefalse, frontend QA5174 PID28164/exec3077은 frontend 소유다. QA는 다른 역할의 서버를 직접 시작·종료하지 않고 사용 후 소유자에게 요청한다. 사용자3000/5173/9229/실.env는 조작하지 않는다. Google token/code/state/nonce/proof/cookie·현재/새 password/OTP/복구값은 메모리만 두고 boolean assert·고정오류/단계로 기록한다. 로그는 고정schema/route만, 원문 비교 guard 후 JSON을 저장한다.

## 개발 근거 회수·재사용

- [backend 인계](../../../backend/docs/f15-login-methods.md): schema 준비 generateFAIL→validate동일FAIL→수정generatePASS 총3(추가0), 최종 build3PASS(4미실행), 선택정책3개 첫PASS, testmigration 첫1PASS(07:53:13.466Z). 최소HTTP 첫네변경 PASS 뒤logout 기대helper오류FAIL→실패logout/미도달admin·signup만2PASS(07:56:46.079Z), callback오류영향 helperimport구문FAIL→2PASS(08:03:53.109Z). 실제 서명/PG 네변경 epoch1/이력/전체철회·서비스email불변/새login·Google운영자MFA회전/절대기한·admin password보호·F12최신epoch·callback409/503/PWproof보존/clear를 재사용한다.
- [frontend 인계](../../../frontend/docs/f15-login-methods.md): 타입 첫fixture literal추론FAIL→명시타입정정2PASS, 선택15개 첫1PASS, build첫1PASS. 최종 source 이후 변경0이다. strict GOOGLE_TOTP/기존MFA·F11우선·최소 body·기한/늦은응답/키보드SSR은 대역·SSR 근거이며 실제 브라우저/실Google로 확대하지 않는다.
- root handwritten/Prisma 구분: 전체 diff 공백검사의 생성 browser/client 주석6곳 trailing whitespace는 Prisma 생성물 결과다. QA가 generated를 정리하거나 이 이유로 재빌드하지 않는다.

## 독립 추가 범위·실행기

[API 실행기](../../scripts/f15-api.mjs)는 실제 helper/source에 맞춰 proof/concurrency/actors/errors를 준비했다. 큰 네 독립그룹 중 경합은 IP예산을 지키려고 두 fixture로 분리한다. CLI `node qa/scripts/f15-api.mjs 1 proof` 등으로 그룹을 선택하며 실패그룹만 다음 회차를 진행한다.

- proof: actor/session/op/F12 혼용·다른 세션 재사용·PW/Google 각 만료, 실제1분scheduler로 googleClaimsStored=false/PWproof보존/operation유효 관측. Google disabled는 해당 fixture의 합성 config 메모리에서만 설정하고 password제거/새연결503·정상password를 남기는unlink를 확인한다. 실.env/다른서비스설정 변경0이다.
- concurrency: 다른 두 session의 양수단 동시해제1승자/최소하나 유지, 다른두User의 같은sub 동시연결1승자·총epoch1. 실제 동시요청 순서를 임의 확정하지 않는다.
- actors: 실제 exchange.entered 뒤 정지/역할변경/F11 실제reset승인, 실제 context PGblocker 뒤oldsession철회 시 최종apply거절·두수단보존. role/status/attachIdentity는 소유합성 사전조건이며 F10 audit/F15 정상 연결 성공으로 표시하지 않는다.
- errors: signederror의서명변조/다른op이식·새start 이후 늦은callback·성공proof뒤old오류 재사용·F12분리. provider503 등 이미PASS한 정상오류는 서명쿠키를 마련하는 필요한 사전조건만 재사용한다.

Google payload 관측은 expireMethodProof로 deadline만 소유값에서 옮기고1초 단위 bounded DB메타조회·65초한도 내 실제 false를 검사하도록 준비했다. 단일65초 sleep/정리강제/flow삭제로 PASS를 만들지 않는다. 아래 실제 결과처럼 API·UI 각 최초1회 실행을 완료했다.

## 현재 판단

**최신 판정(2026-11-24): 독립 QA·dev 적용/보존·AC10 사용자 수용 PASS로 F15 전체 완료다.** proof·경합 두fixture(concurrency/actors)·signederror·UI를 구분해 기존 개발 PASS와 통합했다. 추가 제품 결함/수정0·backend build4/schema4/전체 happy·crypto/Googleadmin MFA 반복0이다. OPS04 충돌로 F15 독립 정량 집계 불가/root 관리·QA 수집0, UI01/OPS04 별도 대기·Git push0을 유지한다.

## 실제 API 결과 · 네 fixture 최초1회 PASS

기존 성공 require_escalated 도구 맥락으로 아래를 직렬 실행했다. 각 최초1회 PASS/exit0·자동retry0·성공 즉시 종료·각 fixture close/baseline PASS다. ordinary API3001/다른 fixture와 병렬 자료 생성0이며 원격 Google이 아니다.

| 실제 명령 | 기록 시각(UTC)·증거 | 주요 추가 결과 |
| --- | --- | --- |
| `node qa/scripts/f15-api.mjs 1 proof` | 2026-11-23T08:35:23.242Z ·[api-proof-1.json](api-proof-1.json) | actor/session/op/F12 혼용·각 만료 거절, 실제 googleClaimsStored=false/PWproof·operation유지, 합성Googledisabled 정책·PW남기는unlink PASS |
| `node qa/scripts/f15-api.mjs 1 concurrency` | 08:37:56.618Z ·[api-concurrency-1.json](api-concurrency-1.json) | 양수단 동시해제1승자·최소하나유지/두User 같은sub 연결1승자·합계epoch1 PASS |
| `node qa/scripts/f15-api.mjs 1 actors` | 08:38:33.703Z ·[api-actors-1.json](api-actors-1.json) | 실제exchange entered 뒤정지/role/F11실제reset승인, 실제context blocker 뒤oldsession철회→최종apply거절·두수단보존 PASS |
| `node qa/scripts/f15-api.mjs 1 errors` | 08:39:09.161Z ·[api-errors-1.json](api-errors-1.json) | signederror변조/다른op이식 무시, 새start 후oldcallback/current결과보호·성공후oldeerror무시·F12분리 PASS |

F15 start/reauth 합산 요청은 각9/7/8/5회로 실제IP10 한도 이하다. 기존 budget()의 F12/auth값이0인 점과 F15카운터 미포함을 구분해 기록했다. quota 임의삭제/소진0·원문로그0/고정7필드schema·route 검증 PASS다. proof payload는 deadline만 소유helper로 변경한 뒤1초간격 DB메타를 관측했고6초 내 저장false를 확인했다. PWproof와 operation이 유지돼 전체operation삭제로 PASS를 대신하지 않았다. 정리를 강제하지 않았으며 여러 동일코드API의 어느1분timer가 실행했는지는 관측하지 않아 특정instance의 정확시각으로 확대하지 않는다.

## UI 준비

[UI 실행기](../../scripts/f15-browser.mjs)·[순수 DTO fixture](../../fixtures/f15-preview.mjs)는 최종 MethodPages/methods controller/summary·inspect 복원/서버410 계약과 실제 label·type·메서드/CSRF를 읽어 연결했다. 카드1440top/360stack·키보드준비/checkbox·현재PW401유지→외부Google이동전송전대역→null email/명시LINK·성공후로그인, ADD/REMOVE복원·admin보호/409/410/취소, 응답불확실503·실inspect/apply취소/다른계정·저장0을 최소 묶음으로 확인한다. backend 네happy 변경 전체를 UI에서 재실행하지 않는다.

최초 명령은 `node qa/scripts/f15-browser.mjs 1`이다. 각 탐색1440×960·완료경로명시, 의도적으로inspect응답을hold한 경우는summary로드만 기다리며hold의busy가끝나길기다리는잘못된준비조건을넣지않았다. email선택API 미지원과password지원차이·고유 selector·포인터/portable키·로그아웃204/익명ready/실cancel을 관측한다. 이미지최대2는초기카드1440/360만·서비스email/로그인email숨김·입력빈값·secretpane0이다. 모든API와Google외부이동은전송전대역, 실제쓰기/Google0이다.

## 실제 UI 결과 · 최초1회 PASS

`node qa/scripts/f15-browser.mjs 1`을 기존 require_escalated 경로로 실행했다. [browser-all-1.json](browser-all-1.json), 2026-11-23T08:43:15.041Z·exit0 PASS·자동retry0이다. workflow/errors/late3 checkpoint 모두 첫PASS 후 종료했고2·3차 실행0이다.

1440의 카드 top 차이0px,360의 자연 단일열/overflow0을 확인했다. 이력 summary·Google연결 준비는 실제 portable Enter, 명시 확인 checkbox는 Space로 활성화하고 후속 DOM/폼·checked 상태를 확인했다. 직접 DOM click/state 변경으로 키보드 검사를 대체하지 않았다. 현재 PW401 INVALID_CREDENTIALS 뒤 session추가조회0/재입력 가능, Google Document1건은 전송 전 내부302 완료경로로 대역처리한 뒤 최신summary/events+inspect 복원·null Google email·명시 LINK 확정·새 익명bootstrap/정확 로그인 안내를 확인했다. ADD/REMOVE 완료복원·새비밀번호폼/취소·운영자제거disabled·409/410재시작·503 uncertain/자동POSTretry0도 PASS다.

inspect/apply 두 지연 요청에서 실제 Network canceled=true를 관측했다. 로그아웃은 실제 합성204 응답·후속 익명 준비 뒤 다른 합성계정 이름의 표시를 확인했다. 늦은 응답 주입 disposition은 두 경우 모두 **REJECTED_AFTER_CANCEL**이므로 실제 abort·이전 작업/Google표시/영속 storage0을 확인한 것이며 late DTO를 DOM까지 전달한 동적 generation 차단으로 확대하지 않는다. generation 세부는 frontend 개발 선택 근거를 재사용한다. 모든 API는 대역이고 실제 서버 쓰기/원격Google/다른외부 요청0·fixture오류0이다.

- [초기 두 카드1440](../../artifacts/F15/method-cards-1440.png): 바깥 top이 같고 서비스 계정·상태/설명·명시 작업을 분리했다.
- [초기 카드360](../../artifacts/F15/method-cards-360.png): 자연 세로 스크롤/단일열, 가로 잘림 없이 두 수단과 이력이 이어진다.

두 PNG를 view_image로 직접 검토했다. 기존 QA fixture의 합성 이름만 사용하고 서비스/로그인 email은 촬영 전 숨겼다. 초기 비밀번호/Google 확인폼 미표시·입력빈값·비밀/MFA/QR/복구 pane0·메모리 secret의body노출0 guard를 적용했다. 원문/clipboard/HAR/trace0이다. Google에서 매번 비밀번호를 강제 입력한다는 보장을 표시하지 않음을 화면에서도 확인했다.

frontend owner가 PID28164/node Vite --mode qa/cwd/listener를 재확인해 SIGTERM1회 종료했고 exec3077 exit143·5174 listener 없음을 인계했다. backend owner도 PID23655/cwd/명령/listener 재확인 후 SIGTERM 종료·exec48206 종료·08:45:50Z 3001 listener 없음을 인계했다. launcher exit1은 의도한 자식 SIGTERM 종료 반영이며 검증 실패가 아니다. 종료 관측은 owner 보고 근거이며 QA가 다른 역할 프로세스를 관리하지 않았다. 사용자 포트/제품/검사 추가0이다.

## dev 적용·보존 인계 · 동일 실행 재사용

[backend 최종 인계](../../../backend/docs/f15-login-methods.md)의 `node scripts/f15-migration-check.mjs dev` 최초1회 PASS/exit0, 2026-11-23T08:45:44.035Z를 재사용한다. QA 신규 회차로 중복 계산하지 않는다. 소유15432/PG18.7/migrator/F01F02 확인 후 기존 User/두version/status/role/credential/MFA/session·Google identity·전체 이력/bootstrap/CHECK를 보존했다. 승인된 provider/password DELETE 두 곳 외 기존 grant 보존, 새 DELETE 허용·identity UPDATE 거절·이벤트 append-only 최소권한 PASS, 신규 operation/flow/event0이다. dev probe는 NOT_RUN_DEV이며 실제 계정 변경0·Google 설정값 열람/변경0이다. 사용자는 이제 IntelliJ backend를 직접 재시작해 AC10을 확인할 수 있다.

## AC 통합 최종 자동 판정·한계

| AC | 현재 판정·근거 |
| --- | --- |
| AC01 | PASS · 개발 실HTTP 네 변경 중 LINK·다른email/서비스email불변·새login 근거 재사용. 독립 동일subject1승자·UI LINK/다른계정노출0 추가 |
| AC02 | PASS · 개발 Google-only 정확sub/PW ADD/직접login 근거 재사용, 독립 actor/op혼용·Google/PW 각기한·UI ADD복원/명시확인 추가 |
| AC03 | PASS · 개발 admin password보호+독립양수단동시해제1승자/최소하나유지·disabled Google제거/새연결503·정상PW남기는unlink 추가 |
| AC04 | PASS · 개발 purpose/입력·쿠키분리 근거+독립다른actor/session/operation·각만료/재사용·F12분리·signederror변조/다른op/late 확인. F12→F15 조합 전체는 소스/개발 정책 근거와 구분 |
| AC05 | PASS · 개발 실제 Googleadmin MFA rotate/최초absolute 보존 및 선택 GOOGLE_TOTP/RECOVERY·DEV01 근거 재사용. UI Google_TOTP관리자/비밀번호제거보호 추가, 전체F17 재실행0 |
| AC06 | PASS · 소스 ACTIVE/capability/MFA 최종검사+개발 제한 근거, 독립 exchange entered 뒤상태/role/F11·실PGblocker 후세션철회 최종거절·두수단보존. PENDING/REJECTED/RECOVERY_ONLY 모든 endpoint 조합을 별도로 실주입한 것으로 확대하지 않음 |
| AC07 | PASS · 개발 epoch1/append-only/전체철회/성공쿠키clear·F12최신signup 근거+독립 동시변경합계epoch1/실패양수단보존/로그원문0·UI 성공새로그인. 기존F11/F08 수명주기 소스/이전검증 재사용 |
| AC08 | PASS · test migration/보존 첫PASS·동시unique/ownedbaseline PASS. dev15432 최초1회 적용·기존자료/권한 보존 PASS는 owner 최종 인계 근거, dev probe/실계정 변경0 |
| AC09 | PASS · 실제UI+전체합성API 첫3checkpoint PASS,1440/360/키보드·빈이력/오류·취소/복원/uncertain/실cancel·계정전환/storage0. 실제 서버/Google 통합으로 확대0 |
| AC10 | PASS · 2026-11-24 사용자 “인텔리제이에서 확인하였습니다.” 보고. 직전 안내한 IntelliJ/실제Google의 다른email연결·Google전용PW추가·운영자Google+MFA·해제후기존거절/남은수단login 범위의 수용 완료이며 agent 직접 관측 근거가 아님 |

### 사용자 수용 이력

2026-11-23에는 자동 QA·dev 적용을 완료하고 실제 Google/IntelliJ 수용을 기다렸다. 2026-11-24 root가 사용자 원문 **“인텔리제이에서 확인하였습니다.”**를 인계했고, 직전 안내한 F15 실제 Google/IntelliJ 확인 범위의 수용 완료로 반영했다. 실제 Google 계정·토큰·인증 과정을 agent가 관측하거나 자동화한 검사는 아니다. 기존 실행 회차와 실제 API/전체 UI 대역·late CDP 거절 한계는 그대로 유지한다.

초기 inspect.expiresAt 검토점은 frontend가 전체작업 유효 보장으로 표시하지 않고 최종410/재시작을 따름을 source/실제UI와 서버 독립PW만료 검증으로 회수했다. API memory client는 cookie path/expiry를 Chrome처럼 강제하지 않는다. root가 요청한 rawcookie/HMAC은 메모리 guard·고정로그schema로 비노출만 확인하며 실제 Google 쿠키·계정선택/비밀번호 재입력 강제/외부정책은 사용자가 직접 확인한다.

변경 산출물은 qa/scripts/f15-api.mjs·f15-browser.mjs·qa/fixtures/f15-preview.mjs·본 원본/API4개JSON/UI1개JSON/PNG2개다. 새로운 프레임워크·공통도구·다른폴더 쓰기0이다. QA 사용/요청/fixture/프로필은 모두 끝났고 소유3001/5174 종료 인계를 회수했다. 필수 미완료0·추가 제품 결함0이며 AC10 사용자보고 PASS를 포함해 F15 전체 완료다. 이번 수용 반영은 본 문서만 수정했으며 코드·검사·서비스·DB·새수집·Git 실행0이다. UI01/OPS04 별도 대기는 유지한다.
