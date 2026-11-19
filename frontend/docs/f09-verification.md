# F09 frontend 구현·QA 인계

기준: [PLAN-012 v1.0](../../docs/plans/PLAN-012-F09-member-administration.md), [F09 API 계약](../../docs/contracts/F09-member-administration-api.md). 사용자 **“PLAN-012 v1.0 F09 승인합니다.”**2026-11-19 15:43 KST 확인 후 구현. frontend 담당 `/root/frontend_f08_resume`, 명시 배정 GPT-6.1 Sol (`gpt-6.1-sol`)·medium. 쓰기는 `frontend/**`만, Git commit/push·사용량 수집0.

## 화면·동작

- `/admin/members`: MFA 완료 전체 운영자의 회원 검색/상태·역할 필터, 최소 목록·더 보기, 상세·상태 변경 이력. 사유는 이력에만 표시하고 가입 심사 이력과 구분한다.
- 검색어는 POST `/api/admin/members/search`의 body에만 포함한다. Origin/CSRF·no-store·same-origin을 사용하고 검색은 서버의 읽기 전용/유휴시간 비연장 계약을 따른다. 이름/이메일/부서 리터럴 검색이며 브라우저 검색 문자열/URL/history/영속 저장소에 저장하지 않는다.
- 이용 정지/재활성화는 필수 사유(정규화 후 Unicode code point1~500, 제어문자/잘못된 surrogate 거절)와 두 단계 확인을 사용한다. `expectedVersion`은 서버 DTO의 `statusVersion`에서 전달하고 화면에는 기술 버전 숫자를 노출하지 않는다.
- 서버 `allowedActions`/restrictionCode에 따라 본인·마지막 운영자·출처 미상 정지를 안내/차단한다. 미상 과거 기록을 생성하지 않는다. PENDING/REJECTED는 가입 신청 심사 링크를 제공한다. UI 버튼은 서버 권한 판정을 대체하지 않는다.
- fresh5분 만료 때 F17 재인증 링크·자동 재전송0. 성공 후 최신 상세/이력을 GET한다.409/응답 유실/503에서도 변경 POST를 자동 재시도하지 않고 최신 GET 후 사용자 재결정을 요구한다.
- 정지는 기존 세션 종료·새 로그인 차단, 재활성화는 원래 역할/비밀번호/MFA 유지·새 로그인 필요를 안내한다. 예약 자동 취소 없음·영향 조회 미제공을 운영자 문구로 표시하며 F33 연결은 문서에만 남긴다. 가짜0건/처리 완료 안내 없음.
- F08의 공통 인증 transport/정규화·권한·fresh/UI를 재사용한다. native fetch는 local 변수의 일반 함수로 호출한다. AbortController·요청/계정 세대·세션 변경 시 메모리 초기화로 늦은 다른 계정 응답을 폐기한다.

변경: `src/features/member-admin/members.ts`, `MembersPage.tsx`, `src/app/App.tsx`, `styles.css`, `src/features/auth/AuthPages.tsx`, `session.ts`, `tests/member-admin.test.ts`, `member-admin-ui.test.ts`, 본 문서. 기존 의존성만 사용하며 환경 변수/비밀 추가0, backend/qa/공통 문서 쓰기0.

## 실행 증거

실행 cwd=`frontend/`, 자동 retry0. 최초 검사 전에 합성 fixture의 ACTIVE/MEMBER access·SUPER_ADMIN/TOTP/MFA 조합을 실제 session decoder로 확인하도록 구성했다. native transport receiver, cwd 편집 성공·최종 props/블록 가독성을 점검했다. 기존 F08/backend 통과 검사를 반복하지 않았다.

| 범위 | 명령 | 회차/실제 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 최초1회PASS |
| F09 unit+SSR | `node --disable-warning=ExperimentalWarning --test tests/member-admin.test.ts tests/member-admin-ui.test.ts` | 최초1회8/8PASS |
| 초기 build | `pnpm build` | 최초1회PASS |
| 표시 검토 후 SSR만 | `node --disable-warning=ExperimentalWarning --test tests/member-admin-ui.test.ts` | 해당 UI 범위2회차1/1PASS |
| 표시 검토 후 최종 build | `pnpm build` | 누적2회차PASS,109modules |
| 공백 검사 | `git diff --check -- .` | PASS |

root의 읽기 검토에서 기술 상태 버전 표시, F33 개발 단계 ID, 미상 기록의 구현 설명을 운영자 문구로 정리했다. 초기 검사 후 수정은 JSX 표시/문구 제거·교체와 해당 SSR assertion뿐이다. API·타입·처리 로직은 바꾸지 않아 타입1회 성공 근거를 재사용했다. 최종 제품 bundle은 build2회차 성공 대상이며 변경된 UI SSR만 재검증했다. 통과한 unit7건은 반복하지 않았다. 실패한 검사0. 최초 문구 편집용 Python stdin 인코딩 오류는 소스 변경 전 종료되어 apply_patch로 반영·내용 확인 후 검사를 분리 실행했다(해당 편집 실패 뒤 검사 실행0).

검증된 mock/SSR 범위: q2/254/255와 제어문자·잘못된 surrogate·literal wildcard, 사유500/501 emoji·LF/trim, 정확한 body/CSRF/no-store/abort/native receiver, 목록 pagination, statusVersion7을 expectedVersion으로 변경1회·중복 차단,409/응답 유실 최신 GET만·POST1회, fresh/allowedActions 차단, 계정 교체 abort·늦은401이 새 identity를 refresh하지 않음, 일반/복구 세션 요청0, 익명 route guard, 내부 returnTo 제한, 미상 정지 안내·심사 링크, 사유HTML escape, 기술 버전 비표시. 실제 DB/HTTP/Chrome 검증은 QA 원본과 구분한다.

## QA 서비스

- frontend 소유 `http://127.0.0.1:5174` → API3001 proxy, `pnpm dev:qa`, strictPort.
- 기존5174 listener 없음 확인 후 시작. NodePID **8840**, exec session **69030**, cwd `frontend/`, 로그 `.cache/f09/vite.log`(Git 제외). Vite ready58ms, `/admin/members` 준비HTTP **200**.
- 기존 sandbox loopback 제한 근거를 재사용해 권한 경로에서 시작·준비 확인했다. 사용자3000/5173/9229 조작0. 준비 curl은 화면 업무 검증이 아니다.
- backend API3001은 backend 소유PID3946 인계 상태를 재사용하며 frontend가 API/DB/fixture를 변경하지 않는다. QA 종료 통보 후 frontend가 본인 Vite만 정상 종료한다.

## 독립 QA·IntelliJ 확인

실제 Chrome에서 회원 검색→상세→사유 정지→이전 세션/새 로그인 차단→사유 재활성화→새 로그인,360/1440·키보드/label·로딩/빈/503/409·POST replay0·계정 전환/늦은 응답/영속 저장소0을 추가 검증한다. 기존 receiver·쿠키 path·logout204/익명 bootstrap/폼 준비 전제는 [F08 누적 기록](../../qa/reports/F08/runs.md)의 검증된 교훈을 적용한다. synthetic fixture/정확한 `/api` cookie 범위만 사용하고 실제 dev 운영자/개인 MFA/비밀은 변경·수집하지 않는다.

IntelliJ 사용자는 backend dev migration 적용 완료 안내 후 [기존 로컬 실행](local-development.md)의 backend `start:dev`/frontend `dev`를 실행한다. 본인 운영자 로그인/MFA → ‘회원 관리’ → 별도 가상 일반 회원 검색·정지 사유 입력/확정 → 해당 회원 로그인 차단 → 재활성화 사유 입력/확정 → 해당 회원 새 로그인을 확인한다. 실제 운영자 정지는 필요 없다. 예약 영향 조회/자동 취소·Slack/메일·Google·최종 운영 개인정보 방침은 이번 완료 주장에 포함하지 않는다. 사용자 수동 확인은 미완료로 유지한다.

## 독립 QA 완료·최종 서비스 종료

root/QA 인계와 결과 원본을 확인했다: [실HTTP1회](../../qa/reports/F09/http-1.json), [Chrome edges1회](../../qa/reports/F09/browser-edges-1.json), [Chrome real3회차](../../qa/reports/F09/browser-real-3.json)(2026-11-19 07:24:52 UTC) 모두 PASS다. 최종 제품 소스는 위 표시 검토 이후 변경하지 않았다. 최초 Chrome2회 timeout은 `/account-status` 요청 후 정지 계정의 정상 `/login` redirect를 하네스가 실패로 판단하고 이전 사유 대기 라벨을 남긴 문제였으며, QA는 허용된 누적3회 안에서 단계 라벨·예상 redirect·기존 session200 익명 계약을 바로잡았다. 사유의 정확 text/실rect/computed display·visibility는 최종 모두 true로 확인했고 제품 수정은 없었다.

실제 Chrome은 회원 검색·최소 상세·키보드 사유 정지·두 옛 세션 차단/새 로그인 거절·사유 재활성화·옛 세션 계속 차단/새 로그인만 허용을 검증했다.360/1440·label/키보드와 쿠키 name/path/domain/count 전제를 확인했다. edges의 로딩/빈 목록·503은 CDP 모의 응답임을 유지하며,503에서 가짜 성공/POST 재전송/DB 변경 없음 PASS다. 별도 세션 변경의 실제 stale409는 최신 상세/이력 GET 후 사용자 재결정 흐름을 확인했다. 계정 전환은 실 Network 취소·logout 완료·새 계정 cookie/저장소 경계를 검증했고, 취소된 요청의 late fulfill은 CDP가 거절했다. 실제 늦은 응답이 React에 전달되었다고 주장하지 않는다. fixture cleanup/기존 baseline 보존·Chrome 프로필 삭제·요청 종료 PASS, 민감 screenshot/HAR/clipboard0.

QA 종료 통보 후 frontend 소유PID8840의 cwd/frontend, node Vite `--mode qa` 명령/5174 listener를 재확인해 SIGTERM1회로 정상 종료했다. session69030 종료143(SIGTERM),5174 listener 없음 확인. 사용자3000/5173/9229 조작0, 제품/source·기존 성공 검사 재실행0.

사용자 IntelliJ 확인은 backend의 dev migration 완료 안내 후 진행한다. backend `start:dev`·frontend `dev` → 본인 운영자 로그인/MFA → ‘회원 관리’에서 별도 가상 일반 회원을 검색 → 필수 사유 입력/이용 정지 확정 → 해당 회원 기존 세션과 새 로그인 거절 확인 → 운영자가 필수 사유 입력/재활성화 확정 → 옛 세션은 계속 거절되고 새 로그인은 성공하는지 확인한다. 실제 운영자 정지/MFA 재설정은 필요 없다. 이 사용자 수동 확인은 아직 완료로 표시하지 않는다.
