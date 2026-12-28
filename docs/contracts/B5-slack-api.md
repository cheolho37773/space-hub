# B5 Slack 연결·수신 설정 API 계약 v1.2

2026-12-28 · 승인 [B5 README](../features/B5/README.md). 배경·DB·화면은 [B5 설계](../features/B5/01_design.md)를 따른다. 응답 형태는 이 문서가 기준이다.

## 공통

- 응답은 JSON이다. 여기에 없는 필드는 보내지 않는다. 프론트 parser는 정확한 키로 검사한다.
- 오류는 기존 형식을 그대로 쓴다(`error.filter.ts`의 `{ code, ... }`). 새 코드는 아래 표에 있다.
- 쓰기 요청은 기존 CSRF·Origin 규칙을 따른다.
- `/api/admin/**`는 SUPER_ADMIN만 쓸 수 있다. 쓰기(POST·PUT)는 MFA 재인증이 필요하다(F17 기존 오류 코드).
- `/api/account/**`는 로그인 회원만 쓸 수 있다. 연결 시작·확인은 APPROVED 회원만 할 수 있다.
- 시각은 ISO 문자열이다.
- 응답에는 Slack 토큰·원문 응답·확인 코드를 절대 넣지 않는다.

## 타입

```ts
type SlackStatus = 'NOT_CONFIGURED' | 'CONNECTED' | 'TOKEN_INVALID' | 'SCOPE_MISSING' | 'WRONG_WORKSPACE' | 'UNREACHABLE';
type NotificationEvent = 'MEMBERSHIP_SUBMITTED' | 'MEMBERSHIP_DECIDED' | 'RESERVATION_CREATED' | 'RESERVATION_CHANGED'
  | 'PARTICIPANT_ADDED' | 'PARTICIPANT_REMOVED' | 'RESERVATION_CANCELLED' | 'ADMIN_CANCELLED' | 'BLOCK_IMPACT' | 'DELIVERY_FAILED';
type Channel = { id: string; name: string; extShared: boolean };   // id는 /^[CG][A-Z0-9]{6,}$/
type Rule = { event: NotificationEvent; dm: boolean; publicChannel: boolean; adminChannel: boolean };
type RuleLock = { event: NotificationEvent; field: 'dm' | 'publicChannel' | 'adminChannel'; value: boolean; reason: 'PRIVATE_EVENT' | 'MANDATORY_DM' | 'NO_DM_TARGET' };
```

고정 잠금(`locks`)은 다음 7개다. 서버는 이 값과 다른 저장을 400 `NOTIFICATION_RULE_LOCKED`로 거부한다.

- `PRIVATE_EVENT`: MEMBERSHIP_SUBMITTED·MEMBERSHIP_DECIDED·DELIVERY_FAILED의 publicChannel=false.
- `MANDATORY_DM`: ADMIN_CANCELLED·BLOCK_IMPACT의 dm=true.
- `NO_DM_TARGET`: MEMBERSHIP_SUBMITTED·DELIVERY_FAILED의 dm=false.

프론트는 잠금을 하드코딩하지 않고 응답의 `locks`만 사용한다.

기본 규칙은 [04 3절](../04-slack-notifications.md)이다. "기본 사용"은 true로, "선택"·"기본 없음"·"사용 안 함"은 false로 넣는다.

## 운영자

### `GET /api/admin/slack/status` → 200

```json
{ "enabled": true, "status": "CONNECTED", "envLabel": "TEST", "teamName": "space-hub-test",
  "missingScopes": [], "disconnected": false, "checkedAt": "2026-12-28T01:00:00.000Z" }
```

- `enabled`: env의 `SLACK_ENABLED` 값이다.
- `envLabel`: `"TEST"`, `"DEV"`, `"PROD"` 또는 null이다.
- `teamName`·`checkedAt`: 확인한 적이 없으면 null이다.
- `enabled=false`이면 `status`는 `NOT_CONFIGURED`다.

### `POST /api/admin/slack/check` → 200

본문은 없다. `auth.test` 결과를 저장한 뒤 status와 같은 형태로 돌려준다.

- Slack에서 거부되거나 연결이 실패해도 200이고, 결과는 `status`에 담는다.
- 해제 상태면 409 `SLACK_DISCONNECTED`다.

### `POST /api/admin/slack/disconnect` → 200 · `POST /api/admin/slack/reconnect` → 200

본문은 없다. status 형태로 돌려준다. reconnect는 해제를 풀고 즉시 check를 실행한다.

### `POST /api/admin/slack/channels/lookup` {channelId} → 200

```json
{ "id": "C0123ABCD", "name": "space-hub-public-test", "archived": false, "isMember": true, "extShared": false }
```

- ID 형식이 틀리면 400 `SLACK_CHANNEL_ID_INVALID`다.
- 채널이 없거나 볼 수 없으면 404 `SLACK_CHANNEL_NOT_FOUND`다.
- 다음 경우는 409 `SLACK_NOT_READY`다.
  - 연결 상태가 CONNECTED가 아님
  - 해제 상태(이때는 `SLACK_DISCONNECTED`)
- 요청 제한에 걸리면 429 `SLACK_RATE_LIMITED`이고 `{ retryAfter }`를 함께 보낸다.

### `GET /api/admin/notification-settings` → 200

```json
{ "version": 1, "defaultPublicChannel": null, "adminChannel": { "id": "C…", "name": "…", "extShared": false },
  "rules": [Rule × 10], "locks": [RuleLock…],
  "buildingChannels": [{ "buildingId": "uuid", "buildingName": "본관", "channel": null }],
  "updatedAt": "…" }
```

- `rules`는 위 이벤트 순서대로 10개다.
- `buildingChannels`는 ACTIVE 건물 전체를 이름순으로 담는다. 지정이 없으면 `channel`이 null이다.

### `PUT /api/admin/notification-settings` → 200 (GET과 같은 형태)

```json
{ "version": 1, "defaultPublicChannelId": "C…" , "adminChannelId": null,
  "rules": [Rule × 10], "buildingChannels": [{ "buildingId": "uuid", "channelId": null }],
  "allowExternalChannelIds": [] }
```

- `rules`는 10개 이벤트를 모두 정확히 한 번씩 담아야 한다. 아니면 400 `NOTIFICATION_SETTINGS_INVALID`다.
- `buildingChannels`에는 바꿀 건물만 넣는다. 다른 건물은 그대로 둔다. 없는 건물이나 비활성 건물이면 400 `NOTIFICATION_SETTINGS_INVALID`다.
- 지정한 채널은 모두 서버가 다시 확인한다.
  - 없거나 보관된 채널, 앱이 들어가 있지 않은 채널이면 400 `SLACK_CHANNEL_INVALID`와 `{ channelId, problem: 'NOT_FOUND'|'ARCHIVED'|'NOT_MEMBER' }`다.
  - 외부 공유 채널인데 `allowExternalChannelIds`에 없으면 400 `SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED`와 `{ channelId }`다.
- 버전이 다르면 409 `NOTIFICATION_SETTINGS_VERSION_CONFLICT`다.
- 채널을 지정하려면 Slack이 CONNECTED여야 한다. 아니면 409 `SLACK_NOT_READY`다. 모든 채널을 null로 두는 저장과 규칙만 바꾸는 저장은 연결이 없어도 된다.
- 저장에 성공하면 version을 1 올리고 이력 1행을 남긴다.

### `POST /api/admin/slack/test-message` {target, buildingId?} → 200 `{ "sentAt": "…" }`

- `target`은 `DEFAULT_PUBLIC`, `ADMIN`, `BUILDING` 중 하나다. `BUILDING`이면 `buildingId`가 필수이고, 그 건물에 채널이 없으면 기본 공용 채널로 보낸다.
- 대상 채널이 저장되어 있지 않으면 409 `SLACK_CHANNEL_NOT_SET`이다.
- 다음 경우는 409 `SLACK_NOT_READY`(해제 상태면 `SLACK_DISCONNECTED`)다.
  - 연결 상태가 CONNECTED가 아님
- 운영자 1명당 60초에 1회다. 넘으면 429 `SLACK_TEST_RATE_LIMITED`와 `{ retryAfter }`다.
- Slack이 발송을 거부하면 502 `SLACK_SEND_FAILED`와 `{ reason: 'NOT_IN_CHANNEL'|'CHANNEL_NOT_FOUND'|'TOKEN_INVALID'|'UNREACHABLE' }`다.
- 문구는 `[space-hub {envLabel}] 연결 확인용 테스트 메시지입니다.`로 고정한다.

## 회원

### `GET /api/account/slack` → 200

```json
{ "available": true, "eligible": true, "link": { "slackUserIdSuffix": "AB12", "linkedAt": "…" },
  "pending": null, "dmEnabled": true, "mandatoryEvents": ["ADMIN_CANCELLED", "BLOCK_IMPACT"] }
```

- `available`: enabled이고, 해제 상태가 아니고, CONNECTED일 때만 true다.
- `eligible`: 회원이 APPROVED일 때만 true다.
- `link`: 연결되지 않았으면 null이다.
- `pending`: 진행 중인 확인이 있으면 `{ "expiresAt": "…", "remainingAttempts": 5 }`, 없으면 null이다.

### `POST /api/account/slack/link/start` {slackUserId?} → 200 `{ "expiresAt": "…", "remainingAttempts": 5 }`

`slackUserId`는 `/^[UW][A-Z0-9]{6,}$/` 형식이다. 없으면 서비스 이메일로 찾는다.

| 상황 | 응답 |
| --- | --- |
| 승인 회원이 아님 | 403 `MEMBER_NOT_APPROVED` |
| Slack을 쓸 수 없음(available=false) | 409 `SLACK_NOT_READY` |
| 이미 연결됨 | 409 `SLACK_ALREADY_LINKED` |
| 이메일·ID로 찾지 못함 | 404 `SLACK_USER_NOT_FOUND` |
| 게스트·봇·삭제·다른 워크스페이스 계정 | 400 `SLACK_USER_NOT_ELIGIBLE` |
| 다른 회원이 이미 연결한 계정 | 409 `SLACK_USER_TAKEN` |
| 60초 안에 다시 시작 | 429 `SLACK_LINK_RATE_LIMITED` `{ retryAfter }` |
| DM 발송 실패 | 502 `SLACK_SEND_FAILED` `{ reason }` |

새로 시작하면 이전에 진행 중이던 확인은 무효가 된다. 코드는 10분 동안 유효하다.

### `POST /api/account/slack/link/confirm` {code} → 200 (`GET /api/account/slack`와 같은 형태)

`code`는 `/^\d{6}$/`이다.

| 상황 | 응답 |
| --- | --- |
| 진행 중인 확인이 없음 | 409 `SLACK_LINK_NOT_PENDING` |
| 만료됨 | 410 `SLACK_LINK_CODE_EXPIRED` |
| 코드가 틀림 | 400 `SLACK_LINK_CODE_INVALID` `{ remainingAttempts }`. 0이 되면 확인이 무효가 된다. |
| 그사이 다른 회원이 같은 계정을 연결함 | 409 `SLACK_USER_TAKEN` |

### `DELETE /api/account/slack/link` → 200 (`GET /api/account/slack`와 같은 형태)

연결이 없어도 200이다. 진행 중인 확인도 함께 지운다.

### `PUT /api/account/notification-prefs` {dmEnabled} → 200 (`GET /api/account/slack`와 같은 형태)

- `dmEnabled`는 boolean만 받는다.
- 필수 이벤트는 이 값과 관계없이 항상 보낸다(B6).
- 연결 여부와 관계없이 저장할 수 있다.

## 변경 이력

- v1.0 최초 확정(2026-12-28).
- v1.1 Codex P2 후속(2026-12-28). 승인된 범위 안의 세부 조정이다.
  - 설정 저장: Slack이 연결 정상이면 바꾸지 않은 채널도 다시 확인한다. 연결되지 않았거나 해제 상태면 바꾸지 않은 채널은 확인하지 않고 저장한다. 이미 외부 공유로 확인하고 저장한 채널은 다시 확인을 요구하지 않는다.
  - 연결 시작의 60초 제한은 코드 5회 실패, 연결 해제, DM 발송 실패 뒤에도 유지된다. 무효가 된 확인은 `pending: null`이다.
  - 채널 확인 중 Slack에 닿지 않으면 503 `SERVICE_NOT_READY`다. 오류 부가 필드는 `error.details`에 담는다.
- v1.2 운영 전환 B7-a(2026-12-28). `envLabel`에 `PROD`를 추가한다. PROD면 테스트 메시지·확인 코드·알림 앞의 환경 표시를 붙이지 않고, 화면에도 환경 배지를 보이지 않는다.
