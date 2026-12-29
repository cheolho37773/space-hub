# F16 내 계정·세션 API 계약

v1.0 · 2026-11-24 · [승인 계획 PLAN-019 v1.2](../plans/PLAN-019-F16-account-and-sessions.md). 구현·실제 test PostgreSQL/합성 OIDC API·API 대역 브라우저 검사와 test/dev 적용 완료. 같은 날 사용자 IntelliJ 수용 완료를 보고받았다. [QA 원본](../../qa/reports/F16/runs.md)을 따른다.

## 공통 정책

ACTIVE 본인만 상세 조회·수정·세션 관리를 수행한다. RECOVERY_ONLY/PASSWORD_CHANGE_ONLY는 차단하고 기존 현재 로그아웃/복구/최초 변경은 유지한다. 운영자는 쓰기에 기존 fresh MFA(RECENT/DEV_SESSION)를 확인한다. 조회만으로 lastSeenAt/idle/absolute 기한을 연장하지 않는다. 모든 쓰기는 기존 Origin/CSRF 검증·no-store·오류 envelope를 따른다. actor ID는 서버 세션으로만 결정한다.

이메일은 가입 후 변경 불가이며 운영자 변경/고도화 기능도 없다. 문의 문구/연락처/문의 링크·접수 기능은 보류한다. 개인정보 안내는 기존 로컬 고지와 회사 정책 미확정을 유지한다. 기존 F11/F15/F17의 보안 설정·재인증 경로를 연결하고 새 범용 인증 증명을 만들지 않는다.

## 엔드포인트

| 메서드·경로 | 요청 | 응답 |
| --- | --- | --- |
| GET /api/auth/account/profile | 없음 | 200 `{profile:{email:string,name:string,department:string\|null,profileVersion:number}}` |
| PATCH /api/auth/account/profile | `{name:string,department:string\|null,expectedVersion:number}` | 200 같은 profile 응답 |
| GET /api/auth/account/sessions | `cursor?`, `limit?` 기본20/최대50 | 200 `{items:[{id:string,current:boolean,issuedAt:string,lastSeenAt:string,idleExpiresAt:string,absoluteExpiresAt:string,authenticationMethod:'PASSWORD'\|'GOOGLE'}],nextCursor:string\|null}` |
| DELETE /api/auth/account/sessions/:id | body 없음 | 204 |
| POST /api/auth/account/sessions/revoke-others | `{}` | 200 `{revokedCount:number}` |
| POST /api/auth/account/sessions/revoke-all | `{}` | 204 |

name은 기존 member-policy의 필수/최대100자·trim·제어문자 검증을 재사용하고 department는 선택/최대100자·빈 값 null이다. expectedVersion은 양의 안전 정수다. email/userId/role/status/password 등 미허용 body/query 필드는 거절한다. profileVersion은 실제 name/department 변경에만 정확히1 증가하고 no-op은 이력/버전 증가0이다. stale expectedVersion은 no-op 여부와 관계없이409다. 저장 성공 후 인증 상태를 조회해 헤더 이름을 갱신하되 로그인/기한을 갱신하지 않는다.

id는 안정적인 로그인 묶음 familyId(UUID)이며 세션 토큰이 아니다. MFA 회전은 familyId/인증수단/최초 absolute 기한을 보존한다. 기존 행 backfill은 각 행 id로 하고 과거 행을 시간 유사성으로 합치지 않는다. 목록은 본인의 현재 epoch·미철회·미만료 행만 대상으로 family별 한 항목을 반환한다. issuedAt은 대표 유효 행의 최근 발급 시각으로 기기 등록/최초 로그인 시각이 아니다. current는 서버가 현재 family와 비교한다. 원문 token/hash/IP/UA·인증 버전·MFA 증명은 반환하지 않는다.

시간은 UTC ISO8601, 목록은 issuedAt/id 안정 내림차순·actor별 서명 cursor를 사용한다. 현재 항목이 페이지 밖이면 current를 다른 항목으로 추정하지 않고 기존 AuthState로 현재 로그인 요약만 제공한다. 다른 회원 cursor는 일반 입력 오류로 거절하고 정보를 노출하지 않는다.

## 종료·경합

선택 종료는 본인의 해당 family에 속한 행 전체를 철회한다. 조회 후 MFA로 행 ID가 바뀌어도 같은 로그인을 종료한다. 다른 전체는 현재 family를 제외한다. revokedCount는 종료 직전 현재 epoch·미철회·미만료 조건을 충족한 로그인 묶음 중 새로 종료한 수다. 이미 끝난/만료된 과거 행을 새 로그인 종료로 세지 않는다. 종료와 이벤트는 같은 transaction이고 실제 변경 없는 작업에 중복 이력을 남기지 않는다.

소유 User→MFA→해당 User의 정렬 Session 잠금과 최신 actor/상태/권한/epoch 재검사로 종료·로그인·회전을 직렬화한다. 타인 대상 행을 먼저 조회하거나 잠그지 않는다. 올바른 UUID의 타인/없는/이미 끝난 대상은 동일204이며 타인 영향/존재 누출0이다. 형식이 잘못된 UUID는400, 현재 actor가 만료됐으면401이다.

현재 family/전체 종료 commit 후 session/binding/F15 작업·오류 쿠키를 기존 속성으로 제거하고 다음 익명 bootstrap/로그인이 가능해야 한다. User 잠금 뒤 context DB 잠금을 추가해 역순을 만들지 않는다. 다른 family만 종료하면 현재 쿠키·MFA·기한을 유지한다. authVersion을 올려 현재 family까지 무효화하지 않는다. 전체 종료는 transaction 시점의 모든 세션 종료이며 이후 새 정상 로그인까지 막는 정지가 아니다.

## 오류·호출 제한·UI

기존400/401/403(MFA·Origin/CSRF·상태/제한)/429를 유지하고 프로필 충돌은409 ACCOUNT_PROFILE_CONFLICT다. 조회는 user/IP별15분100회, 프로필/종료 쓰기는 user/IP별15분20회로 합산 제한한다. 기존 F11/F15 인증 예산은 초기화하지 않는다.

화면은 `/account`, 개인정보 안내는 독립 화면 또는 공유 섹션이다. 현재 세션/다른 로그인·최근 발급/활동·기한을 구분하고 실제 기기 식별이라고 설명하지 않는다. 종료 범위 확인, 프로필409/만료/응답 유실, pending/recovery 제한을 처리한다. 응답 유실 시 변경 요청을 자동 재전송하지 않고 조회/재로그인으로 확인한다. actor 교체·이탈 시 abort/generation으로 이전 이름/부서/목록/편집 상태를 폐기한다. 원문 개인정보를 URL/브라우저 저장소/로그/캡처에 남기지 않는다.

## 소유권·검증

root만 이 계약을 수정한다. backend→frontend→QA 직렬 인계, 실제 명령/결과/회차는 qa/reports/F16/runs.md 원본으로 통합한다. 기본 각 동일 범위 최초 포함3회·성공 종료·자동 retry0, 초과는 별도 사용자 승인이다. 기존 정상/서명 전체 반복 없이 profile 동시 편집·family 회전/철회 경합·조회 idle 불연장·타인 ID·지연/계정 전환을 독립 검증한다. 실제 사용자 IntelliJ 수용은 자동 검사와 구분한다.
