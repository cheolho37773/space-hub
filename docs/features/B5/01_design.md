# B5 설계 — F35 Slack 연결 + F36 회원 Slack 연결 + F37 수신 대상·채널 설정

v0.1 (2026-12-28) · PM 단일 설계(D-91) · 결정: D-93(Q-06·07·08)

## 1. 연결 방식 (핵심 결정)

Slack은 OAuth 리디렉트 주소에 HTTPS를 요구한다([Slack OAuth 설치](https://docs.slack.dev/authentication/installing-with-oauth)). 로컬(`http://localhost`)에서는 외부 터널 없이는 쓸 수 없다. 그래서 OAuth를 쓰지 않는다.

- **워크스페이스 연결(F35):**
  - 단일 워크스페이스(D-93)다. 운영자가 Slack 앱 설정 화면의 "Install to Workspace"로 앱을 설치해 봇 토큰(`xoxb-`)을 받는다.
  - 토큰은 backend 비추적 `.env.slack.dev`/`.env.slack.test`에만 둔다(12번 문서의 `SLACK_BOT_TOKEN` 계획과 같다). DB에는 저장하지 않는다.
  - 서비스의 "연결"은 서버가 `auth.test`로 토큰을 검증하는 것이다. 확인할 것은 워크스페이스 ID가 `SLACK_TEAM_ID`와 같은지, 필수 권한이 있는지다. 결과는 상태로 저장한다.
- **회원 연결(F36):**
  - 회원이 "연결하기"를 누르면 서버가 `users.lookupByEmail`로 서비스 이메일과 같은 Slack 사용자를 찾는다.
  - 찾지 못하면 회원이 Slack 회원 ID(`U…`)를 직접 입력한다.
  - 찾은 계정에는 앱 DM으로 6자리 확인 코드를 보낸다. 회원이 서비스 화면에 그 코드를 입력해야 연결된다. 이메일 일치만으로는 연결하지 않는다(04 7절).
- **수신 설정(F37):** 이벤트별 DM·공용·운영자 채널 사용 여부를 저장한다. 채널은 ID로 저장한다. 실제 발송은 B6에서 한다.

## 2. 환경 설정

`backend/.env.slack.dev`·`.env.slack.test`(비추적, 0600). 준비 도구가 빈 틀만 만들고 사용자가 값을 넣는다. 기존 값은 덮어쓰지 않는다.

| 변수 | 내용 |
| --- | --- |
| `SLACK_ENABLED` | `false`(기본)면 Slack 기능 전체가 "미설정" 상태가 되고 외부 호출이 없다. |
| `SLACK_BOT_TOKEN` | 봇 토큰. 응답·로그·DB·오류 메시지에 남기지 않는다. |
| `SLACK_TEAM_ID` | 연결을 허용할 워크스페이스 ID(`T…`). 다르면 `WRONG_WORKSPACE`다. |
| `SLACK_ENV_LABEL` | `TEST` 또는 `DEV`. 화면과 테스트 메시지에 표시한다(테스트·개발계 구분). |
| `SLACK_API_BASE` | 기본값 `https://slack.com/api`. 테스트에서만 가짜 서버 주소로 바꾼다. |

`SLACK_SIGNING_SECRET`은 쓰지 않는다. Slack에서 서비스로 들어오는 요청이 없기 때문이다.

필수 봇 권한은 `chat:write`, `im:write`, `users:read`, `users:read.email`, `channels:read`, `groups:read`다. `auth.test` 응답 헤더 `x-oauth-scopes`로 확인한다.

## 3. DB (migration 1개, 새 테이블만, 기존 테이블 변경 없음)

| 테이블 | 주요 열 | 비고 |
| --- | --- | --- |
| `slack_workspace_state` | id(단일 행), status, teamId, teamName, botUserId, missingScopes[], disconnected, checkedAt, version | status: `NOT_CONFIGURED`·`CONNECTED`·`TOKEN_INVALID`(무효·폐기·앱 제거)·`SCOPE_MISSING`·`WRONG_WORKSPACE`·`UNREACHABLE` |
| `slack_member_links` | userId(PK), slackUserId(unique), slackTeamId, linkedAt | 한 Slack 계정은 한 회원에게만 연결한다. |
| `slack_link_challenges` | id, userId(unique), slackUserId, codeHash, expiresAt(10분), failedAttempts, createdAt | 코드는 해시로 저장한다. 5회 틀리면 무효가 된다. 시작 요청은 회원당 1분에 1회다. |
| `notification_settings` | id(단일 행), defaultPublicChannel(id·name·extShared), adminChannel(id·name·extShared), version, updatedBy, updatedAt | 채널 이름은 표시용 사본이다. |
| `notification_event_rules` | event(PK), dm, publicChannel, adminChannel | 이벤트 10개를 04 3절 기본값으로 넣는다. |
| `building_slack_channels` | buildingId(PK), channelId, channelName, extShared, updatedAt | 지정이 없으면 기본 공용 채널을 쓴다. |
| `notification_setting_events` | id, actorUserId, kind, before(json), after(json), createdAt | 변경 이력이다. 토큰·코드는 넣지 않는다. |
| `member_notification_prefs` | userId(PK), dmEnabled(기본 true), updatedAt | |

이벤트: `MEMBERSHIP_SUBMITTED`, `MEMBERSHIP_DECIDED`, `RESERVATION_CREATED`, `RESERVATION_CHANGED`, `PARTICIPANT_ADDED`, `PARTICIPANT_REMOVED`, `RESERVATION_CANCELLED`, `ADMIN_CANCELLED`, `BLOCK_IMPACT`, `DELIVERY_FAILED`.

고정 규칙(서버 검증):

- `MEMBERSHIP_*`과 `DELIVERY_FAILED`는 공용 채널에 보낼 수 없다.
- `ADMIN_CANCELLED`와 `BLOCK_IMPACT`의 DM은 항상 켜져 있다. 운영자도 끌 수 없다(D-93).
- `MEMBERSHIP_SUBMITTED`와 `DELIVERY_FAILED`에는 DM 대상이 없다.

## 4. API (모두 `/api`, 쓰기는 CSRF·Origin 확인)

운영자 API는 전체 운영자만 쓸 수 있다. 쓰기는 MFA 재인증이 필요하다(F17).

| 메서드·경로 | 내용 |
| --- | --- |
| `GET /admin/slack/status` | 상태, 워크스페이스 이름, envLabel, missingScopes, disconnected, checkedAt. 저장된 값만 돌려주고 외부 호출은 없다. |
| `POST /admin/slack/check` | `auth.test`를 호출해 상태를 갱신한다. `SLACK_ENABLED=false`면 `NOT_CONFIGURED`다. |
| `POST /admin/slack/disconnect`·`/reconnect` | 해제 상태에서는 테스트 발송·채널 확인·회원 연결 시작을 모두 거부한다(`SLACK_DISCONNECTED`). 재연결 시에는 다시 확인한다. |
| `POST /admin/slack/channels/lookup` {channelId} | `conversations.info`로 채널을 확인한다. 돌려주는 값은 name, archived, isMember, extShared(`is_ext_shared`·`is_shared`)다. |
| `GET /admin/notification-settings` | 채널, 이벤트 규칙, 건물별 채널, version, 고정 규칙 목록. |
| `PUT /admin/notification-settings` {version, defaultPublicChannelId, adminChannelId, rules[], buildingChannels[], allowExternalChannelIds[]} | 저장 전에 각 채널을 다시 확인한다. 보관된 채널이나 앱이 없는 채널은 `CHANNEL_INVALID`다. 외부 공유 채널은 `allowExternalChannelIds`에 없으면 `CHANNEL_EXTERNAL_CONFIRM_REQUIRED`다. 버전이 다르면 409다. 저장하면 이력 1행을 남긴다. |
| `POST /admin/slack/test-message` {target: `DEFAULT_PUBLIC`·`ADMIN`·`BUILDING`, buildingId?} | 저장된 채널 1곳에만 고정 문구 "[space-hub {envLabel}] 연결 확인용 테스트 메시지입니다."를 보낸다. 회원당 1분에 1회다. |
| `GET /account/slack` | 회원 본인의 workspaceAvailable, linked(slackUserId 끝 4자리만), pending(만료 시각), dmEnabled, mandatoryEvents[]. |
| `POST /account/slack/link/start` {slackUserId?} | 승인 회원만 쓸 수 있다(Q-07, 아니면 403 `MEMBER_NOT_APPROVED`). 입력이 없으면 이메일로 찾는다. 찾지 못하면 `SLACK_USER_NOT_FOUND`다(화면이 ID 입력으로 바뀐다). 게스트·봇·비활성 계정은 `SLACK_USER_NOT_ELIGIBLE`, 다른 회원이 이미 연결한 계정은 `SLACK_USER_TAKEN`이다. 통과하면 DM으로 코드를 보낸다. |
| `POST /account/slack/link/confirm` {code} | 일치하면 연결한다. 틀리면 `CODE_INVALID`(남은 횟수 포함)를 돌려주고, 만료되면 `CODE_EXPIRED`다. |
| `DELETE /account/slack/link` | 연결을 해제하고 진행 중인 코드도 지운다. |
| `PUT /account/notification-prefs` {dmEnabled} | 필수 이벤트는 이 값과 관계없이 항상 보낸다. |

Slack API 오류는 다음과 같이 바꾼다.

- `invalid_auth`·`token_revoked`·`account_inactive`는 `TOKEN_INVALID`다.
- `missing_scope`는 `SCOPE_MISSING`이다.
- 네트워크 오류와 5xx는 `UNREACHABLE`이다.
- 429는 `SLACK_RATE_LIMITED`이고 `retryAfter` 초를 함께 돌려준다.

Slack 원문 응답은 클라이언트에 보내지 않는다.

## 5. 화면

- **운영 메뉴 "Slack 알림 설정"(`/admin/slack`):**
  - 연결 상태 카드: 상태 배지, 워크스페이스 이름, `TEST`/`DEV` 표시, 마지막 확인 시각, 부족한 권한, [다시 확인]과 [연결 해제] 또는 [재연결].
  - 채널 카드: 기본 공용·운영자 채널 ID 입력과 [확인]. 확인하면 채널 이름이 나온다. 외부 공유 채널이면 경고와 확인 체크가 나온다. 건물별 공용 채널은 건물 목록에 표시하며, 빈칸이면 "기본 채널 사용"이다.
  - 이벤트 표: 10행 × DM·공용·운영자 체크박스. 고정 규칙 칸은 잠김 상태와 이유를 보여 준다.
  - [테스트 발송]: 대상을 고른 뒤 확인 대화상자를 거친다.
  - 저장 시 409가 나면 입력을 유지하고 최신 값을 다시 불러오라고 안내한다.
- **내 계정 "Slack 알림" 영역:**
  - 승인 대기 회원: "승인 후 연결할 수 있습니다."만 보인다.
  - 미연결: [Slack 계정 연결]을 누르면 코드 입력란이 나오고 "Slack DM으로 받은 6자리 코드"를 안내한다. 이메일로 찾지 못하면 Slack 회원 ID 입력란과 찾는 방법이 나온다.
  - 연결됨: 연결 시각, [연결 해제], 개인 DM 받기 토글, "운영자 취소·점검 영향 알림은 끌 수 없습니다." 안내.
  - Slack 미설정·해제·오류 상태: 연결 버튼 대신 안내 문장만 보인다.

## 6. 보안·개인정보

- 토큰은 env에만 둔다. 서버 로그 마스킹에 `xoxb-`/`xoxp-` 패턴을 추가한다.
- 외부 전송: 회원이 연결 버튼을 누를 때만 서비스 이메일을 회사 Slack에 조회용으로 보낸다. 다른 회원 정보는 보내지 않는다. 화면에 이 내용을 한 줄로 알린다.
- Slack의 위탁·국외 이전 고지는 Q-22(출시 전)로 남긴다. 이번 범위는 테스트 워크스페이스뿐이다.
- 테스트 발송은 운영자가 명시적으로 누를 때만 고정 문구로 한다. 자동 발송은 없다(F35 완료 기준).
- 회원이 정지되거나 탈퇴하면 연결은 남지만 B6 발송에서 제외한다. 연결 시작은 승인 상태에서만 할 수 있다.

## 7. 검증

- **backend 단위:** 가짜 Slack 클라이언트로 상태 전이, 오류 변환, 고정 규칙, 코드 만료·잠금, 중복 연결, 토큰 비노출을 확인한다.
- **QA 통합:** 실제 DB와 로컬 가짜 Slack HTTP 서버(`SLACK_API_BASE`)로 API 전체, 권한(일반 회원 403, MFA, CSRF), 409, 이력을 확인한다. 데이터는 고유 합성 데이터만 쓰고 지운다.
- **브라우저:** 운영자 설정 화면과 내 계정 연결 흐름을 1440 라이트로 1회 확인한다.
- **실제 Slack:** 사용자가 테스트 워크스페이스와 토큰을 준비하면 `auth.test`, 채널 확인, 테스트 발송, 본인 연결을 1회 확인한다. 준비 전이면 이 항목은 미검증으로 보고한다.
- **Codex 검수:** 1회(B5 대상).
