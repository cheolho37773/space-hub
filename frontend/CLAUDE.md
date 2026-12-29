# frontend 지침 (frontend-impl 담당)

- 쓰기 범위: `frontend/**`만. 계약·backend·QA는 읽기만.
- 실행(작업 디렉터리 `frontend/`): `pnpm run typecheck` · `pnpm run build` · `node --disable-warning=ExperimentalWarning --test tests/<파일>.test.ts`(필요한 파일만). 개발 서버 `pnpm run dev`(Vite, `/api` 프록시로 API 호출).
- Mock-first: 확정 계약(`docs/contracts/<ID>-*.md`)의 응답 그대로 합성 응답을 만들어 화면·훅·상태를 먼저 연결한다. 계약에 없는 필드를 가정하지 않는다.
- `frontend/.env`에는 공개 가능한 값만. DB URL·OAuth secret·토큰·서버 키 금지. 브라우저 저장소에 개인정보·토큰 저장 금지.
- 색은 semantic 토큰(공통 CSS 변수) 사용. 반응형(1440·390), 다크 모드, 키보드 포커스·44px 터치 영역 유지.
- 로딩·빈 결과·오류·409 충돌(입력 유지)·세션 만료 상태를 모두 구현한다.
- 로그는 `../.cache/runs/<ID>/`에 저장하고 실패만 읽는다.
