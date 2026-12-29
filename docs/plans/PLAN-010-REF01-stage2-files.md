# PLAN-010 REF01 2차 대상 파일 목록

2026-11-19 KST 조사·완료 · **사용자 명시 승인 후 정리/검증 완료**. [상세 계획 v1.2](PLAN-010-REF01-auth-readability.md)의 2차 범위다. 사용자 “PLAN-010 v1.2 REF01 2차 승인합니다.”로 승인받았다. 최종94개 공백 정리·14개 미변경·기존2개 보존, 차단/대기0개이며 파일별 판정/diff는 상세 계획7절을 따른다.

직접 작성한 TypeScript/JavaScript 계열 **110개**, 1차 검토 완료2개는 재적용 제외하여 **추가 적용 후보108개**다. 이미 읽기 좋고 변경이 필요 없는 파일도 수정하지 않는다.

| 역할 | 목록 | 1차 재적용 제외 | 추가 후보 최대 |
| --- | ---: | ---: | ---: |
| backend | 58 | 1 | 57 |
| frontend | 25 | 1 | 24 |
| qa | 21 | 0 | 21 |
| orchestrator (tools) | 6 | 0 | 6 |

생성 코드·node_modules·dist·캐시·아티팩트·문서·기존 QA 보고서/fixture 데이터·JSON/YAML/lock/.env·Dockerfile·SQL migration·schema.prisma·CSS/HTML/SVG 등은 제외한다. 설정/DB 작업의 **실행 코드**인 vite.config.ts/prisma.config.ts/prisma/seed.ts 및 scripts/config 모듈은 아래에 명시한 경우에만 포함한다. 실행/설정 값 변경/SQL 원문 변경/DB 접속은 하지 않는다.

## backend

- [backend/prisma.config.ts](../../backend/prisma.config.ts)
- [backend/prisma/seed.ts](../../backend/prisma/seed.ts)
- [backend/scripts/auth-prepare.mjs](../../backend/scripts/auth-prepare.mjs)
- [backend/scripts/auth-settings.mjs](../../backend/scripts/auth-settings.mjs)
- [backend/scripts/backend.mjs](../../backend/scripts/backend.mjs)
- [backend/scripts/bootstrap-admin.mjs](../../backend/scripts/bootstrap-admin.mjs)
- [backend/scripts/bootstrap-settings.mjs](../../backend/scripts/bootstrap-settings.mjs)
- [backend/scripts/db.mjs](../../backend/scripts/db.mjs)
- [backend/scripts/f05-qa-driver.mjs](../../backend/scripts/f05-qa-driver.mjs)
- [backend/scripts/f06-qa-driver.mjs](../../backend/scripts/f06-qa-driver.mjs)
- [backend/scripts/f06-qa-fixture.mjs](../../backend/scripts/f06-qa-fixture.mjs)
- [backend/scripts/f07-migration-check.mjs](../../backend/scripts/f07-migration-check.mjs)
- [backend/scripts/f07-qa-driver.mjs](../../backend/scripts/f07-qa-driver.mjs)
- [backend/scripts/f07-qa-fixture.mjs](../../backend/scripts/f07-qa-fixture.mjs)
- [backend/scripts/f17-migration-check.mjs](../../backend/scripts/f17-migration-check.mjs)
- [backend/scripts/f17-offline-security-check.mjs](../../backend/scripts/f17-offline-security-check.mjs)
- [backend/scripts/f17-qa-driver.mjs](../../backend/scripts/f17-qa-driver.mjs)
- [backend/scripts/f17-qa-fixture.mjs](../../backend/scripts/f17-qa-fixture.mjs)
- [backend/scripts/lifecycle-check.mjs](../../backend/scripts/lifecycle-check.mjs)
- [backend/scripts/local-db.mjs](../../backend/scripts/local-db.mjs)
- [backend/scripts/mfa-prepare.mjs](../../backend/scripts/mfa-prepare.mjs)
- [backend/scripts/mfa-recovery.mjs](../../backend/scripts/mfa-recovery.mjs)
- [backend/scripts/mfa-settings.mjs](../../backend/scripts/mfa-settings.mjs)
- [backend/scripts/offline-mfa.mjs](../../backend/scripts/offline-mfa.mjs)
- [backend/scripts/settings.mjs](../../backend/scripts/settings.mjs)
- [backend/src/app.module.ts](../../backend/src/app.module.ts)
- [backend/src/common/config/runtime.ts](../../backend/src/common/config/runtime.ts)
- [backend/src/common/http/configure.ts](../../backend/src/common/http/configure.ts)
- [backend/src/common/http/error.filter.ts](../../backend/src/common/http/error.filter.ts)
- [backend/src/common/prisma/prisma.service.ts](../../backend/src/common/prisma/prisma.service.ts)
- [backend/src/main.ts](../../backend/src/main.ts)
- [backend/src/modules/auth/auth-security.ts](../../backend/src/modules/auth/auth-security.ts)
- [backend/src/modules/auth/auth.controller.ts](../../backend/src/modules/auth/auth.controller.ts)
- [backend/src/modules/auth/auth.guards.ts](../../backend/src/modules/auth/auth.guards.ts)
- [backend/src/modules/auth/auth.service.ts](../../backend/src/modules/auth/auth.service.ts) — 1차 검토 완료, 재적용 제외
- [backend/src/modules/auth/mfa-crypto.ts](../../backend/src/modules/auth/mfa-crypto.ts)
- [backend/src/modules/auth/mfa.controller.ts](../../backend/src/modules/auth/mfa.controller.ts)
- [backend/src/modules/auth/mfa.service.ts](../../backend/src/modules/auth/mfa.service.ts)
- [backend/src/modules/auth/password-credentials.service.ts](../../backend/src/modules/auth/password-credentials.service.ts)
- [backend/src/modules/auth/password.service.ts](../../backend/src/modules/auth/password.service.ts)
- [backend/src/modules/auth/signup-blocklist.ts](../../backend/src/modules/auth/signup-blocklist.ts)
- [backend/src/modules/auth/signup-policy.ts](../../backend/src/modules/auth/signup-policy.ts)
- [backend/src/modules/auth/signup.service.ts](../../backend/src/modules/auth/signup.service.ts)
- [backend/src/modules/bootstrap/bootstrap.ts](../../backend/src/modules/bootstrap/bootstrap.ts)
- [backend/src/modules/health/health.controller.ts](../../backend/src/modules/health/health.controller.ts)
- [backend/src/modules/members/member-policy.ts](../../backend/src/modules/members/member-policy.ts)
- [backend/src/modules/members/members.service.ts](../../backend/src/modules/members/members.service.ts)
- [backend/tests/config.test.ts](../../backend/tests/config.test.ts)
- [backend/tests/database.test.ts](../../backend/tests/database.test.ts)
- [backend/tests/f05-settings.test.mjs](../../backend/tests/f05-settings.test.mjs)
- [backend/tests/f05.test.ts](../../backend/tests/f05.test.ts)
- [backend/tests/f06-settings.test.mjs](../../backend/tests/f06-settings.test.mjs)
- [backend/tests/f06.test.ts](../../backend/tests/f06.test.ts)
- [backend/tests/f07.test.ts](../../backend/tests/f07.test.ts)
- [backend/tests/f17-settings.test.mjs](../../backend/tests/f17-settings.test.mjs)
- [backend/tests/f17.test.ts](../../backend/tests/f17.test.ts)
- [backend/tests/fixtures.ts](../../backend/tests/fixtures.ts)
- [backend/tests/http.test.ts](../../backend/tests/http.test.ts)

## frontend

- [frontend/config/proxy.ts](../../frontend/config/proxy.ts)
- [frontend/src/app/App.tsx](../../frontend/src/app/App.tsx)
- [frontend/src/features/auth/AuthPages.tsx](../../frontend/src/features/auth/AuthPages.tsx) — 1차 검토 완료, 재적용 제외
- [frontend/src/features/auth/AuthProvider.tsx](../../frontend/src/features/auth/AuthProvider.tsx)
- [frontend/src/features/auth/MfaPages.tsx](../../frontend/src/features/auth/MfaPages.tsx)
- [frontend/src/features/auth/SignupPages.tsx](../../frontend/src/features/auth/SignupPages.tsx)
- [frontend/src/features/auth/mfa.ts](../../frontend/src/features/auth/mfa.ts)
- [frontend/src/features/auth/session.ts](../../frontend/src/features/auth/session.ts)
- [frontend/src/features/auth/signup.ts](../../frontend/src/features/auth/signup.ts)
- [frontend/src/features/status/StatusPage.tsx](../../frontend/src/features/status/StatusPage.tsx)
- [frontend/src/main.tsx](../../frontend/src/main.tsx)
- [frontend/src/shared/api/health.ts](../../frontend/src/shared/api/health.ts)
- [frontend/src/shared/ui/Button.tsx](../../frontend/src/shared/ui/Button.tsx)
- [frontend/src/shared/ui/Feedback.tsx](../../frontend/src/shared/ui/Feedback.tsx)
- [frontend/src/shared/ui/Input.tsx](../../frontend/src/shared/ui/Input.tsx)
- [frontend/tests/auth-ui.test.ts](../../frontend/tests/auth-ui.test.ts)
- [frontend/tests/auth.test.ts](../../frontend/tests/auth.test.ts)
- [frontend/tests/health.test.ts](../../frontend/tests/health.test.ts)
- [frontend/tests/mfa-ui.test.ts](../../frontend/tests/mfa-ui.test.ts)
- [frontend/tests/mfa.test.ts](../../frontend/tests/mfa.test.ts)
- [frontend/tests/proxy.test.ts](../../frontend/tests/proxy.test.ts)
- [frontend/tests/signup-ui.test.ts](../../frontend/tests/signup-ui.test.ts)
- [frontend/tests/signup.test.ts](../../frontend/tests/signup.test.ts)
- [frontend/tests/ui.test.ts](../../frontend/tests/ui.test.ts)
- [frontend/vite.config.ts](../../frontend/vite.config.ts)

## qa

- [qa/config/targets.mjs](../../qa/config/targets.mjs)
- [qa/scripts/f01-lifecycle-observe.mjs](../../qa/scripts/f01-lifecycle-observe.mjs)
- [qa/scripts/f01-offline-check.mjs](../../qa/scripts/f01-offline-check.mjs)
- [qa/scripts/f01-secret-storage-check.mjs](../../qa/scripts/f01-secret-storage-check.mjs)
- [qa/scripts/f02-check.mjs](../../qa/scripts/f02-check.mjs)
- [qa/scripts/f02-security-check.mjs](../../qa/scripts/f02-security-check.mjs)
- [qa/scripts/f03-browser.mjs](../../qa/scripts/f03-browser.mjs)
- [qa/scripts/f06-browser.mjs](../../qa/scripts/f06-browser.mjs)
- [qa/scripts/f06-http.mjs](../../qa/scripts/f06-http.mjs)
- [qa/scripts/f07-browser.mjs](../../qa/scripts/f07-browser.mjs)
- [qa/scripts/f07-http.mjs](../../qa/scripts/f07-http.mjs)
- [qa/scripts/f17-browser.mjs](../../qa/scripts/f17-browser.mjs)
- [qa/scripts/f17-http.mjs](../../qa/scripts/f17-http.mjs)
- [qa/scripts/lib/cdp.mjs](../../qa/scripts/lib/cdp.mjs)
- [qa/scripts/lib/results.mjs](../../qa/scripts/lib/results.mjs)
- [qa/scripts/run-smoke.mjs](../../qa/scripts/run-smoke.mjs)
- [qa/tests/config.test.mjs](../../qa/tests/config.test.mjs)
- [qa/tests/e2e/status.mjs](../../qa/tests/e2e/status.mjs)
- [qa/tests/integration/health.test.mjs](../../qa/tests/integration/health.test.mjs)
- [qa/tests/security/f05-boundaries.test.mjs](../../qa/tests/security/f05-boundaries.test.mjs)
- [qa/tests/security/usage-metadata.test.mjs](../../qa/tests/security/usage-metadata.test.mjs)

## tools

- [tools/usage/cli.mjs](../../tools/usage/cli.mjs)
- [tools/usage/core.mjs](../../tools/usage/core.mjs)
- [tools/usage/paths.mjs](../../tools/usage/paths.mjs)
- [tools/usage/service.mjs](../../tools/usage/service.mjs)
- [tools/usage/source.mjs](../../tools/usage/source.mjs)
- [tools/usage/tests/usage.test.mjs](../../tools/usage/tests/usage.test.mjs)

목록 외 파일은 자동 추가하지 않는다. 승인 후 신규 파일/이동·삭제/사용자 동시 변경이 발견되면 범위를 조율하고 해당 파일은 대기한다.
