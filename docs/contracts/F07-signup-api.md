# F07 직접 가입 API 계약

버전 **v1.0 승인 기준** · 2026-11-18 KST · [PLAN-008](../plans/PLAN-008-F07-direct-signup-pending.md)과 함께 승인됨. 구현·독립 자동 QA·dev/test 반영·사용자 IntelliJ 확인 완료. F06 계약을 대체하지 않으며 상세 판정은 [QA 기록](../../qa/reports/F07/runs.md)을 따른다.

## 경로·권한

`POST /api/auth/signup`, 익명 가입만 허용. F06 GET `/api/auth/session`으로 준비한 익명 CSRF Cookie와 X-CSRF-Token, 정확한 target Origin 필수. 유효 로그인 세션의 요청은409 SIGNUP_NOT_ALLOWED로 차단하며 기존 세션/계정은 유지한다. dev5173→API3000, test5174→API3001 프록시·target 쿠키 분리·no-store·안전 requestId 규칙을 유지한다.

## 요청

| 필드 | 규칙 |
| --- | --- |
| email | 필수 string, F05 trim/lowercase·최대254자·기존 ASCII 이메일 형식 |
| password | 필수 string, Unicode code point15~128·기존1024byte/NUL 제한·잘못된 surrogate 거절, 원문 보존·로컬 흔한 비밀번호 목록 차단 |
| name | 필수 string, trim 후1~100 UTF-16 code unit·제어문자 거절 |
| department | 선택 string, 미입력/공백은 생략, 입력 시 이름과 같은 길이/제어문자 규칙 |
| noticeVersion | 필수 literal `local-signup-v1`, 서버의 로컬 검증용 안내 버전 |

JSON object만 허용, 추가 키/role/status/비밀번호 확인 필드는 거절한다. 비밀번호 확인은 UI에서만 사용한다. 이메일 소유 인증·회사 도메인 제한·최종 법적 동의를 이 요청으로 구현했다고 표시하지 않는다.

## 성공

201 JSON: `{ "status": "PENDING", "nextAction": "LOGIN" }`.

User·PasswordCredential·MemberSecurityEvent를 단일 transaction으로 생성한 뒤 응답한다. MEMBER 역할은 서버가 고정한다. Session Cookie 발급·자동 로그인·기존 세션 철회 없음. id/email/name/department/password/hash/event 원문은 응답하지 않는다. 사용자가 별도 F06 로그인 후 SELF_ONLY 본인 상태를 확인한다.

이벤트는 MEMBER_CREATED/actor없음/reasonCode `DIRECT_SIGNUP_LOCAL_V1`과 생성 시각으로 로컬 고지 버전을 연결한다. 법적 동의 완료 이력이 아니다.

## 오류·호출 제한

기존 `{ error: { code, message, details? }, requestId }` 형식. 고정 메시지/허용 필드명만 제공하고 제출 값·DB 예외·금지 비밀번호를 반사하지 않는다.

| HTTP | code·의미 |
| --- | --- |
| 400 | VALIDATION_FAILED / INVALID_JSON / PASSWORD_POLICY_FAILED / NOTICE_VERSION_MISMATCH |
| 401 | SESSION_INVALID 등 F06 비정상 Cookie 거절 규칙 |
| 403 | ORIGIN_FORBIDDEN / CSRF_INVALID |
| 409 | SIGNUP_UNAVAILABLE(정규화 이메일 중복 포함, 기존 상태/역할/인증수단 비공개), SIGNUP_NOT_ALLOWED(현재 로그인됨) |
| 413 | PAYLOAD_TOO_LARGE, 기존 body 상한 유지 |
| 429 | AUTH_RATE_LIMITED + 정수초 Retry-After |
| 503 | SERVICE_NOT_READY, DB/해시 기반 장애 |

별도 이메일 존재 확인 API는 제공하지 않는다. 409로 중복 가능성은 추정될 수 있어 공개 전 추가 검토한다. 재신청·기존 계정 덮어쓰기·동일 비밀번호인지 확인하는 분기는 없다.

가입 HMAC domain은 signup-email/signup-ip, 각각3/10회·고정15분 창, 성공해도 초기화 없음. 기존 login 제한과 분리, 해시 전에 원자 예약·DB장애 시 차단. 개인정보 원문을 제한 key로 저장하지 않는다.

## 클라이언트

동일 출처/credentials/no-store/AbortSignal과 F06의 고정 오류 매핑을 재사용한다. 비밀번호 자동 재전송/주기 재시도 없음. CSRF 실패 뒤 readonly 재준비만 수행하고 사용자가 다시 제출한다. 로그인·로그아웃 등 계정 상태 변경 때 진행 중 가입 UI 요청을 취소하고 늦은 응답을 폐기한다. 네트워크 실패를 접수 성공으로 표시하지 않는다. 서버 commit 뒤 응답 유실이면 재제출이409일 수 있어 로그인 안내를 제공하고 자동 재신청하지 않는다.

고지/정책·필드 기준은 [PLAN-008](../plans/PLAN-008-F07-direct-signup-pending.md)의 로컬 검증 범위다. 최종 처리방침/메일 인증/외부 서비스는 이번 계약의 완료 범위가 아니다.
