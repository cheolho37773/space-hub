# DEV03 로컬 자원 요청 제한 예외

기준: [PLAN-027 v1.0](../../docs/plans/PLAN-027-DEV03-local-resource-rate-limit.md). 사용자 승인과 backend watch 중지·3100/9229 해제 판정은 root에서 회수했고 그 뒤 변경했다. backend source/dist는 **build1·선택1 PASS 이후 동결**했다. UI03/F20/DEV02·사용자 staged 변경을 보존했다. 사용자 IntelliJ 수용은 별도 대기다.

## 동작·설정

서버 전용 `DEV_DISABLE_RESOURCE_RATE_LIMIT`은 미지정/정확한 false에서 기존 제한을 유지한다. 정확한 true는 dev/development·127.0.0.1:3100·기존 dev app DB URL에서만 허용한다. test true·production/비loopback·포트/DB 대상 불일치·오타/빈 문자열·상속 충돌은 시작을 거절한다. 현재 지원하지 않는 운영 배포 구성을 지원한다고 주장하지 않는다.

`BuildingService.initial()`은 **항상 기존 authenticate(false)→ACTIVE/운영자·MFA/fresh→쓰기 Origin/CSRF**를 먼저 실행한다. 개발 예외가 유효할 때 그 다음 building-read/write 사용자·IP 카운터 예약만 건너뛴다. 건물/층/공간·삭제/상태·일괄 경로가 같은 진입을 재사용한다. AuthBrowserContext.rate와 다른 로그인/Google/가입/비밀번호/MFA/회원 제한은 수정하지 않았다. API/DTO·버전/기한/상태/잠금·실패 계약도 그대로다.

RuntimeConfig의 선택 속성 `disableResourceRateLimit?: boolean`은 생략=false이며 기존 수동 fixture를 고치지 않았다. `resourceRateLimitDisabled(config?)`는 수동 true의 target/host/port/marker/dev app DB URL을 다시 검사하고 boolean 외 값을 거절한다. BuildingService는 기존 APP_CONFIG를 optional DI로 재사용하며 auth target이 dev인지도 확인한다. 결정된 boolean을 생성자에서 저장하므로 이후 객체 변경으로 예외가 켜지지 않는다.

변경 파일: `scripts/settings.mjs`, `src/common/config/runtime.ts`, `src/modules/buildings/building.service.ts`, `.env.app.example`, `tests/dev03-fixture.ts`, `tests/dev03-resource-rate.test.ts`, 이 문서 및 비추적 `.env.app.dev`의 해당 옵션만이다. 신규 패키지/Prisma/schema/migration/공통 인증 정책 변경은 없다.

## 실제 검증·회차

Node24.22.2/pnpm10.34.9. 실제 package build는 `node scripts/backend.mjs build`→tsc이며 선택 runner에 추가 build가 없다. 실행 전 Node HTTP 대역·Actor 필드·DI 선택 속성과 기존 호출부를 대조했다.

| 범위 | 실제 명령(backend cwd) | 누적 결과 |
| --- | --- | --- |
| build | `pnpm build` | 최초1 PASS |
| DEV03 선택 | `node --test dist/tests/dev03-resource-rate.test.js` | 최초1 PASS,5 tests |

첫 build 호출1건은 메시지 경계에서 **dispatch 전 취소**되어 프로세스가 시작되지 않았고 회차에서 제외했다. 실제 실행은 위1회뿐이며 자동 retry0이다. 기존 전체 auth/UI03/F20/DEV02/설정 suite는 반복하지 않았다.

선택 검사는 실제 Nest DI·AuthService.authenticate/기한·capability·MFA/fresh·AuthSecurity Origin/CSRF·AuthBrowserContext.rate를 실행한다. SQL 경계만 합성 메모리 대역이다. 기본/false에서 실제 rate가 read100/write20을 허용하고 다음 호출429·Retry-After를 반환하며 사용자/IP purpose·한도를 확인했다. dev true에서는 read101/write21의 자원 counter 호출/SQL 쓰기0·session 쓰기0·Actor 불변이고, 별도 rate 호출은 여전히 제한된다. 미인증/PENDING/일반회원관리/MFA 미완료·stale/복구/철회·idle만료/epoch 불일치/F11 강제변경/Origin/CSRF 실패도 모두 예외 전에 차단한다.

증거: `backend/.cache/DEV03/build-1.log`, `selected-1.log`, `env-change.json`, `verification.json`. QA 원본은 QA가 `qa/reports/DEV03/runs.md`에 통합한다. 동일 scope 최초 실패 포함3회/성공 종료이며 새로운 이름으로 한도를 초기화하지 않는다.

## 실제 dev 옵션·복구

2026-11-26T06:46:01.601Z `.env.app.dev`에 해당 옵션만 true로 추가/갱신했다. 일반 파일/비symlink/0600·기존 UTF-8 바이트를 확인했고 수정 구간 밖 바이트/다른 변수값을 메모리에서 대조했다. `.env.*` 기존 ignore 규칙도 확인했다. 실제 전체 내용/비밀/해시는 출력·저장하지 않았고 백업/prepare/재생성·키 교체/Git 조회·쓰기는 하지 않았다. 실제 settings loader로 dev 옵션 true의 검증 성공만 확인했으며 DB에 연결하지 않았다.

IntelliJ backend를 사용자가 재시작하면 API3100에 적용된다. frontend5173은 이 서버 옵션 때문에 재시작할 필요 없다. 현재 남은 DB 카운터를 지우지 않았고 true에서는 해당 자원 카운터를 읽거나 갱신하지 않는다. 복구는 `DEV_DISABLE_RESOURCE_RATE_LIMIT=false` 또는 키 삭제 후 backend 재시작이다. 기존 카운터가 아직 유효하면 원래 제한이 다시 적용될 수 있다. 사용자 프로세스는 대신 시작/종료하지 않았다.

## 독립 QA 대역 인계·한계

`dist/tests/dev03-fixture.js`는 테스트 자동 실행/실제 env·키 읽기·listener·DB 연결·파일 쓰기가 없는 재사용 대역이다. QA에서 직접 import할 수 있다.

```js
import {
  createDev03Fixture, dev03Runtime, dev03Values, dev03Actor
} from '../../backend/dist/tests/dev03-fixture.js'; // QA 파일 위치에 따라 상대경로 조정

const fixture = await createDev03Fixture({ runtime: dev03Runtime(true) });
try {
  await fixture.buildings.initial(fixture.request, true, false);
  const stats = fixture.stats(); // rateCalls/counterWrites/sessionWrites
} finally {
  await fixture.close();
}
```

`createDev03Fixture({runtime?,authTarget?})`는 기존 APP_CONFIG 생략·합성 dev/test 조합을 지원한다. `dev03Values('dev'|'test')`는 비밀이 아닌 합성 설정, `dev03Runtime(disabled,target?)`는 실제 validator 결과를 반환한다. `setActor(Partial<Actor>)`는 기본 유효 합성 Actor에 override를 적용하고, `actor()`는 복사본이다. request는 실제 비연결 IncomingMessage 기반 Request이며 headers를 바꿔 추가 경계를 검사할 수 있다. `auth`, `buildings`, `request`, `stats()`, `close()`를 반환한다. raw SQL·hash·token을 stats에 반환하지 않는다.

독립 QA는 이미 통과한100/20·101/21·설정/권한 전체를 반복하지 말고 수동 잘못된 true 주입/상속 경계·test false·추가 IP/Actor/실패 조합 등 필요한 추가 경계만 선택한다. 일반 API/실DB probe가 필요하지 않다. 사용자 실제 IntelliJ 재시작 후 건물 목록/화면 수용은 미검증이며 별도 사용자 단계다. 이 검증은 DOM/브라우저·실DB·전체 일반 서버 startup/운영 환경 실증이 아니다.

이번 작업에서 소유 테스트 서비스는 시작하지 않았다. 기존 UI03 ordinary3001도 종료 상태이며 추가 health/API·DB 요청, 카운터 삭제, 서버 관리, Git/usage 수집0이다.
