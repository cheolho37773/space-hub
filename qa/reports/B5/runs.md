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

## 회차 2/3 (2026-12-28, Codex P2 5건 수정 후 재테스트, 미커밋 작업 트리)

- 사전: `pnpm build`(backend·frontend) 성공 후 실행(로그 `.cache/runs/B5/build-*-2.log`). 추가 migration 없음.
- 통합 `node qa/scripts/b5-api.mjs 2` → `.cache/runs/B5/api-2.json`: 234/234 PASS(회차 1의 212 유지 + R01~R04 22건).
  - R01 유지 채널이 외부 공유로 바뀜 → 확인 요구(기본·건물 채널 모두), 거부 시 버전 유지, 확인 후 저장 시 extShared 저장, 이미 확인된 채널은 재요구 없음, 해제 상태 저장 200·Slack 호출 0, 외부 해제 후 저장 시 비외부로 갱신.
  - R02 member 행 잠금을 잡고 confirm→unlink 순으로 대기시킨 뒤 해제: 둘 다 200, 연결 행 0·link null(unlink가 마지막).
  - R03 사용자 조회 1.5초 지연 중 해제: 409 SLACK_NOT_READY, DM 발송·conversations.open 0, 재연결 뒤 pending null.
  - R04 5회 실패·unlink·DM 실패 뒤 60초 안 재시작 429, pending null, 실패 행 failedAttempts=5로 유지.
- 단언 변경(약화 아님): "5회 실패 직후 재시작 200"은 R04로 인해 429가 되므로, 429 확인 뒤 createdAt을 2분 전으로 되돌려 재시작 200을 확인. 이유: 확인 행을 삭제하지 않고 무효 상태로 남겨 60초 제한을 유지하는 것이 새 설계다. "행 삭제" 단언은 없었고 pending=null·NOT_PENDING 단언은 그대로 통과.
- 브라우저 1440 라이트 41/41 PASS(`browser-1.json`): R05 직접 입력 ID로 시작→입력 없이 다시 받기 성공(같은 ID DM 1건 증가), 새로고침 뒤 ID 입력란 비어 있음→재입력해 다시 받기 성공; R01 외부로 바뀐 유지 채널 저장 시 경고·확인 체크 전 저장 비활성→확인 후 저장 성공; 회차 1 흐름 회귀 통과. 스크린샷 `qa/artifacts/B5/`.
- 스크립트 수정 이력(제품 결함 아님): 새로고침 직후 구 DOM을 읽는 경쟁, DM 증가 대기 누락 → 대기 추가 후 재실행. 중간 1회 `CDP timeout: Page.navigate`(인프라)도 동일 스크립트 재실행.
- 정리: 합성 사용자·건물·이력 행 0건, 공용 행 복원 검증, 자기 PID(serve) 종료. 43122 vite는 기존 프로세스라 그대로 둠.
- 미검증: 실제 slack.com, 390·다크(B8).
