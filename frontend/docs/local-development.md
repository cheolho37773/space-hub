# 프런트엔드 로컬 실행

Node.js 24.22.2와 pnpm 10.34.9를 사용합니다. `frontend/`에서 아래 명령을 실행합니다.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

## IntelliJ에서 실행

1. [로컬 PostgreSQL 실행 안내](../../backend/docs/local-database.md)와 [F02 백엔드 로컬 실행 안내](../../backend/docs/backend-development.md)에 따라 개발 DB와 백엔드를 준비합니다.
2. IntelliJ로 저장소를 열고 Node.js 및 pnpm 경로를 설정합니다. npm Run Configuration의 package.json은 실행할 역할의 파일, working directory는 해당 파일이 있는 폴더를 선택합니다.
3. `backend/package.json`의 `start:dev`를 실행합니다. 웹은 별도 구성을 만들어 `frontend/package.json`의 `dev`를 실행합니다.
4. 브라우저에서 [홈](http://127.0.0.1:5173/)을 열고 **서비스 상태**로 이동합니다. API 서버 **연결됨**, 데이터베이스 **준비 완료**, 마지막 확인 시각을 확인합니다. **다시 확인**을 선택하면 새 상태를 조회합니다. [서비스 상태 주소](http://127.0.0.1:5173/status)를 직접 열거나 새로고침해도 같은 화면을 확인할 수 있습니다.

## QA와 빌드 미리보기

| 명령 (frontend/) | 웹 | API 프록시 |
| --- | --- | --- |
| `pnpm dev` 또는 `pnpm preview` | `127.0.0.1:5173` | `127.0.0.1:3000` |
| `pnpm dev:qa` 또는 `pnpm preview:qa` | `127.0.0.1:5174` | `127.0.0.1:3001` |

`preview` 계열은 `pnpm build` 후 실행합니다. 둘 중 같은 포트를 쓰는 명령은 한 번에 하나 실행합니다. 이미 포트를 사용 중이면 서버가 오류를 표시합니다. QA API는 백엔드의 `start:test`를 사용합니다.

기본 설정에서 환경 파일은 선택 사항입니다. 프록시 설정을 명시하는 경우 [예시](../.env.example)를 사용합니다. QA 값은 `.env.qa`에, 개발 및 기본 미리보기 값은 각각 `.env.development`, `.env.production`에 둘 수 있습니다. 브라우저는 현재 출처의 `/api/health/live`와 `/api/health/ready`를 호출합니다.

## 이후 단계 인계

상태 확인은 화면에서만 보관하며 페이지 이동 시 진행 중인 요청을 취소합니다. 계정별 데이터를 추가할 때 로그아웃 또는 계정 전환 시 이전 계정의 진행 중인 요청을 취소하고 계정 키에 연결된 상태 및 캐시를 삭제합니다. 배포 단계에서는 SPA 경로 fallback과 동일 출처 `/api` 리버스 프록시가 필요합니다.
