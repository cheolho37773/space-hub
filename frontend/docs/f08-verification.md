# F08 frontend 구현·QA 인계

기준: [PLAN-011 v1.0](../../docs/plans/PLAN-011-F08-membership-review.md), [API 계약](../../docs/contracts/F08-membership-review-api.md). 사용자 전체 승인 후 재개 작업. frontend 역할 `/root/frontend_f08_resume`, 실제 모델은 GPT-6.1 Sol (`gpt-6.1-sol`) · `medium` 명시 배정(root의 `spawn_agent`, `fork_turns: none`, model/reasoning 지정 근거). `frontend/**`만 수정. Git commit/push 없음.

## 구현

- `/admin/membership-applications`: MFA 완료 전체 운영자만 목록/필터·페이지 추가·상세/차수 이력·심사 운영자 표시. 결정 전 확인 단계, 반려 사유 필수/Unicode code point500자/평문 출력. fresh5분 만료 시 결정 폼 대신 F17 재인증 링크.
- `/account-status`: 본인 최신 신청/차수 이력/반려 사유, 이름·선택 부서만 수정한 재신청 확인·제출. 이메일/비밀번호는 요청에 포함하지 않는다. 성공하면 기존 세션을 다시 확인하고 로그인 안내를 남긴다.
- legacy 이관의 원래 신청/심사 정보 미상 표시. 과거 차수 snapshot 보존은 서버 계약을 이용한다.
- `ReviewController`: `credentials: same-origin`, `cache: no-store`, CSRF, AbortController/요청 세대/세션 변경 시 초기화. POST 자동 재시도0, 중복 제출 차단.409·네트워크/503 결과 불명확 시 GET 최신 상태만 조회하고 사용자 재결정 필요. 사유·프로필·선택 항목은 React/메모리에서만 유지하며 URL/영속 저장소/로그에 쓰지 않는다.
- 승인된 운영자 메뉴와 정확한 내부 목록 `returnTo` 허용. 임의 경로/검색 파라미터는 거절한다. 클라이언트 표시 조건은 서버 권한 검사를 대체하지 않는다.

변경: `src/features/membership/review.ts`, `ReviewPages.tsx`, `src/features/auth/AuthPages.tsx`, `session.ts`, `src/app/App.tsx`, `styles.css`, `tests/membership.test.ts`, `membership-ui.test.ts`, 본 문서. 기존 작성 중 controller 초안은 보존·검토해 연결했다. 새 의존성/환경 변수 없음.

## 실행 증거 (2026-11-19 KST)

모든 명령 cwd는 `frontend/`. 자동 재시도 없음. 같은 범위 통과 후 재실행하지 않았다. QA 원본 누적 기록에는 이 결과를 재사용하며 별도 회차를 생성하지 않는다.

| 범위 | 명령 | 회차/결과 |
| --- | --- | --- |
| 최종 타입 | `pnpm typecheck` | 1회 실패(합성 테스트 `access: 'ADMIN'` 오타), 수정 후2회 PASS |
| F08/영향 auth 선택검사 | `node --disable-warning=ExperimentalWarning --test tests/membership.test.ts tests/membership-ui.test.ts tests/auth.test.ts tests/auth-ui.test.ts` | 1회18건 중17PASS/1FAIL |
| 실패한 missing-current/일반회원 관리차단 항목만 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='pending/rejected missing current' tests/membership.test.ts` | 해당 범위2회1PASS |
| 최종 제품 build | `pnpm build` | 1회PASS,107modules |
| 공백 검사 | `git diff --check -- .` | PASS |

선택 검사 최초 실패의 원인: 테스트가 `PENDING` 일반 회원을 만들면서 운영자 `access`/MFA를 그대로 상속했다. 기존 session decoder가 해당 모순을 정상 거절하여 controller가 실행되지 않았다. `SELF_ONLY`/`PASSWORD_ONLY`/MFA없음의 유효한 합성 세션으로 fixture만 고쳤다. 제품 로직 변경/검사 약화 없음. 타입 성공 이후 추가 수정은 이 fixture뿐이며 최종 제품 소스는 타입/선택검사/build 성공 대상과 같다.

검증된 항목:500/501 emoji codepoint·제어문자/LF/trim, fresh 만료 정확 경계, 일반/미인증/복구 세션 제외, 정확 version/CSRF/필드 payload, 결정 중복 제출 차단,409/응답 유실 후 GET만·POST1회, 다른 계정/다른 선택의 늦은 응답 폐기/abort, 재신청 payload·세션 종료 안내, 필수 본인 이력 누락 실패안전, 익명 관리 route차단, legacy 미상, HTML escape, 정확한 returnTo 제한. Mock transport/SSR 검사이며 실제 HTTP/DB·Chrome 검사를 대체하지 않는다.

작업 오류: frontend cwd에서 `frontend/` 접두사를 중복한 편집이 실패했는데 같은 shell의 타입검사가 진행됐다. 위 타입1회 실패에 포함되며 별도 회차를 만들지 않았다. 기존 F06-CWD-01 재발이다. 이후 경로를 cwd 기준으로 수정하고 편집 완료/내용을 확인한 다음 검사를 분리 실행했다.

## QA 서비스

- `http://127.0.0.1:5174` (`pnpm dev:qa`, API proxy3001, strictPort).
- 소유자 frontend, Vite node PID **53600**, 실행 도구 session **17785**, cwd `frontend/`, 로그 `.cache/f08/vite.log`(Git 제외). 사용자3000/5173/9229 조작0.
- 시작1회: sandbox `listen EPERM`; 같은 승인 범위에서 권한 경로2회 시작 성공. Vite ready57ms.
- HTTP 준비 확인1회: sandbox loopback 접근 거절(curl7), 권한 경로2회 `/admin/membership-applications` **200**. 해당 UI 업무 검증으로 집계하지 않는다.
- backend 소유 API3001 기존PID78971 준비 상태는 root 인계를 재사용한다. frontend가 backend 서비스/DB/fixture를 변경하지 않았다.

## 남은 독립 QA·사용자 수동 확인

실제 Chrome에서 합성 운영자/신청자 별도 세션으로 가입→반려→재로그인→사유/이력→이름·부서 재신청→재로그인대기→승인→재로그인ACTIVE를 확인한다.360/1440px, 실키보드·레이블, 로딩/빈/오류·stale/late/계정전환·저장소 노출 없음·POST replay0을 QA가 추가 확인한다. 합성 자료만 사용하고 실제 운영자 MFA/비밀을 변경하지 않는다. 브라우저 개인정보 증거/HAR/민감 screenshot은 남기지 않는다.

IntelliJ 사용자는 기존 개발 frontend5173/backend3000 실행 절차를 유지한다. 본인 운영자 인증 후 ‘가입 신청 심사’, 별도 합성 신청자는 ‘내 계정 상태’를 이용한다. 재인증 후 메뉴로 돌아와 신청을 다시 선택하고 직접 결정한다. Google/Slack/이메일 소유 인증/실공간예약/실운영 개인정보 방침은 이번 검사 대상이 아니다.

## 최종 가독성 보완 (QA 시작 전)

root의 읽기 검토 요청으로 `ReviewPages.tsx`/`review.ts`의 긴 JSX props·콜백 블록·타입/객체·조건식을 줄바꿈/들여쓰기로 정리했다. 기능·코드 토큰·문구·문자열/정규식/JSX text·필드 순서는 유지했다. 최종 파일에 대해 TypeScript AST 노드/leaf token 완전 동일, raw string/regex/JSX text 동일, 공백 제거한 원문 동일을 각1회 검사해 두 파일 모두 PASS. `git diff --check -- .` PASS. 로컬 근거는 Git 제외 `.cache/f08/readability-before/`, `.cache/f08/verify-readability.mjs`, `.cache/f08/readability-result.txt`다.

검증 명령: `node .cache/f08/verify-readability.mjs`. 이 보완은 검증된 whitespace-only 변경이므로 통과한 타입/build/동작 검사를 반복하지 않았다. QA에 최종 source 준비 시점을 알렸으며 기존 QA5174 Vite 서비스는 같은 PID로 유지한다.

## native fetch 수신자 결함·추가 승인 최소 수정

독립 QA Chrome real1~3회는 본인 첫 신청 표시 대기에서 실패했다. real3의 안전 진단은 본인 영역 존재/selfHeading=true·reviewError=true·F08 응답0이며 API 고정 로그에도 F08 GET가 없었다. QA의 [native-fetch-diagnosis.json](../../qa/reports/F08/native-fetch-diagnosis.json)은 빈 Chrome/data URL만 사용해 객체 메서드 호출은 `TypeError: Illegal invocation`, 분리한 일반 함수 호출은200임을 확인했다(API/DB/POST0). 초기 mock arrow transport는 receiver를 무시하여 이를 잡지 못했다.

사용자 **“F08 최소 수정 및 추가 검증 1회 승인합니다.”**, root 확인2026-11-19 **14:16 KST**. 승인 범위에서 `review.ts`의 공통 전송 메서드에 `const transport = this.transport;`를 추가하고 wrapper가 일반 함수 `transport(path, settings)`를 호출하도록 최소 수정했다. 경로/헤더/CSRF/no-store/abort/DTO/재시도 정책은 유지했다. 새 회귀검사는 일반 function transport의 `this === undefined` 및 목록 성공을 확인한다. 편집 완료·대상 내용을 확인한 뒤 검증을 별도 실행했다.

| 검증 | 명령 (`frontend/` cwd) | 승인 실행/누적 결과 |
| --- | --- | --- |
| fetch receiver 회귀 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='native-style fetch' tests/membership.test.ts` | 승인1회1PASS |
| 타입 | `pnpm typecheck` | 승인1회·누적3회차PASS |
| 제품 build | `pnpm build` | 승인1회·누적2회차PASS,107modules |
| 공백 | `git diff --check -- .` | PASS |

QA5174는 같은 frontend 소유PID53600 listener를 유지했고14:16:38 KST HMR이 반영됐다. 재시작/API전체검사 반복0. 독립QA에 최종 소스와 결과를 전달했다. Chrome 전체 흐름은 기존3회를 초기화하지 않고 **추가 승인4회차1회**만 QA가 실행한다. 이 결과를 frontend 통과로 선표시하지 않는다. 승인한 검사 실패 시 해당 루프를 중단하고 root에게 전달한다.

이전 ‘whitespace-only 최종 상태’ 근거는 가독성 보완 시점의 증거다. 이후 제품 변경은 이 절의 승인된 fetch receiver 최소 수정뿐이며 최종 타입3회차/build2회차 결과가 현재 제품 소스에 해당한다.

## 독립 Chrome 결과·QA 서비스 종료

root/QA 인계 및 [Chrome REAL4 결과](../../qa/reports/F08/browser-real-4.json)(2026-11-19 05:18:37 UTC)를 확인했다. 추가 승인한4회차1회는 실제 별도 세션 가입/로그인 → 키보드 반려·필수 사유/평문·기존 세션 재로그인 → 이름/부서만 수정 재신청·2차 이력/쿠키 종료 → 키보드 승인·재로그인ACTIVE·영속 저장소 민감정보 없음까지 **PASS**다. QA 합성 fixture cleanup/기존 baseline 보존·프로필 삭제도 PASS. 추가 브라우저 검증은 실행하지 않는다. 상세 범위/남은 독립 edge 검증은 [QA 누적 원본](../../qa/reports/F08/runs.md)을 따른다.

QA 종료 후 frontend 소유PID53600의 cwd=`frontend/`, 명령=`node …/vite/bin/vite.js --mode qa`,5174 listener를 재확인했다. `kill -TERM 53600`1회로 정상 종료하고 실행 session17785의 종료143(SIGTERM) 및 `lsof -nP -iTCP:5174 -sTCP:LISTEN` 출력 없음으로 포트 미기동을 확인했다. 최초 `ps`는 sandbox 권한 차단이라 권한 경로에서 소유권 확인만 수행했다. 사용자5173/3000/9229 조작0, 소스 변경0, 통과 검사 재실행0.

IntelliJ 수동 확인은 backend 담당자의 dev migration 적용 완료 안내 후 진행한다. 기존 [로컬 실행 안내](local-development.md)에 따라 `backend/package.json`의 `start:dev`와 `frontend/package.json`의 `dev`를 각각 실행해5173을 연다. 본인 운영자로 로그인/MFA → ‘가입 신청 심사’에서 목록/상세를 확인한다. 별도 합성 신청자는 가입/로그인 → ‘내 계정 상태’에서 대기를 확인하고, 운영자 반려 후 다시 로그인해 사유/이력과 이름·부서 재신청을 확인한다. 운영자가 재신청을 승인하면 신청자가 다시 로그인해 승인 완료를 확인한다.5분 만료 시 운영자가 계정 보안에서 직접 재인증한 뒤 돌아와 다시 결정한다. 실제 dev 운영자의 인증 앱/비밀을 에이전트에게 전달하거나 초기화하지 않는다. 이 사용자 수동 확인은 아직 완료로 표시하지 않는다.

## 남은 경계 검증용 QA 서비스 재준비

사용자 **“F08 남은 경계 검증 1회 승인합니다.”**, root 확인2026-11-19 **14:51 KST**에 따른 서비스 준비만 수행했다. 기존5174 listener가 없음을 확인하고 frontend cwd에서 `pnpm dev:qa`를 실행했다. Node PID **77871**, exec session **35513**, cwd `frontend/`, 로그 `.cache/f08/vite-edges.log`, Vite ready67ms. `http://127.0.0.1:5174/admin/membership-applications` 준비 응답200을 확인하고 QA에 인계했다. 기존 sandbox loopback 제한 근거를 재사용해 승인된 권한 경로로 시작·준비 확인했다. source/type/build/설치·기존 통과 검사 재실행0, 사용자5173/3000/9229 조작0. backend3001 준비는 backend 담당자 소유다. 검증 완료 통보 후 frontend 소유 서비스만 종료한다.

### 경계 검증 종료·서비스 정리

[edges1 결과](../../qa/reports/F08/browser-edges-1.json)는 로딩/합성 빈 목록, CDP503의 POST1회·DB불변, 실제 stale409의 POST1회·최신 결과가 각각 PASS다. 계정 전환 조건은 detail 요청의 실 Network 취소까지 관측했으나 다른 계정 로그인200 이후 본인 조회401로 실패했으며, 취소된 응답의 late fulfill과 다른 계정 최종 화면 검사는 도달하지 못했다. QA는 합성 fixture cleanup/기존 baseline 보존·프로필 삭제 PASS를 전달했다. 제품 수정/새 실행 없이 읽기 분석만 수행했다.

정적 원인: QA의 `Network.setCookie`는 `url:web`만 주고 path를 생략해 `/` 범위의 운영자 세션을 주입한다. 실제 서버의 set/clear cookie는 `/api`다. logout은 `/api`만 지우므로 옛 `/` 쿠키가 남고, 새 계정 로그인은 `/api` 동명 쿠키를 만든다. 서버의 중복 cookie 거절과 기존 로그의 login200 직후 self401/auth-session401이 이 경계에 일치한다. 실제 cookie 원문 수집/새 브라우저 재현은 하지 않았으며 실 관측과 정적 원인 근거는 [QA 누적 원본](../../qa/reports/F08/runs.md)을 따른다. QA 주입에 `path:'/api'`를 명시하고 실패한 계정 전환 조건만 추가1회 수행하는 안은 아직 사용자 미승인이다. 추가 수정·검증을 실행하지 않았다.

QA/ root 종료 요청 후 frontend 소유PID77871의 cwd/node Vite `--mode qa` 명령/5174 listener를 재확인해 SIGTERM1회로 종료했다. session35513 종료143(SIGTERM),5174 listener 없음 확인. 사용자5173/3000/9229 조작0, 제품/source·타입/build·성공 검사 반복0. `.cache/f08/vite-edges.log`는 서비스 준비 기록으로 Git 제외 상태를 유지한다.

### 마지막 계정 전환 추가 승인·서비스 종료

사용자 **“F08 마지막 계정 전환 검증 1회 승인합니다.”**, root 확인2026-11-19 **15:03 KST**에 따라 기존 source의 QA웹만 준비했다.5174 listener 없음 확인 → frontend cwd `pnpm dev:qa`, nodePID83207/session2676/로그 `.cache/f08/vite-account-switch.log`, ready55ms·관리 경로HTTP200 후 QA 인계. 제품/source/type/build/설치/기존 성공 검사 반복0.

QA는 [edges 누적2회차 결과](../../qa/reports/F08/browser-edges-2.json) 실패·실행 중단과 전체 Chrome/fixture/요청 cleanup 완료를 전달했다. 초기 주입 쿠키 메타데이터의 `/api` 범위/개수1과 실제 요청 취소는 PASS였으나, 로그아웃 완료 전 메타데이터0 assertion에서 중단되어 새 계정 로그인/늦은 응답 최종 검증은 미도달이다. `SessionController.logout()`은 HTTP 요청 전에 user를 숨기므로 `!currentUser`만으로 서버 logout 완료를 판단할 수 없다는 하네스 준비 조건 분석은 QA 원본을 따른다. 추가 수정/재실행은 하지 않았다.

종료 시 소유 PID83207의 cwd/node Vite `--mode qa` 명령/listener를 다시 확인하고 SIGTERM1회로 정상 종료했다. session2676 종료143(SIGTERM),5174 listener 없음. 사용자5173/3000/9229 조작0, 서비스 재시도0. 추가 승인 전 제품/QA 수정·새 실행 없음.

### 마지막 조건3회차 PASS·최종 서비스 종료

사용자 **“F08 마지막 조건 3회차 검증 1회 승인합니다”**, root 확인2026-11-19 **15:15 KST**에 따라 서비스만 준비했다.5174 listener 없음 → 기존 source의 `pnpm dev:qa`, nodePID88754/session69422/cwdfrontend/로그 `.cache/f08/vite-account-switch-3.log`, ready58ms·관리 경로HTTP200 후 QA 인계.

QA는 [마지막 조건 누적3회차](../../qa/reports/F08/browser-edges-3.json)(06:17:45.637 UTC) **PASS**를 전달했다. logout204/익명 session ready → 세션 cookie0 → 다른 합성 계정 로그인/본인 신청 표시·cookie1, 실제 Network 취소 후 late fulfill의 CDP 거절, 이전 상세·영속 저장소 민감정보 없음까지 확인했다. 취소된 응답의 실제 React 전달·렌더링이 성공했다고 주장하지 않는다. fixture cleanup/기존 baseline 보존·프로필 삭제·요청 종료 모두 완료했다. 기존 통과3조건/전체 Chrome real 흐름은 반복하지 않았다.

frontend 소유PID88754의 cwd/node Vite `--mode qa` 명령/listener를 재확인해 SIGTERM1회로 종료했다. session69422 종료143(SIGTERM),5174 listener 없음 확인. 사용자5173/3000/9229 조작0, 제품/source/type/build/설치/기존 성공 검사 반복0. 추가 검증 없이 서비스 지원을 마쳤다. 사용자 IntelliJ 본인 dev 흐름은 별도 수동 확인 대상으로 유지한다.
