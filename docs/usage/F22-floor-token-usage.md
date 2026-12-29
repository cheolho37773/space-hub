# F22 층별 예외 추가 작업 사용량

계측 식별자 OPS36. 2026-12-02T09:21:14.531Z → 2026-12-02T09:58:16.524Z. root 스레드 01a22eb0-eb2f-7e21-9587-5b4e3a05a931, 등록 메타데이터 gpt-6.1-sol / medium. 종료 이후 문서·최종 응답은 제외한다.

| 역할 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| root 조율·직접 backend/frontend/QA | 6,009,501 | 5,948,160 | 32,948 | 6,332 | 6,042,449 | provisional |
| backend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| frontend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| qa 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |

근거: 비추적 .cache/usage/OPS36/report.json·finish.json의 delta. 직접 수행량을 역할별로 임의 분배하지 않았다. 캐시/추론은 부분집합으로 별도 합산하지 않는다. 이 수치는 런타임 누적 차이이며 과금량·구독 사용률과 동일하지 않다. completion_unverified·context_normalization_not_excluded 제한이 있고, 전체 합계는 parent_child_inclusion_unverified로 확인 불가다.

기존 DB·fixture/API client·브라우저 helper를 재사용했다. 에이전트 신규 호출/설치/별도 DB0. 기능 검증은 최초 통과 후 종료했고, 기존 API43건 성공 뒤에는 빠진 상위/하위 동시성4건만 별도로 확인했다. 브라우저는1회·2장으로 끝냈다. 준비 경로 오류1건은 보존하고2차에서 기준 기록을 완료했다. 계획/사용량 문서 자체의 과도한 재조회와 불필요한 전체 검사 반복을 피하는 것이 다음 작업의 유지 기준이다. [QA 원본](../../qa/reports/F22-FLOOR/runs.md).
