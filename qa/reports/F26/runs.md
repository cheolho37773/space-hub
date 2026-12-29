# F26 QA execution ledger

PLAN-046 v1.0 / A policy approved 2026-12-06 / issue90 / `feat/90-reservation-details`.
QA agent `/root/f26_qa`; original thread ID registered locally only. QA writes restricted to `qa/**`. Existing changes preserved. Shared dev DB only; no reset/schema/install/environment changes. Automatic retries 0. Same scope maximum3 including preparation failures.

## Developer executions inherited without repetition

| Scope | Attempts | Result / evidence |
| --- | --- | --- |
| Backend build/typecheck | 1 FAIL;2 PASS | TS narrowing/select inference fixed; `backend/docs/f26-verification.md` |
| Backend F26 + affected F24/F25 policy/service | 1 |14/14 PASS; same handoff |
| Backend fixture syntax / whitespace |1 each|PASS; same handoff|
| Frontend unit/SSR/affected |1|20/20 PASS; `frontend/docs/f26-verification.md`|
| Frontend TypeScript |1|PASS; same handoff|
| Frontend production build |2|Both PASS; final identity/query/geometry changes required artifact regeneration; same handoff|
| Frontend whitespace |1|PASS; same handoff|

Frontend edit preparation F26-FE-CWD-01 failed before source mutation on first edit command, corrected second command; not counted again as QA test failure.

## Independent scopes

Actual shared PostgreSQL/API privacy matrix and synthetic intercepted browser integration completed PASS. Results below distinguish actual and mocked boundaries, cumulative attempts, cleanup, limitations and evidence. Root visual review of all4 retained screenshots completed PASS on2026-12-06; user manual acceptance remains separate.

QA source preparation `F26-QA-FORMAT-01`: installed TypeScript internal formatting API probe failed (missing internal format context); public formatting probe was rejected by a conservative token guard before writing. Third preparation used the installed TypeScript printer, parse diagnostics0, and succeeded with2-space indentation. No application/API/browser QA was executed by these probes and no product source changed; this preparation loop stopped at3. Prevention: use supported compiler printer APIs for new QA source, avoid internal formatting API assumptions. Script syntax checks passed before application execution.

## Runtime preparation

- Backend owner started real AppModule fixture on ephemeral loopback port51644, first runtime preparation PASS; manifest remains local under backend-owned cache and session values are omitted here. Existing shared PostgreSQL only; backend retains fixture lifecycle.
- Frontend owner `pnpm preview:qa`: sandbox bind EPERM (started preparation failure), same-command escalated retry PASS after user runtime permission; final dist served on `http://127.0.0.1:5174`. QA does not stop owner services.
- QA API/browser used tool escalation directly because Docker/Chrome/loopback permissions were already known; no duplicate sandbox failure or internal retry. Commands may await runtime approval before starting.

## Actual API scope — complete

Commands: `node qa/scripts/f26-api.mjs <attempt> <local-owner-manifest-path>` (repository cwd; escalated permission).

| Attempt | Result | Evidence |
| --- | --- | --- |
|1|FAIL expectation preparation: expected403 for newly suspended actor, existing auth actually401. First4 groups PASS; current group advisory wait/participation removal404 and inactive space404 completed before incorrect auth expectation. Owned QA reservation cleanup PASS.|[api-1.json](api-1.json)|
|2|PASS failed/unreached only; previous4 groups reused without rerun. Auth exact401 `SESSION_INVALID`; active restore/deleted reservation404; new public intent, private omitted default, consultation PRIVATE, true/false idempotency mismatch, forbidden fields400. Owned reservation cleanup PASS.|[api-2.json](api-2.json)|

`F26-QA-AUTH-01`: supplied cookie reaches `AuthService.authenticate`; status transition increments authVersion and returns no valid actor, exact401 SESSION_INVALID. Product behavior was correct; QA expectation fixed. No further API runs required.

Real API evidence includes organizer/attendee FULL exact keys and no member IDs/emails, unrelated member/admin SUMMARY for PUBLIC meeting; PRIVATE and even PUBLIC consultation404; pending/recovery/session restrictions; inactive ancestor/unknown/invalid IDs; legacy null/CANCELLED; no-store; timetable opt-in NONE lacks reservationId, default unchanged and cursor flag mismatch400; real reservation advisory-lock wait with attendee removed before delivery404. Fixture intercept restricts routes to owned spaces. Production logger is disabled by fixture, so production log privacy is source/developer boundary evidence rather than a captured production log test. Full F25 creation races were not repeated.

## Browser scope

Command: `node qa/scripts/f26-browser.mjs <attempt> http://127.0.0.1:5174` (repository cwd; escalated Chrome/loopback permission). All API/external requests intercepted before transmission; real built app with synthetic DTOs, not actual browser-to-DB integration.

|Attempt|Result|Evidence|
|---|---|---|
|1|FAIL preparation: timetable URL omitted required `search=1`; `applied=false`, so no result/card. Detail requests0, no feature assertion reached. Stage previously still navigation during ready wait. Owned Chrome/profile cleanup PASS.|[browser-1.json](browser-1.json)|
|2|FULL keyboard/Tab trap/Escape/return focus/long content/localStorage privacy PASS. SUMMARY Space and limited fields PASS, screenshots captured. FAIL preparation at direct-link assertion: reader-loaded could still match old dialog immediately after native click before route/title effect. Chrome/profile cleanup PASS.|[browser-2.json](browser-2.json)|
|3|PASS remaining scope after explicit direct path/static-title wait. Reused prior FULL/SUMMARY assertions/screenshots. Native direct link; null/CANCELLED/no attendees and midnight; network error/retry; focus preserves existing dialog/body scroll; revoked detail removes content and timetable reference; account change aborts held old request; mobile pointer/44px/no overflow, actual dark toggle; creation public disclosure and request body true. Chrome/profile cleanup PASS.|[browser-3.json](browser-3.json)|

`F26-QA-READY-01`: verified actual TimetablePage applied guard before correction; no product change or acceptance weakening.

`F26-QA-READY-02`: native pointer navigation completion must wait for destination path/title before matching a reusable content selector. The old dialog already satisfied reader-loaded; no product defect. Maximum3 browser executions reached and completed successfully; no further browser run.

## Evidence and final disposition

- API completed6 scenario groups across2 executions; first4 reused, last2 passed corrective execution. Actual advisory wait and ACL refresh proved before first run's auth-expectation failure; pending request settled before owned cleanup. Backend owner remains responsible for fixture-wide user/session/resource cleanup.
- Browser completed feature coverage across3 executions; no hidden retry. Browser3 has8 entries including1 reused evidence item. All API requests synthetic/intercepted; authentication change uses actual app BroadcastChannel/session refresh with synthetic session DTOs. Native keyboard/pointer/DOM/viewport/theme behavior is real Chrome. No actual browser-to-DB claim.
- Browser3 raw observation `name` values inherit navigation/ready helper stage labels. Preserve the original JSON; source-order mapping for entries1–8: reused FULL/SUMMARY; direct SUMMARY page; legacy empty/CANCELLED/midnight; network retry; focus/scroll/revocation; account change/late response; mobile/theme; creation disclosure/body. Helpers therefore provide failure-stage diagnostics but the table/source-order mapping supplies the semantic scenario names. No rerun was made merely to relabel passed evidence.
- Browser3 account-change observation includes Network.loadingFailed cancellation evidence; attempted late old response never appears in DOM. Abort-ignoring transport late success/failure is additionally inherited from frontend unit tests.
- Screenshots retained for root visual review: `qa/artifacts/F26/detail-full-light-1440.png`, `detail-summary-light-1440.png` (browser2); `detail-full-light-390.png`, `detail-full-dark-390.png` (browser3). Synthetic content only. Root visual inspection is separate from automated assertions.
- Root visual inspection2026-12-06: opened all4 existing PNGs with `view_image`; PASS brand/layout, text wrapping, light/dark/mobile, no visual blocker. Desktop FULL capture is intentionally internally scrolled with header visible; long mobile content scrolls. Existing evidence reused; no additional browser run.
- QA-owned Chrome process closed normally and exact temporary profile removed after every browser execution. No profile directories remain under F26 artifacts. No shared pnpm/Docker cache, dependencies, DB/volume, secret/env or user process removed. Source scripts, execution JSON and required screenshots preserved.
- Product source changes0. No new dependencies/configuration/migration or standalone IntelliJ manual-check document. README feature/status update is root-owned; QA has no independent README change.
- IntelliJ execution behavior remains backend `package.json` `start:dev`/`start:debug` in backend, frontend `package.json` `dev` in frontend, shared DB first. Root supplies actual final branch/commit/readiness and direct manual steps; temporary QA servers are owner-managed and not the user's IntelliJ setup.

Final automated QA disposition: **PASS**, combining original passed scopes with failed/unreached corrective execution. Root screenshot review: **PASS**. User manual acceptance remains outstanding and is not automatically marked complete. Backend/frontend owners are shutting down their own QA services/caches; QA screenshots/reports remain preserved.
