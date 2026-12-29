# F22-FLOOR 검증 기록

2026-12-02 · PLAN-036 v1.1 · issue58/feat/58-floor-operating-exceptions · UI07 aab76c9 이후 작업 트리. 사용자 “네”로 root backend/frontend/qa 직접수정 예외 승인. 담당 root 단일 담당, 서브 미호출. 자동 재시도0·기본 최대3회·성공 후 같은 범위 반복0.

| 범위 | 회차 | 실제 명령/대상 | 결과 |
| --- | --- | --- | --- |
| DB 사전 상태 | 1 | backend: node scripts/f22-db.mjs status dev | 정상 PENDING 종료1: 기존18개, 승인 신규1개만 미적용 |
| Prisma 생성 | 1 | node scripts/f22-db.mjs generate dev | PASS, shadow 연결0 |
| backend 빌드 | 1 | backend: pnpm build | PASS |
| backend 단위/DB도구 | 1 | node --test dist/tests/f22-policy.test.js dist/tests/f22-service.test.js tests/f22-db.test.mjs | 15 PASS |
| 보존 검사 준비 | 1 | 잘못된 backend 상대경로로 스크립트 작성/실행 | FAIL: cwd가 이미 backend인데 backend/를 중복 사용. 스크립트 실행/DB 연결0, MODULE_NOT_FOUND |
| 보존 기준 기록 | 2 | node scripts/f22-floor-db-check.mjs before | PASS: 원래 경로에 파일을 작성하고 실행, 결과는 비추적 .cache/F22-FLOOR/migration-before.json |
| migration deploy | 1 | node scripts/f22-db.mjs deploy dev | PASS: 20261202020000_f22_floor_operating 적용 |
| 기존 데이터 보존 | 1 | node scripts/f22-floor-db-check.mjs after | PASS: 기존 운영 정책/표/휴무/이력 signature·층 id/status/version·기존 리소스/인증 테이블 건수 동일. 층 신규 정책0 |
| PostgreSQL 제약 | 1 | node scripts/f22-floor-db-constraints.mjs | PASS: XOR/unique/FK/대상불변/INHERIT표금지/revision단계 SQLSTATE6개, 층 버전+1·cascade·rollback 잔여0 |
| frontend 타입 | 1 | frontend: pnpm typecheck | PASS |
| frontend 기존 영향 | 1 | node --disable-warning=ExperimentalWarning --test tests/f22-operating.test.ts tests/ui06-operating.test.ts | 11 PASS, 변경 DTO/상속 기대값 반영 |
| frontend 층 신규 | 1 | node --disable-warning=ExperimentalWarning --test tests/f22-floor-operating.test.ts --test-name-pattern='F22 FLOOR' | 3 PASS: 경로/엄격DTO/부모version/3출처/3중교집합 |
| frontend 기본정보 SSR | 1 | node --disable-warning=ExperimentalWarning --test --test-name-pattern='UI07 5탭' tests/ui03-resources.test.ts | 1 PASS: 기본 정보 관리 버튼0·초기 운영 폼0·탭키보드5개 |
| frontend 최종 타입 | 2 | pnpm typecheck | PASS: 신규 층 테스트 추가 후 확인 |
| frontend 빌드 | 1 | pnpm build | PASS |
| frontend 최종 빌드 | 2 | pnpm build | PASS: 상속 휴무 안내 문구 보완 후 |
| 실제 API | 1 | backend: node scripts/f22-floor-api-check.mjs 1 | 43 PASS: 3중 교집합·같은층/다른층·휴무 우선·버전/no-op·역할/MFA/Origin/CSRF/엄격입력·부모404·비활성404·동시 층쓰기200/409·삭제 preview/cascade. 소유 합성 데이터 정리 완료 |
| 상위/하위 동시성 추가 | 2 | node scripts/f22-floor-api-check.mjs 2 | 기존43건 재실행 없이 건물 시간 변경/층 휴무 동시 실행과 공간 snapshot 버전 정합만4건. 4 PASS·소유 합성 데이터 정리 완료 |
| 격리 브라우저 | 1 | node qa/scripts/f22-floor-browser.mjs 1 | PASS: 기본 정보 버튼0·층 선택·건물/층 휴무 출처·자기 휴무만 해제·다른층 격리·공간 층 상속·회원읽기. 1440라이트/360다크 캡처2개 직접 확인, 넘침0 |
| 최종 migration 상태 | 1 | node scripts/f22-db.mjs status dev | PASS: 총19개 적용, pending0 |

원본: [API1](api-1.json), [API2](api-2.json), [브라우저1](browser-1.json). DB 실행 결과는 위 실제 CLI 출력의 안전 메타데이터로 기록했다. Prisma 생성물이 추가한 주석의 후행 공백을 정리했으며 기존 줄의 무관한 공백 변경은 최종 diff에서 제거했다. 코드 의미 변경은 없다. Node24.22.3/요구24.22.2 및 번들500kB 경고는 기존 상태로 실패가 아니다.

사용자 backend 중지 답변을 받은 뒤43121 LISTEN0을 확인했다. 배포 도구는 backend만 중지 조건으로 좁혀 frontend를 유지할 수 있게 했으며 정확한 공용 DB/role/19개 checksum 이력을 검증한다. 별도 DB/schema/container/설치/환경 변경0. 실제 API 검증은 기존 fixture 준비→검증→소유 데이터 정리를 한 명령으로 묶었다. 사용자 인증·MFA 기간은 변경하지 않았다.

사용자 Vite가 중지돼43122 LISTEN0을 확인한 뒤 root가 pnpm dev --host 127.0.0.1 --port 43122 --strictPort로 검증용 Vite를 직접 실행했다. 브라우저 모든 API는 전송 전 대역으로 처리했고 실제 API 전달0·DB쓰기0이다. root 소유 PID42387만 종료했고 세션 종료143은 의도한 SIGTERM이다. 사용자 프로세스 임의 종료0.

실제 IntelliJ 사용자의 저장/수용 확인과 원격 push/PR/병합은 대기다. 기존 F22 전체 API/UI05/UI06/UI07 브라우저는 반복하지 않았다.
