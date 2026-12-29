# F09 회원 관리 API 계약

버전 **v1.0** · 2026-11-19 KST · [PLAN-012](../plans/PLAN-012-F09-member-administration.md) 사용자 전체 승인·구현/QA/사용자 확인 완료.

## 권한·공통 DTO

prefix `/api/admin/members`. 조회는 ACTIVE/SUPER_ADMIN+유효 MFA, 상태 변경은 최근5분 추가 인증 필요. 기존 Origin/CSRF/세션·고정 오류/requestId·서버 최신 actor 검사를 재사용한다. 검색은 읽기 전용 POST이지만 Origin/CSRF 필수·유휴 만료 연장 없음. GET은 본문을 받지 않고 UUID/허용 query만 받는다. 상태 변경 POST는 query를 받지 않는다. 모든 응답(오류 포함) no-store, body/q/사유·실제 URL/쿠키/ORM 원문 로그0.

`MemberSummary`: `{ id, email, name, department: string|null, status, role, createdAt: UTC ISO, statusVersion: positive integer }`. 상태/역할은 기존 enum, authVersion/credential/MFA/세션은 제외한다.

`MemberDetail`: MemberSummary + `allowedActions: ('SUSPEND'|'REACTIVATE')[]`, `restrictionCode: string|null`, `suspensionOrigin: 'F09'|'UNKNOWN'|'NOT_SUSPENDED'`. UI 안내용이며 실행 시점 서버 검사를 대체하지 않는다. 사유는 history에만 포함한다.

`StatusHistoryItem`: `{ id, action:'SUSPENDED'|'REACTIVATED', previousStatus, nextStatus, previousVersion, nextVersion, reason, actor:{id,name}, createdAt }`. 다른 보안/심사 이력·로그인 기기·연락처를 섞지 않는다. 기존 출처 미상 정지는 가짜 history를 만들지 않는다.

## 경로

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| POST `/search` | `{ q?: string, status?: MemberStatus\|'ALL', role?: MemberRole\|'ALL', limit?: integer, cursor?: string }` | 200 `{ items: MemberSummary[], nextCursor: string\|null }` |
| GET `/:id` | UUID, query 없음 | 200 `{ member: MemberDetail }` |
| GET `/:id/status-history` | UUID, limit?/cursor? | 200 `{ items: StatusHistoryItem[], nextCursor: string\|null, originKnown: boolean }` |
| POST `/:id/suspend` | `{ expectedVersion: positive integer, reason: string }` | 200 `{ member: MemberDetail }`, ACTIVE→SUSPENDED |
| POST `/:id/reactivate` | 위와 같음 | 200 `{ member: MemberDetail }`, SUSPENDED→ACTIVE |

q 생략/trim 후 빈 값은 전체 목록, 비어 있지 않으면2~254 Unicode code point·제어문자 거절. 검색어는 body에만 두고 이름/이메일/부서의 대소문자 무시 리터럴 부분 일치를 사용한다. `%`/`_`를 SQL wildcard로 해석하지 않는다. 목록 순서는 createdAt DESC/id DESC·limit 기본20/최대50. cursor는 검색어 HMAC/필터에 결합된 불투명 값이며 길이/타입/경계를 검증하고 개인정보 원문을 넣지 않는다. 다른 조건의 cursor는 거절한다. query/body 추가키·배열/객체·잘못된 UUID/status/role/limit/version을 거절한다.

사유는 trim/CRLF→LF 후1~500 Unicode code point·LF 외 제어문자/잘못된 surrogate 거절·평문이다. status/role/email/password/userId/actor/time를 body로 받지 않는다. `statusVersion`은 인증용 값이 아니며 상태/역할 변경 때 증가한다. 오래된 화면/중복 전이는409, 자동 POST retry0.

본인 정지 금지·처리 후 ACTIVE/SUPER_ADMIN 최소1명 유지. 정지 출처를 확인할 수 없는 기존 SUSPENDED는 재활성화 차단. 재활성화는 원래 role/credential/MFA 유지·가입 재심사 없음·모든 옛 세션 무효/새 로그인 필요. PENDING/REJECTED/WITHDRAWN은 이 전이로 승인/복원하지 않는다.

## 오류·클라이언트 처리

기존 `{ error:{ code,message,details? }, requestId }`와 고정 문구를 사용한다.

| HTTP | code·의미 |
| --- | --- |
| 400 | VALIDATION_FAILED/INVALID_JSON, 잘못된 입력/추가키 |
| 401 | 기존 SESSION_* / INVALID_CREDENTIALS |
| 403 | FORBIDDEN/MFA_REQUIRED/MFA_FRESH_REQUIRED/MFA_RECOVERY_RESTRICTED/ORIGIN_FORBIDDEN/CSRF_INVALID |
| 404 | MEMBER_NOT_FOUND |
| 409 | MEMBER_STATUS_CONFLICT(버전/중복), MEMBER_STATE_INVALID(전이 불가), SELF_SUSPENSION_FORBIDDEN, LAST_ADMIN_PROTECTED, STATUS_ORIGIN_UNKNOWN |
| 429 | AUTH_RATE_LIMITED + 정수 Retry-After |
| 503 | SERVICE_NOT_READY, DB/감사 기반 장애 |

`restrictionCode`는 위 변경 차단 code 또는 null, allowedActions는 현재 상태·대상·actor 기준으로 계산한다. UI는 숨겨진 버튼을 권한 통제로 간주하지 않는다. 409 후 최신 GET만 수행하고 사용자 재결정, MFA 만료 후 F17 재인증 안내·자동 변경 재전송0. 실패/응답 유실을 성공으로 표시하지 않는다.

검색60/상태변경100회·각 운영자15분 창·서로 다른 HMAC 목적·기존 quota 변경0. DB 장애 시 무제한 fallback 없음. 프론트엔드는 credentials/same-origin·no-store·abort/계정 세대 검사를 재사용하고 늦은 다른 회원 응답을 폐기한다. 검색/사유/프로필을 URL/history/local/sessionStorage/콘솔/HAR에 넣지 않는다.

예약 영향 조회·자동 취소/Slack/메일은 이 API에 없다. Q-14는 자동 취소 없이 운영자 영향 확인/처리로 확정하고 F33에서 연결한다. 아직 예약 기능이 없으므로 목록0건/처리완료라는 가짜 응답을 제공하지 않는다.
