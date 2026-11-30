# F21 QA 누적 검증 원본

기준: [PLAN-029 v1.1 및 §12](../../../docs/plans/PLAN-029-F21-space-photos.md), [사진 계약](../../../docs/contracts/F21-space-photos-api.md). QA 작성자는 `/root/qa_f21` (실제 GPT-6.1 Sol high). backend→frontend→QA 직렬 인계. 모든 회차는 자동 retry 0이며 개발자·QA 동일 실행을 중복 집계하지 않는다.

## 현재 판정

**독립 UI QA 미완료 / UI 누적 3회 한도 도달 / 추가 승인 대기.** backend 최종 build4·image2·testDB4·devDB1·API2·journal5 PASS는 기존 증거를 재사용한다. frontend type2·build1·개발 UI1·삭제 영향1 PASS도 재실행하지 않았다. 독립 UI2·UI3는 모두 실패했고 시각 캡처는 0장이다. 제품 결함 여부를 확정하지 않았다. Git stage/commit/push, 서비스 시작·종료, DB 변경, 실 API 쓰기, 외부 전송, 비공개 자격 fixture 읽기 모두 0.

## 실행 증거 수집·동결

- frontend `.cache/F21/source-freeze.json`의 11개 파일 SHA-256을 QA 준비에서 대조하여 전부 일치했다. source 쓰기 0. 웹5175의 실제 LISTEN PID81894는 소유 인계와 일치했다.
- backend 원본은 [verification.json](../../../backend/.cache/F21/verification.json). 출력·비공개 fixture를 복사하지 않고 허용된 명령/회차/시각/결과 필드만 [backend-evidence.json](backend-evidence.json)에 투영했다. 초기 정확 시각은 미수집이며 추정하지 않는다.
- backend docs의 build3/이전 서비스·NOT_RUN 표현은 당시 이력이다. 최종 판정은 verification 실제 attempts 및 docs 마지막 §12 결과를 사용한다.

## backend 인계 실행 기록 (재실행 0)

모든 시각은 UTC. `미수집`은 실제 시작·종료 시각이 보존되지 않았음을 뜻한다. 상세 단계 명령은 안전 투영 JSON을 참조한다.

| 범위 | 누적 | 실제 명령 | 시각 | 결과 |
| --- | ---: | --- | --- | --- |
| 설치 | 1 | `pnpm add --save-exact sharp@0.35.5 --reporter append-only --network-concurrency 1 --fetch-retries 0 --store-dir .cache/pnpm/store` | 미수집 ~ 미수집 | FAIL ENOTFOUND registry.npmjs.org under sandbox; no hidden retry |
| 설치 | 2 | `same exact install with network permission and role-local toolEnvironment` | 미수집 ~ 미수집 | PASS sharp 0.35.5, backend package/lock/cache only |
| 설치 | — | `node backend/scripts/db.mjs generate test` | 미수집 ~ 미수집 | PASS |
| 설치 | — | `node backend/scripts/photo-prepare.mjs test` | 미수집 ~ 미수집 | PASS created separate private test key/config/root; no existing overwrite |
| backend build | 1 | `pnpm build` | 미수집 ~ 미수집 | PASS |
| backend build | 2 | `pnpm build` | 2026-11-27T07:32:29.284Z ~ 2026-11-27T07:32:30.611Z | PASS |
| backend build | 3 | `pnpm build` | 2026-11-27T07:48:05.359Z ~ 2026-11-27T07:48:06.688Z | PASS |
| backend build | 4 | `pnpm build` | 2026-11-30T05:41:54.805Z ~ 2026-11-30T05:41:56.315Z | PASS |
| settings-image-crypto | 1 | `node scripts/backend.mjs test tests/f21-image.test.mjs` | 미수집 ~ 미수집 | PASS 5/5 |
| settings-image-crypto | 2 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap tests/f21-lifetime.test.mjs` | 2026-11-30T05:42:24.996Z ~ 2026-11-30T05:42:25.465Z | PASS |
| db-migration-version-permissions-preservation | 1 | `node scripts/f21-preservation.mjs capture test` | 미수집 ~ 미수집 | FAIL before capture/migration; later diagnostic confirms test connection unavailable; error details were initially hidden |
| db-migration-version-permissions-preservation | 2 | `node scripts/f21-preservation.mjs capture test` | 미수집 ~ 미수집 | FAIL stage connect ECONNREFUSED; existing owned test DB container was exited/unhealthy |
| db-migration-version-permissions-preservation | 3 | `sequential capture/deploy/db-check/check launcher using scripts/... paths` | 미수집 ~ 미수집 | FAIL MODULE_NOT_FOUND before preservation script or DB/migration execution; counted conservatively as third environment failure |
| db-migration-version-permissions-preservation | 4 | `복합 단계: backend-evidence.json steps 참조` | 2026-11-27T07:30:19.402Z ~ 2026-11-27T07:30:21.289Z | PASS |
| dev DB 보존 | 1 | `복합 단계: backend-evidence.json steps 참조` | 2026-11-27T07:45:18.397Z ~ 2026-11-27T07:45:19.926Z | PASS |
| api-access-upload-concurrency | 1 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test tests/f21-api.test.mjs` | 2026-11-27T07:32:56.256Z ~ 2026-11-27T07:34:56.273Z | FAIL |
| api-access-upload-concurrency | 2 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap tests/f21-api.test.mjs` | 2026-11-27T07:41:04.648Z ~ 2026-11-27T07:41:14.752Z | PASS |
| journal-parent-deletion-restart | 1 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap tests/f21-journal.test.mjs` | 2026-11-27T07:43:34.362Z ~ 2026-11-27T07:43:50.215Z | FAIL |
| journal-parent-deletion-restart | 2 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap --test-name-pattern=file I/O wait tests/f21-journal.test.mjs` | 2026-11-27T07:45:12.710Z ~ 2026-11-27T07:45:17.257Z | PASS |
| journal-parent-deletion-restart | 3 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap --test-name-pattern=real encrypted files&#124;expired writer&#124;same-count replacement&#124;DB outages tests/f21-journal.test.mjs` | 2026-11-27T07:49:24.702Z ~ 2026-11-27T07:49:36.289Z | PASS |
| journal-parent-deletion-restart | 4 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap tests/f21-io-recovery.test.mjs` | 2026-11-30T05:42:45.964Z ~ 2026-11-30T05:43:04.378Z | FAIL |
| journal-parent-deletion-restart | 5 | `/Users/jason/.nvm/versions/node/v24.22.2/bin/node scripts/backend.mjs test --test-reporter=tap tests/f21-io-recovery.test.mjs` | 2026-11-30T06:10:06.437Z ~ 2026-11-30T06:10:26.107Z | PASS |

test DB4는 PLAN-029 §10 사용자 추가1회, build4/image2/journal4는 §11 사용자 승인, journal5는 §12 사용자 추가1회 승인으로 실행됐다. 이 승인은 새 실행을 허용하지 않는다. API2·journal1~3의 세부 test count는 backend 인계에 따른다. journal1의 IO 세션 오류 기대 SESSION_EXPIRED→실제 SESSION_INVALID는 테스트 기대만 수정해 해당 항목2차 PASS했다. journal3은 영향 worker 항목+새 DB outage만 검사했다. journal4는 최초 누락 이벤트명 미수집 상태의 bounded event timeout FAIL이다. journal5는 진단·대기 순서 수정 후 실제 DB timeout/late FS/crash/orphan/보호파일1 논리 시나리오 PASS로 보완했으며 최초 실패 자체는 보존한다.

API1은 필수 nullable guide 누락과 setup/finally 경계 문제가 정적 분석에서 확인됐으나 최초 상세 오류·정확 실패 구간은 미수집이다. 소유로 확인한 합성6계정/3부모 정리·기존14테이블 보존은 backend 증거이며 당시 context/rate HMAC 소유 IDs 미기록 잔여 transient 해시를 추정 정리하거나 정리 완료로 표시하지 않는다.

backend 최종 diff 검사에는 Prisma 자동 생성 주석4줄 trailing whitespace가 남아 있다. 이미지/기한 중 일부는 제어 시계·지연 Promise 검증이며 실제29초 네트워크 수신·native 즉시 강제 종료 보장으로 확대하지 않는다. dev 사진/배포/백업/키 교체 검증은 없다.

## frontend 인계 실행 기록 (재실행 0)

cwd는 frontend (diff만 저장소 root). source11파일 동결과 최종 인계 문서를 기준으로 반영했다.

| 범위 | 누적 | 명령 | UTC 시각 | 결과 |
| --- | ---: | --- | --- | --- |
| 타입 | 1 | `pnpm typecheck` | 정확 미수집, 2026-11-30 06:18:31Z 이전 완료 | PASS, 소수정 전 버전 |
| 최종 타입 | 2 | `pnpm typecheck` | 2026-11-30 06:19:04~06:19:05Z | PASS |
| build | 1 | `pnpm build` | 2026-11-30 06:19:04Z | PASS, 기존 bundle >500KB 경고 |
| UI 파일상태/권한전환 | 1 | `node --disable-warning=ExperimentalWarning --test tests/f21-photos.test.ts` | 2026-11-30 06:19:04Z | PASS 5/5, Node transport/File 대역 |
| 삭제 impact 영향 | 1 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='F20 preview\|F20 폼/평문\|UI03 SPACE' tests/f20-spaces-deletion.test.ts tests/ui03-resources.test.ts` | 2026-11-30 06:19:57~06:19:58Z | PASS 3/3 |
| frontend diff | 1 | `git diff --check -- frontend` | 정확 미수집, 위 검증 이후 | PASS |

## 독립 UI scope — 누적 2·3 FAIL

실행 대상은 소유 Vite5175, 격리 headless Chrome/CDP, 합성 route 응답뿐이다. API3001 Origin5174 guard는 변경하지 않았다. 실제 API 결과는 위 backend 증거와 구분한다. native OS file picker는 미실행이며 계획된 `DOM.setFileInputFiles`도 아직 도달하지 않았다.

| 누적 | 명령 (root cwd) | UTC 시각 | 결과·도달 범위 |
| ---: | --- | --- | --- |
| 2 | `node qa/scripts/f21-browser.mjs 2` | 정확 시각 미수집, 2026-11-30 UI3 이전 | FAIL: 준비에서 가정한 sharp 하위 진입점 MODULE_NOT_FOUND. 브라우저0/쓰기0/캡처0 |
| 3 | `node qa/scripts/f21-browser.mjs 3` | 2026-11-30T06:27:01.789Z ~ 06:27:08.851Z | FAIL: 첫 enter의 photo-ready WAIT_TIMEOUT. 브라우저 탐색 진행/쓰기0/캡처0 |

안전 증거: [browser-2.json](browser-2.json), [browser-3.json](browser-3.json), [QA 스크립트](../../scripts/f21-browser.mjs). 시각 scope는 실행하지 못했으며 UI scope 상한을 별도 시각 실행으로 우회하지 않는다. Chrome·격리 프로필은 종료/제거했다. qa/artifacts/F21에는 합성 이미지와 invalid 텍스트만 생성됐으며 개인정보/실사진은 없다.

### 오류·읽기 분석

`F21-QA-PREP-01`: sharp0.35.5의 설치 manifest를 먼저 보지 않고 `lib/index.js`를 가정한 준비 결함이다. 실제 package exports/main은 dist 진입점이며 2차 실패 후 QA 소유 스크립트를 backend/package.json 기준 createRequire("sharp")로 최소 수정했다. UI3가 브라우저 탐색까지 도달해 MODULE_NOT_FOUND 해소를 확인했다. 추가 설치0. 재발 방지는 패키지 내부 경로를 가정하지 않고 설치 manifest/공식 export를 먼저 확인하는 것이다.

`F21-QA-READY-01`: UI3에서는 첫 enter의 photoReady가 section 존재·busy 표시 없음·thumbnail2개·preview naturalWidth>0의 복합 조건을 만족하지 못했다. 탐색/건물 선택/공간 tab/층 선택/두 공간 목록 확인/첫 헤더 포인터 클릭은 완료됐다. 사진 section·선택된 상세 DOM·사진 GET/단건 version/Content 응답·image naturalWidth를 실패 시 개별 보존하지 않아 어느 하위 조건이 실패했는지 기존 artifact만으로 확정할 수 없다. fixtureFault false는 handler의 assertion 예외가 없었다는 뜻이며 실제 loader/DTO/브라우저 정합 PASS가 아니다. 개발자 unit PASS를 브라우저 PASS로 대체하지 않는다.

읽기 검토에서 `photos.ts`의 default native fetch가 `this.transport(path, init)` 수신자로 호출되는 경계가 확인됐다. 기존 F08 native 수신자 제약과 관련 가능성이 있으나 이번 실행은 실제 fetch 도달/예외를 기록하지 않아 원인 확정은 아니다. 제품 코드는 수정하지 않았다. pending 승인 전에는 재현을 위한 브라우저/동일 scope 실행도 하지 않는다.

### 남은 필수 검증 및 추가 승인 제안

- 남은 AC: F21-07의 브라우저 실제 파일 input 선택/취소/local preview/revoke·명시 upload/order/delete·max5/오류/stale/응답유실·계정/부모/공간/세션 전환, F21-08 관리/일반 DOM·focus/44px/360/1440 Light/Dark 대표 최대4PNG 전부 미검증. deletion impact9 사진수/정리지연 DOM도 미도달. API/FS/DB는 기존 증거 재사용.
- root의 PLAN-029 §13 제안에 맞춘 추가 요청 범위: 같은 UI scope **추가2회**(누적4차 개발 native-style receiver 회귀1회 + 누적5차 독립 Chrome1회), 자동retry0. frontend send에서 local transport bare 호출로 최소 수정하고 native-style 수신자 회귀를 검증하는 제안이며 사용자 승인 전 제품/테스트 수정은 금지한다. QA는 첫 photo-ready 실패 전 안전 phase·HTTP 경로유형/status/code와 boolean/카운터로 selected/detail/section/busy/count/naturalWidth, photo-list·space/version 일치·content 상태, 요청 취소·native 예외 분류를 즉시 기록하도록 보강한다. 원문 세션·응답·이미지·계정 값은 저장하지 않는다.
- 진단 중 같은 증상 재시도0. 승인된 개발회귀4차 뒤 독립 브라우저5차가 준비를 통과하면 이미 작성된 남은 DOM/시각 시나리오를 같은 브라우저1회 안에서 진행한다. 실패하면 중지하며 추가 한도를 임의 연장하지 않는다. 별도 시각 검증으로 상한을 초기화하지 않는다. 예상 진단 보강5~10분, 브라우저 실행1분 이내. frontend 타입3/build2는 각각 기본 잔여1회 제안이며 QA가 대신 실행하지 않는다.
- 사용자 IntelliJ 실제 수용 F21-09, native OS picker, 실제 dev 사진·전체 배포는 미완료다.

## QA 문서 검사

허용된 메타데이터만 추출했으며 비공개 fixture 본문/키/seed/password/cookie를 읽거나 출력하지 않았다. QA 스크립트 구문 검사는 실행 전 `node --check qa/scripts/f21-browser.mjs` exit0. 최종 읽기 검사에서 로컬 링크7개 전부 존재·JSON3개 parse·코드 fence 균형·문서 표 구분을 확인했다. `git diff --check --no-index /dev/null`로 신규 QA 스크립트/보고서의 whitespace 진단0을 확인했다(신규 파일 diff 존재의 exit1과 whitespace 오류를 구분). PNG0·격리 Chrome profile 디렉터리0을 확인했다.
