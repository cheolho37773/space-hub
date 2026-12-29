// Dev driver against the held environment: node qa/scripts/b8-dev-run.mjs s01,s02 ...
import { readFileSync } from 'node:fs';
import { attachEnvironment, LOG_DIR } from './lib/b8-env.mjs';
import * as api from './lib/b8-api.mjs';
import { buildFixture } from './lib/b8-fixture.mjs';
import { makeRunner } from './lib/b8-checks.mjs';
import * as sec1 from './lib/b8-security.mjs';
import * as sec2 from './lib/b8-security2.mjs';
import * as lo from './lib/b8-leftovers.mjs';
const sec = { ...sec1, ...sec2, ...lo };
const env = attachEnvironment();
const admin = JSON.parse(readFileSync(`${LOG_DIR}/data-dev.json`, 'utf8'));
admin.mfaState = { lastStep: Math.floor(Date.now() / 30000) };
api.resetThrottles(env);
const adm = await api.adminSession(env, admin);
const R = makeRunner(env, 'dev');
const fx = await buildFixture(env, adm, 'sec');
await new Promise(r => setTimeout(r, 6000));
for (const name of process.argv[2].split(',')) await sec[name](env, R, fx, adm, admin);
