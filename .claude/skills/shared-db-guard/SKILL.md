---
name: shared-db-guard
description: space-hub 공용 로컬 DB(127.0.0.1:15432/space_hub_dev)에 쓰기·마이그레이션·DB 테스트를 하기 전 점검 절차와 금지 명령. backend-impl·test-suite가 DB를 건드리기 전에 사용.
---

# 공용 DB 사전 점검

## 1. 상태 확인 (읽기 전용, 결과를 보고 다음 단계 결정)
```bash
docker ps --filter name=space-hub-local --format '{{.Names}} {{.Status}} {{.Ports}}'
```
- `healthy`이고 `127.0.0.1:15432`인지 확인. 아니면 멈추고 PM에게 보고(임의 기동·재생성 금지. 기동은 backend 담당이 `backend/docs/local-database.md` 절차로).
- 포트를 다른 프로세스가 쓰면 PID·cwd로 어느 프로젝트인지 먼저 확인한다. 다른 프로젝트 DB는 건드리지 않는다.
- 명령은 절대 경로 작업 디렉터리에서 실행한다(이전 `cd` 가정 금지).

## 2. 허용
- 마이그레이션: `backend/`에서 `pnpm run db:migrate`(shadow 없는 deploy) 한 번에 하나, backend-impl만. 이후 `pnpm run db:status`.
- 테스트 데이터: 고유 실행 접두어(예: `qa-<ID>-<시각>-`)를 붙인 합성 데이터만 생성. 정리는 그 접두어·이번 실행이 받은 ID로만.

## 3. 금지
- `prisma migrate reset`, `prisma db push`, `DROP`, `TRUNCATE`, 조건 없는 `DELETE`, 전체 seed, 볼륨 삭제, 새 DB/스키마/컨테이너 생성, test·shadow DB 자동 기동.
- 인자 없는 backend `pnpm test`(실제 DB 테스트 포함). 필요한 테스트 파일만 지정.
- 공유 throttle·세션 데이터 임의 삭제.

## 4. 직렬화
- DB 쓰기 검증은 한 번에 한 에이전트. 다른 팀원이 DB를 쓰는 중이면 끝났다는 메시지를 받은 뒤 시작.
