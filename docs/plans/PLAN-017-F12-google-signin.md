# PLAN-017 — F12 Google 간편로그인·가입

버전 **v1.0** · 작성일 **2026-11-23 KST** · 작성자 orchestrator · 상태 **COMPLETED — 구현·독립 QA·test/dev 적용·실제 Google/IntelliJ 사용자 수용 완료**

## 최신 판정 — 2026-11-23

IntelliJ 자산 경로 피드백: styles.css의 `/brand/google/google-sans-medium.ttf`에 directory/file resolve 오류가 보고됐다. 파일은 public에 존재하지만 IDE가 CSS의 public 절대 URL을 찾지 못하는 문제이므로, 같은 폰트 binary를 frontend/src/assets/fonts로 옮기고 CSS에서 `../assets/fonts/google-sans-medium.ttf`로 참조한다. 로고/글꼴 내용·인증/버튼 동작/IDE 프로젝트 설정은 바꾸지 않는다. 원본 hash 동일·소스 상대경로·Vite 산출 CSS/폰트 존재를 확인하고 frontend build 추가1회(누적2,기본3내)를 실행한다. type/전체 QA·서비스는 반복하지 않으며 실제 IntelliJ 경고 소멸은 사용자 확인으로 구분한다. 기능 완료 상태는 유지한다.

폰트 경로 수정 완료: 이동 전후 크기/SHA256 동일, 소스 상대경로 존재·public 중복 제거를 확인했다. frontend build2가 PASS했고 산출 CSS의 `/assets/google-sans-medium-BRUHsLqc.ttf`와 같은 hash의 자산 존재를 확인했다. 새로운 type/test/QA/서비스 실행은 없으며 IntelliJ 재확인은 사용자에게 안내했다.

로그인 UI 추가 요청: 직접 로그인 submit의 문구를 버튼 가운데로 맞춘다. 해당 submit만 중앙 정렬하고 화살표는 오른쪽에 유지하는 최소 CSS 보완이다. Google/다른 버튼·인증 동작·문구는 변경하지 않는다. 저영향 스타일이라 선택자/겹침을 정적으로 검토하고 새 서비스/기존 QA/type/build는 실행하지 않으며 브라우저 수용은 사용자 확인으로 구분한다.

중앙 정렬 적용 완료: 해당 submit에 justify-content:center·좌우44px 대칭 여백을 적용하고18px 화살표를 오른쪽16px에 별도 배치했다. 로그인/확인 중 문구의 중심과 화살표 영역을 분리하며 Google 버튼에는 적용하지 않는다. 정적 선택자 검토 완료, 추가 실행/브라우저 실측은 하지 않았다.

완료 후 UI 보완 요청: 사용자가 로그인 화면 Google 버튼을 직접 로그인 버튼 너비와 맞추도록 요청했다. F12 UI 범위에서 Google 로그인 그룹 안 버튼에만 width:100%를 적용하는 CSS 최소 보완으로 처리한다. 공식 로고 비율/색·폰트·높이·인증 동작/API는 바꾸지 않는다. 저영향 스타일 변경이므로 새 테스트/서비스·기존 type/build/QA를 반복하지 않고 선택자·컨테이너를 정적으로 대조한다. 브라우저 실측/새 디자인 수용은 사용자 새로고침 확인으로 구분하며 기존 F12 기능 완료를 되돌리지 않는다.

너비 보완 적용 완료: `.google-signin .google-button { width:100%; }` 한 규칙을 추가했다. 직접 로그인 폼과 동일한 카드 가용 너비 및 전역 border-box 적용을 정적으로 확인했다. 별도 실행/브라우저 실측은 하지 않았으며 사용자가 새로고침해 확인할 수 있다.

**F12 최종 완료.** 2026-11-23 실제 Google/IntelliJ 수용 요청에 사용자 **“전체 수동 확인 완료”**를 수신했다. 요청 범위는 enabled=true/IntelliJ 실행·실제 Google 동의/취소·신규 정보/PENDING·별도 직접 로그인 운영자 승인·Google 로그아웃/재로그인·기존 직접 계정 이메일 자동 연결 금지였다. AC10은 사용자 보고로 PASS 처리하며 agent가 Google 계정/토큰/동의 화면을 직접 관측·자동화한 검사로 확대하지 않는다.

구현·독립 자동 QA·test/dev migration/기존 자료·권한 보존과 실제 연동의 사용자 수용을 모두 완료했다. Cloud 클라이언트/비밀값은 사용자가 로컬에 직접 설정했고 root/QA는 원문을 열람하거나 수집하지 않았다.

- backend: 최종 build5 PASS, build6 미실행. 기존 서명/OIDC·선택 정책/영향·최소HTTP3 PASS는 재사용했다. 기존 PASSWORD 재로그인과 F11 비밀번호 변경/F08 재신청 후 다음 로그인의 회귀를 최소 복구했다. 검증된 기존 actor의 최종 재검사와 명시 성공 응답의 binding cookie 제거로 보호하며, 일반 익명 GET에서 닫힌 context를 무조건 다시 열지 않는다.
- frontend: 최종 type2/build1 PASS, 선택 첫27PASS를 재사용했고 누락된 fixture 필드·취소 영향만 재검증했다. Google 공식 로고/폰트는 로컬 자산, 기존 MFA/F11·가입 승인·계정 자동 병합 금지를 유지한다.
- 독립 QA: relogin2/context1/races1/password-change2/states2 PASS다. 브라우저 첫 checkpoint/PNG2는 최초 PASS, 잘못된 정상 리다이렉트 기대 경로를 고친 나머지3개는2회차 PASS다. 실제 서명 합성 OIDC+test PostgreSQL·실제 제품 UI/합성 API·사용자 실제 Google을 구분한다. UI의 실제 취소 후 CDP 주입 거절을 늦은 DTO 렌더 도달 실험으로 확대하지 않는다.
- test/dev migration은 각각 최초1회 PASS다. dev15432는 `node scripts/f12-migration-check.mjs dev`, 2026-11-23T06:19:25.645Z(exit0)다. 소유 DB/F01F02/migrator·기존 baseline/grants/CHECK·Session PASSWORD 기본값·identity backfill/임시행0·최소권한을 확인했다. dev probe는 NOT_RUN_DEV, 실제 계정의 상태/비밀번호/MFA 변경0이다.
- 소유 QA 웹5174와 API3001(PID73833/06:19:32Z 종료)은 정리했다. 사용자3000/9229는 dev 적용 사전/후 listener 없음이었고 임의 기동/종료하지 않았다. 사용자 .env/key를 덮어쓰지 않았다.

근거: [QA 원본](../../qa/reports/F12/runs.md), [backend 인계](../../backend/docs/f12-google-signin.md), [frontend 인계](../../frontend/docs/f12-google-signin.md), [로그인1440](../../qa/artifacts/F12/google-login-1440.png)·[추가 정보360](../../qa/artifacts/F12/google-profile-360.png). root/QA가 두 비밀 없는 PNG를 직접 확인했다. 아래 추가 승인/실패/대기 표현은 각 단계 당시 기록이며 현재 자동 검증 판정은 이 요약을 따른다.

수용 마감: 안내한 실제 연동 전체를 사용자 보고로 완료했다. 사용자 비밀번호/MFA/Secret/콜백 전체 URL은 공유하지 않는다. 공개 배포/F15 계정 연결/Google 전용 운영자/이메일 전송은 이번 범위 밖이다. **구현·검증·사용자 수용 완료 / Git commit·push 미실행 / push 별도 승인 필요 / UI01·OPS04 별도 대기**다. 아래 대기/실패 표현은 각 단계 당시 기록이며 현재 판정은 이 완료 요약을 따른다.

사용량은 OPS04 활성 충돌로 독립 정량 집계 불가다. 실제 재작업은 타입/SQL·fixture 대조 부족과 공통 context 도입 시 기존 인증 수명주기 검사 누락이었다. 실패한 범위만 재검증했고 통과한 crypto/context/races/UI·전체HTTP는 반복하지 않았다. 로컬 `.cache/usage/F12/analysis.md`의 기능 완료 후 분석을 마감했으며 [교훈](../lessons-learned.md#f12-auth-lifecycle-01-인증-의도-도입-시-기존-세션-종료-경로-검증)·구현 Workflow에 검증된 예방을 반영했다. 비용/절감률/가짜 사용량을 만들지 않았다.

## 추가 승인 요청 — F11/F08 성공 후 브라우저 바인딩 복구

승인된 최소 재로그인 복구/build4는 PASS했고 독립 QA 재로그인2회차(2026-11-23T06:06:59Z)도 PASS다. 이전 쿠키401/새 쿠키200, context 만료 후 인증 bootstrap·GET 유휴 미연장, 실제 PG blocker 관측 후 기존 세션을 중간 철회했을 때 새 세션을 만들지 않는 것을 확인했다.

이어 기존 세션 종료 경로 두 곳에서 같은 원인의 회귀를 확인했다. F11 비밀번호 변경 최초검사(06:07:13Z)는 변경200/기존 세션401/익명 확인 뒤 새 비밀번호 로그인409 SIGNIN_NOT_ALLOWED로 실패했다. F08 실제 반려→재신청 성공 뒤 같은 브라우저의 Google start도409로 실패했다. 두 경우 context가 SIGNED_IN으로 남아 있었다. 독립 context/races 그룹은 최초1회 PASS이며 실제 교환 진입/취소·일회 증명/동시 callback·동일 sub/email/finish와 password 경합을 확인했다. 세부 [QA 원본](../../qa/reports/F12/runs.md)을 따른다.

원인: F11 변경과 F08 재신청은 성공 commit 후 session cookie만 지운다. 다음 GET에는 session token이 없으므로, 응답 유실 중의 잘못된 의도 재개를 막는 기존 SIGNED_IN context 보호가 유지된다. 새 로그인을 위한 binding이 회복되지 않는 것이 문제이며, token 없는 모든 GET에서 context를 다시 여는 방식은 사용하지 않는다.

최소 복구 범위:

1. backend auth-browser-context.ts에 clearBinding(response)를 추가해 기존과 같은 cookie 이름/HttpOnly·SameSite=Lax·Path=/api·로컬 secure 옵션으로 binding cookie만 제거한다.
2. PasswordChangeService와 MembershipReviewService.resubmit의 **성공 commit 뒤** clearSession과 함께 clearBinding을 호출한다. 실패 응답/일반 GET/기존 logout에는 기계적으로 적용하지 않는다. 이전 DB context는 SIGNED_IN으로 닫힌 채 유지해 old proof/old intent를 되살리지 않으며, 다음 bootstrap이 새 context를 준비한다. 새로운 context DB 잠금을 User 잠금 뒤에 넣지 않는다.
3. 관련 테스트 대역의 새 호출 타입/필드와 기존 cookie 옵션을 정적으로 대조하고, 필요한 대역만 맞춘다. API 본문/회원 상태·승인·비밀번호 정책·DB schema/.env/의존성/frontend는 바꾸지 않는다.
4. **추가 backend build1회(누적5회차)**를 요청한다. build4 추가 한도를 이미 소진했으므로 새 명시적 승인이 필요하다. 통과하면 최종 source/dist로 소유 API3001을 재준비한다. 실패 시 수정·build6 없이 중단한다.
5. QA는 password-change 범위2회차와 states 범위2회차에서 실패한 수명주기 복구 및 남은 상태/MFA/F11 제한을 확인한다. 기존 relogin2/context/races PASS·서명 suite·최소HTTP3 전체·frontend type/build는 반복하지 않는다. frontend 합성 UI는 별도 동일3회 한도 안에서 이어간다. 통합 결과 뒤에만 dev migration/실제 Google 확인으로 간다.

예상5~10분, 소유 API 정리/재기동·최소 제품/대역 수정·추가 build1회가 승인 범위다. 2026-11-23 위 두 경로 최소 수정·추가 build1회(누적5) 요청에 대한 사용자 **“승인합니다.”**를 확인했다. Google 익명 전용 조건·generation 보호/세션 철회는 완화하지 않는다. build6는 승인되지 않았다. 사용자 입력 dev secret/enabled=false와 실제 dev DB는 그대로 유지하며 Git 작업은 없다.

브라우저 후속 인계: 첫 checkpoint/PNG2는 최초 PASS, 추가 정보의 정상 리다이렉트 기대 경로가 잘못된 QA 준비 오류로 중단했던 나머지3개는2회차 PASS다. readonly/취소·만료/409·503/현재 계정/Google 전용 비밀번호 안내/MFA·F11 우선/실제 취소·다른 계정/저장0을 확인했다. 늦은 응답은 실제 취소 후 CDP 주입 거절로 구분하며 렌더까지 도달했다고 확대하지 않는다. root/QA가 로그인1440·추가 정보360의 비밀 없는 PNG를 직접 확인했다. frontend 소유5174는 종료했고 API3001도 소유자에게 정리를 요청했다. 이 성공 항목은 다음 복구 검증에서 반복하지 않는다.

## 추가 승인 요청 — 기존 PASSWORD 재로그인 복구

독립 QA 최초1회(2026-11-23T05:49:58.666Z)에서 유효한 PASSWORD 세션/세션 CSRF로 같은 계정을 재로그인했을 때 기존 F06 계약의200/이전 세션 철회 대신409 SIGNIN_NOT_ALLOWED가 나왔다. 이전/현재 세션은200으로 유지돼 계정 소실은 없었지만 기존 기능 회귀다. [QA 원본](../../qa/reports/F12/runs.md)에 실제 응답·기대·cleanup/baseline PASS를 기록했고, 다른 protocol/Chrome 실행은 아직0이다.

원인: 최초 로그인으로 context가 SIGNED_IN이 된 뒤 새 browser.snapshot/최종 lock의 기본 거절이 유효한 기존 세션까지 차단한다. Google/익명 요청의 계정 교체 방지와 직접 로그인의 명시적 재로그인을 구분하지 못했다. backend/root의 고정 소스 대조와 독립 실제 HTTP 결과가 일치한다.

최소 수정 범위:

1. backend의 auth-browser-context.ts에 snapshot의 allowSignedIn 선택 인자를 추가하되 기본 false를 유지한다. password login만 서버가 검증한 기존 actor가 있을 때 허용한다. 요청 body/query의 flag는 받지 않는다. Google finish/signup의 익명 전용 조건은 바꾸지 않는다.
2. auth.service.ts의 password login은 기존 actor 증거와 captured generation을 최종 transaction까지 전달한다. 공통 issueSession에서 두 User를 정렬해 잠그고 MFA 잠금 후 이전 Session을 잠가 owner/token/epoch/만료·철회를 다시 확인한다. 초기 actor만 믿지 않고 재검사 실패 시 새 세션/쿠키를 만들지 않는다. 이전 철회·새 발급·context 전이는 한 transaction이며 User/Session 잠금 역순은 만들지 않는다.
3. 유효한8h 세션의 GET /auth/session도 context가 없거나20분 만료됐을 때 bootstrap을 준비하도록 한다. 서비스 세션의 유휴/절대 시간을 연장하지 않는다. 로그아웃/Google/MFA/F11 제한은 유지한다.
4. 수정 구간과 관련 대역 타입을 정적으로 대조한 뒤 **backend 추가 build1회(누적4회차)**를 실행한다. 기존 build3 상한을 이미 사용했으므로 이 추가1회에 사용자 명시 승인이 필요하다. 다른 명령의 동일 컴파일 검사로 상한을 우회하지 않는다. 실패하면 추가 수정/5회차 없이 중단한다.
5. 통과하면 최종 dist로 QA fixture를 새로 실행해 재로그인 범위2회차를 확인한다. 기존 쿠키401/새 쿠키200·중간 old session 철회/변경 거절·context 만료 후 복원/읽기 유휴 미연장을 포함한다. 기존 최소HTTP3 전체·서명 suite·frontend type/build는 반복하지 않는다. 다른 독립 protocol/브라우저는 기존 승인 범위의 최초 검사를 이어간다. 재로그인 scope는 최초FAIL을 포함한 누적3회 상한을 유지한다.

추가 범위는 위 최소 복구·소유 API3001 정리/새 build 재기동·추가 build1회다. 2026-11-23 사용자 **“재로그인 최소 수정과 추가 빌드 1회(누적 4회차)를 승인 합니다.”**를 확인했다. API/DB/계정 연결 정책·frontend·의존성·사용자 .env는 바꾸지 않으며 dev migration은 여전히 독립 QA 후다. 예상5~10분, build5는 승인되지 않았다. Git commit/push는 포함하지 않는다. 아래 기록은 각 단계 당시 상태로 보존한다.

승인 기록: 2026-11-23 사용자 **“승인합니다.”**는 직전 제시한 PLAN-017 v1.0 F12 전체 범위 승인이다. 승인된 backend 의존성/코드·Google .env 준비·frontend·test/dev 추가 migration·제한 QA·사용자 실제 연동 안내를 진행한다. Google Cloud 클라이언트/secret은 사용자 준비이며 아직 미확인이다. 기존 대기 표현은 작성 당시 이력이다.

착수 확인:3000/9229 listener 없음, 사용자 프로세스 종료0. Git 작업 트리는 F12 계획/설정 안내·목차/체크리스트 변경만 확인했고 그대로 보존했다. UI01/OPS04 start가 있고 finish가 없어 F12 독립 사용량 계측 불가로 기록한다. 기존 경계를 강제 종료하거나 동시 계측하지 않는다. [합의 계약](../contracts/F12-google-auth-api.md)을 root가 고정하고 backend→frontend→QA로 직렬 인계한다.

backend 중간 인계: registry에서 openid-client6.9.1을 확인하고 정확한 버전 설치를 마쳤다. dev/test Google 설정은 disabled와 별도 로컬 생성 key만 준비했으며 실제 client secret을 받지 않았다. Google 흐름/증명·context/session·source 제약·AuthState 구현을 진행 중이고 첫 build/선택 검사·test migration/최소 HTTP는 아직 남아 있다. 이 중간 결과를 구현 완료나 실제 Google 통과로 표시하지 않는다.

backend 제품 검증 인계: 최종build3 PASS(초기FetchBody 타입 오류/최소 정규화, HTTP에서 확인한 advisory SQL 수정 뒤 최종 build), 선택 정책/OIDC의 서명·claim/PKCE 첫 PASS와 설정 fixture 수정 후 해당 실패만2회차 PASS, 기존 영향2건 최초 PASS다. test migration/보존 최초1회 PASS, 최소 실제HTTP는 누적3회차에 PASS했다. HTTP의 이메일 fixture local-part 길이 오류를 바로잡았고 제품 TS는 최종build3 이후 변경하지 않았다. 실제 서명 합성 OIDC+Nest+test PostgreSQL에서 callback 증명만 발급·PENDING/no credential/Google source·기존 sub/이메일 미동기화·context 만료 후 정상 로그아웃·기존 password login·cleanup/baseline을 확인했다. 제품 소스를 동결해 frontend 구현으로 순차 인계하며 backend는 문서/소유 test 서비스 준비만 마무리한다. dev15432/실제 Google은 아직 미검증이다. 상세 실행 원본은 QA 담당자 인계 후 통합한다.

사용자 외부 설정 인계: Google 웹 클라이언트 **“생성 완료 — 로컬 .env 입력 안내를 기다림”**, 이어 **“입력 완료 — enabled=false 유지”**를 수신했다. backend/.env.google.dev에 Client ID/Secret을 사용자가 직접 입력했다고 보고한 상태이며 root/QA가 값을 열람·출력하거나 실제 인증을 검증한 것은 아니다. 독립 QA·dev migration 후에만 활성화/IntelliJ 재실행을 안내한다. 해당 파일은 다시 준비하거나 덮어쓰지 않는다.

frontend 제품 인계: 최종type2 PASS, 선택 첫1회27 PASS/기존 필수 memberStatus가 빠진 fixture1 FAIL 후 해당 case만2회차 PASS다. 취소 자체의 중복 guard 보완 영향2건만 추가 확인했고 최종 build 최초1회 PASS다. Google 공식 로고/Google Sans는 frontend 로컬 자산이며 외부 SDK/런타임 이미지·폰트 요청이나 OS 설치는 없다. 실제 DOM/DTO는 frontend/docs/f12-google-signin.md로 인계했고 소유 QA5174를 준비했다. 아직 독립 QA/실제 Google/사용자 수용 완료가 아니다.

QA 준비 보완: backend 소유 fixture에 실제 교환 entered 신호·소유 상태/세션/단계 관측·기존 MFA/OTP와 테스트용 상태 구성을 추가했다. fixture마다 독립 난수 AuthConfig HMAC키를 주입해 IP 제한값은 그대로 유지하면서 그룹별 예산을 분리한다. 전역 카운터 삭제·제품 TS/dist/build/기존 HTTP 재실행은 없다. frontend 검증/실제 helper 인계 후 QA에 독립 API/브라우저 범위를 위임했다. backend 최소 성공·서명 전체/기존 통과를 재사용하고 추가 경합/재사용/상태/취소·계정 전환에 집중한다.

사용자 요청 **“F12 ‘Google 간편로그인·가입’ 진행해줘.”**는 계획 착수 요청이다. 이 상세 계획의 구현 승인은 아직 없다. 현재 수행한 것은 관련 문서·코드 읽기, backend 담당자의 읽기 전용 검토, 공식 자료 확인, 문서 작성뿐이다. 소스/테스트/설정/.env 작성·설치·서비스 실행·DB 변경·Google Cloud 계정 조작은 하지 않았다.

사용자는 Google OAuth 클라이언트 준비 상태에 **“아직 없음 — 생성·설정 안내 필요”**라고 답했다. [설정 안내](../google-oauth-setup.md)를 함께 제공하며, 외부 설정/실제 Google 확인을 대역 검사와 구분한다.

기준: [F12 체크리스트](../11-implementation-checklist.md#f12-google-간편로그인가입), AUTH-02/05, D-05/36/38/44/56/59, [보안](../09-privacy-and-security.md), [비밀 관리](../12-environment-and-secrets.md), [계획 Workflow](../../workflows/plan-feature.md). F11은 구현/자동 QA/test·dev 적용/사용자 IntelliJ 수용 완료다. UI01/OPS04 대기는 별도다.

## 1. 목표·범위

Google 인증을 마친 사용자가 기존 Google 연결로 로그인하거나, 추가 정보를 입력해 일반 회원 가입을 신청한다. **모든 신규 Google 회원은 PENDING/MEMBER**이며 운영자 승인 전에는 기존 본인 상태/재신청 범위만 이용한다.

포함:

- 서버 Authorization Code + OIDC, state/nonce/PKCE S256, 일회 흐름과 가입 증명.
- Google 로그인 버튼·인증 결과/추가 정보/승인 대기·취소/실패/만료 화면.
- Google subject 기반 계정 식별, 가입 심사 출처 구분, 기존 세션·상태·MFA/F11 보호 유지.
- 로컬 설정/IntelliJ 안내, test→독립 QA→dev 순서의 추가 migration/보존 확인.
- 합성 OIDC/실 PostgreSQL 검증과 사용자 실제 Google 연동 확인의 분리.

제외: Kakao/Naver, 로그인 수단 연결/해제·직접 계정에 Google 추가(F15), 서비스 비밀번호 추가, Google 전용 운영자 지원, 메일 발송/이메일 소유 검증 단계, Calendar/Drive/주소록·프로필 사진, offline/refresh token, 공개 배포·TLS/도메인 변경·Git commit/push.

## 2. 유지 정책·이번 설계안

| 항목 | 기준·이번 계획 |
| --- | --- |
| 기존 이메일과 일치 | 자동 연결/병합/로그인 금지. 기존 수단으로 로그인하고 F15 후속 연결을 안내. 사용자가 다른 계정으로 오인할 정보는 반환하지 않음 |
| 동일 Google 계정 | provider=`GOOGLE` + 검증된 `sub`로만 연결 조회. 제공자 이메일이 바뀌어도 User.email/name을 자동 변경하지 않음 |
| Google 계정 종류 | 현재 별도 회사 도메인 제한이 없으므로 Gmail/Workspace 모두 가입 신청 가능, 회사 회원 자격은 기존 운영자 승인. 이메일 suffix로 Workspace 권한을 추정하지 않음 |
| 가입 정보 | 이름·연락 이메일 필수, 부서 선택. `openid email`만 요청하고 이름은 기존 규칙으로 추가 입력. 비밀번호·사진·전화번호 미수집 |
| 이메일 증거 | 제공되고 email_verified=true인 이메일은 서버 증명에서 고정 표시. 누락/미확인 시 기존 요구대로 추가 입력. 연락 이메일로 저장할 뿐 서비스의 현재 소유 검증 완료로 표시하지 않음. Google의 제3자 이메일 claim도 현재 메일 소유 보장의 대체가 아님 |
| 공개 배포 | 직접/추가 입력 이메일의 소유 검증은 기존 D-44의 공개 전 별도 단계. F12가 이를 해결했다고 표시하지 않음 |
| 가입 결과 | User+Google 연결+첫 심사/이력 생성 후 PENDING용 SELF_ONLY 세션 발급. 승인 자동화/역할 선택 없음 |
| 기존 연결 상태 | PENDING/REJECTED는 SELF_ONLY/기존 F08, ACTIVE MEMBER는 일반 이용. SUSPENDED/WITHDRAWN은 발급 거절, 새 회원 재생성/자동 재활성화 없음 |
| 운영자 | D-59의 직접 credential 없는 운영자 지정 제한 유지. F12에서 Google로 SUPER_ADMIN 세션을 새로 발급하지 않음. 기존 직접 로그인/MFA 경로 안내. Google 전용 운영자 지원은 F15 이후 별도 설계 |
| F11 | mustChangePassword가 설정된 연결 계정은 Google 로그인으로 우회하지 못함. 임시 비밀번호 직접 로그인/최초 변경을 안내. 초기화/본인 변경 API의 credential·현재 비밀번호 기준 유지 |
| 수명 | 기존 서비스 세션 절대8h/유휴30m 유지. OAuth 흐름·가입 증명은 각각 최대10분, ID token 만료보다 늦게 유효하지 않음 |
| 다른 로그인과 경합 | 시작/완료는 익명만 허용. 현재 로그인한 계정에 연결하거나 조용히 계정을 전환하지 않음. 직접 로그인/로그아웃·취소·새 시작 시 해당 브라우저의 이전 흐름/증명 무효화 |

이 표의 기존 결정은 재질문하지 않는다. TTL·추가 정보 처리·Google 운영자 제한 등 구현 설계는 이번 계획 승인으로 채택할 제안이며 아직 구현 확정/실행 상태가 아니다.

## 3. 인증 흐름·신뢰 경계

1. 로그인/가입 화면이 `GET /api/auth/providers`로 기능 사용 가능 여부를 확인한다. 설정이 없으면 Google 버튼은 준비 중으로 안내하고 직접 로그인은 정상 제공한다.
2. 기존 `/auth/session` 익명 bootstrap에서 CSRF와 함께 단기 HttpOnly 브라우저 바인딩/공유 context를 준비한다. 같은 브라우저의 상태 읽기는 유효한 context를 임의로 교체하지 않는다. 복원 완료 후 POST start에서 Origin/CSRF/context를 확인하고 난수 state/nonce/PKCE를 만든다. 이전 흐름은 context generation을 올려 취소한다.
3. Google의 고정 authorization endpoint로 최상위 이동한다. 응답은 code만 받는 서버 흐름이며 scope=`openid email`, PKCE S256, nonce/state, 계정 선택을 사용한다. implicit/popup/One Tap·자동 로그인 SDK는 도입하지 않는다.
4. Google이 **웹 origin의 `/api/auth/google/callback`**으로 돌아오면 기존 Vite /api 프록시가 backend에 전달한다. callback은 교차 사이트 GET이라 Origin 필수 검사를 기계적으로 재사용하지 않고 state+바인딩 cookie+만료/일회 claim으로 검증한다.
5. 짧은 DB claim transaction 후 Google token 교환/ID token 검증을 수행한다. 네트워크 호출 중 User/Session 잠금을 유지하지 않는다. state/nonce/PKCE·서명/알고리즘·issuer/audience/azp·시간·sub를 검증하며 실패하면 재시작을 안내한다.
6. **callback GET에서는 서비스 로그인 세션을 발급하지 않는다.** 검증 결과만 단기 HttpOnly 증명으로 보관하고 code/state 없는 고정 `/auth/google/complete`로303 이동한다. 실패/동의 취소는 고정 `/auth/google/failed`로 이동한다.
7. 완료 화면에서 현재 로그인 상태/익명 CSRF를 다시 확인하고 POST finish를 실행한다. 이미 다른 계정으로 로그인돼 있으면 교체하지 않는다. 기존 sub 연결이면 원자적으로 증명을 최종 소비하고 세션을 발급한다. 미연결은 증명을 REGISTER_PENDING으로 전이하고 추가 정보 폼을 반환하며 아직 최종 소비/서비스 세션 발급은 하지 않는다. 같은 유효 증명으로 정보 폼 복원만 가능하다.
8. POST signup에서 REGISTER_PENDING 단계·현재 binding generation·sub 미연결과 입력을 최종 재검증한 뒤 User/Identity/Review/Event/SELF_ONLY Session과 증명 최종 소비를 한 transaction으로 처리한다. 이메일 중복이나 sub 경합이면 전체 rollback하고 원문 없는 충돌/재시작 안내만 반환한다. 이미 연결된 sub의 이름/이메일 변경이나 다른 계정 연결로 전환하지 않는다.
9. 성공/취소/만료/직접 로그인/로그아웃 시 흐름과 증명을 정리한다. 응답 유실 때 POST를 자동 재전송하지 않고 기존 `/auth/session` 읽기로 결과를 확인하거나 사용자가 다시 시작한다.

콜백의 state 재사용·동시 callback은 정확히 하나만 처리한다. 처리 중 다른 로그인/취소가 발생하면 최종 흐름 소비 조건을 다시 확인해 폐기한다. 계정 입력 변경/이탈·늦은 응답은 frontend generation/AbortController 및 현재 auth와 대조한다.

### OIDC 라이브러리

backend에 **openid-client 6.9.1**을 정확한 버전 후보로 추가한다. 현재 프로젝트 Node24.22.2/ESM과 공식 문서의 Node20+ 기준을 대조했다. 설치는 승인 후 backend 안에서만 하고 registry 배포/버전·lock을 확인한다. 후보가 배포되지 않았거나 API가 다르면 설치를 강행하지 않고 차이를 보고한다. 별도 Passport/Google SDK·JWT 구현·새 테스트 프레임워크는 추가하지 않는다.

authorizationCodeGrant의 expectedState/expectedNonce/pkceCodeVerifier·ID token 기대를 명시한다. canonical issuer는 `https://accounts.google.com`, 허용 endpoint/JWKS는 Google 공식 metadata와 대조해 제한한다. 요청 인자/Host/query로 issuer·token/JWKS URL을 받지 않는다. timeout을 제한하고 code 교환 자동 재시도는 끈다. test adapter만 의존성 주입으로 합성 provider/JWKS를 사용하며 dev 설정으로 임의 provider를 활성화하지 못한다.

## 4. DB·기존 인증 영향

| 대상 | 변경·제약 |
| --- | --- |
| AuthBrowserContext | PII 없는 bindingHash UNIQUE·generation·phase·expiresAt. 익명 bootstrap에서 생성/재사용, idle 기술수명20분. 로그인/start/cancel/logout의 성공 변경과 finish/signup가 같은 row를 잠그거나 CAS해 한 의도만 세션을 발급. 만료 context는 새 bootstrap 필요 |
| ProviderIdentity | userId FK Restrict, provider GOOGLE CHECK, subject 최대255자. UNIQUE(provider,subject), UNIQUE(userId,provider). 기존 계정 자동 backfill 없음, provider token/사진 저장 없음 |
| GoogleAuthFlow | stateHash UNIQUE, bindingHash, 암호화한 nonce/PKCE verifier, phase/expiry. STARTED→PROCESSING 일회 claim, 성공/취소 시 소비/삭제. nonce/verifier는 교환에 원문이 필요하므로 hash만 저장하지 않고 별도 AES-256-GCM 키/AAD로 보호 |
| GoogleSignupProof | opaque token hash·bindingHash/context generation·phase·만료·암호화한 최소 검증 claim. VERIFIED→REGISTER_PENDING(미연결)→최종 소비 또는 VERIFIED→기존 연결 로그인/최종 소비. raw ID/access/refresh token 저장 없음 |
| Session | authenticationMethod PASSWORD/GOOGLE, 기존 row 기본 PASSWORD. 기존 status/authVersion·절대/유휴 만료·MFA proof와 철회 유지 |
| 첫 가입 이력 | 기존 공통 reason SIGNUP_PENDING_APPROVAL 재사용. GOOGLE_SIGNUP을 source CHECK·round1 필드 CHECK(membership_source_fields)·runtime protect_membership_review()의 INSERT/첫 round 검증에 함께 반영. helper에 명시적 source 입력, 기존 DIRECT_SIGNUP/RESUBMISSION/LEGACY 불변·권한 보존. Google을 직접 가입으로 기록하지 않음 |
| 권한·정리 | identity 최소 SELECT/INSERT, F15 이전 임의 변경/삭제 금지. 흐름/증명에 필요한 claim/소비/만료 정리 권한만 추가. 만료는 즉시 거절하고 서버 시작/매1분 정리로 만료 payload를 삭제. 서버 중단 중에도 인증은 만료되며 재시작 시 먼저 정리 |

signup의 기존 무credential helper/회원 심사 흐름을 재사용한다. User.email UNIQUE는 유지한다. **브라우저 context→provider/sub 조율→정렬 User→MFA→Session→흐름/증명 소비** 순서로 고정한다. 직접 password login/logout·OAuth start/cancel·finish/signup가 공유 context의 같은 generation/phase를 동일 최종 transaction에서 재검사/전이한다. password 검증 전의 generation과 최종 generation이 다르거나 이미 로그인 성공으로 닫혔으면 세션을 추가 발급하지 않는다. cookie 존재/익명 조회 결과만으로 이 경합을 보호했다고 보지 않는다.

binding cookie가 없는 낡은 클라이언트는 bootstrap/CSRF 복원을 요구한다. 첫 start와 직접 login이 서로 다른 context를 만들지 않게 익명 bootstrap을 선행시키며, binding 준비 요청도 IP 제한/만료 정리를 적용한다. 취소/다른 로그인 뒤 늦은 callback이 증명 cookie를 설정해도 현재 context generation과 다르면 발급/사용 불가다. callback은 서비스 세션 cookie를 쓰지 않는다. context 정리 시 그 context의 단기 flow/proof를 먼저 지우며 새 generation을 과거 증명과 재사용하지 않는다.

정상8h 세션의 로그아웃은20분 context가 없거나 만료됐다는 이유로 막지 않는다. 현재 세션/CSRF로 기존 철회를 처리하고 존재하는 context만 무효화한다. 새 익명 로그인/start/finish에는 유효한 bootstrap context를 요구한다. context 신규 생성은 IP당100회/15분으로 제한하고 유효 context 재사용은 이 생성 한도를 소비하지 않는다.

단기 claim은 별도 tx이며 외부 네트워크를 DB 잠금 안에 넣지 않는다. 동일 sub/이메일 동시 신청, password login과 finish/signup/start/cancel, 승인/정지·역할 변경/자격 초기화 경합을 실제 test DB로 확인한다. 기존 관리자 업무는 context 잠금을 나중에 획득하도록 바꾸지 않아 역순 잠금을 만들지 않는다.

AuthService에 검증된 서버 identity용 session 발급 공통 경계를 최소 추출한다. password 검증을 생략하는 공개 API/임의 userId 발급 경로는 만들지 않는다. 발급 직전 status/authVersion·현재 credential 제한·Google 운영자 제한을 다시 확인하고 commit 후에만 cookie를 쓴다. Google 인증은 로컬 TOTP proof나 DEV_SESSION fresh를 부여하지 않는다.

### AuthState 계약 확장

- `authenticationMethod: null | 'PASSWORD' | 'GOOGLE'`, `loginMethods: { password:boolean, google:boolean }`를 추가한다. anonymous는 null/false/false다. 가입 증명은 AuthState 세션으로 표현하지 않는다.
- 기존 assurance는 유지하고 Google MEMBER용 `GOOGLE_ONLY`만 추가한다. PASSWORD_ONLY라고 잘못 표시하지 않는다. 인증수단과 실제 MFA/credential 조합은 서버에서 유도하고 frontend는 잘못된 조합을 거절한다.
- frontend typed fixture/엄격 decoder/기존 mfa·회원·심사·F11 소비자를 같은 계약으로 갱신한다. Google 전용 회원에게 현재 비밀번호 폼을 제공하지 않고 서비스 비밀번호가 없음을 안내한다. 직접 URL/API도 기존 credential 검증으로 차단한다.
- 이 변경은 기존 세션을 삭제/승인하거나 비밀번호를 생성하지 않는다. 기존 row의 default PASSWORD와 기존 모든 로그인·상태·MFA 동작을 영향 검사로 확인한다.

## 5. API·웹 계약

모든 JSON 오류는 기존 안전 envelope를 유지한다. 아래 계약은 계획 승인 후 root가 `docs/contracts/F12-google-auth-api.md`로 고정한다.

| API | 입력·결과 |
| --- | --- |
| GET /api/auth/providers | `{google:{enabled:boolean}}`; 비밀/연결 검증 원문 미포함 |
| POST /api/auth/google/start | `{}` + 익명 Origin/CSRF →200 `{authorizationUrl}` + HttpOnly binding cookie |
| GET /api/auth/google/callback | code/state 또는 제공자 오류, 크기/중복 query 검증 →303 고정 완료/실패 경로. auth cookie 발급 없음 |
| POST /api/auth/google/finish | `{}` + 익명 Origin/CSRF/증명 cookie →200 `{nextAction:'SIGNED_IN',auth:AuthState}` 또는 `{nextAction:'COMPLETE_PROFILE',profile:{email:string|null,emailReadOnly:boolean},expiresAt}` |
| POST /api/auth/google/signup | `{name,email,department?}` + 익명 Origin/CSRF/증명 →201 `{nextAction:'PENDING',auth:AuthState}`. sub/provider/emailReadOnly는 요청값을 신뢰하지 않고 증명에서 결정 |
| POST /api/auth/google/cancel | `{}` + Origin/해당 CSRF →204. 현재 binding의 flow/proof만 취소, 이미 있는 다른 정상 세션을 Google 계정으로 바꾸지 않음 |

400 VALIDATION_FAILED/OAUTH_FLOW_INVALID/OAUTH_EXPIRED, 401 SESSION_*는 실제 세션 오류, 403 MEMBER_UNAVAILABLE/OAUTH_LOGIN_METHOD_UNSUPPORTED, 409 SIGNUP_NOT_ALLOWED/SIGNIN_NOT_ALLOWED/SIGNUP_UNAVAILABLE/OAUTH_RESTART_REQUIRED, 429 AUTH_RATE_LIMITED, 503 OAUTH_NOT_CONFIGURED/OAUTH_PROVIDER_UNAVAILABLE/SERVICE_NOT_READY를 구분한다. provider 원문·code/token/sub/email을 오류에 복사하지 않는다. 인증 실패를 성공으로 처리하지 않는다.

새 웹 경로 `/auth/google/complete`, `/auth/google/failed`, `/signup/google`. Shell의 인증 복원 중에는 보호 폼을 선표시하지 않는다. Google 추가 정보와 직접 가입은 명확히 구분하며 임의 password·userId·role·provider를 전송하지 않는다. direct 로그인/기존 MFA·F11 강제 변경 우선순위는 유지한다. retry/다중 submit은 차단하고 성공 후 기존 상태 라우팅을 사용한다.

Google 버튼은 공식 HTML/배포 자산 가이드에 맞춰 ‘Google로 계속하기’로 표시한다. 원래 Google 로고/색·패딩을 보존하고 local asset을 사용해 불필요한 제3자 script/image 요청을 만들지 않는다. 이 버튼 외에는 UI01의 field/select/toolbar/글자 위계를 재사용한다.

## 6. 비밀·외부 설정·로그

- dev: origin `http://127.0.0.1:5173`, callback `http://127.0.0.1:5173/api/auth/google/callback`; test는5174와 소유 API3001/DB15433. localhost와127.0.0.1을 섞지 않는다. 실제 Cloud 등록은 dev callback만 우선한다.
- backend 비추적 `.env.google.dev`/`.env.google.test`: GOOGLE_OAUTH_ENABLED(false 기본), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, GOOGLE_FLOW_ENCRYPTION_KEY. 예시에는 자리표시자만, 실제 key는 로컬 prepare 도구가 생성/검증하며 출력하지 않는다. frontend env에 secret/key를 넣지 않는다.
- enabled=false/파일 미준비는 직접 로그인을 막지 않는다. enabled=true인데 필수값/정확한 redirect/key 형식이 틀리면 변수명만 알리고 안전하게 시작 실패한다. .env Git/Docker 제외·0600·IntelliJ 로딩을 역할 스크립트에 연결한다.
- cookie는 환경별 이름·HttpOnly/SameSite=Lax/host-only. binding은 login/logout에서도 읽어 취소할 수 있는 `/api` path, 증명은 `/api/auth/google` path. HTTP/secure=false 예외는 기존 loopback dev/test에만 한정한다.
- callback/private API no-store/no-cache·Referrer-Policy:no-referrer. backend는 기존 고정 route 템플릿 로그만 사용하고 Vite proxy 오류에도 query/code/state가 원문 출력되지 않는지 확인한다. 브라우저 URL/storage/trace/PNG에 ID/access/refresh token·proof를 넣지 않는다.
- start는 IP당10회/15분, callback30회/15분, finish는 binding10회/IP30회/15분 제안. signup은 기존 가입 한도를 재사용한다. 계정 자동 정지는 없다. 실패 후 POST/code 교환 자동 retry를 하지 않는다.
- Google에 client ID/redirect/scope/state/PKCE challenge/nonce와 사용자 동의가 전달된다. app의 연락 이메일/이름은 Google 인증 후 목적에 맞게 입력·저장한다. 장기 token·광고·캘린더 연동은 없다. 개인정보 정책/외부 이전 검토의 공개 전 게이트는 별도로 유지한다.

## 7. 역할·순서·파일 소유권·실행 도구

인증/세션/가입 계약의 크로스커팅 변경이므로 **backend→frontend→QA 직렬 인계**, 공유 계약은 root가 관리한다. 예상 수동 변경30~45파일+Prisma 생성물이다. 파일 수만으로 상시 팀을 늘리지 않고 기존 역할3명을 재사용한다. 현재는 backend 읽기 전용 검토만 수행했으며 frontend/QA 구현 위임은 승인 후다.

| 단계 | 담당·모델 | 범위·산출물 |
| --- | --- | --- |
| 계획/계약·통합 | root/부모 설정 | docs/plans·docs/contracts·관련 공통 문서/승인·요약 |
| B1 | 기존 backend 담당 `/root/backend_f08_resume`, GPT-6.1 Sol/high | backend의 google controller/service/policy/provider/cleanup, auth service/security, pending-member, schema/migration, settings/prepare/.env.example, 선택 tests/fixture·실행 문서 |
| F1 | 기존 frontend 담당 `/root/frontend_f08_resume`, GPT-6.1 Sol/medium | frontend Google flow/page/button/asset, AuthState/decoder·직접/Google 가입/로그인·F11 안내, 관련 typed fixture/선택 tests·실행 문서 |
| Q1 | 기존 QA 담당 `/root/qa_f08`, GPT-6.1 Sol/high | qa의 독립 protocol/API/browser fixture·증거·reports/F12/runs.md. 제품/다른 폴더·서비스 관리 직접 변경 금지 |

쓰기 경계/같은 파일 동시 수정 금지는 AGENTS.md를 유지한다. 인계는 해당 계약·실제 명령/회차·준비 상태·결과를 묶어 전달하고 root/역할별 반복 폴링·전체 대화 전달을 피한다. 원문 비밀을 역할 메시지에 넣지 않는다.

순서:

1. root 승인 기록/계약 고정. 구현 시작 전에 사용자 IntelliJ backend3000/9229가 실행 중이면 중지를 안내하고 확인한다. 사용자의 프로세스는 종료하지 않는다.
2. backend의 google 설정/의존성·migration·흐름·선택 검사 및 test 적용/보존. 최초 빌드 전에 DTO/대역·Node runner 구문·OIDC 라이브러리 API를 대조한다.
3. backend 결과 고정/인계 후 frontend 구현·관련 decoder/폼/오류 검사, 소유 QA5174 준비. 전체 통과 suite 반복 없이 변경 영향만 검사한다.
4. QA는 실제 testDB+합성 OIDC와 격리 Chrome을 구분해 추가 경합/보안/통합을 검사한다. 첫 실행부터 viewport1440/360·폼 준비·click/네트워크/후속 상태·API 타입별 입력 진단을 고정한다.
5. 독립 QA 성공 후 backend가 dev15432 additive migration/보존 최초1회. source watcher와 schema 불일치 상태에서 사용자가 먼저 실행하지 않게 안내한다.
6. Google 설정 준비가 되면 사용자 IntelliJ 실제 인증/신규 PENDING/운영자 승인/재로그인을 확인한다. 대역 성공으로 실제 Google/사용자 수용을 대신하지 않는다. QA 소유 서비스 정리·개선 분석·문서 마감, push 미실행.

확인한 기존 도구는 backend `node scripts/backend.mjs build/test`, `node scripts/db.mjs generate dev/deploy test|dev`, frontend `pnpm typecheck`, `pnpm build`, Node 직렬 선택 tests, QA CDP/fixture다. 신규 `google-prepare.mjs`/F12 migration·driver/QA 실행기 명령은 **승인 후 작성할 예정**이며 존재/성공을 주장하지 않는다. 모든 출력·잠금·캐시는 해당 역할 폴더 안으로 제한한다. 신규 backend 의존성만 backend package/lock에 기록한다.

사용량은 root만 기존 CLI로 시작/종료 경계를 기록한다. 현재 UI01/OPS04 활성 충돌이 유지되면 F12 독립 집계 불가로 명시하고 경계를 강제로 종료/우회하지 않는다. 역할별 별도 수집·본문/비밀 수집·외부 전송은 없다. 종료 시 실제 재작업 원인과 개선을 남긴다.

## 8. 검증·완료 기준

| AC | 검사·근거 |
| --- | --- |
| F12-AC01 | disabled/필수값·redirect/key 오류·비밀 제외/로딩. 직접 로그인/health 기본 동작 유지 |
| F12-AC02 | start Origin/CSRF/익명 조건, state/binding/nonce/PKCE 변조·만료·재사용/중복 query·동시 callback 거절, 실패 code 자동 재교환0 |
| F12-AC03 | 합성 서명/JWKS의 alg/issuer/aud/azp/exp/iat/sub 검사, 잘못된 서명/nonce·키 교체/외부 오류·timeout 안전 실패. 단순 verifier mock만으로 암호 검증을 대체하지 않음 |
| F12-AC04 | 미연결 Google→정보 폼→MEMBER/PENDING/User+Identity+Review+Event+SELF_ONLY session 원자 생성, password credential0·GOOGLE_SIGNUP 이력 |
| F12-AC05 | 같은 이메일 직접 계정/다른 sub 자동 연결0, 동일 sub/이메일 동시 신청1승자·rollback/이력 보존, nonce proof 소모·소비 후 재사용 거절 |
| F12-AC06 | PENDING/REJECTED/ACTIVE·SUSPENDED/WITHDRAWN 상태/승인·재신청 유지, 승인/정지 경합 재검사·기존8h/30m. Google 전용 ADMIN 지정/로그인·F11 우회0 |
| F12-AC07 | 직접 로그인/MFA/DEV01/현재값 변경/F11 제한·epoch/cookie/CSRF 영향 선택 검사. AuthState 인증수단/credential 가능 여부의 올바른 표시와 엄격 decoder |
| F12-AC08 | 실제 제품 UI+합성 API의 취소/추가정보/충돌/만료·이탈/늦은 응답/다른 계정. 실 DB의 password login과 OAuth finish/signup/start/cancel 공유 generation 경합·다른 로그인 뒤 늦은 proof cookie의 세션 교체0. POST 자동 retry0·보호화면 선표시0.1440/360·정보 위계 |
| F12-AC09 | test/dev migration의 기존 모든 baseline/권한/CHECK/기본 authenticationMethod 보존·추가 identity backfill0·실 사용자 테스트 변경0 |
| F12-AC10 | 사용자 Google Cloud 설정 후 실제 동의/취소·콜백·신규 PENDING→로컬 운영자 승인→Google 재로그인·기존 직접 계정 이메일 충돌 안내를 IntelliJ로 확인. 실제 Google 미준비는 완료 보류 |

QA 원본은 `qa/reports/F12/runs.md`. 각 동일 범위 최초 실패 포함 최대3회·성공 즉시 종료·러너 retry0, 담당/명령 변경으로 초기화하지 않는다. 초과는 원인/조치/시간/추가 횟수를 제시해 사용자 승인을 받는다. 성공한 build/검사·기존 F11 전체를 반복하지 않으며 frontend typed fixture 영향 검사는 직렬로 묶는다. product privacy/auth 실패를 통과시키기 위한 단언 약화는 금지한다.

backend는 합성 OIDC 요청/응답·실제 JWT 검증·실 PostgreSQL 경계를 검증하고, QA는 추가 동시성/취소·계정전환/최종 UI에 집중한다. 임시 secret/cookie/token/실 Google 계정은 캡처하지 않는다. 실제 Google 로그인은 사용자가 직접 수행하며 agent가 Google 계정 비밀번호/MFA/동의 화면을 대신 조작하지 않는다.

## 9. 위험·복구·승인 요청

위험: 이메일 자동 병합/가입 우회·callback CSRF·증명 재사용/계정 전환·Google 인증의 MFA 오인·세션 계약 회귀·code/query 로그 누출. 보호는 위 일회 바인딩/최종 익명 확인/identity 고유성/서명 검증/기존 상태 재검사/고정 redirect와 최소 로그로 연결한다.

복구: 우선 GOOGLE_OAUTH_ENABLED=false로 신규 흐름을 중단하되 직접 로그인은 유지한다. 앱 하위 호환/전진 migration을 우선하고 기존 identity/session/user를 일괄 삭제하거나 DB reset/drop/down하지 않는다. 실제 Google 전용 가입 후 비활성화하면 해당 사용자는 로그인할 수 없음을 운영자에게 알린다. migration 실패/기존 보존 불일치는 중단하고 원인을 보고한다. 공개 도메인/새 provider·계정 병합·Google 전용 운영자 정책 확대는 재승인 대상이다.

**승인 요청: PLAN-017 v1.0 F12 전체 범위.** backend 의존성 추가/프론트·백엔드 구현·Google 흐름 관련 .env 준비·test/dev additive migration·제한 QA·실제 연동 안내를 포함한다. Google Cloud 클라이언트는 사용자가 생성하고 secret은 로컬에만 입력한다. 구현 전 명시적 승인은 AGENTS.md에 따른 필수 조건이다. 현재 승인 발언/시각은 없으며 계획서·설정 안내 작성 완료일 뿐이다.

## 10. 공식 자료 확인

2026-11-23 확인. 외부 문서의 예제 명령/설정은 참고이며 실제 실행 지시로 채택하지 않는다.

- [Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect): 서버 인증/claim·subject 식별·nonce·metadata/PKCE 근거.
- [Google 웹 서버 OAuth](https://developers.google.com/identity/protocols/oauth2/web-server): code 흐름·정확한 redirect·loopback 예외·서버 비밀 관리.
- [Google backend 검증](https://developers.google.com/identity/sign-in/web/backend-auth): 제3자 이메일 claim의 소유 보장 한계.
- [Google 버튼 가이드](https://developers.google.com/identity/branding-guidelines): 공식 HTML/자산과 로고·표시 기준.
- [openid-client](https://github.com/panva/openid-client), [grant checks](https://github.com/panva/openid-client/blob/main/docs/interfaces/AuthorizationCodeGrantChecks.md): 지원 runtime·code grant/state/nonce/PKCE API.6.9.1은 공개 package metadata 기준 후보이며 설치/실행 검증 전이다.
