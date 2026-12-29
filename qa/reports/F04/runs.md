# F04 독립 QA 환경·검증 기록

- 승인: PLAN-004 v1.0, 2026-11-17 KST 사용자 “PLAN-004 v1.0 F04 승인합니다”.
- 단독 작성자: `/root/qa_f04`, 실제 모델 GPT-6.1 Sol · high. 쓰기 `qa/**`만.
- 계약: F02 기반 API v1.0. 대상: F04 작업 트리(커밋/전송 없음).
- 자동 재시도: 0. 외부 의존성/브라우저 설치: 없음. fixture: 고정 health 상태와 합성 미등록 경로만.
- 준비 인계: 기존 API PID96696, loopback3001 ready200 및 같은 PID의 loopback15433 ESTABLISHED 연결을 오케스트레이터가 확인. 기존 F03 backend test 모드/DB 대상 검증 인계 재사용. 웹은 frontend 소유자가 `pnpm dev:qa`로 loopback5174를 준비(세션5423), QA 종료 후 해당 소유자가 이번 서버만 정리. 개발3000/5173/15432는 미접촉.
- 서비스 준비의 최초 bind EPERM/권한 재실행은 frontend 준비 기록으로 분리하며 이 QA 테스트가 시작되지 않아 smoke 회차에 포함하지 않음.

## 실행·누적 회차

| 검증 범위·AC | 회차 | 시작/종료(UTC) | 명령 | 실행 ID/증거 | 결과 | 수정 근거 |
| --- | --- | --- | --- | --- | --- | --- |
| config·AC01/02/05/06 | 1/3 | 2026-11-17T06:18Z / 2026-11-17T06:19:04+00:00 | `cd qa && pnpm test:config` | Node TAP 7/7 | **통과**(exit0) | 최초 실행; 성공 후 재실행 없음 |
| integration·AC03 | 1/3 | 2026-11-17T06:19:19.221Z / 2026-11-17T06:19:19.246Z | `cd qa && pnpm test`(권한 절차) | 아래 실행 JSON | **통과**(10 checks) | 최초 실행; 재실행 없음 |
| E2E·AC04 | 1/3 | 2026-11-17T06:19:19.246Z / 2026-11-17T06:19:19.940Z | 위 통합 명령의 E2E | 아래 JSON/스크린샷 | **통과**(8 checks) | 최초 실행; 재실행 없음 |

## 결함·추가 승인

현재 없음. 최초 포함 최대3회, 통과 즉시 종료. 4회차 승인 없음.

## 판정·한계·정리

- **F04-AC01 통과:** private ESM 독립 package, 실제 Node24.22.2/pnpm10.34.9 확인, 4개 실행 인터페이스. 추가 의존성/잠금 파일/설치 없음. 실제 명령은 위 두 번만 실행했다. 통과 범위를 개별 명령으로 중복 실행하지 않음.
- **F04-AC02 통과:** exact API3001/웹5174만 허용. dev/외부/별칭/userinfo/query/fragment, 알 수 없는/중복 옵션, 상위 경로/역할 밖/중첩 출력/심볼릭 링크/기존 증거 덮어쓰기를 config에서 거절. 실제 DB15433은 ready 응답 추론이 아닌 소유자 기존 test 검증+오케스트레이터의 현재 PID TCP 연결 증거를 연결함.
- **F04-AC03 통과:** 실제 live200/ok, ready200/ready, UUIDv4, 미등록404 NOT_FOUND 구조·ID 일치·원문 경로 비반사. DB 쓰기0.
- **F04-AC04 통과:** 실제 Chrome `/status` 직접 진입, 정상 API/DB UI·유효한 확인 시각, 웹5174 동일출처 health2건의200/UUID 및 backend3001 로그 일치. 스크린샷 육안으로 정상 서비스 UI 확인.
- **F04-AC05 통과:** synthetic 성공/실패/환경 차단의 별도 상태·시각·실행 ID·기대/실제 요약 JSON 기록/원문 예외 제거, 기존 파일 재기록 거절 및 잘못된 runner 옵션 exit1 확인. 실제 실패 주입/서비스 중단은 하지 않음. 자동 재시도0, 통합 실행의 하위 범위 중복 호출0. 권한 요청 후 실제 테스트 프로세스는 한 번 시작되어 성공함.
- **F04-AC06 통과:** artifacts Git 제외(`git check-ignore` 확인), 최종 실행 폴더에 result.json/status.png만 존재하여 격리 Chrome 프로필 삭제 확인. 합성 config 폴더/심볼릭 링크도 테스트 후 제거. 원문 오류/전체 응답/환경 변수·인증정보 수집 없음. F03 diff는 전송·attach·close 공통화뿐이며 키 입력·시나리오·기존 진입점·출력 위치 보존, 구문검사 통과.

실행 ID: `2026-11-17T06-19-19-220Z_36da5c9b-f3a8-4179-9fd0-2c449bd36a42` · 통합 exit0 · 2026-11-17T06:19:19.221Z~06:19:19.940Z.

- [상세 JSON](../../artifacts/F04/2026-11-17T06-19-19-220Z_36da5c9b-f3a8-4179-9fd0-2c449bd36a42/result.json)
- [Chrome 스크린샷](../../artifacts/F04/2026-11-17T06-19-19-220Z_36da5c9b-f3a8-4179-9fd0-2c449bd36a42/status.png)

변경: `qa/package.json`, `config/targets.mjs`, `fixtures/health.json`, `tests/config.test.mjs`, `tests/integration/health.test.mjs`, `tests/e2e/status.mjs`, `scripts/run-smoke.mjs`, `scripts/lib/results.mjs`, `scripts/lib/cdp.mjs`, 기존 `scripts/f03-browser.mjs`, `reports/template.md`, 본 기록, `README.md`(13파일). 명시한 상대 경로는 모두 qa 기준.

실제 DB 변경·F03 전체 재검증·OAuth/Slack·제품 API/UI 변경은 범위 밖. 기존 F03 제품 검증 결과를 재사용했으며 F03 전체 회귀는 별도로 실행하지 않았다. config의 실패/차단은 합성 검증이고 실제 서비스 장애 검증으로 표시하지 않는다. frontend 소유자가 이번 세션5423에 Ctrl-C를 보내 종료하고 5174 LISTEN 없음까지 확인해 인계했다. 기존 API/DB/사용자 서비스는 보존한다.

신규 중복 검증·반복 역할 호출·도구 재작성 등 개선이 필요한 불필요 반복은 발견하지 않았다. CDP 최소 추출 재사용 및 단일 통합 실행으로 계획상의 중복 방지 절차를 지켰다. 측정하지 않은 사용량 증가를 주장하지 않는다.

**구현·QA 완료 / Git commit·push 미실행 / push 별도 승인 필요.**
