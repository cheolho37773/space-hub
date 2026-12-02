# PLAN-033 — UI05 창 복귀 시 현재 화면 유지

버전 **v1.0** · 2026-12-02 · orchestrator · **구현·자동 검증 완료 / 사용자 수용·push 승인 대기**

## 목표·범위

다른 창/탭/앱을 사용한 뒤 돌아와도 같은 로그인 사용자·접근 권한이면 현재 URL, 선택한 건물/층/공간·탭·스크롤·일반 편집 초안을 유지한다. 보안 재확인은 계속 수행하고 로그아웃·계정 전환·권한/인증 상태 변경·검증 실패 때는 기존 차단/폐기를 유지한다. 다른 메뉴로 의도적으로 이동하거나 F5/브라우저 종료 뒤 상태를 영구 복원하는 기능은 제외한다. 비밀번호/OTP/복구 코드 등의 민감 입력을 새로 보존하거나 저장하지 않는다.

원인: AuthProvider의 focus/visibility 핸들러가 SessionController.refresh를 호출하고, 이 함수가 먼저 auth=null/ready=false를 발행한다. 리소스 controller의 구독과 React auth 의존성이 이를 인증 변경으로 처리해 화면·선택·초안을 초기화한다. 현재 원격 기준은 dev fc3c0b8, 로컬은 feat/54-operating-hours의 F22 완료 미커밋 상태다.

## 최소 설계

1. 기존 명시적 refresh/login/logout/계정 변경 흐름은 유지한다. 창 복귀 전용 `revalidateInBackground()`를 추가하고 AuthProvider의 focus/visibility에서만 호출한다. 동시에 발생하는 두 이벤트는 한 요청으로 합친다.
2. 백그라운드 확인 중 현재 인증 snapshot을 비우거나 loading 상태를 발행하지 않는다. 서버 응답은 기존 strict parser로 검증한다. 사용자·role/status/access·assurance·MFA/freshness·로그인 수단·비밀번호 제한·CSRF·절대 만료 등이 동일하면 같은 auth 객체와 view를 유지해 구독자의 초기화와 React 재마운트를 발생시키지 않는다.
3. 응답마다 연장되는 idleExpiresAt만 별도 최신 검증 메타데이터로 관리한다. 공개 snapshot을 몰래 변경하지 않는다. AuthProvider의 만료 타이머는 최신 검증 deadline과 절대 만료의 최솟값을 다시 읽어 재예약한다. 세션 수명을 늘리거나 서버 만료 정책을 바꾸지 않는다.
4. 실제 인증/권한 변화 또는 익명·오류 응답이면 기존 인증 변경/실패 상태를 발행해 이전 화면과 민감 데이터를 폐기한다. 네트워크 실패를 정상 인증으로 취급하지 않는다. background 요청에는 별도 abort와 generation 검사를 두고 명시적 로그인/로그아웃/계정 변경/강제 refresh가 시작되면 이전 응답을 무시한다.
5. 모든 쓰기의 서버 권한·MFA·Origin/CSRF 검사는 유지한다. 확인 중 화면을 보존하더라도 이전 정보로 서버 검증을 우회하지 않는다. 인증 상태를 localStorage/sessionStorage/디스크에 추가 저장하지 않는다.

## 담당·파일·작업 순서

토큰 절약을 위해 **root 단일 담당**으로 조사·구현·검증·인계를 묶는다. 이번 UI05에 한해 root가 frontend/qa를 직접 수정하는 역할 경계 예외를 함께 요청한다. backend/DB/env는 변경하지 않으며 서브에이전트는 호출하지 않는다.

예상8~10개 파일: frontend/src/features/auth/session.ts·AuthProvider.tsx, 신규 frontend/tests/ui05-focus.test.ts 및 필요 최소 기존 인증 선택검사, qa/scripts/ui05-focus.mjs·qa/reports/UI05/runs.md, 이 계획·IntelliJ 안내·사용량 기록·검증된 교훈. 다수 기능 controller/화면을 일괄 수정하는 대신 인증 경계에서 해결한다.

승인 후 F22 완료 변경만 별도 **로컬 커밋**으로 보존한다(사용자 도구 파일·비밀 env·PLAN033 제외). UI05는 새 이슈/브랜치를 만들되 원래 경로에서 최신 dev+미전송 F22 커밋을 기준으로 의존 분기한다. stash/reset·새 worktree/clone은 없다. F22/UI05의 커밋과 전송 상태를 구분하고 최종 push는 별도로 승인받는다. 이 계획 승인 자체는 push/PR/병합 승인이 아니다.

기존 Workflow plan-feature→implement-feature→qa-feature와 기존 node:test/Vite/CDP 도구를 재사용한다. 실제 package script를 확인해 실행하며 의존성 설치·새 테스트 프레임워크는 없다. 사용량은 기존 도구에서 UI05 대응 OPS33으로 시작/등록/종료1회 기록하고 root 직접 작업을 역할별로 임의 배분하지 않는다.

## 검증·완료 기준

- 단위: 같은 인증 응답에서 구독 초기화0·객체 동일성, idle 연장/절대 만료, focus+visibility 중복1건, 사용자/권한/MFA/CSRF 변경·익명·실패의 폐기, logout/강제 refresh와 지연 응답 경합.
- 영향: 기존 명시적 인증/로그아웃과 F22 선택/초안 폐기 검사의 필요한 항목만 실행. typecheck/build 각1회. 통과 항목은 다시 실행하지 않는다.
- 브라우저: 기존 CDP/합성 fixture/helper를 재사용해 선택한 건물/공간·탭·초안·스크롤 상태에서 실제 focus/visibility 복귀를 확인한다. 같은 인증이면 유지, 계정 변경/실패면 폐기. 실제 API 전송 전 차단, DB/계정 쓰기0, 단일 작은 시나리오 묶음1회. 첫 실행 전 기존 helper의 키 인자와 focus/인증 준비까지 대조한다. 불필요한 대표 화면4장·기존 F22 전체 재검증을 반복하지 않는다.
- 동일 범위는 실패 포함최대3회/auto retry0, 실패는 관측 근거로 영향 항목만 수정·재검증.4회차는 별도승인. 새 이름으로 회차를 초기화하지 않는다.
- 실행 원본 qa/reports/UI05/runs.md, 실제 사용자 IntelliJ 수용과 대역을 구분한다. 오류가 나면 기존 보안 차단을 완화하지 않고 최소 수정 또는 결과 보고한다.

## 실행·위험·복구

기존 프로젝트 경로와 API43121/웹43122/DB15432를 유지한다. 사용자 Run은 임의 종료하지 않는다. 브라우저 검증용 서버가 필요하면 본인 프로세스만 기동/종료하고 모든 API를 합성 대역으로 차단한다. 기존 사용자 서비스 재사용은 실제 API/외부 요청의 전송 전 차단을 먼저 확인한다.

주요 위험은 오래된 인증을 계속 신뢰하거나 늦은 응답으로 로그아웃 상태를 덮는 것이다. 서버 검증·strict 비교·generation/abort·최신 만료 deadline으로 방지한다. 실패 시 새 background 경로만 원래 refresh로 되돌리고 F22/사용자 설정은 보존한다.

IntelliJ에서는 frontend `dev`를 재실행하고 기존 backend `start:dev`는 유지한다. 웹43122에서 건물/공간·탭 선택과 일반 초안을 만든 후 다른 창으로 이동했다 복귀해 그대로인지 확인한다. 로그아웃/권한 변경 후 이전 내용이 남지 않는지도 별도로 확인한다.

## 승인 요청

**PLAN-033 v1.0 전체**: 위 최소 설계·검증, root의 이번 frontend/qa 직접 작업 예외, F22 로컬 보존 커밋과 의존 분기. 아직 소스/테스트/env/DB/Git 변경은 시작하지 않았으며 사용자 명시적 승인 후 실행한다.

승인 기록: PLAN-033 v1.0 제시 후 사용자 “진행해줘.”(2026-12-02). root의 이번 frontend/qa 직접 작업과 F22 로컬 보존·의존 분기를 포함한다. F22는54d5d96으로 보존했고 issue55/fix/55-preserve-screen-on-focus 기준은dev fc3c0b8+54d5d96이다. 최종push는 미승인이다.

## 실행 결과

인증 controller/AuthProvider2파일에서 처리했다. 창 복귀 확인에는 별도 abort/generation과 동일 인증 비교를 사용하고, idle 만료 메타데이터 전용 알림으로 타이머만 갱신한다. 기존 명시 refresh/login/logout·권한/MFA/CSRF·실패 차단은 유지한다. 단위/기존 인증13건·타입·빌드·격리 브라우저가 모두 최초1회 PASS했다. 기존 F22 러너를 함수로 재사용해 새 시나리오만 실행했으며 F22 전체/대표4PNG 재실행0이다. 사용자 서비스는 그대로 유지했다.

[QA 원본](../../qa/reports/UI05/runs.md) · [IntelliJ 확인](../ui05-intellij-check.md). 구현 완료와 실제 사용자 수용을 구분한다. GitHub push는 미승인/미실행이며 F22/UI05 전체 범위를 제시한 뒤 별도 승인받는다. 구현계획 승인 전 표현은 제안 당시 이력이다.

[단일 담당 사용량·효율](../usage/UI05-token-usage.md). 계측 원문을 구독 사용률로 환산하지 않는다.

## 2026-12-02 일괄 GitHub 반영 승인

사용자 “그 전에 이전 작업들을 모두 푸쉬, PR, 머지 해줘.”로 F22·UI05·UI06·UI07·층별 예외 완료 범위의 push/PR/dev 병합을 명시 승인했다. 대상 origin=cheolho37773/space-hub, feat/58-floor-operating-exceptions → dev. 기존 커밋54d5d96/ce6330f/d3ad3ac/aab76c9 및 층별 예외 완료 변경을 포함한다. 미승인 PLAN-037과 사용자 로컬 도구/비밀/캐시/스크린샷은 제외한다. 실제 원격 결과는 로컬 비추적 .cache/delivery/operating-hours-2026-12-02.json 완료 기록과 GitHub PR 상태로 확인한다.
