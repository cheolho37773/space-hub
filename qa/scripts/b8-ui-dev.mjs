// Dev driver: runs the B8 browser flow on the held environment with the API-onboarded dev admin (resume mode).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { attachEnvironment, LOG_DIR, hex, fakeMessages } from './lib/b8-env.mjs';
import * as api from './lib/b8-api.mjs';
import { openBrowser, flowSteps, runSteps } from './lib/b8-flow.mjs';
const env = attachEnvironment();
api.resetThrottles(env);
const admin = JSON.parse(readFileSync(`${LOG_DIR}/data-dev.json`, 'utf8'));
admin.mfaState = { lastStep: Math.floor(Date.now() / 30000) };
const from = Number(process.argv[2] ?? 0), to = Number(process.argv[3] ?? 999);
const artifacts = join(process.cwd(), 'qa/artifacts/B8');
const mk = label => ({ ...api.person(env, label) });
const data = { resume: true, admin, imagePath: join(LOG_DIR, 'room-b8.jpg'), building: { name: `UI-${hex(2)}`, floor: '1F', meeting: `MR-${hex(2)}`, counsel: `CR-${hex(2)}` },
  memberA: mk('ma'), memberB: { ...mk('mb'), name2: `Qa mb renamed ${hex(2)}` }, blockReason: `QA maintenance ${hex(3)}`, forceReason: `QA forced cancel ${hex(3)}`, rejectReason: `QA reject reason ${hex(3)}`, day: api.seoulDay(4), title: `UI booking ${hex(3)}`, guest: { name: `Guest ${hex(3)}`, affiliation: `Org ${hex(2)}` } };
const port = env.edgePort, spki = env.spki, fakePort = env.fakePort;
const ui = await openBrowser({ port, fakePort, spki, artifacts: join(artifacts, 'admin') });
const mA = await openBrowser({ port, fakePort, spki, artifacts: join(artifacts, 'ma') });
const mB = await openBrowser({ port, fakePort, spki, artifacts: join(artifacts, 'mb') });
const steps = flowSteps({ ui, mA, mB, env, data }).slice(from, to);
console.log(steps.map((s, i) => `${from + i}: ${s.name}`).join('\n'));
const res = await runSteps(steps, (name, status, detail) => console.log(status, name, detail ?? ''), { ui, others: [['memberA', mA], ['memberB', mB]] });
console.log(JSON.stringify(res), JSON.stringify({ csp: ui.problems.csp.length + mA.problems.csp.length, ex: [...ui.problems.exceptions, ...mA.problems.exceptions].length }));
await ui.close(); await mA.close(); await mB.close();
