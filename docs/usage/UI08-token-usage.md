# UI08 실제 사용량

OPS37 · 2026-12-02T12:21:14.396Z → 2026-12-02T12:30:28.274Z. root 01a22eb0-eb2f-7e21-9587-5b4e3a05a931, 등록 메타데이터 gpt-6.1-sol / medium. 종료 이후 문서·최종 답변은 제외한다.

| 역할 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| root 조율·직접 frontend/QA | 4,271,142 | 4,252,544 | 10,238 | 2,603 | 4,281,380 | provisional |
| backend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| frontend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| qa 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |

근거: 비추적 .cache/usage/OPS37/report.json·finish.json의 delta.root 직접 작업을 역할별로 임의 분배하지 않았으며 캐시/추론 부분집합은 중복 합산하지 않는다. 런타임 누적 차이는 과금량·구독 사용률과 다르다. completion_unverified·context_normalization_not_excluded가 남아 있고 전체 합계는 parent_child_inclusion_unverified로 확인 불가다.

서브/설치/DB 작업0. 기존 controller/아코디언/브라우저 helper를 재사용했다. SSR 실패1건만 재검증하고 성공한10건은 반복하지 않았다. 브라우저1차 환경 실패,2차 Space 포커스 준비 실패를 보존하고3차 Space만 확인했다. 클릭/Enter/캡처는2차 증거를 재사용했다. 활성 버튼 포커스와 SSR Provider 준비를 다음 검사의 사전 조건으로 남겼다. [QA 원본](../../qa/reports/UI08/runs.md).
