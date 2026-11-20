# UI01 — Scheddo 디자인 구현 인계

기준: [PLAN-014 v1.0](../../docs/plans/PLAN-014-UI01-scheddo-ui.md), 사용자 **“PLAN-014 v1.0 UI01 승인합니다.”**. 담당 `/root/frontend_f08_resume`, 기존 GPT-6.1 Sol (`gpt-6.1-sol`)·medium 재사용. 실제 `CODEX_THREAD_ID=01a1f226-6925-7d11-a43c-98e75ab68ac3` 확인값은 root에 전달했고 사용량 수집은 root만 담당한다.

**현재: A 사용자 확인 후 B 표시 구현·승인 개발 검사·합성 독립 QA가 완료됐고 IntelliJ 최종 사용자 확인 대기다.** 아래 A1~A4는 당시 구현·승인·검증의 이력이다. build는 아직 실행하지 않았다. backend/qa/root 쓰기·API/DB/환경/새 의존성·사용자3000/5173/9229 조작·Git 작업0.

## 참고·구현

저장소 루트 Scheddo 폴더의 `Dashboard.png`, `2 Step 1 - Select Services.png`, `1 Landing Page.png`, `3 Step 2 - Select TIme.png` 네 파일을 실제 `view_image`로 확인했다. Dashboard의 중립 바탕/흰 카드·아이콘 탐색과 Services의 명확한 선택 목록·보조 상세 위계를 참고했다. 로고/사진/문구/가격/가짜 예약 수치·일정은 복제하지 않았으며 참고 파일은 수정하지 않았다.

- 공통 토큰: purple `#322A7D`, orange `#FFA101`, neutral `#F7F8FA`·흰 표면. 주황은 선택 선/장식/강조에 사용하고 흰 작은 글자를 올리지 않는다. 상태 성공/경고/오류는 고유 의미 색과 텍스트를 유지한다.
- Shell:208px 데스크톱 탐색·원본 space-hub 로고·로컬 SVG 아이콘+텍스트·회사 워크스페이스 topbar. 기존 본문 바로가기/제목/포커스·역할별 메뉴/MFA 이동 규칙을 유지했다.768px 이하에서는 명시 버튼으로 탐색을 펼치고 접는다.
- 홈 `/`: 큰 평면도 장식을 제거하고 서비스 소개·현재 계정에 실제 허용된 바로가기·이용 안내를 배치했다. 익명은 로그인/가입/서비스 상태, MFA 운영자는 가입 심사/회원 관리/계정 보안, 그 외 로그인 회원은 본인 상태/서비스 상태를 제공한다. 예약 기능은 ‘준비 중’으로 명확히 안내하며 실제 예약 메뉴/집계는 없다.
- 로그인 `/login`: 회사 계정 소개와 단일 폼 카드를 분리하고 모바일은 세로 배치한다. 이메일/비밀번호 label·autocomplete·필수 여부·disabled·제출/비밀번호 초기화·returnTo 로직은 유지했다. Google/비밀번호 찾기는 추가하지 않았다.
- 회원 관리 `/admin/members`: 검색/필터를 하나의 도구 영역으로, 회원 행은 작은 아바타·실제 이름/이메일/부서·역할·상태로 정리했다. 표시 건수는 현재 로드된 목록 길이만 ‘명 표시 중’으로 표현한다. 선택 표시·상세 프로필/빈 상태 위계를 정리했으며 상태/역할 확인·사유 입력/이력·fresh/차단 흐름은 유지한다.

변경 파일: `src/app/App.tsx`, `styles.css`, `src/features/auth/AuthPages.tsx`(로그인/탐색 부분), `src/features/member-admin/MembersPage.tsx`(대표 표시), 신규 `src/shared/ui/Icon.tsx`, 신규 `tests/ui01-ui.test.ts`, 본 문서. 인증 provider/session/transport/controller·MFA/가입/심사 소스는 변경하지 않았다. 공통 CSS 토큰/입력/버튼의 기본 영향은 다른 화면에서도 사용성을 유지하도록 구성하고 상세 개편은 B에 남겼다.

## 표시·가독성 확인

첫 검사 전에 실제 제공 기능의 링크/예약 준비 중 안내·로그인 단일 폼/미구현 흐름 미표시·기술 버전/단계 ID 미표시·아이콘의 장식 접근성·긴 props/타입/블록 줄바꿈을 자체 검토했다. root에 A 완료 범위/첫 검사 진행 상태를 전달했다. 모바일 메뉴 state만 새 UI 상태이며 인증 상태를 대체하지 않는다. 로컬 시스템 폰트와 SVG를 사용하고 외부 폰트/이미지/CDN 호출0이다.

## 개발 검증·누적 회차

모든 검증 cwd는 `frontend/`. 최초 실행 포함 최대3회 한도를 A/B/QA가 공유하고 성공한 범위는 반복하지 않는다. 자동 retry0.

| 범위 | 실제 명령 | 회차/결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | A1회PASS |
| 영향 UI4건 | `node --disable-warning=ExperimentalWarning --test tests/ui01-ui.test.ts tests/auth-ui.test.ts tests/member-admin-ui.test.ts tests/ui.test.ts` | A1회4/4PASS,exit0 |
| 공백 검사 | `git diff --check -- .` | PASS |
| build | 실행하지 않음 | 최종 B 이후 예정 |

UI 검사는 홈이 구현된 경로만 연결하는지·준비 중 안내/예약 링크 없음, 모바일 메뉴의 label/controls/id/expanded·본문 바로가기/포커스 목표, 장식 SVG의 hidden/focusable, 로그인 password-manager 필드, 회원 관리 익명 차단/미상 안내/평문·공통 Input/Feedback 영향을 확인했다. 실제 반응형/키보드 메뉴/레이아웃/캡처는 QA가 맡고 같은 브라우저 검증을 frontend가 중복하지 않는다. 인증 암호화/DB/동시성 등 변경 없는 과거 성공 검사는 반복하지 않았다.

검사 과정에서 네 Vite SSR 서버가 기본 의존성 cache 경로를 공유해 `ENOTEMPTY` rename 진단1건이 발생했다. 기능 assertion4건/프로세스 exit는 모두 PASS였으며 이를 숨기거나 깨끗한 무경고 실행이라고 기록하지 않는다. 성공 검사는 반복하지 않았고, 단독 QA Vite 시작/ready/HTTP200은 정상 확인했다. 후속 관련 SSR 실행이 필요할 때는 기존 결과/범위를 확인하고 `--test-concurrency=1` 등 공유 optimizer 동시 쓰기를 피하는 방법을 사용한다(이 명령을 지금 재실행하지 않았음).

작업 중 편집 준비1회에 frontend cwd와 `frontend/` 접두사를 중복해 파일을 찾지 못했다. 소스 변경 전 종료됐고 검사/type/build를 실행하지 않았다. 경로를 cwd 기준으로 바로잡아 편집 성공을 확인한 뒤 첫 검증을 분리했다. 기존 CWD 교훈 재발이며 새 QA 회차를 초기화하거나 검사 성공으로 간주하지 않는다.

## QA 준비·화면 확인

`http://127.0.0.1:5174`의 `/`, `/login`, `/admin/members`를 확인한다. 기존5174 listener 없음 확인 후 frontend 소유 `pnpm dev:qa` 시작: **PID32070**, exec session **4555**, cwd `frontend/`, 로그 `.cache/ui01/vite-a.log`(Git 제외), ready67ms, `/login` 준비HTTP200. 기존 loopback sandbox 제한 근거를 재사용해 권한 경로에서 시작/준비를 확인했다. 사용자 포트는 조작하지 않았다. QA가 작업을 마치면 frontend가 본인 Vite만 종료한다.

QA는 `qa/fixtures/ui01-preview.mjs`·`qa/scripts/ui01-browser.mjs`의 **API 대역**을 사용하며 backend/실DB/실제 계정은 필요 없다. 준비된 fixture 원본은 QA 소유이고 frontend는 수정하지 않는다. root가 QA 실행/캡처 인계를 조율한다. 실제 API/DB 검증 또는 운영자 상태 변경으로 표시하지 않는다.

대표 DTO 요건:

- 익명 auth: 기존 `AuthState`의 user/session=null, access=ANONYMOUS, assurance=NONE, mfa.required/verified=false·factorState=NONE·freshUntil=null·합성 csrfToken.
- 관리 auth: 별도 합성 UUID의 ACTIVE/SUPER_ADMIN, access=MEMBER, assurance=PASSWORD_TOTP, 유효 session 시각·mfa.required/verified=true/factorState=ACTIVE/freshUntil, 합성 name/email(`.invalid`)/csrfToken. 실제 비밀/쿠키를 넣지 않는다.
- 목록: `{items:[MemberSummary...],nextCursor:null}`. 각 id/email/name/department/status/role/createdAt/statusVersion은 기존 계약을 따른다. 본인 actor와 subject ID를 구분하고 모든 회원 자료는 합성 `.invalid`로 만든다.
- 상세: `{member:MemberDetail}`에 allowedActions/restrictionCode/suspensionOrigin/allowedRoleChanges/roleRestrictionCode를 포함한다. ACTIVE 일반 회원은 SUSPEND·SUPER_ADMIN, 본인/미상/비활성 예는 차단 배열/사유를 실제 계약대로 준다.
- 상태 이력: `{items:[],nextCursor:null,originKnown:true}` 같은 최소 합성 응답. 역할 이력은 명시 조회 시에만 `{items:[],nextCursor:null}` 응답한다. 검색은 POSTbody/CSRF를 유지하고 q를 URL에 넣지 않는다.

대표 DOM/모바일 전제:

- 메뉴 버튼 label ‘메뉴 열기’/‘메뉴 닫기’, `aria-controls="workspace-navigation"`, target `id` 동일, `aria-expanded`와 sidebar `data-open`의 상태가 일치한다.
-768px 이하 기본 접힘은 CSS `display:none`으로 키보드 대상에서 제외한다. Enter/Space로 펼치기, Escape로 닫고 토글에 포커스, 메뉴 링크/경로 변경 후 닫힘을 확인한다. 본문 skip link·main tabindex=-1은 유지했다.
- 검색 `name=q`, 필터id `member-status-filter`/`member-role-filter`, 회원 행 `.review-list-item`/`aria-pressed`, 상세 `[aria-label="선택한 회원 정보"]`는 유지한다. 바뀐 빈 상세는 ‘회원 정보를 확인하세요’다.
- QA 캡처 최소 계획:1440 home/login/member 목록·상세,360 login/메뉴,768 overflow/키보드는 DOM 확인 위주. 캡처·artifact는 QA 소유 경로에 둔다. 합성 계정의 header email까지 가림이 필요하면 가림 범위/이유를 명시하고 실제 개인정보가 있는 화면은 캡처하지 않는다.

## A 이후 상태

대표 캡처/확인 경로를 사용자에게 전달하고 **사용자의 디자인 확인/진행 발언 전 B를 시작하지 않는다.** UI01 전체 완료·최종 build·가입/MFA 등 상세 개편·최종 IntelliJ 확인은 아직 완료가 아니다. 사용자 기존 dev5173에서는 기존 backend와 API를 유지해 확인할 수 있지만 사용자 서버를 frontend가 재시작하지 않는다.

## A 브라우저 PASS·대표 캡처·서비스 종료

[QA A1회 원본](../../qa/reports/UI01/a-1.json)·[누적 기록](../../qa/reports/UI01/runs.md)은 PASS다.1440/768/360px 가로 넘침0, 연결된 label·모바일 입력16px/터치44px·본문 skip link·로그인 Tab 순서·메뉴 Enter/Escape/닫힘 포커스를 확인했다. 실제 측정 대비는 글자 최소5.98·입력 경계3.16이다. 모든 API는 QA CDP 합성 응답이고 실DB/실계정 변경0이므로 실제 서버 권한/MFA 검증 PASS로 확대하지 않는다. QA 임시 프로필 삭제·민감 자료/외부 전송0을 확인했고 계정 email 가림 범위는 QA 원본을 따른다.

QA가 생성·직접 시각 확인한 대표 PNG6개를 root도 실제 확인해 배치/가독성/잘림 문제가 없음을 전달했다. frontend는 중복 캡처를 만들지 않았다.

- [홈1440](../../qa/artifacts/UI01/a-home-1440.png)
- [로그인1440](../../qa/artifacts/UI01/a-login-1440.png)
- [회원 목록1440](../../qa/artifacts/UI01/a-members-list-1440.png)
- [회원 상세1440](../../qa/artifacts/UI01/a-members-detail-1440.png)
- [로그인360](../../qa/artifacts/UI01/a-login-360.png)
- [모바일 탐색360](../../qa/artifacts/UI01/a-members-menu-360.png)

QA 사용 종료 통보 후 frontend 소유PID32070의 cwd/frontend·node Vite `--mode qa` 명령/5174 listener를 재확인해 SIGTERM1회로 정상 종료했다. session4555 종료143(SIGTERM),5174 listener 없음 확인. 사용자5173/3000/9229 조작0, 소스 수정·type/UI 검사 재실행·build0.

현재 상태는 **A 구현/개발 검사/대표 브라우저 확인 PASS, 사용자 디자인 확인 대기**다. 사용자 확인/진행 발언 전 B는 시작하지 않으며 최종 build·나머지 화면 상세 개편·최종 IntelliJ 확인은 미실행으로 유지한다. 공통 CSS의 기존 의미 색/기본 사용성 범위를 제외한 B 변경은 없다.

## A2 — 사용자 거절에 따른 회원 상세 정보구조 재설계

사용자가 A1 회원 상세를 **“각 내용들이 늘어져 있어서 각 파트별 구분 어렵다. 디자인도 마음에 들지 않는다.”**고 거절했다. A1의 기능/접근성 PASS를 디자인 승인으로 간주하지 않는다. 기존 미커밋 A 변경을 보존하고 같은 PLAN-014 A 범위에서 상세 표시를 재설계했다. thread/env 확인값은 `01a1f226-6925-7d11-a43c-98e75ab68ac3`로 동일했다. B 확장/최종 build는 계속 금지 상태다.

### 표시 구조·보호

- 큰 흰 카드에 모든 내용/폼을 나열하던 구조를 제거했다. 상단은 아바타·회원 이름·이용 상태·역할 요약이며, 그 아래 **기본 정보 / 이용 상태 / 운영자 권한 / 변경 이력** 중 한 영역의 내용만 렌더링한다. 요약은 선택 영역에 관계없이 유지된다.
- 기본 정보는 이메일·부서·가입 시각의 compact key/value grid다. 이용 상태는 현재 상태·세션/로그인 영향·예약 자동 취소 없음/조회 미제공을 정리하고 작업 시작 CTA를 분리했다. 운영자 권한은 현재 역할·회사 전체 범위/예외 열람 미포함과 지정/회수 시작 CTA로 구분했다. 불필요한 kicker는 줄이고 구획 배경/탭 선택/내용 카드 위계를 적용했다.
- 사유 폼은 ‘시작’ 행동 뒤에만 표시한다. 기존 필수 사유/500 codepoint·2단계 확인/disabled·MFA/버전/서버 판정은 유지한다. ‘작업 취소’와 다른 탭 선택은 폼을 unmount해 입력/확인 상태를 폐기한다. 중요한 차단·fresh 안내는 탭 밖 요약 아래에, 기존 오류/성공 메시지는 원래 전역 위치에 유지해 숨기지 않는다.
- 표시 컴포넌트의 key는 actor ID/subject ID/statusVersion 조합이다. 대상·버전·계정 교체 시 선택은 기본 정보로 돌아가고 폼/이력 종류의 지역 상태는 초기화된다. 기존 controller의 계정 세대·abort 보호를 바꾸지 않았다.
- 이력은 이용 상태/권한 변경을 별도 종류로 구분한다. 상태 이력은 기존 상세 선택 GET 결과를 사용한다. 역할 이력은 이력 영역에서 종류를 선택한 것만으로 호출하지 않으며 ‘권한 변경 이력 조회’를 눌러야 기존 GET을 실행한다. 가짜 기록/자동 변경 재제출은 없다.

A2 변경: 신규 표시 전용 `src/features/member-admin/MemberDetailPanel.tsx`, 기존 `MembersPage.tsx`/`RoleAdministration.tsx`, 해당 scoped CSS, 영향 SSR `member-admin-ui.test.ts`/`role-admin-ui.test.ts`, 본 문서. 상세 표시 helper/기존 상태 폼은 새 상세 컴포넌트로 옮겨 그 지역 상태를 격리했고 기존 표시 테스트에서 사용하는 export 경로는 유지했다. `members.ts` controller/transport·auth session/API/DB·기존 홈/로그인 소스는 A2에서 변경하지 않았다.

### A2 개발 검증 (기존 회차 승계)

최종 파일 편집/가독성·단계별 표시 문구·보호/명시 조회를 확인한 뒤 실행했다. 기존 성공 범위 전체를 반복하지 않고 변경된 상세/권한 UI만 검증했다.

| 범위 | 실제 명령 (`frontend/` cwd) | 누적 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | UI01 2회차PASS |
| 영향 SSR | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/member-admin-ui.test.ts tests/role-admin-ui.test.ts` | UI01 관련 UI 2회차2/2PASS |
| 공백 검사 | `git diff --check -- .` | PASS |
| build | 실행하지 않음 | 최종 B 이후 유지 |

SSR는 기본 선택/4개 tab↔tabpanel 연결·선택되지 않은3패널 hidden·기본 화면 폼0·차단 안내 항상 표시/미상/가입 심사 링크·역할 시작 CTA/fresh 보호·시작 후 폼 label/취소·분리된 명시 역할 이력/평문을 확인한다. APG 실제 키보드 이동과 화면 길이/잘림·폼 시작/취소/탭·회원 교체의 동작은 QA 브라우저2회차 대상이다. 직렬 SSR 실행으로 A1 공유 optimizer 경고는 재발하지 않았다. 실패0·성공 후 반복0·동일 범위 총3회 한도를 초기화하지 않았다.

### A2 QA 준비·선택자

기존5174 listener 없음 확인 → frontend 소유 `pnpm dev:qa`. **PID41490**, exec session **14148**, cwd `frontend/`, 로그 `.cache/ui01/vite-a2.log`, ready62ms·`/admin/members` HTTP200. 사용자5173/3000/9229 불간섭, backend/실DB 불필요. QA는 기존 CDP 합성 DTO를 그대로 재사용하고 홈/로그인/이전 PNG를 반복·덮어쓰지 않는다. 최종 소스/회차/서비스를 QA/root에 함께 인계했다.

- 요약: `.member-detail-summary`, 이름 `h2`. 탭 이름 ‘기본 정보’, ‘이용 상태’, ‘운영자 권한’, ‘변경 이력’.
- `role=tablist`, label ‘회원 상세 항목’. `member-detail-tab-basic|status|role|history` → `member-detail-panel-동일`로 controls/labelledby 연결. 선택 탭만 tabindex0·aria-selected=true. Left/Right 순환, Home/End 첫/끝으로 **자동 활성화**하며 focus도 이동한다. Enter/Space는 네이티브 button 동작이다.
- `role=tabpanel`4개 중 선택된 것만 내용 mount·tabindex0, 나머지는 hidden이고 내용이 비어 있다. 모바일은 넘침 없는2x2 버튼 배치이며 수평 APG 순서를 유지한다. 비동기 요청 중에는 탭과 관련 행동을 비활성화한다.
- 상태: ‘이용 상태’ → ‘이용 정지 시작’ 또는 ‘재활성화 시작’ → `name=reason` → 기존 ‘이용 정지 내용 확인’/‘이용 정지 확정’ 등2단계. 취소는 ‘작업 취소’.
- 역할: ‘운영자 권한’ → ‘운영자 지정 시작’ 또는 ‘권한 회수 시작’ → `name=roleReason` → 기존 지정/회수 내용 확인·확정2단계. 취소는 ‘작업 취소’.
- 이력: ‘변경 이력’ → `role=group`, label ‘변경 이력 종류’에서 ‘이용 상태 이력’/‘권한 변경 이력’(aria-pressed 구분). 역할 종류를 고른 뒤 ‘권한 변경 이력 조회’ 클릭에만 GET한다. 추가 DTO/경로/권한 계약 없음.

사용자 확인 경로는 새 QA 캡처의 회원 기본/상태/권한/이력과 모바일 상세다. A2의 실제 캡처·반응형 확인은 QA만 담당하며 frontend는 중복 생성하지 않는다. **A2 디자인도 사용자 재확인 전이며 B는 진행하지 않는다.**

### A2 QA PASS·수정 캡처·서비스 종료

[QA A2 원본](../../qa/reports/UI01/a-2.json)·[누적 기록](../../qa/reports/UI01/runs.md)은 **회원 상세 관련 누적2회차 PASS**다. APG Left/Right/Home/End·Tab 포커스, 기본 화면 폼0, 명시 시작/기존2단계/취소, 탭·회원 교체 초기화, 역할 이력 명시 조회, 미상/fresh의 탭 밖 안내,1440/768/360 가로 넘침0을 확인했다. 실제 상태 변경POST0·실DB0이며 모든 응답은 QA 합성 대역이다. 홈/로그인과 A1 PNG는 반복·덮어쓰지 않았다.

초기 선택 상세 workspace 높이는1440에서457px·768에서486px·360에서505px로 관측했다. 이 수치는 해당 합성 기본 화면의 관측값이며 임의로 긴 실제 이력/사유에도 같은 높이를 보장한다는 뜻이 아니다. 작업 폼은 사용자가 시작한 영역에만 나타난다.

QA가 수정 PNG6개를 생성해 직접 시각 확인했고 root도 모두 실제 확인해 정보구조 개선을 확인했다. frontend는 중복 캡처를 만들지 않았다.

- [기본 정보1440](../../qa/artifacts/UI01/a2-members-basic-1440.png)
- [이용 상태1440](../../qa/artifacts/UI01/a2-members-status-1440.png)
- [운영자 권한1440](../../qa/artifacts/UI01/a2-members-role-1440.png)
- [변경 이력1440](../../qa/artifacts/UI01/a2-members-history-1440.png)
- [기본 정보360](../../qa/artifacts/UI01/a2-members-basic-360.png)
- [이용 상태 작업360](../../qa/artifacts/UI01/a2-members-status-work-360.png)

QA 모든 요청/Chrome 종료·임시 프로필 삭제 후 frontend 소유PID41490의 cwd/frontend·node Vite `--mode qa` 명령/5174 listener를 재확인해 SIGTERM1회로 정상 종료했다. session14148 종료143(SIGTERM),5174 listener 없음. 사용자3000/5173/9229 불간섭, 제품 소스 수정·검사 재실행·B 확장·최종 build0.

**현재 A2 구현/개발 검사/브라우저 검증은 PASS이며 사용자 디자인 재확인 대기다.** 사용자 재확인/진행 발언 전 B를 시작하지 않는다. A1 디자인 거절 이력과 누적 검사 회차는 유지한다.

## A3 — 변경 이력의 접근 가능한 하위 탭

사용자 **“회원상세->변경이력 에서 이용 상태 이력, 권한 변경 이력도 탭으로 구성하였으면 좋겠다.”** 요청을 같은 PLAN-014 A 범위에 반영했다. A1/A2 소스 변경과 PNG를 보존했고 B로 확장하지 않았다. 기존 OPS04/thread를 재사용하고 사용량 재등록/본인 수집0이다.

변경 이력의 A2 `aria-pressed` 버튼 그룹을 실제 `tablist`/`tab`/`tabpanel`로 바꿨다. 상위4영역은 기존 카드/주황 선택 표시를 유지하고, 하위2탭은 compact 텍스트/보라 밑줄로 시각 위계를 구분한다. 선택 탭만 tabindex0/aria-selected=true, 각 tab은 고유 id·controls로 panel과 연결하고 panel은 labelledby/hidden/tabindex0을 갖는다. Left/Right 순환·Home/End 첫/끝 자동 활성화/포커스를 구현하고 인식한 탐색 키는 stopPropagation해 상위 탭과 간섭하지 않는다. 상위 키 handler 자체도 개별 상위 button에만 있으므로 하위 panel 이벤트를 처리하지 않는다.

하위 탭 전환은 지역 표시 state만 바꾸고 GET을 호출하지 않는다. 역할 종류 선택 후에도 기존 ‘권한 변경 이력 조회’ 버튼을 눌러야 요청한다. 상태 이력/더 보기·평문 사유·빈 이력·오류/fresh·회원/계정 교체 초기화는 그대로다. 변경은 `MemberDetailPanel.tsx`의 이력 표시와 scoped secondary-tab CSS, 새 의미 검증 `tests/ui01-history-tabs.test.ts`, 본 문서뿐이다. controller/transport/auth/API/backend/DB/새 dependency·다른 화면 변경0.

### A3 검증·누적 한도

| 범위 | 실제 명령 (`frontend/` cwd) | 누적 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | UI01 3회차PASS |
| 하위 탭 영향 SSR | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts` | UI01 관련 UI 3회차1/1PASS |
| 공백 검사 | `git diff --check -- .` | PASS |
| build | 실행하지 않음 | 최종 B 이후 유지 |

SSR는 두 탭/패널의 이름·고유 연결/초기 roving 선택·비선택 panel hidden, 기존 상태 변경 이력/더 보기/빈 결과와 사유 HTML escape를 확인했다. 실제 nested 키보드/상위 탭 불간섭/명시 역할 조회는 QA 회원 상세 누적3회차 범위다. 홈/로그인/기본 정보/기존 탭 전체 검사는 반복하지 않았다. 성공 후 추가 실행0. **같은 타입/UI 범위의 기본 누적3회 한도를 사용했으며4회차를 임의로 진행하지 않는다.** B 이후 필요한 추가 실행은 기존 누적 기록과 사용자 승인 규칙을 먼저 확인한다.

### A3 서비스·현재 선택자

기존5174 listener 없음 확인 후 frontend 소유 `pnpm dev:qa`로 준비했다. **PID61802**, exec session **41816**, cwd `frontend/`, 로그 `.cache/ui01/vite-a3.log`, ready61ms·`/admin/members` HTTP200. 사용자3000/5173/9229 불간섭, 단독 API 대역 검증이라 backend/실DB 불필요. 최종 검증 이후 제품 source 변경0이며 QA/root에 ready를 함께 전달했다.

A2 기록의 ‘변경 이력 종류’ 버튼 group 선택자는 현재 아래 하위 탭 명세로 대체된다.

- 상위: tablist ‘회원 상세 항목’,4탭 중 ‘변경 이력’ 선택. 상위구조/IDs는 A2와 같다.
- 하위: `role=tablist`, label **‘변경 이력 종류’**. 이름 **‘이용 상태 이력’**, **‘권한 변경 이력’**.
- 탭id `member-history-tab-status`/`member-history-tab-role`, controls `member-history-panel-status`/`member-history-panel-role`. panel의 labelledby는 대응 tabid다. 기본 선택은 status다.
- 인식 키: ArrowLeft/ArrowRight/Home/End → preventDefault/stopPropagation → 하위 선택·focus 이동. Enter/Space는 네이티브 button click이다. 상위 선택은 유지한다.
- 역할 panel을 선택해도 요청0. 정확한 button 이름 ‘권한 변경 이력 조회’/‘권한 변경 이력 새로 확인’을 클릭해야 GET한다. ‘권한 변경 이력’은 tab 이름이므로 부분 문자열 button 선택자와 혼동하지 않는다.
- QA는 A3용 합성 상태 이력2건(정지→재활성화, ACTIVE/version3)/빈 역할 이력을 사용해 하위 탭만 누적3회차로 확인하고 새 캡처를 만든다. A1/A2 PNG·홈/로그인은 반복·덮어쓰기0. frontend는 캡처를 중복하지 않는다.

현재 A3 개발 검증 PASS·QA/사용자 디자인 확인 대기다. B/최종 build는 미실행으로 유지한다.

### A3 QA3/3 PASS·새 캡처·서비스 종료

[QA A3 원본](../../qa/reports/UI01/a-3.json)·[누적 기록](../../qa/reports/UI01/runs.md)은 **하위 탭 관련 누적3/3회 PASS**다. nested APG 키/Tab 포커스·상위 선택 유지/불간섭, 하위 전환 GET0·명시 역할 조회 버튼만 GET1, 합성 상태 이력2건(정지→재활성화, 현재ACTIVE/version3)/빈 권한 이력,1440/360 가로 넘침0을 확인했다. 실POST/실DB0이며 사용자 실제 권한 검증으로 표시하지 않는다. 홈/기본 정보/기타 탭 전체와 A1/A2 캡처는 반복하지 않았다.

QA가 생성한 새 PNG3개를 직접 시각 확인했고 root도 모두 실제 확인했다. frontend 중복 캡처0이다.

- [이용 상태 이력1440](../../qa/artifacts/UI01/a3-members-history-status-1440.png)
- [권한 변경 이력1440](../../qa/artifacts/UI01/a3-members-history-role-1440.png)
- [이용 상태 이력360](../../qa/artifacts/UI01/a3-members-history-status-360.png)

QA Chrome/요청 종료·임시 프로필 삭제 후 frontend 소유PID61802의 cwd/frontend·node Vite `--mode qa` 명령/5174 listener를 재확인하고 SIGTERM1회로 정상 종료했다. session41816 종료143(SIGTERM),5174 listener 없음. 사용자5173/3000/9229 불간섭, 소스 수정·추가 검사·B 확장·build0.

현재 **A3 개발/브라우저 검증 PASS·사용자 디자인 재검토 대기**다. 누적3회 기록을 유지하며4회차나 B는 자동 진행하지 않는다. 최종 build는 B 이후 계획을 유지한다.

## A4 준비 — 권한 변경 이력 탭 진입 조회 (현재 미검증)

사용자의 새 동작 요청에 따라 **권한 변경 이력 하위 탭을 선택하면 바로 조회하고, 기존 조회 버튼은 새로고침으로 사용**하도록 변경했다. 이 요청이 A1~A3의 ‘명시 조회 버튼을 눌러야 GET’ 원칙을 대체한다. 이전 PASS는 그 당시 소스/정책의 결과이며 **현재 A4 변경이 검증되었다는 뜻이 아니다**.

현재 같은 타입/영향 UI/회원 상세 Chrome 범위는 누적3회를 사용했다. 이번 요청에는 추가 검증 승인이 없다. 따라서 코드·의미 있는 영향 검사 작성·정적 읽기 검토만 수행했고 **type/test/build/Chrome/HTTP·QA 서비스 시작을 실행하지 않았다**.4회차를 자동 진행하지 않는다. B/최종 build도 미실행이다.

### 재진입·표시 정책

- 상태→권한 하위 탭으로 **새로 진입할 때마다 최신 GET**을 수행한다. 클릭과 ArrowLeft/ArrowRight/Home/End 자동 활성화가 같은 표시 이벤트 함수를 사용한다. 선택한 회원의 기존 이력이 있으면 지우지 않고 표시하면서 최신 결과를 조회한다. 관리 이력이 다른 세션에서 바뀔 수 있으므로 탭 재진입 때 최신화하는 안을 채택했다.
- 이미 선택된 권한 탭을 다시 클릭하거나 같은 위치의 End 키 등으로 중복 활성화하는 경우는 추가 요청하지 않는다. 다시 확인하는 행동은 고정 이름 **‘권한 변경 이력 새로고침’** 버튼이다. 실패 뒤 상태 탭으로 나갔다 권한 탭에 다시 들어오는 행동도 새 진입이므로 재조회한다. 응답/실패 자체에서 자동 재시도하지 않는다.
- busy 중 지역 이벤트와 기존 controller의 동기 busy guard가 중복 요청을 막는다. render/useEffect에서 GET하지 않으므로 render마다 요청하는 루프가 없다. 역할 탭 자동 활성화 이외의 기존 상위 탭·키보드/오류/fresh/회원·계정·버전 경계를 유지한다.
- 최초 로딩은 ‘권한 변경 이력을 불러오고 있습니다…’, 기존 결과가 있는 갱신은 ‘기존 결과를 표시하며 최신 권한 변경 이력을 확인하고 있습니다…’를 status/live로 알린다. 초기 조회 실패는 alert와 새로고침 안내, 성공한 빈 목록은 기존 ‘권한 변경 이력이 없습니다’, 실제 목록은 평문으로 구분한다. 기존 결과가 있는 새로고침 실패는 기존 목록을 유지하고 기존 전역 실패 메시지를 표시한다.

### 최소 controller 표시 보완 이유

정적 읽기에서 기존 `loadRoleHistory()`는 재조회 성공 뒤에도 이전 실패 `view.message`를 유지하는 것을 확인했다. 새로고침 오류 해소를 위해 조회 시작 때 메시지를 초기화했다. 다만 기존 `changeRole()`의 ‘열려 있던 이력 자동 갱신’도 같은 메서드를 사용하므로, 무조건 초기화하면 역할 지정/회수 완료 안내까지 지우는 부작용이 있다.

root가 허용한 최소 범위로 `loadRoleHistory(more=false, preserveMessage=false)`의 **읽기 표시 옵션**을 추가하고 시작 update의 message 한 필드를 조건화했다. 사용자 탭/새로고침/페이지 추가는 기본값으로 이전 실패 안내를 지우고, 기존 `changeRole()` 내부 자동 갱신만 `loadRoleHistory(false,true)`로 성공 안내를 보존한다. 외부 HTTP 경로/body/DTO/권한·버전·응답 검증·세대/abort·캐시/세션 정책은 변경하지 않았다. 넓은 메시지 체계 재설계는 하지 않았다.

A4 수정 파일: `MemberDetailPanel.tsx`의 선택 이벤트, `RoleAdministration.tsx`의 조회 상태/고정 새로고침 표시, `members.ts`의 위 읽기 표시 옵션/내부1호출, `tests/ui01-history-tabs.test.ts`의 상태별 SSR·조회 재시도/완료안내 보존 회귀 항목, `tests/role-admin-ui.test.ts`의 고정 버튼 이름 기대값, 본 문서. 다른 화면/스타일/API/backend/DB/dependency 변경0.

정적 검토로 확인한 연결은 다음과 같다: 클릭·키보드가 단일 지역 선택 함수를 호출하며 role 새 진입에서만 기존 읽기 메서드를 호출한다. 기존 `available()/view.busy` → `begin()/AbortController` → 응답 decode → `run.generation` 비교 순서와 role history cache 유지 코드는 그대로다. actor/subject/version key 초기화와 이전 회원 응답 폐기 경계도 바꾸지 않았다. 이는 소스 읽기 근거이며 실행 PASS가 아니다.

### 추가 승인이 필요한 정확한 검증 제안 (아직 미실행)

| 요청할 범위 | 승인 후 사용할 명령/절차 | 횟수 |
| --- | --- | --- |
| 타입 | cwd frontend: `pnpm typecheck` | 누적4회차1회 |
| 영향 UI/읽기 표시 회귀 | cwd frontend: `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts tests/role-admin-ui.test.ts` | 관련 범위 누적4회차1회 |
| 하위 이력 브라우저 | QA 소유 driver의 A4 범위만1회(정확 인자는 QA 인계에서 확정) | 회원 상세 관련 누적4회차1회 |

영향 검사는 하위 탭 의미/기존 상태 이력 보호에 더해 최초 로딩/실패/빈 결과/기존 목록을 유지한 갱신·고정 새로고침 버튼, 모의 GET 실패 후 성공 시 오류 해소·역할 변경 완료 후 자동 이력 갱신의 성공 안내 보존을 검사하도록 작성했다. 실제 탭 진입/재진입·중복 요청·키보드·새로고침 동작은 QA에서 확인해야 한다.

QA 범위는 역할 탭 진입 즉시 GET/행 표시, 재진입 최신 GET과 기존 결과 유지, 동일 선택 중복0·busy 중복0, 실패 뒤 재진입/새로고침 회복, 다른 회원 정상 선택 후 이전 이력 초기화·새 회원 자동 GET, 상위 탭 간섭 없음과 상태 이력 유지다. CDP 합성 응답만 사용하고 실POST/DB/개인정보0, 홈/로그인/기타 화면 전체 재실행0. 실제 in-flight generation 보존은 기존 소스/결과 근거와 현재 실제 관측을 구분한다.

예상 시간은 개발 타입/영향 검사 약1~2분·하위 브라우저 확인/정리 약2~5분(도구 승인 대기 제외)이다. 각 승인 범위1회 실패 시 해당 루프를 중단하고 결과/원인을 root에 전달한다. root가 사용자에게 추가 승인을 받은 뒤에만 서비스 준비·검증한다. 기존 A3 서버는 종료된 상태이며 새 서버는 시작하지 않았다.

### A4 추가 승인·개발 검사 PASS·QA 준비

사용자 **“추가 검증 각 1회 승인합니다”**를 root가 확인했다. 승인 범위는 타입 누적4회차1회·지정 영향 검사 묶음 누적4회차1회·하위 이력 Chrome 누적4회차1회 및 준비 웹/HTTP1회·최종 문서 검사1회다. 이 승인 전에는 위 A4 준비의 검증 금지 상태를 지켰다. B/최종 build·추가 횟수는 승인하지 않았다.

실제 `package.json`/대상 파일과 현재 선택 이벤트·읽기 표시 옵션을 먼저 읽어 확인한 뒤 다음 각1회만 실행했다.

| 범위 | 실제 명령 (`frontend/` cwd) | 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 승인 누적4회차1회PASS |
| 관련 영향 묶음 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts tests/role-admin-ui.test.ts` | 승인 누적4회차1회3/3PASS |

영향 검사는 하위 탭 연결/이전 상태 이력 평문, 최초 loading·실패 alert·빈 결과·기존 목록 유지 갱신·고정 새로고침·역할 영역 호환, 모의 읽기 실패→성공 시 이전 오류 해소, 기존 역할 변경 뒤 자동 이력 갱신에서 완료 안내 보존을 확인했다. mock transport의 POST는 메모리 대역이며 실제 HTTP/DB/계정 변경으로 표시하지 않는다. 성공 뒤 반복0·추가 코드 수정0·build0이다.

기존5174 listener 없음 확인 후 frontend 소유 `pnpm dev:qa` 준비: **PID69302**, exec session **52970**, cwd `frontend/`, 로그 `.cache/ui01/vite-a4.log`, ready67ms. 승인된 준비HTTP1회 `/admin/members`200을 확인해 QA/root에 최종 source/누적 회차·동작/선택자를 인계했다. 사용자3000/5173/9229 불간섭, backend/실DB 불필요. 최종 문서 검사는 QA 결과·서비스 종료까지 반영한 뒤 승인된1회만 수행한다.

현재는 A4 개발 검사 PASS·추가 승인된 QA 하위 이력1회 대기다. 탭 진입의 실제 브라우저 요청/키보드·실패 회복을 개발 SSR PASS로 대신하지 않는다. QA 완료 후 본인 Vite만 종료하고 최종 결과를 기록한다.

### A4 승인 Chrome4회차 PASS·캡처·최종 종료

[QA A4 원본](../../qa/reports/UI01/a-4.json)·[누적 기록](../../qa/reports/UI01/runs.md)은 **추가 승인된 하위 이력 Chrome 누적4회차1회 PASS**다. 새 역할 탭 진입의 지연 GET1/로딩 → 합성503 오류·빈 목록 오인0/자동 retry0 → 새로고침 GET2/합성 역할 이력1건·이전 오류 해소 → 동일 탭 End 중복 요청0 → 상태에서 역할 재진입 GET3/기존 목록 유지 로딩 → 최신 빈 결과 표시를 확인했다. busy 중복 요청0·예상 밖 API/실POST/실DB/영속 저장소·외부 요청0이다.

이 검증은 A4 변경된 자동 조회/새로고침/실패 회복에 한정했다. 기존 APG 전체/다른 해상도/회원 전환/다른 화면을 반복하지 않았다. 기존 보호 소스/이전 근거를 이번 실제 재검증 결과로 바꾸어 주장하지 않는다. 개발 타입·지정 영향 묶음도 각각 승인4회차1회 PASS 후 반복하지 않았고 제품 코드 추가 수정0이다.

QA가 [권한 이력 로드1440 캡처](../../qa/artifacts/UI01/a4-members-history-role-loaded-1440.png)1장을 생성해 실제 `view_image`로 확인했고 root도 직접 확인했다. 합성 `.invalid` 자료만 사용하고 로그인 header email은 가림 범위를 명시했다. frontend 중복 캡처0이다.

QA Chrome/요청 종료·임시 프로필 삭제 후 frontend 소유PID69302의 cwd/frontend·node Vite `--mode qa` 명령/5174 listener를 재확인해 SIGTERM1회로 정상 종료했다. session52970 종료143(SIGTERM),5174 listener 없음. 사용자3000/5173/9229 불간섭, 코드/타입/UI/HTTP 추가 실행·B/build0. 최종 인계 문서는 승인된 로컬 링크/코드 블록 검사1회를 아래 완료 기록에 반영한다.

**현재 A4 자동조회·새로고침 변경은 추가 승인 범위 개발/브라우저 검사 PASS이며 사용자 디자인 재확인 대기다.** A3의 명시 버튼 전용 정책은 A4 요청으로 대체되었다. 새로운 추가 검증/B/최종 build는 자동 진행하지 않는다. OPS04/thread 재등록0이다.

최종 승인 문서 검사1/1: 로컬 링크25개 존재·코드 블록 짝 확인 **PASS**. 이 결과 기록 외 추가 문서 검사/제품 검증은 실행하지 않았다.


## B — 사용자 확인 후 나머지 화면 확장 (실행 검증 전)

사용자 **“확인하였습니다. 다른 화면 확장 진행해주세요.”**를 root가 확인해 A 디자인 gate를 통과했다. PLAN-014 B 범위에서 다음 표시 구조를 구현했다. 현재 상태는 **코드·영향 검사 작성 및 정적 읽기 검토 완료, 실행 검증 미실행**이다. 새 B 화면이 PASS라는 뜻이 아니다. A1~A4 소스/QA 원본과 캡처는 보존했다.

### 변경 파일·화면 구조

- `src/features/auth/SignupPages.tsx`: `/signup`의 가입 절차·입력 카드·항상 보이는 로컬 합성 안내/승인 정책·펼쳐 보는 개인정보 안내를 구분했다. 신청자 정보/비밀번호 입력을 fieldset으로 묶고, `/signup-complete`는 접수 여부에 맞는 다음 단계 안내로 구성했다. 직접 완료 URL 진입에서 완료를 주장하지 않는다.
- `src/features/auth/AuthPages.tsx`: `/account-status`의 회원 요약과 현재 상태별 다음 행동·본인 신청을 나눴다. A 로그인/탐색은 그대로 유지했다.
- `src/features/membership/ReviewPages.tsx`: `/admin/membership-applications`의 필터·목록·신청 상세·결정 행동을 구분했다. 현재 차수/반려 사유는 항상 보이고 과거 차수는 ‘신청 차수 이력’ native disclosure에서 확인한다. 재신청은 ‘정보 수정 후 재신청’ 이후에만 이름/부서 폼을 표시하며 취소·회원/차수/버전 전환 시 입력 상태를 초기화한다. 승인/반려 준비→확정·사유 검증은 유지했다.
- `src/features/auth/MfaPages.tsx`: `/security/mfa`를 현재 보안 상태/등록 단계와 별도 보안 작업으로 구성했다. 인증 기기 교체/복구 코드 재발급은 해당 제목 버튼 이후에만 작업 내용을 표시하며 닫으면 입력 폼을 제거한다. `/security/mfa/recover`는 복구 방식과 입력 영역을 구분하고 `/security/recovery-codes`는 일회 표시/보관 확인을 명확히 했다. 기존 secret/QR/codes 조건·clear/ack·6자리 필드·fresh 판단/5분 경계·controller 이벤트는 유지했다.
- `src/features/status/StatusPage.tsx`: `/status`의 전체 결과·API 연결·DB 준비 두 표시·최종 확인 시각/재확인을 구분했다. hook의 catch/finally 주석·brace 들여쓰기도 2칸으로 정리했다. health DTO/상태 판정/abort/수동 재확인은 그대로다.
- 신규 `src/shared/ui/ProcessSteps.tsx`: 읽기 전용 순서 표시로 현재 단계가 확인되지 않으면 완료/현재 단계를 주장하지 않는다. `src/shared/ui/Icon.tsx`에는 DB 진단용 로컬 SVG 아이콘만 추가했다.
- `src/app/styles.css`: B 화면/신규 표시 컴포넌트에 scoped 스타일을 추가했다. A 토큰/회원 관리 탭 동작을 변경하지 않았다. 좁은 화면의 세로 전환·MFA 비밀/이력의 줄바꿈을 포함했다.
- 신규 `tests/ui01-workflows.test.ts`: 확인 전 단계 완료를 주장하지 않는 표시, 닫힌 보안 작업의 민감 입력 미마운트, API/DB 독립 진단의 SSR 보호 검사를 작성했다. 아직 실행하지 않았다.

### 정적 검토·보존 범위

기존 제출 callback/필드 name·autocomplete·validation/동의 안내/반려 수정 가능 항목/사유 codepoint·확정 단계를 소스에서 대조했다. 새 UI 상태는 disclosure/재신청 입력 개폐만 담당한다. 인증/가입/MFA/심사 controller·transport/API·세대/abort·CSRF/cookie·실제 권한·DB는 변경하지 않았다. 화면을 접는 것 외에 새로운 데이터 조회 이벤트를 추가하지 않았다. MFA 원문은 기존 guarded 분기만 렌더하고 로깅/다운로드/클립보드/외부 자산 호출을 추가하지 않았다. 이 기록은 읽기 근거이며 타입/실행 보증이 아니다.

### 필요한 실행 승인·정확한 명령

`frontend/package.json`과 실제 대상 파일을 읽어 확인했다. **이 B 작업에서 type/test/build/문서 검사/브라우저/서비스/HTTP는 모두 0회**다. 기존 타입/A 영향 UI/회원 상세 Chrome/문서 범위는 추가 승인된 누적4회를 사용했으므로 승인 없이 이어서 실행하지 않는다. 새로운 B UI 묶음은 A 전용 묶음과 구분해 아래 한 번만 제안한다.

| 범위 | 승인 후 명령/절차 (`frontend/` cwd) | 필요한 최소 실행 |
| --- | --- | --- |
| 통합 타입 | `pnpm typecheck` | 기존 타입 누적5회차1회, 추가 승인 필요 |
| B 영향 UI | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/signup-ui.test.ts tests/mfa-ui.test.ts tests/membership-ui.test.ts tests/ui01-workflows.test.ts` | B 표시 범위 최초1회·5건. A 전용 UI/APG 묶음 반복0 |
| 최종 번들 | `pnpm build` | PLAN의 미사용 최초1회. 타입 결과 후 root와 실행 시점 조율 |
| B 독립 Chrome | QA 소유 B 시나리오 묶음1회 | 기존 A 결과를 반복하지 않고 변경 workflow/지연 응답/합성 health 확인. 정확 명령·회차는 QA 원본에 기록 |
| QA 서비스 준비 | `pnpm dev:qa` 및 준비HTTP1회 | 기존5174 소유 서비스는 종료됨. 신규 실행 전 root 추가 승인/소유권 확인 |
| 최종 문서 | 로컬 링크/코드 블록 검사1회 | 기존 문서 검사 누적4회 사용, 추가 승인 필요 |

타입/영향 UI/번들 합계 약1~3분, QA B 합성 workflow/반응형·정리 약5~10분 예상이며 승인 대기·환경 준비는 제외한다. 각 승인 실행 결과는 최초 실패도 기록하고 성공한 범위는 반복하지 않는다. 현재 build·서버도 실행하지 않았다.

### QA 정적 인계·사용자 확인 경로

QA는 기존 CDP 합성 auth/신청/MFA DTO를 재사용한다. 실제 backend/DB/계정/OTP·복구 코드 검증으로 주장하지 않는다. 신규 필수 DTO 필드는 없다. 로컬 사용자 화면 확인은 IntelliJ에서 기존 frontend dev를 실행한 뒤 아래 경로로 진행할 수 있다. 현재 QA5174가 열려 있다는 뜻은 아니다.

- `/signup` → 합성 신청 성공 대역 → `/signup-complete`; 완료 URL 직접 진입의 미확인 안내도 구분한다. ‘수집 항목과 개인정보 안내’는 native summary다.
- `/account-status`: PENDING/REJECTED/ACTIVE 등의 기존 self DTO. 반려 사유는 바로 보이고 ‘정보 수정 후 재신청’→이름/부서만 입력→‘재신청 내용 확인’→‘재신청 확정’, 또는 ‘재신청 취소’. 과거 신청은 ‘신청 차수 이력’ summary로 펼친다.
- `/admin/membership-applications`: 기존 fresh 운영자 auth와 list/detail/history DTO. 기존 승인/반려 준비·확정 이름/GET·POST 계약을 유지했다. 상세 현재 차수 제목/반려 사유와 최근 인증 안내는 disclosure 밖이다.
- `/security/mfa`: factor NONE/ACTIVE·verified/unverified·fresh/expired·RECOVERY_REQUIRED/RECOVERY_ONLY 및 pending enrollment는 기존 DTO 그대로다. ‘인증 기기 교체’/‘복구 코드 재발급’ 버튼은 aria-expanded/controls로 개폐, 내부 ‘설정 닫기’로 접는다. OTP label ‘인증 앱의 6자리 번호’, text/numeric/6자리·선행0을 유지했다.
- `/security/mfa/recover`: ‘복구 코드 사용’/‘소유자 승인 grant 사용’ 기존 방식과 필드/오류를 유지했다. `/security/recovery-codes`의 실제 원문 보관/clear 시점은 기존 메모리 동작을 따른다. **QR/secret/OTP/복구 코드 화면 캡처·콘솔/로그 저장 금지**, QA는 비밀 없는 DOM·대역 관측으로 구분한다.
- `/status`: 기존 ready/not-ready/connection/timeout/invalid 합성 health 응답을 재사용한다. API/DB 두 상태 카드와 ‘다시 확인’·마지막 확인 시각을 대조한다. 자동 polling을 추가하지 않았다.

완료/오류/로딩 메시지는 기존 controller 문구를 그대로 사용했다. 신규 고정 표시와 선택자는 `.process-steps[aria-label]`, `.signup-layout`, `.account-workspace`, `.self-application`, `details.application-history`, `.application-decision`, `.security-operation button[aria-expanded]`, `.security-enrollment`, `.recovery-codes-card`, `.diagnostic-page .service-list`다. 실제 화면 캡처/브라우저 확인은 QA만 맡으며 frontend 중복 실행0이다. **현재는 추가 실행 승인 대기이며 B/C 완료 판정 전이다.**

### B 최종 추가 승인·개발 검사 결과·준비 차단

사용자 **“UI01 최종 검증 각 1회 승인합니다”**를 root가 확인했다. 승인 범위는 타입 누적5회차 추가1회·위 B 영향5건 최초1회·최종 build 최초1회·QA B Chrome 승인1회·QA5174 준비/HTTP1회·종료/최종 문서 검사1회다. 실제 파일/스크립트를 읽어 확인한 뒤 다음 순서로 각각1회만 실행했다.

| 실제 명령 (`frontend/` cwd) | 회차/결과 |
| --- | --- |
| `pnpm typecheck` | 승인 누적5회차1회 PASS·exit0 |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/signup-ui.test.ts tests/mfa-ui.test.ts tests/membership-ui.test.ts tests/ui01-workflows.test.ts` | 새 B 영향 최초1회 5/5PASS·exit0 |
| `pnpm build` | UI01 최종 최초1회 PASS·113 modules·exit0 |

성공한 검사는 반복하지 않았고 코드 추가 수정0이다. 영향 결과는 SSR/메모리 수준이며 실제 인증·DB/권한 검증을 주장하지 않는다. A 전용 UI/APG 묶음과 과거 성공 backend 검사는 반복하지 않았다.

5174 listener 없음 확인 후 준비 `pnpm dev:qa` 실제1회가 `listen EPERM: operation not permitted 127.0.0.1:5174`로 실패했다. 로그는 frontend 소유 `.cache/ui01/vite-b.log`이며 시작 프로세스는 exit1로 끝나 listener가 없다. 앞선 도구 호출1건은 `aborted before dispatch`라 명령/프로세스가 시작되지 않았고 실제 시작 회차에 포함하지 않는다. 준비HTTP0·QA B Chrome0이며 아직 준비 완료가 아니다. root/QA에 차단을 전달하고 서비스 재실행을 멈췄다. 다음 최소 조치는 권한을 확인한 동일 QA 준비 시작1회이며, 타입/영향/build 반복은 필요 없다. 최종 문서 검사는 QA 결과/서비스 종료까지 반영한 뒤 승인1회만 사용한다.

준비 실패는 알려진 sandbox loopback `EPERM` 교훈의 재발이다. root 지시로 추가 시작을 하지 않고 대안을 읽기 전용으로 조사했다. 사용자5173 listener는 node PID36137(jason), cwd는 `/Users/jason/sourceCode/space-hub/frontend`로 확인했다. `ps` command/args 조회는 sandbox에서 거절되어 Vite 명령 자체는 미확인이다. env/비밀·HTTP·프로세스 조작·설정 변경0이며, root가 QA 대안 사용을 판정하기 전 접근을 진행하지 않는다. 5173은 frontend가 시작한 서비스가 아니므로 종료 대상이 아니다.

root가 미사용 준비HTTP1회를 사용자5173 `/login` 읽기 전용 GET 대안으로 지정했다. `fetch('http://127.0.0.1:5173/login', {redirect:'manual'})` **1회 실행은 connect EPERM으로 실패**했다. HTTP 응답 미수신으로 status·space-hub/root·Vite client/main 마커는 모두 미확인이며 성공으로 표시하지 않는다. 승인 준비HTTP1회를 소진했고 추가GET/우회/서버 조작0으로 중단했다. root/QA에 전달했으며 현재 개발 타입/B영향/build PASS와 QA B 미실행 상태는 구분한다.


### B/C 최종 승인 QA PASS·안전 대안·사용자 확인 대기

[QA B 원본](../../qa/reports/UI01/b-5.json)·[QA 누적 기록](../../qa/reports/UI01/runs.md): 승인된 B Chrome 한 묶음(driver 누적5차/새 B 최초1회)은 **4 checkpoint PASS**(2026-11-20 06:01:05.207Z)다. 가입/완료·본인 상태/재신청, MFA workflow, 심사 정상/실패·늦은 상세 계정 경계, 서비스 상태 두 표시를 확인했다.1440/768/360 overflow0·대표 대비도 PASS다. 기존 A 전체/APG/성공 개발 검사를 반복하지 않았다.

기존 사용자5173은 **시작/종료/설정/파일을 변경하지 않고** QA의 새로운 격리 Chrome/profile에서 읽었다. QA는 모든 요청을 Request 단계에서 fail-closed 처리해 같은 origin API45회를 전부 CDP 합성 응답으로 대체했고 API forward0·실POST/DB/외부/영속 저장소0을 확인했다. 이는 완전히 합성된 UI/요청 경계 검사이며 실제 서버 권한·암호/OTP·DB 연동 PASS가 아니다. 늦은 상세는 실 Network cancel 후 CDP late fulfil 거절을 관측했으며 실제 늦은 응답 수신 PASS로 바꾸어 주장하지 않는다.

개발 **타입 누적5회차1회 PASS·B 영향5건 최초1회 PASS·최종 build 최초1회 PASS**는 위 결과를 그대로 재사용한다.5174 시작의 sandbox `listen EPERM`과 승인 준비HTTP의 `connect EPERM` 실패도 별도 실패로 유지한다. QA의 대안 성공으로 그 준비 실패를 소급 PASS 처리하지 않는다.

새 캡처는 QA만 생성했고 QA가 실제 `view_image`로5개를 검토했다. root도5개를 직접 확인했다. 비밀 원문 화면은 캡처하지 않았고 필요한 계정 이메일은 가림 범위를 명시했다.

- [가입360](../../qa/artifacts/UI01/b-signup-360.png)
- [반려 계정1440](../../qa/artifacts/UI01/b-account-rejected-1440.png)
- [인증 완료360](../../qa/artifacts/UI01/b-security-verified-360.png)
- [가입 심사1440](../../qa/artifacts/UI01/b-membership-detail-1440.png)
- [서비스 상태768](../../qa/artifacts/UI01/b-status-ready-768.png)

QA Chrome/요청 종료·임시 profile 삭제 완료다. frontend 소유5174는 초기 실패 후 listener가 없고 종료할 QA 서비스가 없다. **사용자5173 PID36137은 그대로 유지했으며 절대 종료 대상이 아니다.** 사용자3000/9229도 조작하지 않았다. 추가 source/type/UI/build/서비스/HTTP 반복0·로그 삭제0이다.

과정 교훈: 알려진 sandbox loopback 제약을 서비스 준비의 default 실행에서 놓쳤다. 실패 후 자동 재시도하지 않았고, 대안은 현재 프로젝트 cwd 확인·root의 명시 허용·격리 Chrome·전 요청 단계 API 대역/forward0·외부/write 차단·사용자 프로세스 불간섭 조건을 갖춘 경우에만 사용했다. 상세 원인/안전 근거는 QA 원본과 root 기록을 따른다.

**현재 남은 항목은 IntelliJ에서 사용자의 최종 화면/흐름 확인과 root의 완료/OPS04 종료 기록이다.** 사용자는 기존 frontend dev 실행에서 `/signup`, `/account-status`, `/security/mfa`, `/admin/membership-applications`, `/status`를 역할에 맞춰 확인한다. 민감 원문은 공유 캡처하지 않는다. 기존 사용자 dev/실계정을 QA fixture처럼 변경하지 않았으며 실제 운영자 권한·MFA/DB 동작의 신규 통합 검증은 이번 디자인 작업에서 수행하지 않았다. Git commit/push0이다.

승인된 B 최종 문서 검사 추가1회: 본 인계의 로컬링크32개 존재·코드 블록 짝 확인 PASS. 이 결과 기록 외 문서 재검사/제품 검사 반복0이다.


## 사용자 최종 검토 후 두 열 카드 상단 정렬 수정

사용자가 가입 심사와 MFA 인증 완료 화면의 좌우 ‘네모 윗단’ 불일치를 지적했고 root가 PLAN-014 표시 정렬 최소 수정을 인계했다. 기존 thread를 유지했다. 이번 변경은 아래3개 제품 파일의 wrapper/scoped CSS와 본 인계 기록뿐이다.

- `src/features/membership/ReviewPages.tsx`: 오른쪽 ‘신청 상세’도 왼쪽 목록과 동일한 `.auth-card` 외곽 안에서 시작한다. 좌우 모두 `.membership-list-heading` 내부 헤더로 제목을 배치하고, 오른쪽 empty/선택 상세/작업/이력은 `.application-detail-content` 내부에 유지했다. 외곽 border/배경 top은 같은 grid row의 시작선이며 제목 길이가 달라져도 외곽 top은 변하지 않는다. 빈 화면은 외곽 카드 안의 중립 배경으로 구분한다.
- `src/features/auth/MfaPages.tsx`: 오른쪽 보안 관리 aside에 왼쪽 재인증과 동일한 `.auth-card` 외곽을 적용했다. 제목·설명과 개별 보안 작업 카드가 모두 그 외곽 안에 있다. 외곽 padding/border/radius는 공통 카드 기준을 따르고 같은 grid row에서 시작한다.
- `src/app/styles.css`: 심사 외곽 padding0/내부20px·공통 목록 헤더, MFA 보안 관리 내부 gap22px/heading margin0을 사용한다. 특정 높이에 맞춘 margin/top 이동은 없다. 기존 단일 열 breakpoint를 유지해 모바일은 자연스럽게 쌓인다.

정적 읽기에서 원래 분기·폼 key·props·callback/GET/POST·조건부 secret 표시/clear·fresh/권한/세대 방어를 바꾸지 않은 것을 대조했다. wrapper와 스타일 변경이라 controller/API/DTO/다른 화면/새 의존성 변경0이다. 새 CSS 배경은 기존 `--canvas` 토큰을 사용한다. geometry를 소스 문자열과 비교하는 구현 복제 테스트는 추가하지 않았으며 실제 상단 기준선·모바일 확인은 QA의 제한된 두 화면 검사로 맡긴다.

**현재 추가 검증 승인 전이며 이번 변경 이후 타입/구문/테스트/build/문서 검사/HTTP/브라우저/서버는 모두 미실행이다.** 위 B/C PASS는 이전 소스의 결과이고 현재 정렬 변경의 실행 PASS가 아니다. 사용자5173은 조작하지 않았다.

필요 최소 검증 제안(아직 실행하지 않음):

| 범위 | 정확 명령/대상 | 추가 요청 |
| --- | --- | --- |
| 타입 | cwd frontend `pnpm typecheck` | 누적6회차1회 |
| 최종 번들 | cwd frontend `pnpm build` | 누적2회차1회 |
| 정렬/기본 표시 QA | QA 기존 driver에 두 화면의 외곽 top 동등·심사 empty/selected·MFA 닫힌/열린 도구·좁은 폭 stack를 한 승인 묶음으로 확인; 명령은 QA 소유자가 확정 | Chrome 누적6차1회. 전체 B workflow/APG/실HTTP 재실행 불필요 |
| 최종 문서 | 본 인계/새 QA 링크·코드 블록 검사 | 기존 승인분 소진 후 추가1회 |

별도 SSR 묶음은 카드 geometry를 검증하지 못하고 이벤트/로직 변경도 없어 최소 검증 제안에서 제외했다. 타입/번들 약1분·두 화면 QA/캡처 약2~4분 예상이다. 새 서비스 시작/준비HTTP 없이 기존5173 대안 사용 여부는 root/QA가 기존 fail-closed 격리 조건으로 결정한다. 현재는 코드·정적 인계만 완료했다.


### 정렬 추가 승인 QA PASS·수동 재확인 대기

사용자 **“정렬 검증 1회 승인”**을 root가 확인했고, 그 범위의 Chrome 누적6차 추가1회 및 최종 문서 검사1회를 사용했다. 위 미검증 상태/최소 제안은 승인 전 시점의 기록이며, 아래 실제 결과가 현재 상태다. 타입/SSR/build/HTTP/서비스 실행은 추가하지 않았다. 기존 타입5/B 영향5건/build1 PASS 근거를 재사용하며 이번 수정 후 재실행한 결과로 주장하지 않는다.

[정렬 QA 원본](../../qa/reports/UI01/b-6.json)·[누적 기록](../../qa/reports/UI01/runs.md): 승인된 정렬 Chrome6차1회 **PASS**(2026-11-20 06:44:45.904Z).1440px에서 심사 empty/selected 모두 좌우 외곽 top393.984375px·차이0px, MFA collapsed/expanded 모두271.28125px·차이0px다.360px에서는 자연스러운 단일 열 stack·overflow0을 확인했다. 기존 전체 B workflow/APG를 반복하지 않았다.

- [가입 심사 외곽 정렬1440](../../qa/artifacts/UI01/layout6-membership-empty-1440.png)
- [MFA 외곽 정렬1440](../../qa/artifacts/UI01/layout6-security-verified-1440.png)

QA가 새PNG2개를 직접 `view_image`로 확인했고 root도 실제 확인했다. API7회는 전부 CDP 대역이며 POST0·실DB0·외부/영속 저장소0이다. 실제 서버 권한/MFA 통합 검증으로 주장하지 않는다. QA Chrome/요청 종료·임시 profile 삭제 완료, 사용자5173은 그대로 유지했다. 새 서비스/HTTP·프로세스 관리0, frontend 중복 브라우저/캡처0이다.

**현재 남은 항목은 사용자가 수정된 두 화면을 직접 재확인하는 단계다.** IntelliJ에서 기존 frontend dev의 `/admin/membership-applications`와 verified 운영자의 `/security/mfa`를 확인한다. OPS04 전체 종료/완료 판단은 사용자 확인 후 root가 담당한다. 추가 제품 수정·타입/SSR/build/서비스/HTTP 실행은 하지 않았다.

정렬 승인 최종 문서 검사1/1: 로컬 링크36개 존재·코드 블록 짝 확인 PASS. 이 결과 기록 외 추가 문서/제품 검사는 실행하지 않았다.
