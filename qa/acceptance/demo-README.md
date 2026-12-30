# 데모 클러스터 시험

데모 서비스(`APP_PROFILE=demo`)를 클러스터에 올린 뒤 port-forward로 확인하는 스크립트다. 실서비스에는 쓰지 않는다. 데모가 아니면 아무것도 쓰지 않고 멈춘다.

## 실행

NGINX ingress로 port-forward를 열고 둘을 각각 실행한다. 결과도 따로 판정한다.

```sh
node qa/acceptance/demo-acceptance.mjs api --base http://127.0.0.1:18080
node qa/acceptance/demo-acceptance.mjs browser --base http://127.0.0.1:18080
```

- 두 명령 모두 마지막에 **초기화를 기다린다**(기본 최대 70분, 매시 정각). 기다리는 동안 초기화 Job을 한 번 직접 실행하면 바로 끝난다. port-forward는 끝날 때까지 유지해야 한다.
- 동시에 실행하면 초기화 한 번으로 둘을 확인할 수 있다.
- `api`는 Node.js 24만 있으면 된다. `browser`는 macOS의 Google Chrome과 `openssl`이 필요하다. 임시 인증서로 `https://space-hub-demo.jsnspace.com`을 열며, 인증서와 브라우저 정보는 끝나면 지운다.

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `--base` | (필수) | `http://127.0.0.1:<포트>` |
| `--host` | `space-hub-demo.jsnspace.com` | `Host` 헤더와 `Origin` |
| `--wait-minutes` | `70` | 초기화를 기다리는 최대 시간(0~180) |

종료 코드: 0 모두 통과, 1 실패 있음, 2 잘못된 사용이나 연결 불가, 3 실패는 없지만 확인 불가 있음(기다리는 동안 초기화가 없었음).

## 확인하는 것

| 항목 | 내용 |
| --- | --- |
| D-1~D-4 | 두 역할 입장, 예약과 겹침 409, 운영자 건물 등록, 막은 기능 403 `DEMO_DISABLED` |
| D-5 | 초기화 뒤 이전 세션 401, 만든 데이터 404, 샘플 유지 |
| B-1~B-5 | 같은 흐름을 화면에서 확인. 초기화 안내, CSP 위반과 브라우저 오류 없음 |

- 화면에는 통과·실패와 HTTP 상태 코드만 나온다. 쿠키와 응답 본문은 저장하지 않는다.
- 만든 건물과 예약(`DEMO-CHECK`)은 일부러 남긴다. 초기화가 지우는지 보기 위해서다.
- 입장은 한 IP에서 15분에 30회까지다. 한 번 실행에 3~4회를 쓴다. ingress가 IP를 덮어쓰므로 여러 번 반복하면 제한에 걸릴 수 있다.

## 확인하지 않는 것

Cloudflare를 거친 접속과 실제 IP, 다른 브라우저와 휴대폰, 부하, 메일 알림.

## 스크립트 자체 시험

`node qa/scripts/demo-acceptance-selftest.mjs`는 일회용 컨테이너에서 두 명령을 실행하고, 초기화가 없을 때의 "확인 불가"와 실서비스 거부를 함께 확인한다.
