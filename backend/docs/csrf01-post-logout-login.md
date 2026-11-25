# CSRF01 — 로그아웃 뒤 익명 CSRF 재사용

기준: [PLAN-022 v1.0](../../docs/plans/PLAN-022-CSRF01-post-logout-login.md), 2026-11-25 사용자 승인. backend 최소 수정·build1·회귀2차 PASS 후 source/dist를 동결했다. 독립 QA와 사용자 실제 단일 탭 수용은 아직 대기다. **사용자의 실제 불일치 요청 순서는 미확정**이며, 아래 한정 메커니즘 검증을 전체 원인 확정으로 확대하지 않는다.

## 확인한 사실·남은 경계

- 사용자 보고로 직접 로그인→로그아웃 성공 뒤 첫 재로그인에서 헤더와 익명 CSRF 쿠키가 다르고 session 쿠키가 없다는 사실이 확인됐다. 실제 토큰/비밀번호는 수집하지 않았다.
- 수정 전 `AuthService.session()`은 익명 상태 조회마다 `anonymous(response)`를 호출하고, `AuthSecurity.anonymous()`는 항상 새 난수/시각/서명을 발급했다. 기존 dist의 해당 발급·검증 코드를 source와 읽기 대조한 뒤 합성 재현했다.
- baseline에서 반복 발급으로 다른 토큰이 만들어지고, 뒤 응답의 Set-Cookie만 적용된 채 본문이 버려지면 기억한 헤더와 쿠키가 달라져 POST가 거절되는 메커니즘을 확인했다. 다음 일치 refresh는 허용됐다. 이는 가능한 순서의 합성 재현이며 사용자 브라우저에서 그 순서/abort가 실제 발생했다는 증거는 아니다.
- **최초 무쿠키 동시 발급은 재사용할 기존 값이 없으므로 서로 다른 토큰이 나올 수 있다.** 한 응답 본문을 버리고 다른 쿠키가 남는 불일치 가능성을 수정 후 security 단위 진단에서도 확인했다. 이 경계는 해결하지 않았다. 실제 HTTP/브라우저의 abort·쿠키 반영 순서는 독립 QA 대상이고, frontend 상태기계·bootstrap 직렬화 등 더 큰 수정은 별도 설계/승인 판단이 필요하다. 만료/invalid 쿠키가 동시에 교체되는 경우도 재사용으로 완전히 직렬화된다고 주장하지 않는다.

## 실제 변경 파일·계약

1. `src/modules/auth/auth-security.ts`: `anonymous(response, now=Date.now(), existingCookie?)`가 유효한 기존 값을 그대로 반환한다. 기존 두 인자 호출은 호환된다. 새 private `validAnonymous`를 재사용 발급과 익명 POST 검증이 공유한다. 형식/13자리 발급 시각/nonce/Base64url 길이·target별 HMAC 서명·미래 시각 거절·15분 미만을 동일하게 검사한다.
2. `src/modules/auth/auth.service.ts`: session()의 익명 분기에서 strict cookie parser로 읽은 `sh_csrf_<target>`을 위 세 번째 인자로 전달한다. 인증된 세션 CSRF 분기는 그대로다.
3. `tests/csrf01.test.ts`: 합성 요청/응답과 실제 AuthSecurity로 아래 5개 회귀·보안/잔여 진단을 검증한다. 초기화된 Node IncomingMessage/ServerResponse에 설치된 Express prototype을 적용하고 type guard로 확인했다. 부분 Request/Response 이중 캐스트·가짜 DB는 사용하지 않았다.
4. 이 인계 문서. 실행 증거/준비 스크립트는 비추적 `.cache/CSRF01/`에만 둔다.

유효 값 재사용에서는 **Set-Cookie를 쓰지 않는다**. 발급 시각이나 브라우저 max-age를 갱신하지 않고 원래 만료를 유지한다. 없거나 invalid/만료 값이면 기존과 같은 새 난수·서명·15분 cookie를 발급한다. 쿠키 이름/HttpOnly/SameSite=Lax/path=/api/secure 옵션·API JSON 필드/경로는 바꾸지 않았다.

csrf()는 헤더/쿠키의 strict equality를 먼저 유지하고 공통 검증을 적용한다. 잘못된 헤더를 현재 쿠키로 덮어 허용하지 않는다. Origin·세션 hash binding·세션 발급 시 익명 cookie 제거·로그아웃 session cookie 제거·browser context/세션 철회/로그인 정책은 변경하지 않았다. 자격정보 POST 자동 재시도도 추가하지 않았다.

## 실제 실행·공유 회차

cwd는 `backend/`다. **동일 문제 누적2회 사용**: 수정 전 재현1차도 포함한다. 수정 후2차가 PASS하여 backend 실행은 종료했다. 기본3회 중 남은1회는 독립 QA와 공유하며 담당자/명령 변경으로 초기화하지 않는다. 자동 retry0, 전체 suite/중복 typecheck/build0이다.

| 회차·범위 | 실제 명령 | 결과·증거 |
| --- | --- | --- |
| 문제1차, 수정 전 합성 baseline | `node .cache/CSRF01/reproduce-1.mjs` | 메커니즘 관측/exit0, 2026-11-25T02:41:32.957Z, `reproduce-1.log`. 불일치 POST 거부와 다음 일치 refresh 허용 |
| build 최초1회 | `pnpm build` | PASS/exit0. 실제 package script는 `node scripts/backend.mjs build`→tsc이며 tests 실행은 내장하지 않는다. `build-1.log` |
| 문제2차, 수정 후 선택 회귀 | `node --test dist/tests/csrf01.test.js` | 5 tests PASS/실패0/exit0, 로그 최종 기록 2026-11-25T02:44:24.459Z, `regression-2.log` |

새 tests 첫 build 전에 실제 constructor/반환 타입·Node/Express 대역·발급 호출부를 대조했다. 신규 test 가독성 정리는 token 동등성을 확인했고 제품 기존 구간의 무관한 정리는 하지 않았다. 기존 F06/F07 발급 호출 시그니처는 유지하여 함께 타입 검사되지만 이전 전체 tests는 재실행하지 않았다.

선택 5 tests는 다음을 확인했다.

- 유효 cookie가 있는 반복/지연 응답에서 동일 토큰 반환·Set-Cookie0·기존15분 만료 유지.
- security 경계만의 login 발급→logout cookie 제거→bootstrap→반복 refresh 뒤 첫 일치 POST 허용. **실제 AuthService.login/DB 자격 검증·철회 통합검사가 아니다.**
- 누락/변형/형식·서명 오류/만료/미래/다른 target 토큰은 신규 발급되며 해당 invalid 값의 POST는 거부.
- 헤더·쿠키 불일치/배열 헤더/Origin/session hash/익명·세션 혼용/중복 cookie 모호성 거절 유지.
- 무쿠키 동시 발급의 잔여 불일치 가능성 진단. 이 test의 PASS는 미해결 경계를 관측했다는 뜻이며 해결 판정이 아니다.

비밀값은 메모리 boolean 비교만 했다. 로그에는 고정 test명/분류/결과만 있고 token/cookie/header/비밀번호 원문은 없다. assertion도 토큰 자체를 expected/actual로 출력하지 않는다. `.cache/CSRF01/verification.json`에 같은 회차를 중복 집계 없이 정리했다.

## 독립 QA·수동 확인 인계

backend는 서비스/fixture/API3001을 시작하지 않았다. 실제 DB/Docker/env/계정·Google·사용자3000/5173/9229·패키지/Git/사용량 수집을 변경하지 않았다. 독립 QA에는 **별도 소유 무DB HTTP 서버**만 필요하다. 최종 `dist/src/modules/auth/auth-security.js`의 실제 AuthSecurity를 합성 AuthConfig로 사용하고 다음 실제 호출 순서를 재사용할 수 있다.

```ts
const existing = security.cookie(request, security.csrfName);
const csrfToken = security.anonymous(response, now, existing);
// POST는 기존 그대로다. Header 교체나 자격정보 재전송을 하지 않는다.
security.origin(request);
security.csrf(request, undefined, now);
```

실제 HTTP Set-Cookie/브라우저 cookie 적용·응답 지연/본문 폐기와 유효 cookie 재조회, invalid/만료 및 mismatch 거절을 추가 확인하되 이미 통과한 backend 단위 전체를 반복하지 않는다. 첫 무쿠키 동시 응답의 잔여 경계를 별도로 기록하고 실제 사용자 원인으로 단정하지 않는다. 동일 문제 다음 실행은3차이며 실패하면 추가4차 전 root에 승인 판단을 요청한다.

QA 후 사용자가 기존 IntelliJ backend를 직접 재시작하고 실제 단일 탭에서 로그인→로그아웃→첫 재로그인→반복 확인을 진행한다. 실제 값은 공유하지 않고 성공/실패·헤더/쿠키 동일 여부·session cookie 존재 여부만 확인한다. 이 사용자 수용 전 CSRF01 전체 완료로 표시하지 않는다. 잔여 동시발급이 실제로 재현되면 현재 승인된 최소 수정 범위를 넘는 frontend/인증 흐름 변경을 임의 구현하지 않는다.
