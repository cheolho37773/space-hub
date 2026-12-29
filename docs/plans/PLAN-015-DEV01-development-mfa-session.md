# PLAN-015 — DEV01 개발 기간 MFA 세션 유지

버전 **v1.0** · 2026-11-20 KST · 작성자 orchestrator · 상태 **COMPLETED — 구현·자동 QA·사용자 IntelliJ 확인 완료 / GitHub push 미실행**

승인 기록: 2026-11-20 17:01 KST경 사용자 **“PLAN-015 v1.0 DEV01 승인합니다.”**를 확인했다. 계획의 개발 전용 설정/서버/화면/제한 검증/문서 범위를 승인받았으며, DB/실계정 변경·배포·Git push·QA 초과는 제외한다. 아래 미승인 표현은 계획 작성 당시의 경위다.

시작 확인: 사용자 작업 이후 현재 Git 상태는 본 계획 파일만 미추적이며 기존 UI01 결과는 보존되어 있다. `.cache/usage/OPS04/start.json`만 있고 finish는 없어 UI01 계측이 활성 상태다. 계획대로 OPS05 독립 계측은 집계 불가로 두고 동시 활성 금지/원본 읽기 범위를 우회하지 않는다. OPS04에는 DEV01 구간이 섞일 수 있음을 최종 분석에 명시한다. 공개 필드 계약은 [DEV01 계약](../contracts/DEV01-mfa-freshness.md)으로 고정했다.

구현 인계: backend는 설정/중앙 정책/Guard 및 트랜잭션 경계/응답·개발 옵션true 적용을 완료했다. 신규 정책·설정·경계5건과 기존 영향4건은 최초1회 PASS, build는 신규 테스트 I/O 대역의TS2352로 첫 실행 실패 후 비연결 Node HTTP 객체 대역으로 수정한2회차 PASS다. 별도 typecheck·전체 F17·DB 검사는 반복하지 않았다. frontend는 타입/정책·MFA11건/번들이 각각 최초1회 PASS이며, 구버전 응답은RECENT·알 수 없는 정책은 거절·DEV_SESSION의 유효 시각 일치·안내/폼 분기를 적용했다. 실제 서버/사용자 프로세스 재시작은 하지 않았다. 상세는 [backend 인계](../../backend/docs/dev01-mfa-freshness.md), [frontend 인계](../../frontend/docs/dev01-mfa-session.md)를 따른다.

## 현재 결과와 적용 확인

**최종 판정: DEV01 완료.** 2026-11-20 17:30 KST경 사용자가 **“인텔리제이에서 정상 확인하였습니다.”**라고 보고했다. 앞서 요청한 backend 재시작·개발용 안내/재인증 폼·같은 유효 세션의5분 경과 확인에 대한 수용 보고로 DEV01-AC06을 충족했다. 사용자 보고를 근거로 하며 에이전트가 실제 세션의 경과 시간을 직접 측정하거나 비밀/실계정을 열람한 것은 아니다. 기존 자동 QA의 대역/의도 중단 한계도 유지한다. 역할별 인계 문서의 확인 대기 표현은 인계 당시 상태이며 현재 완료 판정은 본 계획과 QA 원본을 따른다.

독립 HTTP1회·Chrome1회 모두 PASS이며 DEV01-AC01~05를 충족했다. 실제 Nest Guard/AuthService/authenticate/트랜잭션 actor 조회를 유지하고 Prisma만 메모리 대역으로 바꿨다. 기본299999/300000ms 경계·Guard 뒤 시각/증명 변경의tx 거절·개발6분 허용·만료/철회/authVersion/기기/미인증/복구 제한·동일 proof의RECENT 복귀·state/security 일치를 확인했다. 정책 통과 후 쓰기 전 read를 의도 중단한503은 경계 도달 증거이며 실제 업무 commit/DB 정합성 성공이 아니다.

브라우저는 모든API18건을 합성 처리했고 실제 전달/POST/DB/외부 전송/영속 저장은0이다. DEV_SESSION 안내와 반복 폼 숨김, RECENT/누락 정책의5분 폼, 미인증/복구 제한, 알 수 없는 정책·만료 시각 불일치 거절을 확인했다. QA와 root가 [개발 모드](../../qa/artifacts/DEV01/dev-session-1440.png)와 [기본 모드](../../qa/artifacts/DEV01/recent-policy-1440.png) 이미지를 직접 확인했으며 UI01 카드 정렬과 비밀 미노출을 유지했다. 격리 listener/Chrome 프로필을 정리했고 사용자 프로세스는 변경하지 않았다. 상세 원본은 [DEV01 QA](../../qa/reports/DEV01/runs.md)다.

사용자가 IntelliJ에서 정상 적용을 확인했다. 개발 옵션은 `.env.app.dev`의true이며 세션 만료/로그아웃 뒤에는 다시 로그인/MFA가 필요하다. 해제하려면 옵션false 또는 키 삭제 후 backend를 재시작한다. 실제 회원 상태/권한 변경·기기 교체/복구 코드 재발급은 확인을 위해 실행하지 않았다.

역할별 사용량 분석은 **독립 수치 집계 불가**로 마감했다. 기존 UI01/OPS04 활성 충돌 때문에 OPS05를 시작/등록/종료하지 않았으며 역할별 수치를 만들거나 원본을 추가 수집·기존 기록을 강제 종료하지 않았다. OPS04에는 DEV01 root/frontend/QA 구간이 혼입될 수 있어 나중에 UI01 계측을 종료할 때 순수 UI01 값으로 표시할 수 없다.

수치 없이 확인 가능한 낭비는 backend 테스트 I/O 타입 오류로 인한 추가 build1회다. 수정은 Node의 비연결 Request/Response 객체로 타입을 맞췄고 build2에서 통과했다. 다음 작업에서는 첫 build 전에 HTTP 테스트 대역의 실제 타입 계약을 확인한다. frontend 타입/11건/번들 및 독립 HTTP/Chrome은 각각 첫 실행에 통과했고, backend 테스트 runner가 내부 build를 하지 않는지 확인해 중복 실행을 피했다. 전체F17/실DB/APG를 다시 돌리지 않고 기존 경계 근거와 신규 정책 시나리오를 조합했다. 이 근거/예방을 공통 개선 기록과 Workflow에 남긴다.

Git stage/commit/push·다음 기능·DB/실계정 변경은 하지 않았다. UI01의 별도 최종 확인/계측 완료를 이 사용자 보고에서 추론하지 않는다. 다음 후보 F11은 별도 사용자 선택·상세 계획 승인 후 진행한다.

요청: **“운영자 MFA 허용시간이 너무 짧다. 현재 5분인거 같은데 임시적으로 개발기간동안에는 한번인증하면 재인증 하지 않도록 해줘.”**

개발 기간의 재인증 예외를 위한 상세 계획이다. 정책 변경 요청은 확인했으나 이 계획의 구현 승인은 아직 없다. 현재 조사·설계 검토·문서 작성만 했고 소스/설정/설치/서비스/DB는 변경하지 않았다. 기준은 [계획 Workflow](../../workflows/plan-feature.md), [보안 기획](../09-privacy-and-security.md), D-47 및 D-60, 기존 F06/F17/F08/F09/F10 API 계약이다.

## 1. 목표와 적용 범위

로컬 개발 환경에서 운영자가 로그인 후 MFA를 한 번 완료하면, **그 로그인 세션이 유효한 동안 5분 경과에 따른 재인증을 요구하지 않는다.** 개발 편의를 위한 임시 옵션이며 전역 MFA 비활성화나 영구 인증 유지가 아니다.

- 유지: 매 로그인 MFA, 세션 절대8시간/유휴30분, 로그아웃/정지/권한 변경/기기 변경에 따른 철회, 미인증·복구 전용·인증 기기 버전 불일치 차단.
- 포함: 개발 전용 설정·서버 정책 중앙화·중요 작업의 서버 재검사·세션 응답의 유효 시각·정책에 맞는 화면 안내·개발 설정 활성화·제한된 검증/문서.
- 제외: 세션 수명 연장, 로그인 MFA 생략, 기기 등록 증명/비밀번호 확인 생략, DB/migration, 실제 운영자 기기 교체/복구 코드 재발급/초기화, OAuth/Slack, 공개/개발계 배포, Git commit/push.
- 재로그인하거나 세션이 만료되면 다시 MFA가 필요하다. 브라우저별 별도 세션도 각각 인증한다. 사용자 기존8h/30m 정책을 변경하지 않는다.

## 2. 현재 구현과 변경 설계

현재 `auth.guards.ts`의 `requireFreshMfa`와 `auth.service.ts`의 `freshUntil` 계산이 각각300000ms를 사용한다. 가입 심사·회원 상태/역할 변경·기기 교체/복구 코드 재발급은 트랜잭션 내부에서도 직접 fresh 검사를 한다. Guard 하나만 풀거나 프론트엔드 시간만 바꾸는 방식은 사용하지 않는다.

### 설정과 실패 안전

| 항목 | 설계 |
| --- | --- |
| 변수 | `DEV_MFA_SESSION_FRESHNESS` — 정확한 `true`/`false`, 미지정은false |
| 실제 위치 | backend 소유 비추적 `backend/.env.app.dev`; 승인 후 키만true로 추가/수정하고 기존 자격정보는 보존 |
| 예제 | 기존 `backend/.env.app.example`에 default false와 개발 전용 의미만 기재 |
| 허용 조건 | 검증된 target=dev, NODE_ENV=development, API_HOST=127.0.0.1 및 기존 dev 포트/DB 대상 검증을 모두 통과해야true 허용 |
| 거절 | test에서true, 알 수 없는 문자열, 상속 환경과 파일 값 충돌, dev/host/NODE_ENV 불일치는 시작 실패. 비밀값을 오류에 표시하지 않음 |
| 현재 한계 | 현 런타임 자체가dev/test만 지원한다. production target은 현재도 거절되며 운영 배포 검증 완료로 표시하지 않음 |
| 향후 배포 | 운영·외부 배포는RECENT 기본. 이 임시 옵션을 배포 기본값으로 확장하지 않음 |

`scripts/settings.mjs`의 허용 키·검증·자식 실행 환경 전달과 `common/config/runtime.ts`의 읽기 전용 설정 타입을 함께 반영한다. frontend `.env`에 이 옵션을 넣지 않는다. `.env.auth`/`.env.mfa`의 비밀 키 목록·파일 권한0600·Git/Docker 제외를 유지한다. 실제 `.env` 원문을 인계/로그/대화에 복사하지 않는다.

### 중앙 정책과 서버 경계

- 새 `backend/src/modules/auth/mfa-freshness.ts`에서 `RECENT`/`DEV_SESSION` 정책, 검증 상태, 유효 시각과 fresh 판정을 일관되게 처리한다.
- 검증된 APP_CONFIG를 AuthService가 읽고 `requireFreshMfa(actor, now)`와 정책 정보를 제공한다. 설정 주입이 없는 기존 단위 테스트 경로는RECENT 기본으로 실패 안전하게 유지한다. 전역 가변 환경값이나 요청 body를 정책으로 신뢰하지 않는다.
- `RECENT`: 기존과 동일하게 `min(mfaVerifiedAt+5분, absoluteExpiresAt)`를 응답하고 5분 경계부터 거절한다.
- `DEV_SESSION`: 정상 MFA를 완료한 현재 세션만 `freshUntil=absoluteExpiresAt`로 응답한다. 유휴/절대 만료·철회·권한·기기 버전 검사는 앞 단계와 트랜잭션 검사에서 유지한다.
- `FreshAdminMfaGuard`와 `review.service.ts`, `member-admin.service.ts`, `member-role.service.ts`, `mfa.service.ts`의 직접 호출을 모두 같은 AuthService 정책에 연결한다. 기존 기본 free helper가 필요하면RECENT 기본 호환만 유지하며 내부 정책 경계가 갈라지지 않게 한다.
- MFA security 응답의freshUntil도 같은 계산을 사용한다. 미인증/복구 전용/기기 버전 불일치에는null 또는 기존 오류를 반환한다.
- 기기 교체의 현재 비밀번호와 새 기기 TOTP·등록 세션/기한 증명은 유지한다. 복구 코드 재발급은 기존 요청 계약을 유지한다. 수동 재인증 API의 비밀번호+코드 검증도 유지한다.
- 정책/인증 완료를 DB에 새로 영구 저장하지 않는다. 옵션false 후 백엔드 재시작 시 기존 `mfaVerifiedAt`로 즉시5분 기준을 재평가한다.

### API와 프론트엔드

경로·오류 코드·Cookie/CSRF·요청 body·DB 모델 변경은 없다. AuthState.mfa와 MfaSecurity에 공개 표시용 `freshnessPolicy: 'RECENT' | 'DEV_SESSION'`를 추가한다. 기존 클라이언트의 추가 필드 무시는 유지하며, 새 클라이언트는 구버전 응답의 누락을RECENT로 정규화하고 알 수 없는 값은 거절한다. DEV_SESSION의 검증된 상태는freshUntil과 세션 절대 만료의 일치도 확인한다. 합의 필드는 root의 `docs/contracts/DEV01-mfa-freshness.md`에 구현 전 고정한다.

- `session.ts`/`mfa.ts`의 타입·decoder와 관련 fixture를 필요한 범위만 갱신한다.
- 기존 `isFresh`는 서버의freshUntil을 비교하는 방식을 유지한다. 프론트엔드에서만 시간 제한을 무시하는 우회는 추가하지 않는다.
- 개발 예외가 활성화된 검증 세션에는 “개발용: 현재 로그인 세션 동안 추가 인증 유지”를 표시하고 반복 중요 작업 재인증 폼을 숨긴다. 기본RECENT에서는 기존 폼/5분 안내를 유지한다.
- 가입 심사·회원 관리·역할/MFA 안내 중 고정된5분 표현을 실제 정책에 맞춘다. 미인증/복구 전용 화면은 이 옵션으로 통과시키지 않는다.
- UI01의 승인 디자인·최근 카드 정렬 수정은 보존한다. 현재 사용자 dev 프로세스는 에이전트가 중지/재시작하지 않고 IntelliJ에서 사용자가 재시작하도록 안내한다.

## 3. 역할·파일·실행 순서

계획 당시 예상 약28~36개 파일은 backend13~16, frontend6~9, QA3~4, root 문서5~7이었다. 실제 Git 변경 경로는 backend17·frontend16·docs9·qa3개 항목이며 미추적 디렉터리는 하위 파일을 묶어 센 값이다. 필수 정책 타입을 기존 합성 fixture에 반영하고 구계약/설정 안내를 연결하며 예상보다 늘었다. 역할 소유권·계약 우선 직렬 진행은 유지했고 불필요한 전체 파일 정리/패키지 설치는 하지 않았다.

인증의 공통 변경이므로 **root 단일 조율 아래 계약 → backend → frontend → 독립QA 순으로 직렬 인계**한다. 병렬로 정책을 나누지 않는다. 이미 읽기 검토를 맡은 `/root/backend_f08_resume`(GPT-6.1 Sol high), 기존 `/root/frontend_f08_resume`(Sol medium), `/root/qa_f08`(Sol high)을 승인 후 필요한 단계에만 재사용한다. 현재는 backend 설계 검토만 회수했으며 구현 위임은 없다.

| 순서 | 책임·산출물 | 소유 범위 |
| --- | --- | --- |
| 1 | 승인 기록·공개 계약 확정·설정/판정 표 | root / docs·공통 지침 |
| 2 | 설정 validator·중앙 정책·Guard/tx 경계·응답·단위/설정 테스트·dev 옵션 활성화 | backend / backend/** |
| 3 | decoder·MFA/심사/회원 안내와 폼·영향 UI 테스트 | frontend / frontend/** |
| 4 | 독립 설정/HTTP 대역·UI/정책 경계 검증·회차 원본 | qa / qa/** |
| 5 | 사용자 IntelliJ 확인·완료/해제 절차·계측 한계/교훈 정리 | root + 사용자 |

같은 파일 동시 수정과 역할 폴더 밖 쓰기는 금지한다. 실제 UI01 미커밋 변경을 덮어쓰지 않는다. 다른 담당자에게는 변경요약/계약/경로와 검증 결과만 인계한다.

## 4. 검증과 완료 기준

새로운 개발 예외 동작의 범위이며 UI01 기존 실행 횟수를 초기화하거나 추가 실행 승인으로 대체하지 않는다. DEV01의 원본은 `qa/reports/DEV01/runs.md`에 만들고 최초 포함 각 범위 최대3회·자동 재시도0·성공 즉시 종료를 적용한다. 과거 다른 기능의 전체 검증을 반복하지 않는다.

| AC | 검증 | 기대 결과 |
| --- | --- | --- |
| DEV01-AC01 | 설정 행렬: dev true/false/미지정·test true·오타·상속 충돌·host/NODE_ENV/target 불일치 | 허용 dev 옵트인만DEV_SESSION, 나머지는RECENT 또는 시작 거절 |
| DEV01-AC02 | RECENT 299999/300000ms·DEV_SESSION 5분 초과·절대/유휴 만료·미인증/복구/기기 버전 불일치 | 정상 기본 경계와 개발 예외·기존 세션 보호 모두 유지 |
| DEV01-AC03 | Guard와 각 tx 직접 검사·기기 교체/재발급·성공/거절 선택 단위·격리 가짜DB HTTP | 공통 정책 일치, 현재 비밀번호/새 기기 증명·기존 보호 우회 없음 |
| DEV01-AC04 | 응답freshUntil/정책·구버전 누락/알 수 없는 값 decoder·표시/폼 | 서버·UI 일치,DEV_SESSION만 반복 폼 숨김,기본5분 유지 |
| DEV01-AC05 | true→false 후 기존mfaVerifiedAt 재평가 | 재시작 후 즉시5분 기본,영구 인증 표시/DB 잔재 없음 |
| DEV01-AC06 | IntelliJ dev 재시작 후 로그인/MFA1회·5분 경과 후 관리 화면·중요 작업 | 같은 유효 세션에서5분 재인증 요구 없음. 실제 destructive 작업 없이 사용자 확인 가능한 안전 경로 제공 |

backend의 실제 `pnpm build`/`pnpm typecheck`와 신규 정책·설정·관련 기존 guard/tx 선택 테스트를 사용한다. backend 테스트 도구가 내부 build를 하는지 확인해 별도 build와 중복 실행하지 않는다. 구체 테스트 파일은 구현 시 생성 후 실제 runner/명령과 함께 고정한다. frontend는 `pnpm typecheck`, 관련 decoder/정책 UI 테스트를 직렬 실행하고 번들1회를 목표로 한다. 새 인증 예외의 실제 영향과 무관한 UI01 전체 시각/APG 검사는 반복하지 않는다.

독립 HTTP는 검증된 dev 설정과 가짜DB provider의 격리 Nest listener로 검증하고 실제 dev/test 데이터베이스를 변경하지 않는다. test15433을 dev DB로 위장하지 않는다. 브라우저는 합성 세션/응답으로 안내와 보호 경계를 확인하되 실제 MFA/DB 통합 PASS로 표시하지 않는다. 시간 경과는 합성 시각으로 검증해 긴 sleep을 두지 않는다. 실제 dev의5분 경과는 사용자 수동 확인으로 분리한다.

준비 전에 알려진 sandbox loopback 제한과 과거 성공한 도구 권한 맥락을 확인한다. 기존 사용자3000/5173/9229는 임의 시작·종료하지 않는다. 가짜DB HTTP listener/QA 전용 웹은 소유자가 안전한 포트로 준비하고 실제 원본/출력 쓰기 위치를 역할 폴더에 한정한다. 실패한 준비 실행도 관련 회차에 포함한다. 4회차 이상은 원인/수정/필요 횟수를 제시해 새 승인을 받는다.

## 5. 활성화·복구·위험·계측

승인 후 backend 소유자가 `.env.app.dev`의 옵션을true로 적용하고 다른 비밀을 보존한다. 사용자가 IntelliJ backend `start:dev` 또는 `start:debug`를 재시작한다. frontend도 해당 코드가 반영되도록 기존 dev 실행을 유지/재시작한다. 서버 세션 응답과 화면의 개발용 표시로 활성화 여부를 확인하며 환경 원문을 출력하지 않는다.

해제는 옵션false 또는 키 삭제 후 백엔드 재시작이다. 새 DB 정리·세션 수명 변경이 없고 즉시RECENT로 돌아온다. 문제 시 소유자가 이번 변경만 되돌리고 사용자 UI01 변경은 보존한다. 광범위 git reset/checkout은 금지한다.

위험은 개발 세션 탈취 시 중요 작업 재인증의 방어 기간이 늘어나는 점이다. loopback dev 명시 옵트인에만 한정하고 test/향후 배포 기본 차단·세션 만료/철회·MFA 최초 증명을 유지한다. 이 임시 예외를 운영 기본으로 만들지 않는다.

사용량 도구 별칭은 **OPS05 = PLAN-015 DEV01**로 제안한다. 현재 UI01/OPS04가 사용자 최종 확인 전 활성 상태이므로 도구의 동시 활성 금지를 우회하거나 강제 종료하지 않는다. DEV01 시작 때 UI01이 정상 마감됐으면 OPS05를 시작/등록하고 완료 후1회 종료/분석한다. 아직 활성 충돌이면 DEV01 독립 계측은 집계 불가로 표시하며 작업을 막기 위해 불필요한 사용자 승인을 추가하지 않는다. OPS04에 다른 기능 구간이 포함되면 범위 혼입을 명시하고 UI01 순수 사용량으로 오해하지 않게 한다. 원본은 읽기 전용·본문/비밀 수집/외부 전송0·Git 제외 최소 파생 기록만 유지한다.

## 6. 승인 요청

**PLAN-015 v1.0 DEV01 — 개발 전용 세션 MFA 예외의 서버/화면/설정·제한 검증·사용자 안내·문서 구현**을 요청한다. 현재 미승인이다. 승인 후에도 UI01 전체 완료, 다음 기능, QA 초과, DB/실계정 변경·배포·Git push는 별도다.
