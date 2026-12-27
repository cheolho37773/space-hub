---
name: handoff-report
description: space-hub 태스크 완료 보고 형식. 변경·검증·미검증·README·캐시 정리와 IntelliJ 실행·사용자 수동 확인 절차를 실제 코드/환경과 대조해 작성. 기능·태스크를 마칠 때 사용.
---

# 완료 보고 형식

실제 `package.json`·스크립트·포트·라우트를 확인한 뒤 작성한다. 예정 명령을 실행 완료로 쓰지 않는다. 별도 Markdown 안내 파일을 만들지 않고 답변에 직접 쓴다.

1. **결과 요약**: 무엇이 동작하게 됐는지 2~3줄. 구현 완료 / push 승인 대기 / dev 병합 완료를 구분.
2. **변경**: 변경 파일(영역별), 이슈·브랜치·커밋·PR·merge SHA.
3. **검증**: 실행 명령과 결과(통과/실패 수), 경계 판정 요약, QA 회차·결과 링크, Codex 검수 요약. 합성·대역 검증과 실제 DB/API 검증을 구분. 실패·미실행은 그대로.
4. **미검증·남은 일**: 외부 설정 대기(Google·Slack 등), 사용자 수동 확인 필요 항목.
5. **README**: 갱신 여부와 이유.
6. **IntelliJ 실행·수동 확인**:
   - 경로 `/Users/jason/IdeaProjects/toy_project/space-hub`, 확인 브랜치/커밋.
   - 선행: Docker DB(`space-hub-local`, 127.0.0.1:15432) healthy, 마이그레이션 상태, 필요한 env 변수 이름(값 금지), 계정·MFA.
   - backend Run: npm 설정, package.json `backend/package.json`, script `start:dev`(디버그 `start:debug`, 9229). frontend Run: `frontend/package.json`, script `dev`.
   - 기동 순서, 접속 URL, 화면 이동 경로, 조작별 기대 결과, 종료 방법.
   - 문서·설정만 바뀐 태스크는 "실행 변화 없음"을 명시하고 필요한 안내만.
7. **정리**: 종료한 프로세스, 삭제한 작업 캐시, 보존한 항목과 이유.
