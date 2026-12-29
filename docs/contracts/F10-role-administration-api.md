# F10 운영자 권한 지정·회수 API 계약

버전 **v1.0** · 2026-11-19 KST · [PLAN-013](../plans/PLAN-013-F10-role-administration.md) 사용자 전체 승인·구현/QA/사용자 확인 완료. [F09 계약](F09-member-administration-api.md)의 검색/상태 전이를 유지한다.

## 권한·공통 형식

prefix `/api/admin/members`. 조회는 ACTIVE/SUPER_ADMIN+유효 MFA, 변경은 최근5분 추가 인증. Origin/CSRF·최신 actor/세션/version 검증·모든 응답 no-store(오류 포함)·고정 로그/requestId/오류 envelope를 재사용한다. 권한 이력 GET는 읽기 전용·유휴 만료 연장 없음. 기존 AuthState/로그인 응답·MFA API는 변경하지 않는다.

`MemberDetail`은 F09 기존 필드에 다음을 추가한다.

- `allowedRoleChanges: ('MEMBER'|'SUPER_ADMIN')[]`: 현재 대상이 ACTIVE·다른 회원이고 보호 조건을 만족할 때 다른 역할1개, 아니면 빈 배열.
- `roleRestrictionCode: string|null`: SELF_ROLE_CHANGE_FORBIDDEN/LAST_ADMIN_PROTECTED/MEMBER_STATE_INVALID/ADMIN_LOGIN_METHOD_UNSUPPORTED 또는 null. 실행 권한이나 fresh 검사를 대체하지 않는 UI 안내다.

`RoleHistoryItem`: `{ id, action:'GRANTED'|'REVOKED', previousRole, nextRole, memberStatusAtChange:'ACTIVE', previousVersion, nextVersion, reason, actor:{id,name}, createdAt:UTC ISO }`. credential/MFA/세션/authVersion·기존 민감/보안 event payload는 반환하지 않는다. statusVersion은 충돌 확인용이며 사용자 화면에 표시하지 않는다.

## 경로·입력·성공

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET `/:id` | 기존 UUID·body/query 없음 | 기존200 `{ member: MemberDetail }`, 역할 가능 목록/차단 사유 추가 |
| GET `/:id/role-history` | UUID·limit?/cursor?만·body 없음 | 200 `{ items: RoleHistoryItem[], nextCursor: string\|null }` |
| POST `/:id/role` | `{ expectedVersion: positive integer, role:'MEMBER'\|'SUPER_ADMIN', reason:string }`·query 없음 | 200 `{ member: MemberDetail }` |

이력 순서는 createdAt DESC/id DESC·limit 기본20/최대50. cursor는 actor/subject·페이지 경계에 결합하고 원문 개인정보 없이 타입/길이/필터를 검증한다. 미존재 회원404, 이력 없는 기존 역할은 items=[]이며 가짜 event를 만들지 않는다.

사유는 F08/F09 검증 규칙 재사용: trim·CRLF→LF, Unicode code point1~500·LF 외 제어문자/잘못된 surrogate 거절·평문. 요청 추가키/배열/객체·잘못된 role/version/UUID/cursor/limit 거절. buildingIds/BUILDING_ADMIN/sensitiveAccess/permission flag·actor/시각/status/email/password는 받지 않는다.

대상은 다른 ACTIVE 회원, 현재와 다른 역할만 허용. PENDING/REJECTED/SUSPENDED/WITHDRAWN은409. 운영자 지정 시 현재 지원하는 직접 로그인 credential의 존재만 확인하며 없으면 ADMIN_LOGIN_METHOD_UNSUPPORTED로 차단한다. Google 전용 계정의 운영자 MFA 연결/비밀번호 생성은 이번 범위가 아니다. User.role 변경→기존 DB trigger의 statusVersion/authVersion 증가→역할 event→모든 subject 세션 철회는 F09와 동일한 직렬 advisory lock/정렬 User·MFA·Session 잠금 안에서 원자 처리한다. 본인 역할 변경 금지·변경 후 ACTIVE/SUPER_ADMIN 최소1명. 감사 실패는 rollback. 상태·credential/MFA는 변경하지 않는다.

지정/회수 후 대상의 옛 쿠키는 재사용할 수 없다. 새 운영자는 새 로그인 후 factor 없음이면 F17 등록, 있으면 F17 검증을 완료해야 관리 API를 사용할 수 있다. 회수 후 새 일반 세션은 관리 API403. 자동 MFA 인증/등록·기존 요소 삭제·자격 초기화 없음. 전체 운영자 역할은 회사 전체 관리 범위이며 민감 정보 예외 열람 권한을 포함하지 않는다.

## 오류·재시도·한도

기존 `{ error:{code,message,details?},requestId }`의 고정 메시지만 반환한다.

| HTTP | code |
| --- | --- |
| 400 | VALIDATION_FAILED/INVALID_JSON |
| 401 | 기존 SESSION_* / INVALID_CREDENTIALS |
| 403 | FORBIDDEN/MFA_REQUIRED/MFA_FRESH_REQUIRED/MFA_RECOVERY_RESTRICTED/ORIGIN_FORBIDDEN/CSRF_INVALID |
| 404 | MEMBER_NOT_FOUND |
| 409 | MEMBER_ROLE_CONFLICT(버전·현재와 동일 역할), MEMBER_STATE_INVALID, SELF_ROLE_CHANGE_FORBIDDEN, LAST_ADMIN_PROTECTED, ADMIN_LOGIN_METHOD_UNSUPPORTED |
| 429 | AUTH_RATE_LIMITED + 정수 Retry-After |
| 503 | SERVICE_NOT_READY |

역할 변경 운영자100회/고정15분·분리 HMAC 목적·DB 원자 예약/장애 실패 안전. F09 search/status/login/MFA quota는 변경하지 않는다. body/사유/PII·쿠키/비밀을 로그·URL/history·local/sessionStorage·콘솔/HAR에 저장하지 않는다.

클라이언트는 기존 plain transport·credentials/no-store·abort/계정 세대 검사를 사용한다. 409·응답 유실은 최신 GET 후 사용자 재결정, POST 자동 재전송0. fresh 만료는 F17 안내만 하고 역할 변경을 자동 제출하지 않는다. 버튼/메뉴 표시를 서버 권한 검사로 대신하지 않으며, 다른 계정의 늦은 응답을 폐기한다.
