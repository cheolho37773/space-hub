# B6 QA runs

## 회차 1/3 (2026-12-28) — 브랜치 feat/119-b6-slack-delivery, 기준 커밋 3e25d3a + 미커밋 변경

범위: F38 알림 발송(AC-N01~N04·N06~N11, D-93), 회귀 4건(B6-LEASE·GATE·NOTICE·LINK), 요약 API, 발송 상태 카드.

명령(로그 .cache/runs/B6/):
- build: backend/frontend `pnpm build` 통과
- `node qa/scripts/b6-api.mjs` → api-1/2/3.log. 1·2회는 QA 스크립트 결함(데이터 용량·기대값·정리 순서)으로 중단·수정, 제품 코드 변경 없음. 최종 api-3.log: 177/177 PASS. 상세 qa/reports/B6/api-1.json(최종 실행 결과로 덮어씀)
- `node qa/scripts/b5-api.mjs` 회귀: 234/234 PASS (b5 하네스에 기본 worker 격리 인자 추가: eventIds [], timer off)
- 브라우저 `b6-serve.mjs` + `b6-browser.mjs`: 11/11 PASS (1440 라이트: 0건·실패 있음·새로 확인, 390 폭: 가로 넘침·카드 깨짐 없음). 스크린샷 qa/artifacts/B6/

격리: 처리기 timer off, AppModule.register notificationWorker.eventIds = 이번 실행이 만든 이벤트 ID만, runOnce() 직접 호출. 사용자 서버 43121·43121 점유 없음(vite 43122는 기존 프로세스 그대로 사용, 종료하지 않음).

검증 항목(PASS): 이벤트 저장(생성·변경 시간/제목/설명만/명단만·본인/운영자 취소·점검 묶음·가입 신청/심사), 실패 업무 호출 시 이벤트 없음, 멱등 재생 이벤트 1건,
전개(건물 채널 우선·기본 채널 대체·같은 채널 1건·예약자=참석자 1건·직접 입력/미연결/DM 끔/정지 제외·필수 DM은 DM 끔에도 발송·추가 회원은 추가 알림만·묶음 채널 요약 1건),
메시지(채널에 제목·인명·사유 없음, 비공개/상담실 DM 제목 없음, <!channel>·<!here> 이스케이프, 제외 회원 링크·제목 없음, 실패 알림 예약 정보 없음, 공용 요약 운영자 링크 없음·운영자 채널엔 있음),
발송(처리기 2개 동시 1회, lease 만료 회수, 발송 직전 lease 상실 미발송·재선점 1회, 5xx 5회 후 FAILED + 간격 30s/2m/10m/30m ±20%, 429 Retry-After·헤더 없으면 30s, 토큰·채널·권한·기타 오류 즉시 FAILED, 발송 중 해제 시 이후 미발송, 취소·종료·24시간 경과(23h59m 발송/24h1m 건너뜀)·최신 변경 있음·규칙/채널/DM 끔/연결 해제/정지 건너뜀, SLACK_ENABLED=false·해제 시 Slack 호출 0회, 실패 알림 10분 1건·반복 없음),
요약 API(401/403/MFA 없음/쿼리 400, 정확한 키, 24h 집계=DB 일치, 정렬, 수신자 정보 없음, no-store, 앱 계정 권한), 토큰·본문·이름 DB/로그/응답/게시문 미노출, 건물 삭제(outbox·delivery 연쇄 삭제, 미리보기 영향 수 정상).

복원·정리: slack_workspace_state·notification_settings·notification_event_rules·building_slack_channels 저장 전 스냅샷과 일치 확인(restored=true). 이번 실행 사용자·세션·건물·예약·이벤트·delivery 삭제(잔여 0). 다른 데이터의 outbox/delivery 행은 전후 동일(outbox SKIPPED 2건, delivery 0건).
- 1회 실행 중 정리 순서 결함(mfa_factors 삭제)으로 건물 2개가 남아 해당 접두어 건물만 직접 삭제 후 스크립트 수정.
- auth_throttles 행 수가 늘었다(8→46). 로그인·세션 호출의 공용 throttle이며 삭제 금지 규칙에 따라 그대로 둠(B5 실행도 동일 패턴).

미검증: 실제 Slack 워크스페이스 전달(가짜 Slack만), 실제 프로세스 강제 종료(lease 만료는 DB 행 조작으로 모사), 업무 트랜잭션 중간 강제 롤백(실패 호출·409로 이벤트 없음만 확인), 1440·390·다크 전체 점검(B8).

## 회차 2/3 (2026-12-28) — Codex r1 R01·R02·R03 수정 재테스트

- backend 재빌드 통과(build-be2.log). 사용자 서버 없음(43121 비어 있음), 격리·복원 규칙은 1회차와 동일.
- `node qa/scripts/b6-api.mjs 2` → api-4.log, qa/reports/B6/api-2.json: 216/216 PASS (1회차 177 + 신규 39). api-1.json은 보존. countsSame은 auth_throttles 제외 비교로 수정, true.
- R01 PASS: 공개→비공개 전환(제목 없이 발송, 대조군은 제목 포함), 참석자 제외 시 생성·변경·추가 알림 미발송(NOT_PARTICIPANT), DM 끔(일반 DM_OFF 건너뜀, 필수 운영자 취소는 발송), 연결 해제·예약 취소 시 미발송.
- R02 PASS: 해제 중 생성 이벤트는 재연결 후 미발송, RETRY_WAIT 중 해제→재연결은 시각을 당겨도 미발송, openDm 중·pacing 대기 중 해제→재연결은 미발송이며 RETRY_WAIT 복귀 없음, 5xx 처리 중 check는 RETRY_WAIT 유지 후 발송, 연결 상태 reconnect는 대기 알림 유지, disconnect/reconnect/전개/발송 동시 22회 교착·5xx·워커 오류 없음·PROCESSING 잔류 없음, eventIds 밖 행(PENDING 이벤트·RETRY_WAIT delivery 미끼) 변경 없음.
- R03 PASS: 제목 변경 뒤 명단 추가 일괄 전개 시 추가 회원은 PARTICIPANT_ADDED만, 생성 직후 명단 변경, 제외 후 재추가, 제외 후 변경 모두 당시 명단대로 행 생성.
- b5-api.mjs 회귀 재실행: b5-api-2.log.
- 브라우저는 화면 변경이 없어 생략(PM 지시).
- 정리: 사용자·세션·건물·예약·이벤트 잔여 0, 공용 설정 행 복원 확인(restored=true).
- 미검증: 1회차와 동일(실제 Slack, 실제 프로세스 강제 종료, 트랜잭션 중간 강제 롤백). R04(처리기 다수 시 429 공유 제어)는 보류 항목이라 검증 안 함.
