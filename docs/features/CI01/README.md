# CI01 — 기존 실패 테스트 정상화와 CI 단위 테스트 추가 (#95)

상태: **완료(PR 병합 대기)** · 규모 S(테스트·CI·CSS 토큰, API·DB 변경 없음) · 설계 팀·Codex 검수 없음(D-91)

## 1. 현재 상태 (2026-12-27 `dev` `0f9b8c3`에서 측정, 로그 `.cache/runs/CI01/`)

| 영역 | 결과 | 원인 |
| --- | --- | --- |
| backend 컴파일 테스트 29개 파일(`database.test` 제외) | 112 중 **10 실패** | 전부 같은 원인. F12(2026-11-23)부터 앱 시작 시 `GoogleService.onModuleInit`이 브라우저 컨텍스트 정리(`auth-browser-context.ts:90` `db.$transaction` → `tx.$queryRaw`·`deleteMany`)를 실행한다. 그보다 먼저 만든 F06~F11·F17·HTTP 테스트의 가짜 DB(`tests/fixtures.ts:56` `{ isReady }` 등)가 이 호출을 지원하지 않아 앱이 뜨지 않는다. 제품 결함 아님 |
| backend `.mjs` 테스트 25개 | **10 실패** | F21 사진 실DB 테스트 9개는 로컬 비공개 설정(`.env.migrate.test`·`.env.photos.test`)이 없어 시작 전에 멈춘다. F06 launcher 1개는 같은 원인(`ENOENT`)으로 보인다. 로컬 환경 전용 테스트이며 CI 대상이 아니다 |
| frontend 47개 파일 | 204 중 **2 실패** | ① `f18-buildings-ui.test.ts:24` 탭 4개 기대 → F22(#58)가 `운영 시간·휴무` 탭을 추가해 5개. 테스트가 낡음 ② `ui02-theme.test.ts:103` 고정색 금지 → F24가 `styles.css`의 `.timetable-page`에 공간 색 3개(`#7561c4` 등)와 그림자 `#0003`을 직접 넣음. 테마 규칙 위반 |
| CI | typecheck·build만 | 테스트 단계 없음 |

## 2. 변경 계획

1. **backend 테스트 가짜 DB 보강 (테스트만 수정)**
   - `tests/fixtures.ts`에 시작 정리용 최소 stub(`$transaction(fn)` → 빈 `tx`: `$queryRaw` 빈 배열, `deleteMany`·`update` 무동작)을 helper로 추가한다.
   - 실패하는 F06~F11·F17·HTTP 테스트의 가짜 DB에 이 helper를 합친다. 각 테스트의 기존 단언은 바꾸지 않는다.
2. **frontend**
   - F18 테스트의 탭 기대값을 실제 5개(기본 정보·층·공간·운영 시간·휴무·변경 이력)로 고친다. 탭 이름 목록까지 단언해 약화가 아니라 강화한다.
   - `styles.css`의 공간 색 3개와 그림자를 `:root`·다크 테마 semantic 토큰으로 옮긴다. 라이트 화면 값은 그대로 두고, 다크 값은 같은 색 계열에서 대비를 맞춘다. UI02 테스트는 수정하지 않는다.
3. **테스트 분류와 CI**
   - backend `package.json`에 `test:unit`을 추가한다. 실DB·로컬 비공개 설정이 필요한 테스트(`database.test`, F21 실DB `.mjs`, F06 launcher, 기타 `.env.*` 의존)를 제외한 목록이다. 제외 목록과 이유는 `backend/CLAUDE.md`에 적는다.
   - frontend는 기존 `pnpm test`를 쓴다.
   - `ci.yml`의 typecheck·build 뒤에 테스트 단계를 추가하고, 필수 검사 이름(`verify (backend)`·`verify (frontend)`)은 유지한다. 보호 규칙은 바꾸지 않는다.

## 3. 범위 밖·위험

- 제품 동작·API·DB·의존성 변경 없음. F21 실DB 테스트와 `database.test`는 계속 로컬에서만 실행한다(공용 DB 규칙).
- 위험: 다크 모드에서 공간 색 대비가 달라질 수 있다 → 1440 라이트·390 다크 시간표를 브라우저로 1회 확인한다.
- 재시도 한도: 같은 실패 3회까지 자율, 4회차부터 승인.

## 4. 검증 계획

- backend `pnpm run typecheck`·`build`·`test:unit` 전부 통과, frontend `typecheck`·`build`·`pnpm test` 204/204.
- 일부러 테스트를 깨뜨린 커밋 없이, PR CI에서 테스트 단계가 실제로 돌고 통과하는지 확인한다.
- 실DB 테스트는 실행하지 않는다(이번 변경과 무관).

## 5. 승인 기록

- 2026-12-27 사용자 "네 진행해줘" — 이 문서 2~4절 전체 승인.
- GitHub: 이슈 #95, 기준 `origin/dev` `0f9b8c3`, 브랜치 `fix/95-ci-tests`.

## 6. 결과 (2026-12-27)

- backend: `tests/fixtures.ts`에 `withBrowserCleanup`·`withBrowserContext` helper를 추가했다. 이것을 F06~F11 테스트와 `unitHttpApp`에 적용했다.
  - F07은 로그인이 브라우저 컨텍스트 쿠키를 요구하게 된 F12 이후 동작에 맞춰 요청을 보강했다. 기존 단언은 삭제·완화하지 않았다.
- `test:unit`(`scripts/backend.mjs` `test-unit`): 컴파일 테스트(`database.test` 제외)에 DB 연결 없는 `.mjs` 6개를 더한다. 제외는 `database.test`, F21 실DB `.mjs`, `f06-settings`(런처)다. 근거는 `backend/CLAUDE.md`.
- frontend: F18 탭 5개·레이블 순서·키보드 이동(4번째 → 마지막 인덱스 4) 단언을 갱신했다. 공간 색 3개와 툴팁 그림자는 토큰 `--space-color-0~2`·`--shadow-toast`(라이트 값 동일)로 옮겼다.
  - 다크 surface 대비는 6.14·6.70·7.26이다. 이전에는 다크에서도 라이트 색을 그대로 써서 3.31·3.58·4.73이었다.
- CI: typecheck·build 뒤에 `test:unit`(backend)·`pnpm test`(frontend)를 실행한다. 필수 검사 이름은 바꾸지 않았다.
- 로컬 검증:
  - backend: typecheck·build 통과, `test:unit` **135/135**. DB URL 환경변수를 비운 상태로 실행했다.
  - frontend: typecheck·build 통과, `pnpm test` **204/204**.
- 미검증: 시간표 다크 모드 브라우저 확인은 하지 않았다(로그인·데이터가 필요하다). 대비는 계산으로 확인했다. B4 사용자 수동 확인과 B8 전체 화면 점검에서 본다.
- 재시도: backend 2/3, frontend 1/3(F18 키보드 단언 1회 재실행).
  - backend 2회차: 첫 PR CI에서 `f17.test.ts:84`가 실패했다(134/135). 기존부터 가끔 실패하던 시각 경합이다. `now`를 잡은 뒤 `actor()`가 `new Date()`를 다시 읽어 1ms 뒤가 되면 `mfaVerifiedAt <= now`가 거짓이 된다. 테스트의 인증 시각을 `now`로 고정했다. 검증 내용은 같다.
