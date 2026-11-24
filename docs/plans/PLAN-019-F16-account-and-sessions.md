# PLAN-019 — F16 내 계정·개인정보·세션 관리

버전 **v1.2** · 작성일·완료일 **2026-11-24 KST** · 작성자 orchestrator · 상태 **COMPLETED**

## 최신 판정

2026-11-24 사용자 **“확인 하였습니다.”**를 직전 F16 IntelliJ 수동 확인 안내에 대한 수용 완료로 기록했다. AC10을 사용자 보고 근거로 PASS 처리하고 F16 전체 완료로 반영한다. 실제 사용자 화면을 에이전트가 직접 관측·자동 검증했다는 의미로 확대하지 않는다. 아래 단계별 대기 표현은 진행 당시 이력이다.

구현·독립 자동/시각 QA·test/dev 보존 적용을 마쳤다. backend generate/build/선택3개/test migration/최소 HTTP, frontend type/선택11개/build는 각각 최초1회 PASS다. 독립 API profile/actors/families3그룹과 UI workflow/errors/late 동작도 최초 통과했다. 첫 PNG에서 발견한 기본정보 grid 시각 결함은 account 전용 CSS만 수정한 뒤 레이아웃 영향 누적2회차에 PASS했다. 기존 동작/API/type/build는 반복하지 않았고 최초 실패 PNG와 수정 후 PNG를 보존했다. [QA 원본](../../qa/reports/F16/runs.md)을 실행·회차·한계의 단일 근거로 유지한다.

dev는 `node scripts/f16-migration-check.mjs dev` 최초1회 PASS/exit0(2026-11-24T05:58:32.285Z). 기존 계정/두 버전·credential/Google identity/MFA/세션·심사/이력·권한/CHECK/F01F02/bootstrap을 보존하고 profileVersion=1·familyId=기존 row.id·AccountEvent0을 확인했다. dev probe는 실행하지 않았다. 사용자3000/9229 listener 없음·임의 종료0, 소유 API3001/PID11971(부모11969)·웹5174/PID18982는 담당자가 종료했다. 기존 비밀/Google 설정을 변경하지 않았다.

AC01~10 PASS로 구현·독립 QA·test/dev 적용·사용자 수용을 모두 마쳤다. [상세 수동 절차](../f16-intellij-check.md)의 사용자 확인은 보고 근거로 구분한다. 에이전트는 Git stage/commit/push를 실행하지 않았고 사용자 staged 변경도 보존했다. UI01/OPS04 별도 대기는 유지한다. 정량 사용량은 기존 계측 경계 충돌로 집계 불가이며 실행 근거에 따른 정성 분석과 [grid 예방 교훈](../lessons-learned.md#f16-dl-grid-01-공통-스타일을-재사용할-때-직접-자식-구조-확인)을 남겼다.

승인 기록: 2026-11-24 사용자 **“PLAN-019 v1.2 승인 합니다.”**를 수신해 v1.2 전체 구현·기본 한도 내 검증·test/dev 보존 적용을 시작한다. 아래 미승인 표현은 초안 작성 당시 이력이다. Git commit/push·공개 배포·QA 초과 승인은 포함하지 않는다. 공통 계약은 [F16 API](../contracts/F16-account-api.md)로 고정한다. OPS04/start는 있고 finish는 없는 기존 충돌을 확인했으므로 독립 정량 계측은 하지 않고 로컬 정성 분석으로 구분한다.

## 1. 승인 상태·목표

backend 인계: [실제 DTO·검증·fixture](../../backend/docs/f16-account.md)에 따라 generate/build/선택3개/test migration/최소 실제 HTTP가 각각 최초1회 PASS했다. 신규 프로필 버전·기존 세션 family backfill/인증·데이터/권한 보존, no-op/충돌, 현재·전체 종료 쿠키 정리와 Google MFA 회전의 family/인증수단/최초 절대 기한 보존을 확인했다. source/dist를 동결하고 frontend로 직렬 인계했다. dev 적용과 독립 QA·사용자 수용은 아직 남아 있다.

frontend는 type/선택11건/build가 각각 최초1회 PASS한 상태에서 코드를 동결했다. backend 정적 QA 사전 검토에서도 확정 결함은 발견되지 않았다. 독립 QA에 API 경계·동시성 검증을 인계했고 실제 화면 인계·브라우저 검증·dev 적용·사용자 수용은 남아 있다. 위 결과의 재실행은 요청하지 않았다.

독립 API profile/actors/families 세 그룹은 각각 최초1회 PASS·소유 fixture cleanup/baseline PASS다. 동시 PATCH1승자·최종 상태/권한/만료/철회/제한 검사·MFA 회전/종료·새 로그인/전체 종료의 경합을 추가 검증했다. 특정 PG 잠금 순서를 직접 관측한 범위와 요청 게이트/동시 실행의 결과 불변식은 QA 원본에서 구분한다. 수동 절차는 [IntelliJ 확인 안내](../f16-intellij-check.md)를 따른다.

독립 UI 최초 실행의 workflow/errors/late는 PASS였으나 PNG 검토에서 기본정보의 label/value가 좁은 열로 배치되는 AC09 시각 결함을 발견했다. 공통 dl grid와 직접 자식 div 구조의 불일치가 원인이며 frontend 전용 CSS 최소 보완 후 레이아웃 영향만 누적2회차로 확인한다. 기존 자동 동작/API·type/build는 반복하지 않고 최초 시각 실패를 원본에 유지한다.

사용자 “다음 단계 진행해줘.”에 따라 [F16 체크리스트](../11-implementation-checklist.md#f16-내-계정개인정보세션-관리)를 계획한다. 선행 F11·F15와 운영자 MFA인 F17은 완료했다. **이 계획의 구현 승인은 아직 없다.** 문서·코드 조회와 기존 backend 담당자의 읽기 전용 검토만 수행했으며 코드/테스트/실행 설정 작성·설치·서비스 실행·DB 변경은 하지 않았다.

목표는 본인이 이름·부서를 관리하고 로그인 세션을 조회·종료하는 화면을 제공하는 것이다. F11 비밀번호 변경, F15 로그인 수단, F17 MFA를 내 계정에서 연결해 중복 구현을 피한다. [계획 Workflow](../../workflows/plan-feature.md)·[계획 양식](../implementation-plan-template.md)과 [보안 기준](../09-privacy-and-security.md)을 따른다. 승인 후 구현·QA Workflow를 적용한다.

## 2. 정책·범위

| 항목 | 상태 | 이번 처리 |
| --- | --- | --- |
| 이메일 | 사용자 확정 | 가입 후 서비스 이메일 변경 불가. 회원·운영자 모두 조회만 제공하며 고도화에도 변경 기능 도입 안 함. 직접 로그인 ID·Google 연결 이메일 정책 유지 |
| 기본정보 | 사용자 확정 | ACTIVE 본인의 이름·부서 수정 허용. 가입 대기·반려 회원은 기존 상태 확인·재신청 절차 유지 |
| 문의 창구 | 사용자 보류 | F16에서 문의 문구·연락처·문의 링크/접수 기능을 제공하지 않음. 사용자가 재개할 때 별도 결정 |
| 정보 수정 인증 | 승인 요청안 | 이름·부서는 유효 세션+Origin/CSRF로 수정. 운영자 쓰기에는 기존 fresh MFA 추가 적용. 이름/부서 변경만으로 전체 로그아웃·가입 재심사·인증 버전 증가는 하지 않음 |
| 중요 변경 재인증 | 기존 확정 유지 | 비밀번호·로그인 수단·MFA 변경은 기존 F11/F15/F17의 재인증 절차 그대로 연결. F15 증명을 프로필/세션 API에 전용하지 않음 |
| 세션 관리 | 승인 요청안 | ACTIVE 본인의 유효 로그인 목록, 선택 로그인 종료·현재를 제외한 모두 종료·현재 포함 모두 종료. 개별 기기를 식별했다고 표현하지 않음 |
| 종료 인증 | 승인 요청안 | 본인의 유효 세션+Origin/CSRF로 방어적 종료 허용. 운영자는 기존 fresh MFA 적용. 일반 회원에게 종료만을 위한 새 비밀번호/Google 재인증 절차는 추가하지 않음 |
| 제한 상태 | 승인 요청안 | PENDING/REJECTED·RECOVERY_ONLY·PASSWORD_CHANGE_ONLY는 상세 계정/세션 관리 차단. 기존 현재 로그아웃·복구·최초 변경 경로와 개인정보 안내는 유지. 정지/탈퇴는 기존 세션 차단 유지 |
| 개인정보 안내 | 승인 요청안 | 기존 로컬 가입 안내를 바탕으로 안내 화면 제공. 문의 창구는 제외하며 최종 회사 처리방침·법적 동의/처리 근거·보존 기간이 확정됐다고 표시하지 않음 |

사용자는 이름·부서 수정을 선택하고 이메일에 대해 “추후에도 이메일 주소는 변경하지 못하도록 하겠다. 참고해줘.”로 최종 확정했다. 이후 “기획서에 문의창구는 우선 보류하겠다.”에 따라 앞선 운영자 문의 안내 선택도 보류로 대체한다. 나머지 승인 요청안은 이 계획 전체 승인 시 채택한다.

제외: 이메일 변경/메일 발송·소유 검증, 회원 탈퇴·데이터 내보내기/파기 구현, 관리자에 의한 타인 프로필 편집, 사진/전화번호/추가 개인정보 수집, IP/브라우저 지문·기기명 수집, 새 OAuth 제공자, Slack 통지, 공개 배포. 이메일 변경은 후속 구현 목록에서도 제외하며 UI/API에서 변경 입력을 받지 않는다. Q-04의 가입 이메일 소유 검증과 H10의 비밀번호 복구 메일 과제는 별도 유지한다. Google 수단 연결·해제·제공자 이메일 변경으로 서비스 이메일을 수정하지 않는다.

## 3. 현재 코드·설계 근거

문의 창구·개인정보 요청 접수는 이번 범위에서 보류한다. 기존 F11의 운영자 승인형 비밀번호 초기화 절차는 일반 문의 창구와 별개로 유지한다.

- User는 name/department·updatedAt을 보유한다. 이름·부서 변경은 기존 authVersion/statusVersion 증가 대상이 아니므로 해당 버전을 임의 증가시키지 않는다. 이름/부서 정규화는 기존 member-policy의 길이·trim·제어문자 규칙을 재사용한다.
- Session은 id·createdAt·lastSeenAt·절대/유휴 만료·인증수단을 보유한다. **MFA 회전 시 id와 createdAt이 바뀐다.** 행 ID를 그대로 종료 대상으로 쓰면 조회 이후 회전한 로그인이 남을 수 있으므로 안정적인 로그인 묶음 ID가 필요하다.
- 기존 SessionGuard는 활동 시각을 갱신한다. 계정/세션 조회는 authenticate(false)·transaction actor 검증을 사용해 조회만으로 유휴 기한을 연장하지 않는다.
- 기존 F11/F15 변경 성공은 전체 철회 및 session/binding 쿠키 제거, F17 회전은 인증수단·최초 절대 기한을 보존한다. 이 수명주기를 유지한다. 기존 처리방침 안내는 로컬 검증용이며 최종 회사 정책이 아니다.

## 4. 백엔드·데이터·동시성

### 기본정보

`account` controller/service/policy를 auth 영역에 분리하고 본인 User는 서버 세션에서 결정한다. 이름은 필수 최대100자, 부서는 선택 최대100자·빈 값은 null로 정규화한다. body allowlist는 name/department/expectedVersion만이며 email/role/status/userId/password/로그인 수단은 거절한다.

동시 편집 덮어쓰기를 막기 위해 User.profileVersion 정수 기본1을 추가한다. name/department가 실제 변경될 때만 BEFORE UPDATE trigger로 정확히1 증가시킨다. 기존 F08 재신청 등의 정상 변경도 이 버전을 따라가되 기존 인증/상태 버전 trigger는 유지한다. 승인/반려의 과거 신청 snapshot·이력을 현재 이름으로 다시 쓰지 않는다. 동일 값 저장은 버전/이력을 추가하지 않는 no-op으로 처리한다.

최종 transaction에서 User → MFA → 정렬된 해당 User의 Session 순서로 잠근 뒤 현재 actor/상태/역할·제한 capability와 expectedVersion을 다시 확인한다. 버전 충돌은409로 최신값 확인을 안내한다. 성공 후 본인 AuthState를 새로 읽어 헤더/계정 화면의 이름을 갱신하되 세션·MFA·절대/유휴 기한을 늘리지 않는다.

### 로그인 묶음과 종료

Session에 familyId(UUID)를 추가한다. 기존 행은 각 행 id를 familyId로 채우며 시간 유사성으로 서로 다른 기존 로그인을 합치지 않는다. 신규 정상 로그인은 새 familyId, MFA 검증/재인증·복구 세션 회전은 원래 familyId를 복사한다. familyId는 생성 후 UPDATE로 재배정하지 못하도록 보호하고 userId/familyId 조회 인덱스를 둔다. 현재 제한 세션의 capability는 그대로 유지한다.

목록은 현재 User의 epoch와 일치하고 미철회·미만료인 행만 대상으로 familyId별로 반환한다. current는 서버가 현재 인증 행과 비교한 boolean이다. 보통 회전 전 행은 철회돼 한 묶음에 유효 행 하나가 남지만 여러 행이 있어도 종료는 **현재 User의 해당 family 전체**를 처리한다. 다른 사용자에 같은 식별자를 보내도 타인 행을 조회·잠그거나 변경하지 않는다.

선택 종료·다른 전체·전체 종료는 동일 User 잠금 아래 현재 actor/MFA/상태를 재검증하고 관련 Session을 정렬해 잠근 뒤 revokedAt을 갱신한다. 로그인·회전과도 같은 User 잠금으로 순서를 만든다. 다른 전체는 current family를 보존하고 authVersion/현재 MFA·기한을 바꾸지 않는다. 전체 종료도 해당 transaction 시점의 모든 세션 종료이며 이후 새로운 정상 로그인을 금지하는 계정 정지 기능은 아니다.

현재 family 또는 전체 종료 성공 시 commit 뒤 session/binding 및 F15 작업/오류 쿠키를 같은 속성으로 제거한다. DB의 이전 SIGNED_IN context는 다시 열지 않으며 새 익명 bootstrap→로그인이 가능해야 한다. User 잠금 뒤 context DB 잠금을 새로 잡아 역순을 만들지 않는다. 다른 family 종료 시 현재 쿠키를 지우지 않는다. 현재 로그아웃 진입은 기존 F06 경로도 유지한다.

종료 대상이 이미 끝났거나 없거나 타인 식별자이면 동일204로 응답해 존재 여부를 노출하지 않는다. 실제 본인 행이 변경된 경우에만 이력을 추가한다. 인증된 actor 자체가 만료됐으면401이며 이를 무조건204로 숨기지 않는다.

### 최소 이력·마이그레이션

AccountEvent를 append-only로 추가해 PROFILE_UPDATED/SESSION_REVOKED/OTHER_SESSIONS_REVOKED/ALL_SESSIONS_REVOKED·본인 ID·시각·변경 필드 종류/종료 개수만 기록한다. 과거/현재 이름·부서 값, 비밀번호·token/hash·Google 이메일/subject·IP/UA 원문은 이력에 복사하지 않는다. runtime SELECT/INSERT 외 UPDATE/DELETE는 부여하지 않는다. 이력 조회 UI·보존 기간 확정은 이번 범위가 아니며 기존 보존 정책의 후속 과제와 연결한다.

Prisma Migrate의 추가 migration 하나에 profileVersion/familyId·보호 trigger/인덱스/AccountEvent를 담는다. 기존 User·credential·Google identity·MFA·세션/심사·권한·이력·기존 버전을 보존하고 backfill을 이유로 전체 로그인 철회하지 않는다. 이전 적용 migration을 수정하거나 reset/drop하지 않는다. schema 변경에 따른 생성물은 backend 소유자가 한 번에 준비한다.

## 5. API 계약안

승인 후 root가 `docs/contracts/F16-account-api.md`로 고정한다. 아래는 새 설계안이며 이미 존재하는 API가 아니다. 기존 오류 envelope·no-store·Origin/CSRF·8h/30m 정책을 따른다.

| 메서드·경로 | 요청/응답·범위 |
| --- | --- |
| GET /api/auth/account/profile | `{profile:{email,name,department,profileVersion}}`; ACTIVE 본인, 읽기로 idle 연장0 |
| PATCH /api/auth/account/profile | `{name,department:string\|null,expectedVersion}` → 같은 profile 응답; 허용 필드만 수정 |
| GET /api/auth/account/sessions | `cursor?`, `limit?` 기본20/최대50 → `{items:[{id,current,issuedAt,lastSeenAt,idleExpiresAt,absoluteExpiresAt,authenticationMethod}],nextCursor}` |
| DELETE /api/auth/account/sessions/:id | 안정적인 family ID, body 없음 →204; 현재 family 종료 여부는 클라이언트 목록의 current로 안내하고 서버가 쿠키 제거를 결정 |
| POST /api/auth/account/sessions/revoke-others | `{}` → `{revokedCount}`; 현재 family 유지 |
| POST /api/auth/account/sessions/revoke-all | `{}` →204; 현재 포함 전체 종료·새 로그인 |

id는 familyId를 나타내는 공개용 UUID이며 인증 토큰이 아니다. issuedAt은 표시 대상 유효 행의 **최근 세션 발급 시각**이며 최초 로그인/기기 등록 시각으로 표시하지 않는다. 시간은 UTC ISO8601·화면은 기존 로컬 표시다. 목록은 issuedAt/id 안정 내림차순·본인에 바인딩된 서명 cursor로 페이지 처리한다. current 항목이 현재 페이지 밖이면 화면 상단 현재 세션 요약은 기존 AuthState로 표시하고 다른 항목을 current로 추정하지 않는다.

400 입력/식별자 형식 오류,401 세션 만료,403 상태/capability/MFA/CSRF,409 ACCOUNT_PROFILE_CONFLICT,429 호출 제한을 구분한다. 잘못된 형식 UUID와 올바른 형식의 타인/없는 UUID는 입력 오류와 존재 비공개 응답으로 구분한다. 조회는 계정별/IP별15분100회, 프로필 수정/종료 쓰기는 계정별/IP별15분20회로 제한하는 안이며 기존 인증 예산을 초기화하지 않는다. GET의 마지막 활동 표시는 실시간 감시나 정확한 기기 활동 추적이라고 설명하지 않는다.

## 6. 화면·개인정보 안내

`/account`에서 기본정보·보안 설정·로그인 세션·개인정보 안내를 구분한다. 기존 UI01의 카드·위계·버튼·윗단 정렬·모바일 단일 열을 재사용한다.

- 기본정보: 이메일 읽기 전용, 이름/부서 편집·저장·취소. 저장 중 중복 제출 차단,409는 편집 내용을 자동 덮어쓰지 않고 최신값 재조회 안내. 부서 없음·저장 성공/실패 구분.
- 보안 설정: 기존 F11 비밀번호 변경, F15 로그인 수단, F17 운영자 MFA로 연결. Google 전용 회원에게 현재 비밀번호가 있다고 가정하지 않으며 비밀번호 추가는 F15로 안내한다.
- 세션: “현재 로그인”과 다른 로그인 구분, 인증수단·최근 발급/활동·만료 표시, 개별 종료·다른 로그인 모두 종료·전체 종료를 분리하고 영향 확인. IP/기기명을 새로 수집하지 않으며 다른 로그인과 다른 기기를 동일시하지 않는다.
- 개인정보: 별도 안내 화면 또는 동일한 안내 섹션을 공유한다. 수집 항목/목적·해시 저장·운영자 승인과 이메일 소유 검증 차이를 표시한다. 기존 로컬 검증 단계 고지·회사 정책 미확정을 유지한다. 문의 문구·연락처·문의/요청 접수 경로는 제공하지 않으며 보존 기간/회사 연락처/법적 효력을 임의 확정하지 않는다.
- 가입 대기/반려·비밀번호 최초 변경/복구 제한 화면에는 상세 계정 편집을 열지 않고 같은 일반 개인정보 안내와 기존 허용 경로를 연결한다. 문의 문구는 추가하지 않으며 안내 열람을 이유로 서버 관리 capability를 확대하지 않는다.

계정/세션 전환·로그아웃·이탈 시 요청 abort·generation 검증·이름/부서/세션 목록/편집 상태를 폐기한다. 응답 유실로 성공 여부가 불확실하면 POST/PATCH/DELETE를 자동 재전송하지 않고 상태 확인을 안내한다. keyboard/label/focus·로딩/빈 목록/정지/권한 변경/오류·1440/360 화면을 고려한다. 민감 내용을 URL/브라우저 저장소/콘솔·스크린샷에 남기지 않는다.

## 7. 역할·순서·도구

예상 파일은 backend15~20개(생성물 별도), frontend6~9개, QA3~5개, 공통 문서4~6개다. 인증 세션 회전과 데이터 버전을 가로지르므로 병렬 소스 변경 대신 root의 고정 계약 아래 **backend → frontend → QA**로 직렬 인계한다. 필요한 기존 담당자만 재사용하고 같은 파일 작성자는 하나다.

| 순서 | 담당·모델 | 파일·산출물 |
| --- | --- | --- |
| 승인/계약 | root·부모 설정 | docs/plans·docs/contracts·체크리스트, 실제 승인 기록 |
| 서버 | backend_f08_resume·GPT-6.1 Sol high | backend/**만: schema/migration/생성물, account controller/service/policy·선택 tests/fixture/docs, AuthService/MfaService family 전달 접점 |
| 화면 | frontend_f08_resume·GPT-6.1 Sol medium | frontend/**만: account 화면/controller/타입/선택 tests/docs·탐색/기존 보안 화면 연결 |
| 독립 QA | qa_f08·GPT-6.1 Sol high | qa/**만: 독립 API/화면·경합/경계·qa/reports/F16/runs.md |
| 통합/수용 | root 조율·소유자 실행 | QA 후 dev 보존 적용, 소유 서비스 정리, 사용자 IntelliJ 확인·계획/효율 분석 마감 |

도구는 실제 package의 backend build/기존 Node 선택 test, Prisma generate·기존 DB 실행 도구, frontend typecheck/Node 선택 test/build, QA CDP/HTTP와 기존 소유 합성 fixture를 재사용한다. F16 새 테스트/보존 점검 스크립트는 승인 후 역할 폴더에 준비하고 존재·인자를 확인한 뒤 실행한다. 이름만 정한 명령을 실행 가능하다고 표시하지 않는다. 새 패키지/프레임워크 설치·루트 잠금/공유 도구 추가는 계획하지 않는다.

소유권은 AGENTS.md 그대로이며 다른 폴더 수정·간접 캐시/로그 쓰기도 금지한다. 테스트 PostgreSQL15433·API3001·웹5174를 소유자가 준비하고 사용자 dev15432/API3000/웹5173/Debug9229를 임의 종료하지 않는다. 실제 포트 상태와 기존 권한 맥락을 실행 전에 확인한다. fixture는 난수 HMAC/소유 합성 계정과 메모리 쿠키만 사용하며 한 그룹씩 실행·cleanup/baseline을 확인한다. 입력/출력 타입·SQL/trigger·실제 HTTP 응답 코드·전체 신규 코드 가독성을 첫 빌드 전에 함께 대조한다.

사용량은 [정책](../13-local-usage-metadata-policy.md)에 따라 시작 시 OPS04 활성 경계 충돌 여부를 메타데이터로만 확인한다. 충돌 지속 시 독립 집계 불가를 기록하고 기존 구간 강제 종료/중복 start/가짜 수치 생성은 하지 않는다. root만 `.cache/usage/F16/`에 최소 파생 분석을 남긴다. 역할별 원문 수집·상시 감시·외부 전송은 금지한다. 완료 시 실제 중복 조회/재실행 근거를 분석하고 검증된 예방책만 Workflow에 반영한다.

## 8. 수용 기준·QA

| AC | 검증·통과 조건 |
| --- | --- |
| AC01 | ACTIVE 본인 이름/부서 수정·null 부서·길이/제어문자, 이메일/권한/상태 등 추가 필드 거절. 과거 심사 snapshot 보존 |
| AC02 | 프로필 동시 수정1승자·낡은 버전409, no-op 버전/이력 증가0. 현재 인증/상태 버전·MFA·세션 기한 유지 |
| AC03 | 본인 유효 family 목록/페이지·current 정확, token/hash/IP/UA 미반환. 조회만으로 lastSeenAt/idle/absolute 연장0 |
| AC04 | 조회 뒤 MFA 회전이 있어도 선택 family 종료, Google/PASSWORD 인증수단·family/최초 절대 기한 보존. 타인/없는/끝난 대상204·타인 영향0 |
| AC05 | 다른 전체 종료는 현재 family/MFA 보존, 전체/현재 종료는 쿠키 제거·새 bootstrap/로그인 가능. 로그인/회전 동시 실행 결과가 transaction 순서와 일치 |
| AC06 | 정지/권한/F11/F15 변경·session 철회 도중 profile/종료 최종 검사, 제한 세션 차단·기존 현재 logout/복구/최초 변경 보존 |
| AC07 | F11/F15/F17 기존 경로 연결·재인증 유지, 목적 다른 증명 우회0. pending/rejected는 기존 재신청만, 개인정보 고지의 미확정 항목 구분·보류된 문의 창구/문구 미제공 |
| AC08 | test/dev backfill/trigger/grants·기존 데이터/두 인증 버전·프로필 값·credential/identity/MFA/세션 보존. 기존 세션 사용 가능·가짜 family 병합0 |
| AC09 | 실제 화면 카드 정렬·1440/360·키보드·로딩/빈 상태/오류·지연/계정 전환·중복/응답 유실, 이전 회원 캐시 노출0 |
| AC10 | 사용자 IntelliJ에서 정보 수정·직접/Google 회원 경로·운영자 MFA, 두 브라우저의 개별/다른전체/전체 종료·재로그인 확인 |

개발 담당자는 단위/컴포넌트·실제 test PG 최소 통합을 먼저 실행하고 명령/결과/대상/회차를 인계한다. QA는 통과한 정상/서명/기존 비밀번호 전체 suite를 반복하지 않고 family 회전 경합·다른 User ID·조회 idle 불연장·동시 편집·계정 전환을 추가한다. 합성 OIDC·모의 UI·실제 사용자 확인을 구분한다.

실행 원본은 QA 한 명의 `qa/reports/F16/runs.md`다. 동일 검증은 최초 실패 포함 최대3회·자동 retry0·성공 즉시 종료다. 개발/QA/명령을 바꿔 회차를 초기화하지 않고 실패 항목만 근거 있게 재검증한다. 4회차 이상은 결과/최소 조치/요청 범위·횟수·예상 시간을 제시해 별도 사용자 승인을 받는다. 권한/환경 실패도 실제 시작했으면 집계한다.

인증 우회·타인 정보/세션 변경·무관한 세션 상실·조회로 만료 연장·이메일 변경 우회·기존 MFA 회귀는 완료 차단이다. AC10까지 사용자 보고로 확인하기 전 전체 완료를 체크하지 않는다. 자기 개선은 [오류 대응 Workflow](../../workflows/self-improvement.md)의 같은 한도 안에서 수행하고 원문 개인정보를 기록하지 않는다.

## 9. 환경·개인정보·복구

새 외부 연동/비밀/메일 계정은 필요 없다. 기존 역할별 비추적 .env·Google client/key·Docker/IntelliJ 실행 경로를 유지하고 값을 읽어 출력하거나 재생성하지 않는다. frontend에는 공개 가능한 값만 사용한다. 상세 기준은 [환경/비밀 관리](../12-environment-and-secrets.md)다. Slack/메일 전송·외부 비용·공개 배포·개발계 Docker 이미지 변경은 없다.

위험은 family 전달 누락으로 회전 후 로그인이 남는 문제, 계정 전환 후 이전 이름/세션이 나타나는 문제, 프로필 저장 충돌이다. 공통 issueSession/rotate 및 종료 쿠키 호출부를 먼저 대조하고 실제 PG 경합/브라우저로 검증한다. test migration/보존 검사를 먼저 수행하고 독립 QA 후 dev에 적용한다. 사용자 IntelliJ가 실행 중이면 dev migration 전 중지를 요청하고 직접 종료하지 않는다.

기존 계정과 활성 세션을 초기화하지 않는다. 마이그레이션 실패는 적용 상태를 확인해 서비스를 재개하며 DB reset/볼륨 삭제로 해결하지 않는다. 이미 종료한 세션을 되살리거나 과거 세션 코드를 새 family 스키마와 불일치하게 되돌리지 않는다. 문제가 있으면 추가 변경 영향·데이터 보존을 검토한 전진 수정으로 처리하고 파괴적 복구는 별도 승인받는다.

## 10. 승인 요청·기록

승인 요청은 **PLAN-019 v1.2 F16 전체 범위**다. 이메일은 가입 후 변경 불가로 조회만 제공하고, ACTIVE 이름/부서 수정, 로그인별 세션 종료, 기존 보안 설정 연결과 로컬 개인정보 안내를 구현한다. 문의 창구는 보류한다. MFA 회전 뒤에도 종료 대상이 유지되도록 familyId를 추가하고 프로필 충돌 방지를 위한 version을 둔다.

승인 후 계약 고정 → backend/test → frontend → 독립 QA → dev 보존 적용 → IntelliJ 사용자 수용 순서다. 승인 전 코드/설정/설치/DB 변경은 하지 않는다. Git stage/commit/push는 포함하지 않으며 push는 매번 별도 승인을 따른다. F18 등 다음 기능을 자동 구현하지 않는다.

| 버전·날짜 | 내용 | 실제 승인 |
| --- | --- | --- |
| v1.0 · 2026-11-24 | 사용자 세 정책 답변과 읽기 전용 코드 검토를 반영한 상세 계획 | 구현 승인 없음 |
| v1.1 · 2026-11-24 | 사용자 최종 결정으로 이메일 변경을 고도화에서도 제외. 가입 소유 검증·복구 메일은 유지 | 정책 변경 지시 수신, 구현 승인 없음 |
| v1.2 · 2026-11-24 | 사용자 요청으로 문의 창구·운영자 문의 문구/경로 보류. 개인정보 안내와 기존 F11 절차 유지 | 사용자 “기획서에 문의창구는 우선 보류하겠다.”, 구현 승인 없음 |
| v1.2 · 2026-11-24 승인 | 전체 구현·기본 한도 내 검증·test/dev 보존 적용 승인 | 사용자 “PLAN-019 v1.2 승인 합니다.” |
| v1.2 · 2026-11-24 자동 검증 후 | 구현·독립 API/UI·test/dev 보존 완료, CSS 시각 결함 영향2차 해소·소유 서비스 정리 | AC10 사용자 확인 요청, 전체 완료 대기 |
| v1.2 · 2026-11-24 완료 | IntelliJ 사용자 보고로 AC10 PASS·F16 전체 완료. 추가 제품 검사/서비스/DB/Git 작업 없음 | 사용자 “확인 하였습니다.” |
