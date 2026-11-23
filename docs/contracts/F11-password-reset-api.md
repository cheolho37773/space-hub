# F11 비밀번호 초기화·본인 변경 API 계약

버전 **v1.0 승인 기준** · 2026-11-23 · [PLAN-016](../plans/PLAN-016-F11-password-reset.md) 사용자 승인 범위. 경로·상태·원문 노출·capability는 아래를 공통 계약으로 사용한다. 구현 결과는 계획과 QA 원본에 별도로 기록한다.

## DTO 정합 세부

request는 `{id,status,version,createdAt,decidedAt,issuedAt,expiresAt,target:{id,name,email,status,role},reviewer:{id,name}|null,reason,allowedActions,restrictionCode}`다. allowedActions는 `APPROVE`/`REJECT`/`REISSUE` 배열이며 서버 판정값을 그대로 사용한다. nullable 시각/사유는null로 표현한다. status는 PENDING/ISSUED/EXPIRED/REJECTED/COMPLETED/CANCELLED, 검색 기본값은PENDING이다. cursor는 actor·필터 scope와 결합한서명값이다. history item은 `{id,action,actor:{id,name}|null,createdAt,reason}`이다. 이미 처리한 operationId의409 details는 비밀 없는 현재status/version만 포함한다. 구현자가 내부 DB모델을 응답으로 그대로 노출하지 않는다.

공개 요청의 성공202 경로에는 미등록/제외/중복/계정 한도까지 공통 최소150ms 비동기 응답 floor를 적용해 빠른 반환 분기의 차이를 줄인다. 429/503을 성공202로 숨기지 않는다. 실제 부하·잠금·부분 저장 장애에 따른 지연/선택적503까지 네트워크 시간 동일성을 보장하는 것은 아니며 QA에서 정상 응답 완화와 그 한계를 구분한다.

## 3. 인증 capability·MFA 순서

AuthState에 access=`PASSWORD_CHANGE_ONLY`와 `passwordChangeRequired:boolean`, `passwordChangeExpiresAt:ISO|null`을 추가한다. 정상/익명은false/null이며 구버전 응답의 누락도 엄격한 정상 기본값으로 정규화한다. 알 수 없는access·잘못된 flag/시각 조합은 거절한다.

| 상태 | 허용 | 거절·이동 |
| --- | --- | --- |
| 정상 세션 | 기존 권한+본인 비밀번호 변경 | 기존 상태/역할/MFA 조건 유지 |
| 유효 임시 자격 로그인 | session/me의 제한DTO, logout, password/change | 보호된 일반/관리·본인 가입심사조회/재신청·모든 MFA start/verify/reauth/recover/security 차단 |
| 임시 만료/옛세대 | 없음 | login은 일반 INVALID_CREDENTIALS, 만료 세션은401. 운영자 재발급/요청 안내 |
| 임시값 변경 완료 | 익명/LOGIN 안내 | 이전 임시·일반 세션 전부 철회, 자동 정상 로그인 없음 |
| 새 정상 SUPER_ADMIN 로그인 | 기존F17 경로 | factorNONE은 INITIAL 등록, ACTIVE는 기존verify, RECOVERY_REQUIRED는 기존복구. 새 비밀번호가 MFA 증명을 대신하지 않음 |
| 원래 RECOVERY_ONLY | 기존F17 제한 복구 | password/change·초기화 승인·일반 기능 금지 |

AuthService에 기본 APPLICATION capability 검사와 명시적 SESSION_READ/PASSWORD_CHANGE/LOGOUT 예외를 두고 authenticate와 actorInTransaction에 함께 적용한다. Guard뿐 아니라 직접 인증/tx 검사를 쓰는 MFA·심사·회원/역할 서비스도 확인한다. validMfa/fresh 판정은 제한 세션을 관리 권한으로 인정하지 않는다. 임시 로그인은 MFA proof/recoveryUntil을null로 발급하며 기기/복구 코드를 삭제하지 않는다.

Shell은 PASSWORD_CHANGE_ONLY를 MFA 이동보다 먼저 처리해 강제 변경 화면으로 보낸다. MfaProvider는 제한 모드에서 보안 요약/등록을 자동 호출하지 않는다. 상태 복원 중에는 보호 화면을 먼저 표시하지 않는다. 계정 전환/만료/철회/페이지 이탈 때 입력·일회 비밀번호 원문을 폐기한다. 일반 공개 페이지/헬스는 기존처럼 익명에게도 열리지만 이 경로가 보호 API capability를 부여하지 않는다.

## 4. API·오류·원문 표시 계약

아래가 승인 요청 계약이다. 승인 후 root가 `docs/contracts/F11-password-reset-api.md`로 복사해 고정하고 양쪽 역할에 동일 필드를 인계한다. /api prefix·기존 Cookie/CSRF/Origin·오류 envelope를 재사용한다.

| 메서드/경로 | 요청 | 응답/권한 |
| --- | --- | --- |
| POST /api/auth/password-reset-requests | {email} | 202 {accepted:true}; 익명 또는 세션 CSRF, 회원 존재/제외 사유 비공개 |
| POST /api/admin/password-reset-requests/search | {status,limit?,cursor?} | {items,nextCursor}; 정상 운영자MFA, PII 검색조건은URL에 넣지 않음 |
| GET /api/admin/password-reset-requests/:id | 없음 | {request}; 대상 최소정보/상태/version/allowedActions/restrictionCode, 원문/hash 없음 |
| GET /api/admin/password-reset-requests/:id/history | limit/cursor | {items,nextCursor}; 감사기록, 원문/hash 없음 |
| POST .../:id/approve | {expectedVersion,reason,identityConfirmed:true,operationId:UUID} | commit후 {request,temporaryPassword}; 정상fresh운영자·자기대상금지 |
| POST .../:id/reject | {expectedVersion,reason,operationId:UUID} | {request}; 정상fresh운영자·자기대상금지 |
| POST .../:id/reissue | approve와동일 | commit후 {request,temporaryPassword}; 최신 현재임시자격에만 허용 |
| POST /api/auth/password/change | {currentPassword,newPassword,newPasswordConfirmation} | 200 {changed:true,nextAction:'LOGIN'}+Cookie삭제; 본인 현재값 검증·정상운영자fresh/임시최초변경예외 |

request DTO는 요청id/status/version/createdAt/decidedAt/issuedAt/expiresAt, 대상id/name/email/status/role, 처리자 최소정보·사유·allowedActions/restrictionCode다. 페이지 기본20/최대50, 서버서명 cursor와 동일필터 결합을 재사용한다. 감사이력은 행위/처리자/시각/사유만 반환한다.

오류는 기존400 VALIDATION_FAILED와 PASSWORD_POLICY_FAILED/PASSWORD_CONFIRMATION_MISMATCH,401 INVALID_CREDENTIALS/SESSION_*,403 PASSWORD_CHANGE_REQUIRED/FORBIDDEN/기존MFA오류,404 RESET_REQUEST_NOT_FOUND,409 RESET_REQUEST_CONFLICT/RESET_ALREADY_PROCESSED/SELF_RESET_FORBIDDEN/RESET_TARGET_UNAVAILABLE,429/503이다. 현재 비밀번호 오류의401은 세션 자체 만료와 구분해 표시하고 불필요한 자동 재로그인을 유발하지 않게 한다. 모든 민감 요청의 자동 retry는 끈다.

임시 원문은 **승인/재발급 commit에 성공한 그 응답에서만** 승인한 운영자에게 반환한다. no-store/no-cache·원문 body/오류/요청 로그 제외·localStorage/sessionStorage 미저장·닫기/이탈/계정 전환 때 메모리 폐기를 적용한다. 사용자 클릭의 표시/복사만 제공하고 OS 클립보드를 자동 읽지 않는다. 일회 원문은 `.env` 설정값이 아니라 런타임 사용자 비밀이므로 hash만 DB에 둔다.

응답 유실 후 같은 operationId를 재전송하면 새 임시값이나 원문을 돌려주지 않고409와 비밀 없는 현재상태만 제공한다. operationId는 actor+id의 UNIQUE 감사키로 기록한다. UI는 GET 상태 확인 후 사람이 별도 재발급을 선택하게 한다. 이미 정상 비밀번호로 바뀐 계정은 과거 요청에서 재발급할 수 없다. QR/OTP/임시 비밀번호/실계정 자료를 캡처·트레이스·채팅에 넣지 않는다.

