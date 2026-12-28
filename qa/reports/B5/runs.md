# B5 QA 실행 기록

## 회차 1/3 (2026-12-28, 브랜치 feat/117-b5-slack-settings, 기준 커밋 3fe2c8d + 작업 트리)

- 범위: B5-01~08(AC F35·F36·F37·SEC-08·ATT-07). 경량 D-91: 실제 DB/API 통합 + 브라우저 1회(1440 라이트).
- 준비: 공용 dev DB(migration 20261228010000 적용분), 접두어 `qa-b5-<8hex>`. Slack은 loopback 가짜 서버, 가짜 토큰 `xoxb-qab5-*`.
- 주의: `loadSlackSettings`는 `.env.slack.*`가 없으면 프로세스 env 주입을 충돌로 거부(`backend/scripts/slack-settings.mjs:validateSlackSettings`). 그래서 `AppModule.register`의 slackConfig 인자(기존 F22 fixture와 같은 DI 이음새)로 주입함(우회 아님, `.env*` 미접촉). PM 확인 필요.
- 명령: `node qa/scripts/b5-api.mjs` → `.cache/runs/B5/api-1.json`(212 항목), `node qa/scripts/b5-serve.mjs`(43121+가짜 Slack 43199) + `node qa/scripts/b5-browser.mjs` → `.cache/runs/B5/browser-1.json`, 스크린샷 `qa/artifacts/B5/`.
- 결과: API 212/212 PASS(실패 0). 브라우저 25/25 PASS(첫 시도 2건은 스크립트의 버튼 활성 대기 누락, 제품 결함 아님 → 스크립트만 수정해 재실행).
- 커버: 운영자 7·회원 5 엔드포인트 권한(회원 403·비로그인 401·MFA 없음/오래됨·CSRF·Origin), 상태 전이 6종(429 포함), 해제 중 Slack 호출 0, 잠금 7종, 규칙 검증, 채널 NOT_FOUND/ARCHIVED/NOT_MEMBER/외부 공유 확인, 409 버전·동시 PUT 1승1패, 이력 행·before/after, 연결 해제·TOKEN_INVALID 상태 규칙만 저장 200(FIX 회귀) 및 채널 변경 409, 테스트 발송(고정 문구·60초 제한·대체·502 사유), 코드(오류·5회 잠금·만료 410·재시작 무효화·이메일 일치만으로 미연결), 게스트/봇/삭제/타 워크스페이스 거부, 중복 연결·동시 확인 1승1패, DM 실패 시 확인 제거, 승인 대기 start/confirm 403, prefs, 비활성(SLACK_ENABLED=false), 응답·로그·DB에 토큰·코드 없음.
- FIX 2건 회귀: 코드 오류 시 남은 횟수 갱신·0이면 IDLE(브라우저 "남은 시도 4회" 확인), 규칙만 저장(미변경 채널 재확인 없음) PASS.
- 정리: 합성 사용자·세션·MFA·건물·이력 행 삭제, 공용 단일 행(slack_workspace_state·notification_settings·rules 10행) 실행 전 값으로 복원·검증. auth_throttles는 자체 만료 창이라 삭제하지 않음(실행당 +16행, 최대 1시간 내 만료).
- 미검증: 실제 slack.com/테스트 워크스페이스(auth.test·테스트 발송·DM), 390·다크(B8), 실제 Slack 외부 공유 채널 동작.
