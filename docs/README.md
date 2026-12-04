# space-hub 상세 기획 문서

[프로젝트 소개·실제 화면·실행 방법은 루트 README에서 보기](../README.md)

작성일: 2026-11-16 · 갱신: 2026-11-17 · 상태: 초기 출시 기획 초안 v1.8 (Google OAuth 우선, Kakao·Naver 고도화 반영)

space-hub는 한 회사의 여러 건물에 있는 회의실·상담실을 예약하는 사내 서비스다. 운영자의 가입 승인을 받은 회원이 모든 건물의 공간을 예약하고, 설정에 따라 Slack으로 알림을 받는다.

이 문서는 지금까지의 대화에서 사용자가 확정한 요구사항을 기준으로 작성했다. 아직 확인하지 않은 정책은 확정 요구사항과 구분했다. 코드 구현이나 실제 외부 서비스 연결이 완료되었다는 의미는 아니다.

## 문서 목록

| 문서 | 내용 |
| --- | --- |
| [01. 서비스 기획](01-product-plan.md) | 서비스 목적, 범위, 사용자, 주요 흐름, 출시 기준 |
| [02. 상세 기능 요구사항](02-functional-requirements.md) | 회원·건물·공간·예약·참석자·운영 기능 |
| [03. 화면 및 UX](03-screen-and-ux.md) | 메뉴 구조, 화면 구성, 입력·오류·모바일 동작 |
| [04. Slack 알림](04-slack-notifications.md) | 수신 대상 설정, 이벤트, 개인정보, 발송·재시도 |
| [05. 도메인 및 데이터](05-domain-and-data.md) | 개념 모델, 상태, 예약 충돌, 이력·보존 원칙 |
| [06. 기술 아키텍처](06-technical-architecture.md) | 모노레포, NestJS 모듈, 인증, DB, API, 배포 방향 |
| [07. 개발 단계 및 검증](07-delivery-and-acceptance.md) | 구현 순서, 수용 기준, 테스트 시나리오 |
| [08. 결정 기록 및 미정 사항](08-decisions-and-open-questions.md) | 확정 사항, 권장안, 추가 확인 사항, 참고 자료 |
| [09. 개인정보 보호 및 보안](09-privacy-and-security.md) | 최소 수집, 열람 권한, 인증·암호화, 보존·파기, 외부 전송, 사고 대응 |
| [10. 로컬 개발·개발계 배포](10-local-development-and-deployment.md) | 로컬 Docker DB·IntelliJ 실행, 개발계 API·웹·DB Docker 배포·검증 |
| [11. 기능별 순차 구현 체크리스트](11-implementation-checklist.md) | F00~F44의 선행 조건·구현 항목·완료 기준, 고도화 분리 |
| [12. .env·비밀 관리](12-environment-and-secrets.md) | 고정 비밀 외부화·역할별 파일·공개 경계·Git/Docker 제외·키 교체 |
| [13. 기능별 로컬 사용량 기록·분석](13-local-usage-metadata-policy.md) | 기능 시작/종료의 역할별 메타데이터·로컬 기록·완료 후 개선, 본문·외부 전송 제한 |
| [Codex 프로젝트 지침](../AGENTS.md) | 공통 제품·기술 기준, 문서 라우팅, 위임·파일 소유권·검증 규칙 |
| [Workflow 업무 매뉴얼](../workflows/README.md) | 계획·구현·QA의 입력·절차·Tool·산출물·실패 대응 |
| [Tool 목록·설계 원칙](../tools/README.md) | 실제 도구의 재사용·입출력·검증·권한·역할별 위치 |
| [자기 개선 Workflow](../workflows/self-improvement.md) · [개선 기록](lessons-learned.md) | 에러·분석·수정·재테스트·문서화, QA와 공유하는 최대 3회 및 초과 승인 |
| [Frontend](../frontend/AGENTS.md) · [Backend](../backend/AGENTS.md) · [QA](../qa/AGENTS.md) 지침 | 각 역할의 최상위 전용 폴더와 폴더 밖 변경 금지 |
| [에이전트 팀 운영 가이드](agent-teams-guide.md) | 오케스트레이션·백엔드·프론트엔드·QA, 계약·연동·인계·실행 요청 예시 |
| [기능 구현 운영 효율 분석](agent-efficiency-review.md) | F03의 중복·인계·검증 도구 비용 원인과 F04 이전 개선안 |
| [상세 구현계획서 템플릿](implementation-plan-template.md) | 구현 전 계획·사용자 승인, 상세 설계·역할 배정·검증·복구·변경 기록 |
| [PLAN-001 · F01 로컬 PostgreSQL](plans/PLAN-001-F01-local-postgresql.md) | F00 조사·실행 기준·사용자 승인·F01 구현/QA 완료 기록 |
| [PLAN-002 · F02 백엔드 기반](plans/PLAN-002-F02-backend-foundation.md) | 자동 검증·독립 QA·IntelliJ 사용자 확인 완료 |
| [PLAN-003 · F03 프론트엔드 기반](plans/PLAN-003-F03-frontend-foundation.md) | 공통 UI·실제 API 연결·브라우저 QA·IntelliJ 확인 완료 |
| [PLAN-004 · F04 독립 QA 기반](plans/PLAN-004-F04-independent-qa.md) | 독립 패키지·기존 CDP 재사용·설정/API/웹 smoke·기록 표준화 완료 |
| [PLAN-005 · OPS01 로컬 사용량 집계](plans/PLAN-005-OPS01-local-usage-tool.md) | 로컬 CLI·합성/독립 QA·실제 메타데이터 검증·제한 구간 분석 완료 |
| [PLAN-006 · F05 최초 운영자·회원 기반](plans/PLAN-006-F05-members-bootstrap.md) | 회원 상태·두 역할·Argon2id·일회 CLI·dev/test 운영자·독립 QA 완료 |
| [PLAN-007 · F06 로그인·세션](plans/PLAN-007-F06-direct-auth-sessions.md) | 구현·독립 QA·사용자 IntelliJ 확인 완료, 8h/30m·Cookie/CSRF |
| [F06 인증 API 계약](contracts/F06-auth-api.md) | 상태·로그인·me·로그아웃, DTO·오류·Cookie·CSRF |
| [PLAN-008 · F07 가입·승인 대기](plans/PLAN-008-F07-direct-signup-pending.md) | 구현·자동 QA·dev/test·사용자 IntelliJ 확인 완료 |
| [F07 가입 API 계약](contracts/F07-signup-api.md) | 가입 요청/응답·중복·오류·세션/CSRF·로컬 범위 |
| [PLAN-009 · F17 운영자 MFA·복구](plans/PLAN-009-F17-admin-mfa-recovery.md) | 구현·자동 QA·dev/test·사용자 인증 앱 확인 완료 |
| [F17 MFA API 계약](contracts/F17-mfa-api.md) | 등록/검증/재인증·복구·AuthState 변경·권한/오류 |
| [PLAN-010 · REF01 코드 가독성](plans/PLAN-010-REF01-auth-readability.md) | 사용자 검토/2차 승인 후 공백 정리 완료, 원문·구문 불변 검증 |
| [REF01 전체 파일 목록](plans/PLAN-010-REF01-stage2-files.md) | 110개 분류: 94개 정리·14개 미변경·기존2개 보존 |
| [PLAN-011 · F08 가입 심사·재신청](plans/PLAN-011-F08-membership-review.md) | 구현·QA·dev·사용자 확인·사용량 분석 완료, push 미실행 |
| [PLAN-012 · F09 회원 관리](plans/PLAN-012-F09-member-administration.md) | 구현·QA·dev·사용자 확인·사용량 분석 완료, push 미실행 |
| [F09 회원 관리 API 계약](contracts/F09-member-administration-api.md) | 검색/상세·상태 이력·정지/재활성화·운영자 보호 계약 |
| [PLAN-013 · F10 관리자 권한](plans/PLAN-013-F10-role-administration.md) | 구현·QA·dev·사용자 확인·사용량 분석 완료, push 미실행 |
| [PLAN-014 · UI01 기존 화면 개선](plans/PLAN-014-UI01-scheddo-ui.md) | B/C 검증·심사/MFA 카드 정렬 수정 검증 완료, 사용자 최종 확인·사용량 분석 대기 |
| [PLAN-015 · DEV01 개발 MFA 세션 유지](plans/PLAN-015-DEV01-development-mfa-session.md) | 구현·자동 QA·사용자 IntelliJ 확인 완료, 독립 계측 불가/효율 회고 기록·push 미실행 |
| [PLAN-016 · F11 분실 초기화·본인 변경](plans/PLAN-016-F11-password-reset.md) | 구현·독립 자동 QA·test/dev migration·IntelliJ 사용자 수용 완료. 이메일 전달은 H10 |
| [PLAN-017 · F12 Google 간편로그인·가입](plans/PLAN-017-F12-google-signin.md) | 구현·독립 QA·test/dev 보존·실제 Google/IntelliJ 사용자 수용 완료 |
| [F12 Google 인증 API 계약](contracts/F12-google-auth-api.md) | 일회 인증/가입 증명·브라우저 의도 경합·AuthState·추가 정보·승인 대기 계약 |
| [PLAN-018 · F15 로그인 수단 연결·해제](plans/PLAN-018-F15-login-methods.md) | 구현·독립 QA·test/dev 적용·실제 Google/IntelliJ 사용자 수용 완료 |
| [F15 로그인 수단 API 계약](contracts/F15-login-methods-api.md) | 연결/해제·일회 재인증·운영자 Google+MFA의 구현/자동 검증 계약 |
| [PLAN-019 · F16 내 계정·세션 관리](plans/PLAN-019-F16-account-and-sessions.md) | 구현·독립 QA·test/dev 적용·IntelliJ 사용자 수용 완료. 이메일 변경 금지·문의 창구 보류 |
| [F16 내 계정 API 계약](contracts/F16-account-api.md) | 이름/부서 버전·안정적인 로그인 묶음·본인 세션 종료 계약 |
| [F16 IntelliJ 수동 확인](f16-intellij-check.md) | 기본정보 수정·일반/시크릿 창의 개별/다른전체/전체 로그인 종료 절차 |
| [PLAN-020 · F18 건물 관리](plans/PLAN-020-F18-buildings.md) | 구현·독립 QA·test/dev 적용·IntelliJ 사용자 수용 완료. 층/공간/실제 예약 영향은 후속 |
| [F18 건물 API 계약](contracts/F18-buildings-api.md) | 일반/관리 DTO·상태·버전/중복·이력·미래 예약 상태 경계 계약 |
| [F18 IntelliJ 수동 확인](f18-intellij-check.md) | 운영자 등록/수정·사유가 필요한 상태 전이·일반 회원 조회·이력 확인 |
| [PLAN-021 · UI02 상단 계정 메뉴·테마](plans/PLAN-021-UI02-account-navigation.md) | v1.3 로그아웃 메뉴 통합·QA·[IntelliJ 사용자 수용 완료](ui02-intellij-check.md) |
| [PLAN-023 · F19 층 관리](plans/PLAN-023-F19-floor-management.md) | 구현·test/dev 적용·독립 QA·IntelliJ 사용자 수용 완료 |
| [F19 층 API 계약](contracts/F19-floors-api.md) | 건물별 층 목록/등록/수정·중복/정렬·권한·관계 경계 |
| [F19 IntelliJ 수동 확인](f19-intellij-check.md) | 운영자 층 등록·정렬 수정·일반 회원 목록·비활성 읽기 전용 확인 |
| [PLAN-024 · F20 공간 관리·건물/층 삭제](plans/PLAN-024-F20-space-management-and-cascade-delete.md) | v1.2 구현·독립 API/기능/시각 QA 완료, IntelliJ 사용자 수용 대기 |
| [F20 공간·삭제 API 계약](contracts/F20-spaces-and-deletion-api.md) | 공간/설비·운영 상태·건물/층 삭제 영향과 최종 확인 계약 |
| [PLAN-025 · DEV02 개발 API 포트 변경](plans/PLAN-025-DEV02-development-api-port.md) | 3100 설정/한정 bind·proxy 검증 완료, 실제 IntelliJ 사용자 수용 대기 |
| [F20·DEV02 IntelliJ 확인](f20-dev02-intellij-check.md) | 3100 연결·공간 관리·테스트 건물/층의 경고·취소·최종 삭제 |
| [PLAN-026 · UI03 상세 화면·상태 전파](plans/PLAN-026-UI03-resource-details-and-state-policy.md) | v1.4 일반 건물 안내 위치 행 통합·QA·사용자 확인 완료, 기존 전체 UI03 수용과 구분 |
| [PLAN-027 · DEV03 로컬 자원 요청 제한](plans/PLAN-027-DEV03-local-resource-rate-limit.md) | v1.0 구현·개발/독립 QA·IntelliJ 사용자 수용 완료 |
| [PLAN-028 · UI04 공간 행 내부 상세](plans/PLAN-028-UI04-space-inline-detail.md) | v1.1 층과 동일한 연결형 카드 구현·시각 QA 완료, IntelliJ 사용자 수용 대기 |
| [PLAN-029 · F21 공간 사진](plans/PLAN-029-F21-space-photos.md) | v1.1 승인·backend 지연 I/O/시간 초과 보완 중, 이후 사진 UI·독립 QA |
| [F21 사진 API 계약](contracts/F21-space-photos-api.md) | 사진 DTO/업로드·순서·내용·삭제·부모 삭제 영향9필드 |
| [F21 IntelliJ 확인](f21-intellij-check.md) | 사진 업로드·선택/순서·삭제·일반 회원·테마·정리 상태 수동 확인 |
| [UI03 IntelliJ 확인](ui03-intellij-check.md) |4탭·층 상세·통합 새로고침·중지/개별·전체 활성화·공간 삭제 |
| [UI03 상태·조회·삭제 계약](contracts/UI03-resources-api.md) | 층 상태/단건·중지 전파·별도 하위 전체 활성화·SPACE 삭제 확장 |
| [PLAN-022 · CSRF01 로그아웃 후 재로그인](plans/PLAN-022-CSRF01-post-logout-login.md) | 유효 토큰 재사용 수정·한정 검증 완료, 동시 최초/invalid 발급 경계 미해결·[사용자 확인 대기](csrf01-intellij-check.md) |
| [Google 로그인 로컬 설정 안내](google-oauth-setup.md) | 웹 클라이언트/동의·정확한 콜백 URI·비추적 서버 설정·실제 연동 확인 |
| [F11 초기화·변경 API 계약](contracts/F11-password-reset-api.md) | PASSWORD_CHANGE_ONLY·공개 접수/승인/일회 표시/재발급·본인 변경 계약 |
| [DEV01 MFA freshness 계약](contracts/DEV01-mfa-freshness.md) | 개발/기본 정책 enum·freshUntil·구버전 호환·설정 거절 경계 |
| [F10 역할 관리 API 계약](contracts/F10-role-administration-api.md) | 역할 지정/회수·이력·운영자 보호·기존 세션 무효화 계약 |
| [F08 가입 심사 API 계약](contracts/F08-membership-review-api.md) | 승인·반려·본인 재신청/이력·버전·권한 초안 |
| [F02 API 계약](contracts/F02-foundation-api.md) · [토큰 기록](usage/F02-token-usage.md) | health·공통 오류·요청 ID·보안 계약과 역할별 사용량/측정 제한 |
| [로컬 DB 실행 안내](../backend/docs/local-database.md) · [F01 QA 결과](../qa/reports/F01/runs.md) | PostgreSQL 18.7, 개발 15432·QA 15433 실행·중지·검증·제한 사항 |

## 요구사항 상태 표기

- **확정:** 사용자가 명시적으로 요청하거나 선택한 사항.
- **권장:** 구현 가능한 기획으로 구체화하기 위해 제안한 기본안. 사용자 확정 사항은 아님.
- **미정:** 운영 방식 또는 외부 환경을 확인해야 정할 수 있는 사항.
- **고도화:** 초기 출시 범위에 포함하지 않는 사항.

문서의 세부 동작은 별도 표기가 없는 경우 **권장 구현안**이다. 확정 요구사항의 기준은 [결정 기록](08-decisions-and-open-questions.md)의 D 항목이다. 문서 간 해석이 충돌하면 사용자 확정 사항이 우선하며, 관련 문서를 함께 수정한다.

## 초기 출시 핵심 범위

1. 이메일·비밀번호 직접 로그인 및 Google OAuth. Kakao·Naver 간편로그인은 고도화.
2. 직접 가입·소셜 가입 모두 운영자 승인 후 이용.
3. 건물 및 건물별 회의실·상담실 관리.
4. 승인 회원의 모든 건물 조회·즉시 예약.
5. 30분 단위, 최대 2시간, 30일 전부터 가능한 단건 예약.
6. 회원 검색 우선 및 검색되지 않는 참석자 직접 입력.
7. 개인 DM·공용 채널·운영자 채널을 설정할 수 있는 Slack 알림.
8. 예약 변경·취소, 충돌 방지, 운영 차단 및 이력 관리.
9. 개인정보·보안 조치를 초기 범위에 포함. 구체적인 출시 통제 제안과 미정 정책은 09 문서 참조.

좌석 배치·좌석 예약, 반복 예약, 관리자 예약 정책 편집은 고도화 범위다. 외부 캘린더 연동은 기존 예약 경로 확인 후 범위를 결정한다.

## 읽는 순서

서비스 범위 확인은 01 → 02 → 08, 디자인은 01 → 03 → 04, 구현은 02 → 04 → 05 → 06 → 07 순서를 권장한다.

실제 기능 선택은 [11 순차 체크리스트](11-implementation-checklist.md)에서 시작한다. 사용자가 선택한 한 기능의 상세 계획 승인 → 구현 → QA → 완료 보고 순서로 진행한다. 현재 F00~F12·F15~F18을 완료했다. F18은 독립 QA·test/dev 보존과 IntelliJ 사용자 수용까지 마쳤다. PLAN-014 UI01의 B/C 화면 확장·자동 검증 후 최종 사용자 확인과 사용량 종료/분석은 별도 대기다. 다음 기능을 자동 구현하지 않으며 GitHub push는 별도 승인 후 실행한다.

업무 처리 구조는 **Workflow(매뉴얼) → Agent(판단·조율) → Tool(실제 실행)**이다. 구현 업무는 매뉴얼과 도구 확인 후 상세 계획을 제시해 승인받고, 실제 실행·검증·보고한다. `workflows/`와 공통 `tools/`는 오케스트레이터만 수정하며 실행 도구·출력은 각 역할의 쓰기 경계를 지킨다.

오류가 나면 **감지 → 분석 → 소유자 수정 → 재테스트 → 검증된 교훈·Workflow 갱신**으로 개선한다. QA와 별도 예산을 만들지 않고 최초 실행 포함 총 3회 안에서 진행하며, 4회차 이상은 사용자에게 추가 횟수·조치를 제시해 승인받는다. 문서 갱신은 모델 자체의 재학습을 의미하지 않는다.

모든 단계에서 [09 개인정보·보안](09-privacy-and-security.md)을 함께 적용한다. 보안 통제는 고도화로 미루지 않으며, 상세 정책은 회사 운영 조건과 처리 근거를 확인해 확정한다.

팀 구현을 요청할 때는 루트 `AGENTS.md`와 에이전트 팀 운영 가이드를 함께 사용한다. 가이드는 Claude용 참고 파일을 재작성한 Markdown이며 custom agent 설정 설치·팀 실행·애플리케이션 구현을 완료했다는 뜻은 아니다.

**구현 전 승인:** 오케스트레이터가 `docs/plans/`에 상세 구현계획서를 작성해 제시하고 사용자의 명시적 승인을 받은 뒤 구현한다. 현재 일반 기획 문서·템플릿은 승인된 구현계획을 대체하지 않는다. 직접 요청한 문서 수정은 이 승인 절차 없이 처리한다.

**협업·QA 기준:** 기본 폴더 구조와 소유권은 루트 `AGENTS.md`를 따르며 같은 파일 동시 수정은 금지한다. 동일 QA 검증 범위는 최초 실행 포함 최대 3회가 기본이고, 4회차 이상은 사용자에게 결과·후속 조치·추가 횟수를 제시해 승인받는다.

**역할 분리:** `frontend/`, `backend/`, `qa/`를 최상위에 분리했다. 각 역할은 자기 폴더 밖에 쓰지 않으며, 공통 문서·루트·CI는 오케스트레이터가 관리한다. F01의 DB 실행 도구·Compose는 backend, 독립 검증·실행 기록은 qa가 관리한다. 앱 구현은 해당 기능의 계획 승인 후 진행한다. QA 기록 위치는 `qa/reports/`다.

- [F23 공간 탐색 API](contracts/F23-space-discovery-api.md) · [IntelliJ 확인](f23-intellij-check.md) · [구현 계획](plans/PLAN-040-F23-space-discovery.md)

- [UI10 공간 찾기 상세 팝업 확인](ui10-intellij-check.md) · [계획](plans/PLAN-041-UI10-space-detail-dialog.md)

- [UI11 공간 찾기 디자인 비교 확인](ui11-intellij-check.md) · [계획](plans/PLAN-042-UI11-discovery-design-consistency.md)

- [F24 시간표 API](contracts/F24-daily-timetable-api.md) · [IntelliJ 수동 확인](f24-intellij-check.md) · [계획](plans/PLAN-043-F24-daily-space-timetable.md)

- [PLAN-044 · F25 단건 예약 생성](plans/PLAN-044-F25-single-reservation.md): 첨부 이미지 참고 팝업·충돌 방지 상세 계획 v1.0, 구현·자동 검증 완료, 사용자 수용 대기.

- [PLAN-045 · UI12 시간표 칸 안내](plans/PLAN-045-UI12-timetable-slot-hint.md): 날짜·30분 시간·조회 기준 예약 가능 여부, 구현·자동 검증 완료·사용자 수용 대기.
