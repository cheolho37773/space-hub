# F10 frontend 구현·QA 인계

기준 [PLAN-013 v1.0](../../docs/plans/PLAN-013-F10-role-administration.md)·[F10 API 계약](../../docs/contracts/F10-role-administration-api.md). 사용자 **“PLAN-013 v1.0 F10 승인합니다”**, root 확인2026-11-19 **17:33 KST**. 담당 `/root/frontend_f08_resume`, 명시 배정 GPT-6.1 Sol (`gpt-6.1-sol`)·medium, 쓰기 `frontend/**`만. 새 의존성/환경 변수·실제 운영자/MFA 조작·Git commit/push·본인 usage 수집0.

## 동작·변경

기존 `/admin/members` 상세에 운영자 권한 지정/회수와 명시 조회하는 별도 권한 이력을 추가했다. 대상은 서버 `allowedRoleChanges`가 허용하는 다른 ACTIVE 회원이며 본인/마지막 운영자/비활성/직접 로그인 미지원 차단 사유를 안내한다. 서버 정책/실행 시점 검사를 UI가 대체하지 않는다. 회사 전체 관리 범위와 비공개 상세·직접 입력 연락처의 예외 열람 권한 미포함을 설명하며 건물 선택·예외 권한 옵션은 없다.

지정/회수 각각 필수 사유·Unicode code point500자 counter·두 단계 확인을 사용한다. 기존 상태 사유 `reason`과 역할 사유 `roleReason`/`role-change-reason` label을 구분한다. CRLF/trim·제어문자/잘못된 surrogate 검사는 기존 F09 helper를 재사용하고 이력은 React 평문으로 출력한다. statusVersion은 요청 expectedVersion/폼 key에서만 사용하며 사용자에게 표시하지 않는다.

지정은 모든 옛 세션 종료와 새 로그인 후 등록된 추가 인증이 없으면 인증 앱 등록, 이미 등록했다면 해당 기기 검증을 안내한다. 회수는 기존 관리 세션 종료·새 일반 회원 로그인·비밀번호/인증기기 보존을 안내한다. fresh5분 만료는 기존 계정 보안 재인증 링크를 사용하며 자동 변경 재제출0이다.

역할 이력은 ‘권한 변경 이력 조회’ 행동 전에는 GET하지 않는다. 조회한 이력은 페이지 추가가 가능하고 역할 변경 성공 후 이미 연 이력만 최신화한다. 기존 역할의 가짜 지정 이력은 만들지 않고 빈 목록을 사실대로 표시한다.409/503/응답 유실은 최신 상세/상태 이력 GET만 수행하고 변경 POST를 자동 재전송하지 않는다. 기존 plain native transport·same-origin/no-store·CSRF·abort/계정 세대·메모리 초기화를 재사용한다. 개인정보/사유는 URL/history/영속 저장소/로그에 넣지 않는다.

변경 파일: `src/features/member-admin/members.ts`, `MembersPage.tsx`, 신규 `RoleAdministration.tsx`, 신규 `tests/role-admin.test.ts`/`role-admin-ui.test.ts`, 기존 F09 fixture DTO 호환 필드만 추가한 `tests/member-admin.test.ts`/`member-admin-ui.test.ts`, 본 문서. 기존 F09 제품 동작/로그인/MFA API·배포 설정은 변경하지 않았다.

## 첫 검사 전 검토·실행 증거

root에 실제 UI 문구/미구현 표시/선택자 checkpoint를 전달하고 검토 회신을 받았다. 추가 인증 안내가 앱 설치 여부와 혼동되지 않도록 등록 요소 기준으로 정리하고 확인 문구 조사를 수정한 뒤 **첫 검사**를 실행했다. 최초 검사 전에 DTO/additive fixture·ACTIVE/MEMBER access 및 SUPER_ADMIN/TOTP/MFA 조합·native plain receiver·cwd 편집 성공/최종 내용을 확인했다. 아래 검사는 모두 같은 최종 제품 source를 대상으로 하며 자동 retry0·실패0·성공 뒤 재실행0이다.

| 명령 (`frontend/` cwd) | 회차/결과 |
| --- | --- |
| `pnpm typecheck` | 1회PASS |
| `node --disable-warning=ExperimentalWarning --test tests/role-admin.test.ts tests/role-admin-ui.test.ts` | 1회7/7PASS |
| `pnpm build` | 1회PASS,110modules |
| `git diff --check -- .` | PASS |

새 unit6건+SSR1건은 명시 이력 조회/페이지/선택 초기화, 지정/회수 exact payload·CSRF/version·중복 차단·불필요 역할 이력 조회0, 열려 있던 이력만 변경 후 갱신,409/전송 불명확 때 최신 GET/POST1회, 본인/비활성/미지원/마지막 운영자/fresh 차단, 계정 교체 시 abort·늦은 역할 성공 폐기, 회사 전체 범위/예외 미포함·MFA 등록 상태 안내·구분된 roleReason label·fresh 표시·빈 이력·plain HTML escape·기술 version/개발 ID/건물 옵션 미표시를 검증했다. 모의 transport/SSR이며 실제 DB/HTTP·브라우저 결과로 확대 해석하지 않는다.

기존 F09 fixture 수정은 상세 DTO의 `allowedRoleChanges`/`roleRestrictionCode` 두 필드를 추가한 것뿐이다. F09/F08/F17의 기존 통과 검사 전체와 backend 성공 HTTP·build는 반복하지 않았다. backend build3회 한도를 frontend가 추가 사용하지 않았다.

## QA 서비스·선택자

기존5174 listener 없음 확인 후 `pnpm dev:qa` 시작. frontend 소유 NodePID **47924**, exec session **36934**, cwd `frontend/`, 로그 `.cache/f10/vite.log`(Git 제외), ready58ms. `http://127.0.0.1:5174/admin/members` 준비HTTP200. API proxy3001은 backend 소유PID44251 인계 상태를 재사용한다. 시작/준비 확인은 기존 loopback sandbox 제한 근거의 권한 경로를 사용했다. 사용자3000/5173/9229 조작0. QA 종료 통보 후 frontend가 본인 Vite만 종료한다.

- 회원 검색/선택: 기존 `name=q`, `.review-list-item`, 기존 회원 상세 영역 재사용.
- 지정: `textarea[name=roleReason]` → ‘전체 운영자 지정 내용 확인’ → ‘전체 운영자 지정 확정’.
- 회수: `textarea[name=roleReason]` → ‘운영자 권한 회수 내용 확인’ → ‘운영자 권한 회수 확정’.
- 성공 고정 문구: ‘전체 운영자로 지정했습니다.’ / ‘운영자 권한을 회수했습니다.’. 단순 ‘전체 운영자’ 텍스트를 성공으로 판단하지 않는다.
- 이력: ‘권한 변경 이력 조회’ 또는 ‘권한 변경 이력 새로 확인’, ‘권한 이력 더 보기’. 초기 빈 결과 문구는 명시 조회 뒤 ‘권한 변경 이력이 없습니다’.
- fresh: ‘중요 작업 전 재인증이 필요합니다’, 기존 `/security/mfa`에서 직접 재인증 후 다시 선택/결정. 자동 권한 변경 재전송0.

독립 QA는 실제 지정→옛 일반 세션 거절→새 로그인/MFA 미완료 관리 거절→합성 등록/검증→관리 접근, 회수→옛 관리 세션 거절→새 일반 로그인/관리 거절을 추가 확인한다.360/1440·실키보드/label·빈/로딩/503/409·계정 전환/late 응답/저장소 경계는 기존 QA 도구로 확인한다. 정확한 cookie name/path `/api`/domain·logout204/익명 bootstrap ready·예상 최종 redirect를 전제로 삼고 원문 비밀/QR/OTP/복구 코드·HAR·민감 캡처를 수집하지 않는다.

## 사용자 IntelliJ 확인

backend dev migration 적용 완료 안내 후 기존 [로컬 실행](local-development.md)의 backend `start:dev`/frontend `dev`를 실행한다. 본인 초기 운영자 로그인/MFA → 회원 관리에서 별도 가상 ACTIVE 일반 회원 선택/사유 지정 → 해당 가상 회원 새 로그인·본인이 직접 MFA 등록/검증 → 관리 기능 확인 → 초기 운영자로 가상 운영자 권한 회수 → 옛 관리 세션 차단·새 일반 로그인 확인. 실제 초기 운영자의 역할 회수/정지/MFA 초기화는 필요 없다. 개인 QR/OTP/복구 코드는 에이전트/채팅에 전달하지 않는다. 사용자 IntelliJ 수동 확인은 아직 완료로 표시하지 않는다. 독립 QA 최종 결과는 다음 절을 따른다.

## 독립 QA PASS·최종 서비스 종료

root/QA 인계와 [실제 HTTP1회](../../qa/reports/F10/http-1.json)·[실제 Chrome REAL1회](../../qa/reports/F10/browser-real-1.json)(09:01:51 UTC)·[Chrome EDGES1회](../../qa/reports/F10/browser-edges-1.json)(09:02:49 UTC) PASS를 확인했다. 최종 제품 소스는 최초 타입/선택7건/build 각1회 PASS 이후 변경하지 않았고 통과한 검사를 반복하지 않았다.

실제 Chrome은 명시 역할 이력/빈 이력·키보드 지정 → 옛 일반 쿠키 거절 → 새 운영자 로그인 후 MFA 미완료 관리403 → F17 UI에서 합성 인증 앱 등록·복구 코드 확인 완료 처리 → 관리 접근200 → 최초 합성 운영자의 권한 회수 → 옛 관리 세션 거절·새 일반 로그인/관리403·기존 요소 보존을 검증했다.360/1440·키보드/label·사유 정확 text/rect/style·cookie name/path/domain/count·영속 저장소 비노출을 확인했다.

EDGES의 로딩/빈 역할 이력·503은 CDP 합성 응답이다.503에서 POST1회·가짜 성공0·DB불변을 확인했고, 별도 실제 변경 뒤 stale409는 최신 GET·자동 변경 재전송0을 검증했다. 실제 요청 취소/다른 계정 준비 뒤 late fulfill은 CDP가 거절했다. 실제 늦은 응답이 React에 전달되었다고 주장하지 않는다. 전체 fixture cleanup/기존 baseline 보존·프로필 삭제·요청 종료 PASS, screenshot/HAR/clipboard0. 개인 운영자의 MFA/비밀은 변경·수집하지 않았다.

QA 종료 후 frontend 소유PID47924의 cwd/frontend·node Vite `--mode qa` 명령/listener를 재확인해 SIGTERM1회로 정상 종료했다. session36934 종료143(SIGTERM),5174 listener 없음. 사용자3000/5173/9229 조작0, 제품/source·추가 검사/build0. backend API/DB 종료 및 dev migration 적용은 backend 담당자 소유다.

사용자 IntelliJ 확인은 backend dev migration 완료 안내 후 본인 초기 운영자로 가상 ACTIVE 회원 지정 → 해당 가상 회원 새 로그인 → 본인이 직접 MFA 등록/검증 → 관리 접근 → 초기 운영자로 권한 회수 → 옛 관리 세션 차단 → 새 일반 로그인 순서로 진행한다. 실제 초기 운영자 역할/상태·개인 MFA를 바꾸지 않고 개인 QR/OTP/복구 코드를 채팅에 보내지 않는다. 사용자 수동 확인은 별도로 남겨 둔다.
