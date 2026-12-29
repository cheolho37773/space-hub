# B8 release verification, part 1 (round 1/3)

Target: product code dev 850da8a, branch feat/127-b8-release-check. Environment: disposable containers `space-hub-b8-*` (PostgreSQL 18.7, Garage, HTTPS NGINX stand-in, production backend/frontend images `:b8`, fake Slack and Google behind a test CA). Shared DB untouched.

Commands: `node qa/scripts/b8-release-check.mjs --phase A,B,C,X` (log `.cache/runs/B8/final-1.log`), then `--phase A` again (`final-2.log`) after a harness fix. Per-check records: `.cache/runs/B8/results*.jsonl`. Screenshots: `qa/artifacts/B8/` (git-ignored).

## Results

| Scope | Checks | Result | Evidence |
| --- | --- | --- | --- |
| A core flow in browser (1440 light, HTTPS) incl. DB and fake Slack comparison, C-REISSUE | 39 | PASS (final-2.log) | CSP 0, exceptions 0, console errors 0; 2 failed requests are the intended 409 |
| B AC-S01..S08, S10, S13, concurrency | 49 | PASS (final-1.log) | exact status+code with positive controls |
| C leftovers (Google round trip, MFA 5 min, counts, inactive space, in-progress, move/conflict) | 9 | PASS | final-1.log |
| X browser extras: S09 switch + Back, S07 XSS render, storage, screens | 7 | PASS | final-1.log |

Corrections by the PM after review (2026-12-29): (1) the S06 sign-up check counted as PASS does not mean "not revealed": sign-up does reveal a registered e-mail (observation 1, accepted design); (2) the S02 Slack check proves no title, description, roster or organizer e-mail, while the space name, time and link are sent (observation 2); (3) the S02 link-preview check proves only that unfurl is off, its "no detail link" assertion could never fail and was removed. The check names were corrected and a positive control was added; the edited checks were not re-run.

Concurrency: 10 parallel bookings of one slot give one 201 and nine 409 SPACE_TIME_CONFLICT; 8 stale edits give one 200 and seven 409 RESERVATION_VERSION_CONFLICT.

Harness fixes during this round (not product defects): wrong column names in DB comparison, Slack channel IDs not confirmed in the UI (adminSignups message missing), MFA freshness window on the long harness session, ENOBUFS on dump, UI selectors.

## Defects

None found (P0-P2). Observations:

1. P3 sign-up e-mail enumeration: new e-mail 201 vs existing 409 SIGNUP_UNAVAILABLE (documented design, PLAN-008; limits 3 per e-mail, 30 per IP). Revisit before launch.
2. Policy point: counseling-room reservations are announced in public/admin Slack channels with space name, time and a link (no title or roster). Doc 04 allows this, doc 09:152 says private information should not go to public/operator channels. PM to confirm.
3. Stand-in NGINX log shows `?state=&code=` on OAuth callback lines (my log format `$request`). The real ingress/Cloudflare log format must drop the query; not verifiable here.

## Not verified

390 px and dark mode (part 2); performance; real Google/Slack/Cloudflare/NetworkPolicy; real ingress log format; AC-S11, S12, S14, S15 (out of scope).

## Cleanup

All `space-hub-b8-*` containers, anonymous volumes and networks removed (confirmed 0 remain). Images `space-hub-backend:b8` and `space-hub-frontend:b8` kept. Restart with data kept: `node qa/scripts/b8-release-check.mjs --phase A,S --hold` (hold state in `.cache/runs/B8/hold-state.json`), then `node qa/scripts/b8-env-down.mjs`.

# B8 part 2 (round 1/3): screen survey, classification

Environment: same disposable `space-hub-b8-*` stack, seeded by `b8-release-check.mjs --phase A,S --hold` (normal volumes: 3 buildings plus survey data). Driver: `qa/scripts/b8-survey.mjs` (+ `b8-survey-grid.mjs`, `lib/b8-survey*.mjs`, report `b8-survey-report.mjs`). Rows: `.cache/runs/B8/survey.jsonl` (515 screen states, 1440/390 x light/dark; dark = the app theme switch stored in localStorage, not the OS setting). Screenshots (full page, git-ignored): `qa/artifacts/B8/p2/<width>-<theme>/<route-state>.png`.

Per screen by script: horizontal overflow, elements outside the viewport, hard-clipped text, overlapping controls, 24 px targets (390), WCAG AA text contrast (computed colours, 4.5:1 / 3:1 large), console errors, exceptions, CSP, focus ring on each Tab stop. Negative control (`b8-survey-control.mjs`): injected low contrast, overflow, clipping, overlap and tiny target were all detected. Screens were also looked at (about 30 screenshots across all four modes, plus every flagged one).

Dialogs (space detail, booking, reservation detail, edit, cancel; account menu; mobile nav menu): native modal, Tab x40 stays inside, Esc closes, focus returns to the trigger: PASS in all four modes (390-light first run used desktop selectors and failed to open two dialogs, re-run with mobile selectors: PASS).

## Findings

| ID | Class | Route, width, theme | Cause | Expected |
| --- | --- | --- | --- | --- |
| S2-01 | broken screen (extreme input) | /admin/slack, 390, light and dark: page 491 px wider than the viewport, cards cut off. Screenshot `390-light/admin-slack.png` | `frontend/src/app/styles.css:2461` `.slack-channel-label` (building name as channel title) has no wrapping; a 100-character name without spaces forces the grid wider. Also `.slack-channel` (2460) has no `min-width: 0` | Long names wrap (`overflow-wrap: anywhere`), page never scrolls sideways |
| S2-02 | broken screen (extreme input) | /spaces after search with long space name, 390, both themes: page 362 px too wide. Screenshot `390-light/grid-spaces--long-names.png` | `frontend/src/features/buildings/DiscoveryPage.tsx:191` button label `{row.name} 상세 보기` inside `.button` (`styles.css:197`, no wrap) | Button text wraps or the button is `max-width:100%` |
| S2-03 | taste | skip link "본문 바로가기" is shown over the page title after a route change (focus lands on it), e.g. `390-dark/admin-buildings--detail-long.png`, `1440-light/admin-members--list-and-detail.png` | focus handling in `frontend/src/app/App.tsx` (route change) | Focus the main heading or `main` instead, or keep the link out of the title area |
| S2-04 | taste | /my-reservations error state (all modes): error text touches the tab divider, no spacing. `1440-dark/member-my-reservations--error.png` | feedback block without top margin | small top margin |
| S2-05 | taste | /timetable with a 24 h room: the grid opens at 00:00, so office hours (09:00) are below the fold of the grid's own scroll box at 1440. `1440-light/grid-timetable--with-reservations.png` | grid scroll start | start near the first booking or 08:00 |

No P0-P2 defect, no contrast failure, no overlap, no CSP violation or exception in any of the 515 states. Both broken screens appear only with 90+ character names without spaces (the survey used 100-character tokens on purpose); ordinary long text with spaces wraps correctly everywhere tested (my reservations, reservation detail, member and building admin lists, account menu, timetable).

## Route coverage (router in `frontend/src/app/App.tsx:409-480`)

| Route | Result |
| --- | --- |
| `/` | covered: anonymous, member, operator |
| `/login` | covered: default, wrong password |
| `/signup` | covered: default, empty submit |
| `/signup-complete` | covered (also after a real sign-up, round 2) |
| `/forgot-password` | covered: default, submitted |
| `/status`, `/privacy` | covered: anonymous and member |
| `/auth/google/complete`, `/auth/google/failed`, `/signup/google` | covered as direct visits (error/empty variants); the real fake-Google round trip was shown in part 1 but not screenshot-surveyed |
| `/password-change-required` | covered: forced-change member, mismatch error |
| `/account-status` | covered: pending, rejected, active member; operator without MFA |
| `/account`, `/account/password` | covered: member, operator, long-name member |
| `/security/login-methods`, `/security/login-methods/complete` | covered as direct visits; round 2: password-only, Google proof (fake Google), confirm checked and after confirm, 4 modes |
| `/security/mfa` (verify, enrol start with QR), `/security/mfa/recover`, `/security/recovery-codes` | covered: verify screen, enrolment with QR and secret, recover, recovery-codes page as enrolled operator; recovery-code list right after enrolment (round 2 captured: PASS) was not captured (secret screen shown, code step not recorded) |
| `/spaces` | covered: filters, results, long names, loading, error |
| `/timetable` | covered: empty filter, with reservations, long names, empty day, loading, error; dialogs |
| `/buildings`, `/my-reservations` (upcoming, past, cancelled; empty member; long names), `/reservations/:id` (public, counseling, running, finished, cancelled, summary-only, not found; loading, error) | covered |
| `/admin/buildings` | covered: list, detail with long name, deactivation preparation; round 2: floors, spaces, hours, history tabs, floor detail, space detail, delete dialogs (building, floor, space): all PASS (trap, Esc, focus return) |
| `/admin/reservations` | covered: default, search no result, long-text search, loading, error; round 2: result list with rows (long and short) and the cancel dialog: PASS |
| `/admin/space-blocks`, `/admin/slack` | covered: default, loading, error; round 2: block form, preview with a conflicting reservation, confirm, list, Slack channel confirm and test dialog at 1440; at 390 the block preview with rows is NOT verified (see S2-07) |
| `/admin/members` | covered: list+detail (long name), status tab, no result, loading, error; round 2: suspend and role confirm panels (inline, not dialogs) with short and long names, see S2-06 |
| `/admin/membership-applications` | covered: list, detail of a pending applicant, loading, error; round 2: approve and reject confirm panels (inline): OK |
| `/admin/password-reset-requests` | covered: empty list; round 2: pending requests with detail (short and long): OK |
| unknown path, forbidden admin routes as member, protected routes anonymous | covered |

Keyboard: the per-stop focus-ring check found no stop without a visible indicator. The automatic "unreached controls" counter has false positives (closed `<details>` filters, duplicate links), so it is not used as pass/fail; real Tab sequences were verified by hand on `/`, `/login`, `/timetable`, `/account` (all main actions reached in a sensible order).

## Performance

Not run, excluded by the user. A 50,000-reservation load was started before the scope change and was stopped; no screen was captured with that data (the survey and its add-ons finished earlier, at normal volumes). Partial, indicative only and not a result: on the loaded disposable DB 30 sequential requests each gave p50/p95 in ms of timetable 10/20, my reservations (upcoming/past/cancelled) 9/12, 21/24, 13/14, operator list first page 9/11, deep page 61 8/11, filters 8/11; the seed was flawed (almost all of the heavy member's rows were cancelled, create-reservation series failed with 400 because of an invalid idempotency key), so these numbers must not be quoted. No EXPLAIN, no index proposal. The perf scripts were deleted by the PM; nothing of them remains.

## Not checked in part 2

Real browsers other than Chrome headless; real devices; screen readers; OS-level dark mode (`prefers-color-scheme`, the app uses its own switch); operator dialogs and result lists listed above as not covered; printing; 320 px and tablet widths; high-contrast mode.

## Cleanup (part 2)

All `space-hub-b8-*` containers and networks removed (0 remain); hold-state, data files and temporary browser profiles deleted; `:b8` images kept.

## Round 2 (2/3)

Stack rebuilt from the current tree (frontend `:b8` includes the PM fix f45ccbe); data at normal volumes.

| ID | Result |
| --- | --- |
| S2-01 /admin/slack long building name | FIXED: 0 px overflow, nothing escaping, 1440 and 390, light and dark |
| S2-02 /spaces long space name button | FIXED: same checks; short-name buttons unchanged (`390-light/r2-spaces--long-names.png`) |
| S2-03 skip link | WITHDRAWN: after a route change `document.activeElement` is `main#main-content` (App.tsx:79), link rect top -55, not on screen, not focused, in all four modes; it appeared only in full-page captures (capture artefact) |
| S2-04, S2-05 | taste, listed only |
| S2-06 P3 (extreme input) | /admin/members, member detail with a 100-character unspaced name, suspend and role confirm panels: page 48 px (1440) and 385 px (390) wider than the viewport, panel cut off, buttons partly off screen (`390-light/ops-member-suspend--long.png`, `1440-light/ops-member-suspend--long.png`, role: `ops-member-role-reason--long.png`). Cause: confirm sentence `frontend/src/features/member-admin/MemberDetailPanel.tsx:129` and `RoleAdministration.tsx:100` has no wrapping and the grid column has no `min-width: 0`. Expected: wrap, no horizontal scroll |
| S2-07 P3 (extreme input) | /admin/space-blocks at 390 (both themes), 100-character space name: the space checkbox label overflows the fieldset, page 406 px too wide (`390-light/ops-block-preview--long.png`). Cause: `.admin-check` `frontend/src/app/styles.css:2358` has no wrap or `min-width: 0` (label of `SpaceBlocksPage.tsx:279` list). The follow-up stage "preview with confirm" at 390 failed in the harness (NO_CHECKBOX, 3 attempts used), so block preview with rows at 390 is not verified |

New coverage (round 2, four modes unless noted, rows in `.cache/runs/B8/survey.jsonl`, screenshots `qa/artifacts/B8/p2/<mode>/ops-*.png`): see the updated route table. Dialog probes: delete building, floor, space and operator reservation cancel PASS in all modes. Slack test dialog: Esc and focus return PASS; the probe's "trap" flag is false because Tab wraps through `BODY` (browser wrap); programmatic focus on the skip link while the dialog is modal does not move focus, so the dialog is inert behind it: not a defect. Member and application confirmations are inline panels, not dialogs. No contrast failure, overlap, CSP violation or exception in the operator states. Observation (taste): the reset-request detail with a 100-character name stacks the name one letter group per line in a narrow column at 1440 (`1440-light/ops-reset-detail--long.png`), readable.

Still not verified (closed in round 3): 390 block preview with rows; performance (excluded by the user); items under "Not checked in part 2" other than the operator screens now covered.

## Round 3 (3/3, narrow: S2-06, S2-07, block preview at 390)

Target: commit d0d07e1 (CSS wrapping). Frontend `:b8` rebuilt from the tree (`docker build -f frontend/Dockerfile`), fresh stack (A: 38 PASS, C: 1 PASS), seed data at normal volumes. Rows: `.cache/runs/B8/survey.jsonl`; scripts `qa/scripts/b8-survey-r3.mjs`, `b8-survey-ops.mjs --only ops-member,ops-block`.

| Item | Result |
| --- | --- |
| S2-06 member suspend and role confirm panels, long and short names, 1440 and 390, light and dark | FIXED: page overflow 0, no escaping, clipped, overlap element in 12 states; short names unchanged |
| S2-07 /admin/space-blocks long space name, 4 modes | FIXED: overflow 0 (was 406 px at 390) |
| Block preview with a conflicting reservation at 390, both themes | PASS. API `admin/space-blocks/preview` for the same space and slot (2027-01-03 09:00-11:00) returned 200 with 1 conflict; the UI shows "겹치는 예약 1건", one confirm checkbox, and the create button "차단 생성 · 예약 1건 취소" after checking (`390-light/ops-block-preview--confirm-checked.png`). The round 2 failure was the overflow pushing the page, not a product defect on the checkbox. Same result at 1440 and in dark |
| "Already blocked" list with the long space name (block created through the API at 13:00-14:00, then preview) | PASS in 4 modes: API blockedAlready 1; UI list wraps the name, create button disabled, no confirm checkbox, overflow 0 (`390-dark/r3-block-preview--already-blocked.png`) |
| `.admin-check` elsewhere at 390: ReservationEditDialog (dialog probe PASS, same layout as before) and /admin/reservations "정지 회원 예약만" (looks identical to the pre-fix capture) | unchanged |

No console error, CSP violation or exception in these states. The harness-created block was deleted with the disposable DB. Nothing left unverified in this scope. Performance stays "not run, excluded by the user".
