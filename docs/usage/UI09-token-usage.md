# UI09 실제 사용량

OPS38 · 2026-12-02T13:44:08.452Z → 2026-12-02T14:19:17.596Z. root 01a22eb0-eb2f-7e21-9587-5b4e3a05a931, 등록 메타데이터 gpt-6.1-sol / medium. 종료 이후 문서·최종 응답은 제외한다.

| 역할 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| root 조율·직접 frontend/QA | 3,293,942 | 3,285,120 | 7,150 | 1,855 | 3,301,092 | provisional |
| backend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| frontend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| qa 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |

근거: 비추적 .cache/usage/OPS38/report.json·finish.json의 delta.root 직접 작업을 역할별로 임의 분배하지 않았다. 캐시/추론은 부분집합으로 중복 합산하지 않는다. 런타임 누적 차이는 과금량·구독 사용률과 다르다. completion_unverified·context_normalization_not_excluded가 남아 있고 전체 합계는 parent_child_inclusion_unverified로 확인 불가다.

단일 담당으로 기존 패널/controller/브라우저 helper·사용자 Vite를 재사용했다. 서브·DB·설치·서버 시작/종료0. 선별4건 및 브라우저1회 모두 최초 통과 후 종료했고 이전 전체 검사는 반복하지 않았다. 타입2차는 신규 테스트 추가 후 최종 TS 정합 확인이다. [QA 원본](../../qa/reports/UI09/runs.md).
