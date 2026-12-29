# F16 — 내 계정·로그인 목록 frontend 인계

기준: [PLAN-019 v1.2](../../docs/plans/PLAN-019-F16-account-and-sessions.md)·[API v1.0](../../docs/contracts/F16-account-api.md)·[backend 인계](../../backend/docs/f16-account.md). 사용자 승인·backend source/dist 동결 뒤 frontend를 직렬 구현했다. 기존 GPT-6.1 Sol medium/thread·frontend/** 소유권을 유지했고 타 역할/실 .env/사용자 프로세스/staged font AD/Git·별도usage 변경0이다.

## 변경·동작

신규 `src/features/account/account.ts`, `AccountPages.tsx`·`tests/f16-account.test.ts`, `f16-account-ui.test.ts`를 추가했다. `App.tsx`의 `/account`·`/privacy`/제목/제한 세션의 개인정보 열람 예외, `AuthPages.tsx`의 내 계정 진입, `styles.css`의 F16 scoped 카드/로그인 목록 스타일만 연결했다. 기존 F11/F15/F17을 다시 구현하지 않고 경로로 연결한다.

- 기본 정보: 이메일 영구 조회 전용, 이름·선택 부서만 편집한다. GET profileVersion을 PATCH expectedVersion으로 사용하고 빈 부서는 null이다. 값이 같아도 client가 PATCH를 생략하지 않아 stale no-op409/서버의 no-op 버전·감사0 판정을 보존한다.409 뒤 재저장은 막고 명시 최신 조회를 요구한다. 내부 version을 DOM/폼 필드에 표시하지 않는다.
- 저장 성공 후 기존 readonly `/api/auth/session` GET으로 헤더 이름을 갱신한다. password/login/logout·토큰 회전·logout 메시지를 호출하지 않는다. 이 서버 경로는 actor(false)로 읽어 idle/MFA/absolute를 늘리지 않는다. auth 복원 동안 기존 보호 route guard가 사적 폼/캐시를 숨기고 새 이름으로 다시 읽는다.
- 로그인 목록: id는 안정적인 family UUID이고 기기 ID가 아니다. primary 인증수단·‘최근 세션 발급’·최근 기록된 활동·유휴/절대 만료를 구분한다. 현재 항목이 페이지 밖이면 다른 항목을 current로 추정하지 않고 AuthState의 인증수단/idle·absolute 요약만 표시한다. 페이지 추가는 family별 중복을 제거하고 current가 여러 개인 잘못된 응답은 거절한다.
- 선택/다른 전체/전체 종료는 범위 확인 뒤 실행한다. DELETE는 body 없이 보내고204에 JSON을 읽지 않는다. 다른 전체의200 revokedCount는 서버가 반환한 실제 family 수를 그대로 안내하고 현재 auth/MFA/기한을 유지한다. 다른 항목 종료 뒤에는 목록만 새로 읽는다. 현재 항목/전체204 뒤에는 쿠키 제거 후 기존 익명 bootstrap→로그인 안내를 사용한다.
- 일반 회원 편집/종료는 현재 세션+CSRF이며 새 password 확인0이다. 운영자 쓰기만 기존 isFresh/DEV_SESSION을 요구한다. 조회와 쓰기 권한을 분리해 fresh가 만료된 정상 운영자는 읽고 기존 계정 보안에서 재인증할 수 있다. F11/RECOVERY_ONLY·pending/rejected에는 상세 API를 호출하지 않고 기존 상태/최초 변경/복구 경로와 개인정보 안내만 제공한다.
- `/privacy`는 데이터 API가 없는 로컬 안내다. 수집 항목/목적·해시 저장·가입 승인과 이메일 소유 검증 차이·회사 정책/보존·파기 기간 미확정을 표시한다. 문의 문구/연락처/접수·문의 링크를 만들지 않았다. Shell의 F11/MFA 제한에서도 이 정적 안내만 열 수 있으며 관리 capability를 늘리지 않는다.

모든 쓰기 자동 retry0·공유 busy guard·AbortController/generation·계정/이탈 캐시 폐기를 적용했다. 응답 유실/503은 uncertain으로 재적용을 막고 명시 조회/로그인 상태 확인을 요구한다. name/department/목록·실 email/password/token을 URL/storage/로그/캡처에 저장하지 않는다. family UUID는 API 경로에서만 사용하고 화면 텍스트/속성에 노출하지 않는다.

## 실제 검증·회차

실제 package scripts/파일, DTO/union fixture 명시 타입·Node strip-only·SSR 속성순서 비의존·204/메서드·현재 라벨/기기 오인·내부 ID 미노출을 먼저 대조했다. 신규 SSR cache는 `.cache/f16/ssr`, 검사들은 직렬 실행이다.

| 명령/범위 (`frontend/` cwd) | 결과 |
| --- | --- |
| `pnpm typecheck` | F16 최초1회 PASS·exit0 |
| 아래 선택 명령 | F16 최초1회11/11PASS·exit0 |
| `pnpm build` | F16 최초1회 PASS·123 modules·exit0 |

```sh
node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='F16|authentication transport|late session and account|F11 temporary' tests/f16-account.test.ts tests/f16-account-ui.test.ts tests/auth.test.ts tests/f11-passwords.test.ts
```

신규8건은 nullable department/version·current 없는 페이지/중복 current 거절·정상 세션/CSRF PATCH와 header 갱신/기한 유지·stale no-op409/명시 재조회·서버 revokedCount/현재 보존·DELETE body0/204 JSON0/현재·전체 bootstrap·제한 세션/운영자 쓰기 분리·계정 교체/late·응답 유실/재전송0·native labels/이메일 미편집/비밀번호 proof0·family ID 비표시/최근 발급 명칭·공개 개인정보를 확인했다. 기존 auth transport/late/F11 임시 세션 case3건만 영향 선택했고 F15 전체/기존 QA/backend PASS는 반복하지 않았다.

성공 후 제품 source 동결·추가 실행0이다. SSR/메모리 transport 결과이며 실 DB의 audit/no-op·서버 idle/경합·실 브라우저 layout을 새로 통과했다고 주장하지 않는다. 기존 backend 증거와 다음 독립 QA를 구분한다.

## QA 준비·최종 DOM/DTO

5174 listener 없음 확인 후 기존 sandbox 권한 맥락으로 `pnpm dev:qa > .cache/f16/vite.log 2>&1` 최초1회 준비했다. **PID18982 / exec28426 / cwd `/Users/jason/sourceCode/space-hub/frontend` / node Vite `--mode qa`**, ready68ms. `/account` SPA 준비GET1회200. QA API3001 고정 proxy이며 실제 사용자5173/3000/9229는 조작하지 않았다. QA 완료 후 본인 서버만 종료한다.

- `/account` h1=`내 계정`. `.account-settings-columns > .auth-card` 두 카드 aria-label=`계정 기본 정보`/`계정 보안 설정`; desktop 외곽 top 동일 grid row/모바일 단일 열이다. 처음 profile/sessions GET을 병렬 읽으며 로딩/실패를 빈 목록과 구분한다.
- 기본 정보는 email을 dl ‘이메일 · 변경 불가’로만 표시한다. ‘기본 정보 수정’ 뒤 form aria-label=`기본 정보 수정`, input name=`name`(필수)/`department`(선택), autocomplete=name/organization, ‘기본 정보 저장’/‘수정 취소’. email/userId/role/password/expectedVersion 입력 필드0. ‘계정 정보 새로 확인’은 명시 GET이다.
- 상세 DTO: `{profile:{email,name,department:null|string,profileVersion:positiveSafeInteger}}`. PATCH는 exact `{name,department,expectedVersion}`이며 JSON department는 빈값일 때null이다. profile409 ACCOUNT_PROFILE_CONFLICT 후 자동 PATCH0/재저장 차단, 새 GET 후 편집 재개한다. 성공의 추가 session GET은 현재 cookie/assurance·기한을 유지한다.
- `.account-sessions[aria-label="로그인 목록 관리"]`, ‘로그인 목록 새로 확인’/‘로그인 목록 더 보기’. rows `.account-login[data-current="true"|"false"]`, badge=`현재 로그인`/`다른 로그인`, ‘최근 세션 발급’·‘활동과 만료 정보’ details. UUID/token/IP/UA/기기명 DOM0이다. current가 없는 페이지에는 `[aria-label="현재 로그인 요약"]`에서 AuthState만 사용하고 issuedAt을 만들어 내지 않는다.
- session DTO items는 exact id/current/issuedAt/lastSeenAt/idleExpiresAt/absoluteExpiresAt/authenticationMethod(PASSWORD|GOOGLE), nextCursor nullable opaque다. DELETE `/sessions/:id` body0·204 JSON0. POST revoke-others{}→revokedCount, POST revoke-all{}→204다.
- 개별 ‘이 로그인 종료’·‘다른 로그인 모두 종료’·‘모든 로그인 종료’는 `[aria-label="로그인 종료 확인"]`을 연다. 제목에 tabindex=-1로 focus, 범위 안내 뒤 ‘로그인 종료 확정’/‘종료 취소’다. 현재/전체 종료 후 새 bootstrap·로그인, 다른 항목/다른 전체는 현재 auth를 보존하고 목록만 GET한다. uncertain이면 쓰기를 막고 ‘로그인 상태 다시 확인’을 제공한다.
- 보안은 기존 `/account/password`(password 수단 있는 계정), `/security/login-methods`(Google 전용의 추가 포함), 운영자 `/security/mfa` 링크만 사용한다. 추가 proof·비밀번호 입력·새 증명0이다.
- `/privacy` h1=`개인정보 안내`; support 메뉴/내 계정·제한 안내의 링크로 접근한다. 임시 비밀번호/복구/MFA 전 상태에서도 정적 안내만 읽고 F16 API를 호출하지 않는다. pending/rejected의 상세는 기존 `/account-status`로 연결한다.

독립 QA는 실제 API 동시 편집·family 회전/철회·다른 User ID·조회 idle 불연장과, 합성 브라우저 current 페이지 밖/409/uncertain/late·계정 교체/확인절차·제한 세션 privacy·1440/360/키보드를 추가한다. 기존 통과 F11/F15/F17 전체를 반복하지 않는다. 캡처는 빈/합성 자료만, 로그인 header email 가림·실 email/password/token0이며 frontend 중복 브라우저/캡처0이다.

## 현재 대기·사용자 순서

현재 frontend 개발 검사 PASS/독립 QA 대기다. 독립 QA 뒤 backend 소유 dev 적용/보존과 사용자 IntelliJ 수동 확인을 진행하며 그 전 실제 사용자 정보를 변경하거나 backend를 임의 재시작하지 않는다. 일반/Google/운영자에서 이름·선택 부서/이메일 미편집·기존 보안 링크·로그인별/다른전체/전체 종료와 재로그인·제한 privacy를 사용자가 안전한 합성 계정으로 확인한다. 실제 사용자 수용·전체 완료·OPS04는 root 후속이다.

## 독립 UI1 시각 결함·scoped CSS 최소 복구

QA의 첫 UI 실행에서 workflow/errors/late 자동3 checkpoint와 API3은 각각 최초 PASS였지만, PNG 직접 검토에서 계정 정보 행이82px로 좁아져 시각 수용은 FAIL했다. `.application-fields` 공통 grid는 직접 dt/dd 자식을 전제로82px/잔여 열인데 F16은 각 dt/dd를 div 행으로 묶어 첫 div 전체가82px에 들어간 것이 원인이다. 기존 공통 스타일은 수정하지 않았다.

`styles.css`의 `.account-settings-page .application-fields`만 단일 전체 폭 grid로 덮고, 직접 자식 div를 label128px/value잔여 폭의 행 grid로 구성했다.480px 이하에서는 각 행 label/value를 단일 열로 쌓아 양쪽 모두 카드 폭을 사용한다. 기존 dt 색상/dd margin·긴 값 wrap을 유지하며 다른 화면/JSX/문구/API/동작 변경0이다.

선택자 specificity·직접 자식 구조·기존 소유 Vite PID18982/5174 listener 유지를 읽기 확인했다. CSS source만 변경해 Vite dev에서 다음 QA 페이지 로드로 반영하며 별도 서버 재시작/HTTP 요청은 하지 않았다. 현재 로그에는 새 HMR 확인 메시지가 없어 실제 갱신/geometry는 QA2차에서 확인해야 한다. 추가 type/test/build/기존 동작/API 전체 재실행0이며 CSS source를 다시 동결해 QA에 레이아웃 영향2회차만 인계했다. 현재 UI 최종 PASS로 표시하지 않는다.

## 독립 QA 최종 판정·소유 서비스 종료

[QA 누적 원본](../../qa/reports/F16/runs.md)·[레이아웃2차](../../qa/reports/F16/browser-layout-2.json): CSS 영향 레이아웃2차 **PASS** 후 성공 종료했다.1440px 기본정보/보안 카드 top 차이0·값 폭363px,360px 단일 열·값 폭278px/정보 행 전체 폭·한 줄·overflow0을 확인했다. QA가 [수정1440](../../qa/artifacts/F16/account-v2-1440.png)·[수정360](../../qa/artifacts/F16/account-v2-360.png)2장을 직접 검토했고1차 이미지·시각 FAIL 기록은 보존했다.

[첫 자동 UI](../../qa/reports/F16/browser-all-1.json)의 workflow/errors/late3 checkpoint와 독립 API3그룹의 첫 PASS는 재사용했다. 기능/API 전체·타입/test/build/HTTP를 반복하지 않았다. UI 자동 실행 PASS와 첫 PNG 시각 FAIL을 합쳐 첫 UI 전체 PASS로 주장하지 않으며, 실제 레이아웃은 최소 CSS 보완 뒤2차에 통과했다. 실제 Google·사용자 자료 검증으로 확대하지 않는다.

모든 QA Chrome/요청·프로필 사용 종료를 확인한 뒤 frontend 소유 **PID18982**의 cwd/frontend·node Vite `--mode qa`·listener를 재확인→SIGTERM1회로 정상 종료했다. exec28426 exit143·5174 listener 없음. 사용자5173 및 다른 사용자 프로세스는 조작하지 않았다. 추가 코드/스타일/타입/test/build/HTTP/문서 검사0이다.

현재 개발·독립 QA 결과는 위 범위에서 PASS이며 backend dev 적용은 해당 소유자 후속이다. **사용자 IntelliJ 수용 전까지 F16 전체 완료로 표시하지 않는다.** 전체 완료·OPS04는 root와 사용자 후속이다.
