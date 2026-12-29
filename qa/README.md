# 독립 QA

승인된 [PLAN-004 v1.0](../docs/plans/PLAN-004-F04-independent-qa.md)에 따른 Node.js 24.22.2 / pnpm 10.34.9 기반 무의존 QA 패키지다. 설치 없이 `qa/`에서 실행한다.

```sh
pnpm test:config
pnpm test
```

`test:config`는 실제 서비스 없이 대상/출력 거절, 비밀 없는 정상·실패·차단 JSON, CLI nonzero, 기존 F03 진입점 구문을 확인한다. `test`는 API integration 후 실제 Chrome 웹 E2E를 각각 한 번 실행한다. API가 실패하면 E2E는 `not-run`이다. 자동 실패 재시도는 0이며 bounded UI 관찰은 시나리오 재실행이 아니다.

QA 대상은 API `http://127.0.0.1:3001`, 웹 `http://127.0.0.1:5174`, DB loopback15433이다. 서비스 소유자가 테스트 모드·DB 대상을 확인하고 준비해야 한다. runner는 서버/DB를 시작·중단하거나 데이터를 쓰지 않는다. `/status`의 `/api` 요청과 backend의 기존 `backend/.cache/f02/api-test.log` 요청 ID를 읽기만 하여 연결한다. Chrome은 기존 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`을 사용한다. 추가 도구를 설치하지 않는다.

CLI 옵션은 `--api=<정확한 QA 주소>`, `--web=<정확한 QA 주소>`, `--output=<qa/artifacts/F04/새 디렉터리의 절대 경로>`뿐이다. 옵션 생략을 권장한다. 개발 포트, 다른 호스트/별칭, 사용자정보·query·fragment, 알 수 없는 옵션, 상위 경로·다른 역할·심볼릭 링크·기존 출력 경로는 거절한다.

결과는 새 `artifacts/F04/<실행-ID>/result.json`과 E2E `status.png`에 배타적으로 기록한다. Chrome 임시 프로필도 같은 실행 폴더에 만들고 이번 Chrome 종료를 확인하면 삭제한다. 원문 오류·환경 변수·응답 전체를 출력하지 않는다. artifacts는 Git 제외다. 설정 테스트의 합성 증거/임시 폴더는 테스트 종료 시 정리한다.

실행 전 [F04 실행 원본](reports/F04/runs.md)의 같은 범위 누적 회차를 확인해 시작을 기록하고 종료 후 실제 결과·실행 ID·증거를 갱신한다. 최대 3회(최초/환경 실패 포함), 통과 즉시 종료, 4회차 전 사용자 추가 승인이 필요하다. 새 실행 ID·다른 담당자·명령 변경은 한도를 초기화하지 않는다. 실패 범위만 `pnpm test:integration` 또는 `pnpm test:e2e`로 재검증하며 이미 통과한 범위를 반복하지 않는다. [보고 양식](reports/template.md)을 재사용한다.

F03의 기존 `node scripts/f03-browser.mjs [routes real-api layout storage simulated-errors]` 인터페이스·시나리오·산출물 위치는 유지하며 CDP 전송과 Chrome 수명주기만 `scripts/lib/cdp.mjs`를 공유한다. F04는 F03 전체를 재실행하지 않는다.
