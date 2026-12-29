# DEV01 — 개발용 MFA 세션 정책 frontend 인계

기준: [PLAN-015 v1.0](../../docs/plans/PLAN-015-DEV01-development-mfa-session.md)·[확정 계약](../../docs/contracts/DEV01-mfa-freshness.md). 사용자 **“PLAN-015 v1.0 DEV01 승인합니다.”**(root 확인17:01 KST). 기존 frontend 담당/GPT-6.1 Sol medium·thread를 재사용했다. frontend/**만 수정했고 UI01 승인 디자인/최근 심사·MFA 카드 정렬을 보존했다. OPS04가 활성 상태라 OPS05 독립 계측은 하지 않았으며 root가 한계를 관리한다.

## 변경 범위

- `src/features/auth/session.ts`: 필수 decoded 타입 `FreshnessPolicy` 추가. 누락만 RECENT 정규화하며 unknown/null/명시 undefined/잘못된 타입은 거절한다. 원본 입력 객체를 바꾸지 않고 정규화된 state를 반환한다. verified DEV_SESSION의 freshUntil이 세션 absoluteExpiresAt과 같은 **시각**인지 비교한다. 문자열의 표기/시차가 달라도 같은 시각이면 허용한다.
- `src/features/auth/mfa.ts`: MfaSecurity 타입/decoder에 같은 정책 정규화를 적용했다. 기존 요약 검증을 `parseMfaSecurity`에 모아 읽기 메서드가 사용한다. 단독 보안 요약에는 session이 없으므로 expiry 일치를 추정하지 않는다. HTTP/세대/abort/권한/기기·복구 action은 변경하지 않았다.
- `src/features/auth/MfaPages.tsx`: 기존 verified PASSWORD_TOTP 분기 안에만 순수 표시 `VerifiedMfaContent`를 적용했다. DEV_SESSION은 **‘개발용: 현재 로그인 세션 동안 추가 인증 유지’**를 표시하고 반복 ‘중요 작업 재인증’ 폼을 마운트하지 않는다. RECENT는 5분 안내와 기존 폼/handler를 유지한다. 남은 복구 코드와 오른쪽 보안 관리 카드는 두 정책에서 유지한다.
- `src/features/member-admin/MembersPage.tsx`, `src/features/membership/ReviewPages.tsx`: fresh 만료 안내의 고정5분 표현을 서버 정책에 맞춰 구분했다. `members.ts`/`review.ts`의 MFA_FRESH_REQUIRED 오류 문구는 정책을 추정하지 않는 중립 안내로 바꿨다. controller 동작·isFresh의 서버 freshUntil 비교는 그대로다.
- 신규 `tests/dev01-mfa-session.test.ts`: 누락/오류 정책·동일 시각과 expiry 불일치·시간 경계·미인증/복구 전용 보호·정책별 실제 표시/폼 미마운트·닫힌 기기 작업 보호를 검사한다.
- 기존 typed fixture의 required 정책 필드를 `tests/auth.test.ts`, `member-admin.test.ts`, `membership.test.ts`, `mfa.test.ts`, `role-admin.test.ts`, `signup.test.ts`, `ui01-history-tabs.test.ts`에 추가했다. 회원/역할 오류 문구 기대값2건도 중립 안내에 맞췄다. 이 전체 기존 묶음을 실행한 것은 아니며 아래 선택 검사/통합 타입 결과만 주장한다.

frontend env/설정·새 dependencies·요청 body/API/DB·실계정·사용자 프로세스·Git 변경0. 비밀 원문 열람/로그/캡처0. `.env` 옵션은 backend만 소유한다.

## 개발 검증 — DEV01 최초 범위

검사 전 실제 `package.json`/대상 파일·decoder 반환형·닫힌 비밀 폼·정책 안내를 읽어 확인했다. SSR은 직렬 실행하고 신규 검사는 frontend `.cache/dev01/ssr`를 사용했다. UI01 예전 회차를 초기화하지 않는다. 아래는 새 DEV01 정책 영향 범위의 실행 원본이다.

| 명령 (`frontend/` cwd) | 실제 회차·결과 |
| --- | --- |
| `pnpm typecheck` | DEV01 최초1회 PASS·exit0 |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/dev01-mfa-session.test.ts tests/mfa.test.ts tests/mfa-ui.test.ts` | DEV01 선택 최초1회 11/11PASS·exit0 |
| `pnpm build` | DEV01 최초1회 PASS·113 modules·exit0 |

선택 검사는 decoder/UI에 더해 기존 OTP 선행0·등록/확정의 transient10codes·계정/route 전환 취소·중복POST/자동재시도0·복구 전용·보안 read/code 회전·고정 오류 비밀 비반사 보호를 확인했다. 메모리 transport/SSR이며 실제 서버 인증·실TOTP/DB 검증이 아니다. 성공 후 재실행0·UI01 전체 시각/APG 반복0·브라우저 캡처 도구 작성0이다.

## QA 정책별 DTO·선택자

기존 AuthState.mfa 필드에 `freshnessPolicy`만 추가한다. 누락 응답은 RECENT를 뜻한다. DEV_SESSION+verified 정상 DTO는 user ACTIVE/SUPER_ADMIN, assurance PASSWORD_TOTP, factorState ACTIVE이며 **freshUntil과 session.absoluteExpiresAt은 같은 시각**이어야 한다. 시간을5분 이상 지난 합성시각으로 설정해도 absolute 이전이면 기존 isFresh가 true다. absolute 경계부터 false다. 미인증/RECOVERY_ONLY는 verified=false/freshUntil=null과 기존 제한을 유지한다. Security 요약은 factorState ACTIVE/recoveryCodesRemaining0~10/freshUntil+정책이고 session 비교는 하지 않는다.

- `/security/mfa`: DEV_SESSION verified에서는 개발용 정확 문구가 보이고 ‘중요 작업 재인증’ form/password/OTP는 없다. RECENT/누락에서는 ‘5분’ 안내와 그 폼이 있다. UI01 `.security-verified-layout > .auth-card.security-primary`/`.auth-card.security-tools` 정렬은 보존했다.
- ‘인증 기기 교체’/‘복구 코드 재발급’ 개폐·닫힌 폼 미마운트는 유지한다. 기기 교체는 기존 현재 password와 새기기6자리 증명, 등록5분 기한을 계속 따른다. ‘등록 요청은 5분 안에 확인’ 문구는 **MFA freshness와 다른 enrollment TTL**이므로 유지했다.
- 개발 정책에서도 세션별 최초 verify/등록·복구 전용 제한·복구 코드 일회 표시/보관 확인/route·계정 전환 clear는 유지한다. RECENT로 돌아오면 기존5분 안내/폼이 표시된다.
- `/admin/members`와 `/admin/membership-applications`: 관리/결정 가능 여부는 기존 canManage/isFresh를 사용한다. 개발 정책에서도 미인증/만료/일반/복구 전용 계정을 통과시키지 않는다.

독립 브라우저는 QA가 합성 DTO/시각으로 맡는다. 기존 사용자5173을 쓰는 경우 root 허용 아래 신규 격리 Chrome·전체 API 전송 전 대역·forward0·외부/write 차단 조건을 유지한다. frontend는 알려진 sandbox loopback 제약을 확인해 불필요한 시작/HTTP를 하지 않았다. **이번 DEV01 서비스 시작/HTTP/Chrome0**이며 사용자5173/3000/9229는 조작하지 않았다. 캡처가 필요해도 QR/secret/OTP/복구 코드 원문은 제외한다.

## 사용자 IntelliJ 확인·현재 한계

backend 담당의 dev 옵션 적용 후 **사용자가** IntelliJ backend `start:dev` 또는 `start:debug`를 재시작해야 실제 정책이 바뀐다. frontend dev는 변경 소스를 반영하고 필요시 사용자만 재시작한다. 새 로그인→MFA1회→위 개발용 문구 확인→같은 유효 세션에서5분 후 관리 화면의 재인증 요구가 없는지 안전한 조회로 확인한다. 세션 만료/로그아웃·다른 로그인은 새 MFA가 필요하다. 실제 기기 교체/코드 재발급/회원 상태 변경을 확인용으로 실행하지 않는다.

해제는 backend 소유 옵션false/삭제 후 사용자 backend 재시작이다. 기존 세션도 서버가 RECENT로 재평가하며 다음 auth 응답의 정책/freshUntil에 맞춰5분 안내/폼이 복귀한다. DB 정리나 frontend env 조작은 없다. **현재 frontend 개발 검사는 PASS, 독립 QA/사용자 재시작·실제5분 수동 확인은 대기**다. 공개/운영 배포·실계정·실DB 검증 완료를 주장하지 않는다.
