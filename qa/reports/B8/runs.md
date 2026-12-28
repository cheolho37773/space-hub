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
