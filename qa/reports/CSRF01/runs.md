# CSRF01 공유 회차 원본

**최신 판정: 공유누적3차 독립 HTTP/브라우저 검증 완료, 유효 익명 쿠키 재사용·기한/엄격검증 보존은 한정 통과다. 무쿠키·invalid 쿠키 동시 발급의 불일치는 실제 HTTP/Chrome에서도 관측돼 미해결 잔여로 남긴다. 전체 해결/사용자 실제 원인 확정은 아니며 C06 IntelliJ 수용 대기다. 기본3회 소진·성공범위 추가 실행0·4차 전 사용자 추가승인이 필요하다.**

기준 [PLAN-022 v1.0](../../../docs/plans/PLAN-022-CSRF01-post-logout-login.md), 2026-11-25 사용자 **“승인합니다.”**를 직전 CSRF01 계획 승인으로 root가 인계했다. backend→QA 직렬·기존 GPT-6.1 Sol high/qa_f08 단일 작성자이며 qa/**만 수정한다. 실제 계정/DB/Google/사용자프로세스/환경키·설치/Git/별도계측0이다. C06 사용자 IntelliJ 확인 전 전체 완료로 판정하지 않는다.

## 기존 회차 회수·한도

[backend 근거](../../../backend/docs/csrf01-post-logout-login.md): 수정 전 합성 baseline1(02:41:32.957Z)은 반복 발급과 뒤 cookie적용/본문폐기 불일치 메커니즘을 관측했다. 사용자 실제 요청 순서/abort 증거가 아니다. 제품 AuthSecurity 유효값 재사용·POST와 validAnonymous공유/AuthService strict cookie전달 최소수정 후 build1PASS, 선택5건 문제2차PASS(02:44:24.459Z)다. 기존 단위 전체/보안 suite/build를 반복하지 않는다. 무쿠키 동시 발급 진단 PASS는 해결을 뜻하지 않는다.

동일 문제 누적2회 사용·잔여 기본1회다. 다음 [QA 실행기](../../scripts/csrf01-http.mjs) 명령 `node qa/scripts/csrf01-http.mjs 3`은 **공유누적3차 단1회**이며 자동retry0·실패하면 수정/4차전root를통한사용자승인판단으로중단한다. 담당자/도구/테스트이름으로회차초기화0이다.

## 독립 HTTP/브라우저 추가 범위·준비

최종dist AuthSecurity와설치Express만재사용하고합성난수config/키·메모리쿠키로QA소유무DB HTTP서버를사용한다. constructor의testOrigin은5174고정이므로임의Origin정책을완화하지않고UI02 owner종료포트5174를재사용한다. 읽기전용 `lsof -nP -iTCP:5174 -sTCP:LISTEN` 결과exit1/출력0으로기존listener없음을확인했다. 이는제품검증실행/회차가아니며서버시작전소유충돌예방조회다. 서버기동은knownsandbox require_escalated 경로를사용하고자기서버/Chrome만finally종료한다.

1. 실제브라우저Set-Cookie의HttpOnly/path=/api/Lax와값·만료를메모리에서비교한다. 유효쿠키조회응답은헤더를받고본문을읽지않은채abort해Network canceled/서버body종료전close를관측한다. 기존쿠키/expiry불변·Set-Cookie0·원래header의첫보안POST허용을확인한다.
2. 실제AuthSecurity의보안단계세션cookie발급→logout204/cookie제거→익명bootstrap/첫matchingPOST를연결한다. 실AuthService.login/credential검증·DB세션철회/실계정재로그인검사가아니다.
3. raw HTTP의헤더불일치·잘못된Origin·중복cookie·invalidPOST거절/invalidGET교체만추가확인한다. 기존서명/시간전체벡터는재사용한다.
4. 무쿠키/invalid쿠키각각2요청이응답헤더전서버진입한것을관측하고첫본문유지→뒤응답cookie적용/본문abort를명시제어한다. stale header403과명시refresh후matchingPOST를확인하되이동시교체는**미해결 잔여**로분리한다. 사용자실제순서확정0/프론트상태기계수정0이다.

전요청은QA소유origin/명시GET·POST경로만허용하고외부/미등록전송전차단한다. 원문token/cookie/header/password·예외전체출력/스크린샷/HAR/trace/clipboard0이며boolean·고정단계/status/code·비민감쿠키속성만남긴다. 현재코드준비완료/실행전이며누적3차결과는후속기록한다. OPS04독립정량충돌/root관리·UI01/UI02별도상태를유지한다.

## 누적3차 실제 결과·추가 실행 중단

`node qa/scripts/csrf01-http.mjs 3`을 require_escalated 경로로 단1회 실행했다. [비민감 결과](http-browser-3.json)·완료시각 **2026-11-25T02:53:55.089Z**, exit0·자동retry0, 판정은 **PASS_WITH_UNRESOLVED_CONCURRENT_BOUNDARY**다. 단위5건/전체인증/서명 suite/build는 반복하지 않았다. 이 실행을 새 QA1차로 초기화하지 않으며 baseline1·개발회귀2·독립3으로 기본한도 전부 사용했다.

- 실제 Chromium의 HttpOnly/SameSite=Lax/path=/api 익명 cookie가 body토큰과 일치했다. 기존 유효 cookie 조회는 Set-Cookie0이며 브라우저 expiry도 원래 값 그대로였다. 응답헤더 도착 뒤 JSON본문을 읽지 않고 AbortController.abort를 호출했고 Network canceled·서버의body종료전close를 실제 관측했다. 기억한 헤더의 보안 POST는204였다.
- 실제 AuthSecurity.setSession/clearSession이 HTTP에서 발급/제거한 cookie를 브라우저가 반영했다. 보안단계 issue→logout204→session cookie없음→익명bootstrap/body-cookie같음→첫matchingPOST204였다. 이 서버에는 DB/회원자격 검증/실제 세션 철회/AuthService.login이 없으므로 실제 비밀번호 재로그인 성공으로 표시하지 않는다.
- 실제 raw HTTP의 헤더/cookie 불일치403, 잘못된Origin거절, 중복cookie strict parser SESSION_INVALID, invalid일치쌍POST CSRF_INVALID·GET 신규교체를 확인했다. 나머지 형식/서명/기한/세션hash 검사는 개발회귀 근거를 재사용한다.
- **무쿠키 및 invalid 기존cookie 각각** 두 GET이 헤더를 보내기 전에 서버에 진입한 것을 gate로 관측했다. 서로 다른 신규 token이 발급됐다. 첫응답본문을 기억한 뒤 나중 응답의Set-Cookie만 브라우저에 적용시키고본문을abort했다. Network canceled/서버조기close 및 최종browser cookie가뒤값임을 확인했고 staleheader POST가403으로거절됐다. 이 경계는 미해결이다. 명시 GET은현재유효cookie를재사용하고 matchingPOST204가됐지만 자격정보 자동재전송/동시문제 해결을 뜻하지 않는다.

동시응답 순서는 테스트 서버가 명시적으로 제어한 실제 HTTP 순서다. 일반 사용자 앱이 자연 실행에서 바로 이 순서를 만들었다거나 사용자 원인 요청/abort를 확인한 근거가 아니다. 단일 격리 브라우저탭에서 관측했으며 실제 사용자/다른 탭을 제어하지 않았다. 무쿠키·invalid교체 모두 재사용할 기존 유효값이 없는 경계여서 이번 최소수정만으로 완전히 직렬화되지 않음을 분리한다. 추가 frontend/서명/인증설계 변경은 승인 범위 밖이며 직접 수정하지 않았다.

## C01~C06 통합 판정

| AC | 판정·근거 |
| --- | --- |
| C01 | 합성 baseline1 메커니즘 관측 완료. 사용자 실제 요청 순서는 미확정 |
| C02 | 한정 PASS · 개발 유효값/원발급15분 검사+독립 실제cookie expiry/Set-Cookie0/본문abort/보안단계첫POST. 실제 AuthService/DB 로그인·철회는 미실행이므로 사용자 네단계는 C06 대기 |
| C03 | PASS · 개발 invalid/서명/시각·Origin/sessionhash/strict비교 재사용+실제HTTP mismatch/Origin/중복cookie/invalid교체거절 추가 |
| C04 | 진단 완료·잔여 미해결 · 무쿠키/invalid동시발급은 실제HTTP/Chrome도 staleheader403 가능. 해결PASS로 위장하지 않음 |
| C05 | PASS · 실제Express/최종dist AuthSecurity/HTTP Set-Cookie·브라우저반영/실abort/보안거절 검증. 무DB/가짜계정성공없음 |
| C06 | 미검증 · 사용자 IntelliJ 단일탭 로그인→logout→첫재로그인→반복확인 수용 대기 |

## 정리·산출물·한계

QA 소유 HTTP server.close 완료 callback/서버 listening=false와 Node exit0를 회수했고 Chrome/격리profile도 종료·삭제했다. 다른 PID를 종료하지 않았다. 원래5174 listener없음 확인 뒤 같은QA프로세스 안의서버만사용했다. 외부/미등록전송 대상발생0·실API3000/3001/계정/DB/Google/환경키·사용자프로세스변경0이다. 원문값은메모리 비교/secretguard만사용했고 로그·JSON·PNG·HAR·trace·clipboard에남기지않았다. 실제서버에는별도credential입력도없다.

작성 산출물은 qa/scripts/csrf01-http.mjs·본 원본·http-browser-3.json이다. 실험 종료 후 추가 제품/검사/서비스/DB/Git/계측 실행0이며 C06/잔여 설계 판단은 root가 조율한다. UI01/UI02/OPS04의 별도 상태는 변경하지 않는다.
