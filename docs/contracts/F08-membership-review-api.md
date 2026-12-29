# F08 가입 심사·재신청 API 계약

버전 **v1.0** · 2026-11-19 KST · [PLAN-011](../plans/PLAN-011-F08-membership-review.md) 사용자 승인, 구현 진행 중.

## 공통·DTO

기존 F06/F17 로그인/세션·쿠키/Origin/CSRF·requestId/고정오류를 재사용한다. 관리 조회는 ACTIVE/SUPER_ADMIN+유효MFA, 결정은 추가로 fresh5분 필요. 요청 Guard와 같은 transaction의 최신 actor/대상 검증을 함께 적용한다. 일반/미승인/복구 세션은 관리 API에 접근할 수 없다. 본인 조회/재신청은 서버 세션 actor만 사용하고 요청 userId로 대상을 바꾸지 않는다.

모든 F08 응답은 no-store(파서/미등록 경로 오류 포함). request log에는 고정 route pattern만, 본문/이메일·이름·부서·사유·실제 id/검색값을 반사하지 않는다. 응답에 ORM 객체·User.authVersion·credential/MFA/세션 내부 정보는 넣지 않는다.

Application 공통 필드:

- `id`, `round`, `version`, `status: PENDING|APPROVED|REJECTED`, `source: DIRECT_SIGNUP|RESUBMISSION|LEGACY_IMPORT`.
- `snapshot: { name, department: string|null }`, `submittedAt: UTC ISO|null`, `importedAt: UTC ISO|null`, `sortAt: UTC ISO`(submittedAt 또는 importedAt).
- `reviewedAt: UTC ISO|null`, `rejectionReason: string|null`, `legacyDecisionUnknown: boolean`.
- AdminApplication만 `applicant: { id, email, memberStatus }`, `reviewer: { id, name }|null`, `canReview: boolean`을 추가한다. canReview는 현재 차수/상태에 대한 표시이고 FreshGuard를 대체하지 않는다.
- SelfApplication에는 처리자 id/name/email을 넣지 않는다. legacy 미상은 실제 미상 필드를 null로 유지하고 표시한다.
- 운영자 목록에서는 공통 DTO 형태를 유지하되 `rejectionReason`은 항상 null이다. 실제 사유는 권한이 있는 상세·이력 응답에서만 제공한다.

목록은 `{ items: Application[], nextCursor: string|null }`, 상세는 `{ application: AdminApplication }`. cursor는 sortAt/id/status 경계를 담은 불투명 페이지 값이고 인증 토큰이 아니다. 디코드/타입/길이·해당 필터를 검증한다. sortAt DESC/id DESC, limit 기본20/최대50·양의정수. 본인 history는 cursor를 조작해도 반드시 같은 actor로 필터한다.

## 관리 API

prefix `/api/admin/membership-applications`.

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET `/` | query status(PENDING기본/APPROVED/REJECTED), limit?, cursor?만 | 200 `{ items: AdminApplication[], nextCursor }` |
| GET `/:id` | UUID id | 200 `{ application: AdminApplication }` |
| GET `/:id/history` | UUID id, limit?/cursor? | 200 같은 회원의 차수별 `{ items: AdminApplication[], nextCursor }` |
| POST `/:id/approve` | `{ expectedVersion: integer }` | 200 `{ application: AdminApplication, memberStatus: "ACTIVE" }` |
| POST `/:id/reject` | `{ expectedVersion: integer, reason: string }` | 200 `{ application: AdminApplication, memberStatus: "REJECTED" }` |

reason은 trim/CRLF→LF 후 Unicode code point1~500, NUL/제어문자 거절(LF 허용), 평문이다. 승인 요청에 reason/role/status/userId를 넣지 않는다. 현재 MEMBER/PENDING의 최신 차수와 version만 변경하며 본인 심사·처리 완료·과거 차수는409. 처리자/시각/역할/전이는 서버 결정, 대상 세션은 철회한다. 사유는 applicant 본인과 심사 운영자에게만 공개한다.

## 본인 API

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET `/api/membership/application` | 본문/userId없음 | 200 `{ memberStatus, current: SelfApplication|null, canResubmit: boolean }` |
| GET `/api/membership/application/history` | limit?/cursor?만 | 200 `{ items: SelfApplication[], nextCursor }` |
| POST `/api/membership/application/resubmit` | `{ applicationId: UUID, expectedVersion: integer, name: string, department?: string }` | 200 `{ status: "PENDING", applicationId, round, version: 1, nextAction: "LOGIN" }`, commit 후 현재 Cookie 제거 |

재신청은 유효 로그인한 본인 REJECTED 최신 차수만 허용한다. 이름/부서는 기존 member-policy, 선택 부서의 공백은 생략. 이메일/비밀번호를 받거나 바꾸지 않고 과거 사유/snapshot/처리 이력을 유지한다. User 변경·새 round·감사·세션 철회가 원자적이다. 별도 업무상 횟수/대기 제한은 없고 기술적 제한만 적용한다. ACTIVE/최초 운영자 등 심사 대상이 아닌 기존회원은 current=null일 수 있으나 PENDING/REJECTED의 필수 이력 누락을 가짜 정상으로 숨기지 않는다.

## 오류·보안·재시도

기존 `{ error: { code, message, details? }, requestId }`. 고정 메시지/허용 필드명만 사용한다.

| HTTP | code |
| --- | --- |
| 400 | VALIDATION_FAILED/INVALID_JSON, 입력 추가키/배열/객체·잘못된 cursor/limit/status/UUID/version/reason |
| 401 | 기존 SESSION_* / INVALID_CREDENTIALS |
| 403 | FORBIDDEN/MFA_REQUIRED/MFA_FRESH_REQUIRED/MFA_RECOVERY_RESTRICTED/CSRF_INVALID/ORIGIN_FORBIDDEN |
| 404 | APPLICATION_NOT_FOUND, 권한 밖/없는 신청 상세 |
| 409 | APPLICATION_CONFLICT(차수/version/동시결정), APPLICATION_STATE_INVALID(허용되지 않은 전이) |
| 429 | AUTH_RATE_LIMITED + 정수 Retry-After |
| 503 | SERVICE_NOT_READY, DB/감사 기반 장애 |

각 변경은 CSRF/정확한 Origin을 확인한다. 재신청은 member3/IP30회/15분, 심사 변경은 운영자100회/15분의 분리 목적 HMAC counter를 사용한다. 현재 로그인/가입/MFA quota를 변경하지 않는다. 카운터는 DB 원자 예약, DB 장애 시 무제한 fallback이 없다.

클라이언트는 credentials/no-store/abort·계정별 세대를 적용하고 다른 회원/이전 차수의 늦은 응답을 폐기한다. 변경 POST 자동 재시도0,409는 최신 상태 확인 후 사용자 재결정,503/네트워크/응답 유실을 성공으로 숨기지 않는다. 재신청과 심사 상태 전이 후 기존 세션이 무효화되므로 해당 회원은 재로그인한다. 사유/이메일/비밀번호를 URL·history state·브라우저 영속 저장소·콘솔/HAR/민감스크린샷에 남기지 않는다.

이메일 소유 검증/Slack 발송/최종 개인정보 보존·처리방침은 이번 계약의 완료 범위가 아니다. 이관 데이터는 unknown 사유/처리자/시각을 생성하지 않으며 로컬 합성자료로 검증한다.
