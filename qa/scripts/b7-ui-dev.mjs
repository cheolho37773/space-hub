// Development driver for the browser leg against an environment kept by `b7-platform-check.mjs --ui-dev --hold`.
// Usage: node qa/scripts/b7-ui-dev.mjs [--from N]. Reads .cache/runs/B7/hold-state.json (synthetic credentials only).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { openBrowser } from './lib/b7-platform-ui.mjs';
import { flowSteps, runSteps } from './lib/b7-platform-flow.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const stateFile = join(root, '.cache/runs/B7/hold-state.json');
const state = JSON.parse(readFileSync(stateFile, 'utf8'));
const mfaState = state.mfaState ?? {};
state.data.resume = true;
state.data.building ??= { name: `UI-B7-${Date.now() % 100000}`, floor: '1F', space: 'Room A' };
state.data.nextCode = () => freshCode(state.data.admin.mfaSecret, mfaState);
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync(join(root, 'qa/artifacts/B7'), { recursive: true });
state.data.imagePath = join(root, 'qa/artifacts/B7/room.jpg');
if (!existsSync(state.data.imagePath)) {
  const b64 = execFileSync('docker', ['run', '--rm', '--entrypoint', 'node', 'space-hub-backend:b7', '-e', "require('sharp')({create:{width:900,height:700,channels:3,noise:{type:'gaussian',mean:128,sigma:50}}}).jpeg({quality:85}).toBuffer().then(b=>process.stdout.write(b.toString('base64')))"], { encoding: 'utf8', maxBuffer: 20e6 });
  writeFileSync(state.data.imagePath, Buffer.from(b64, 'base64'));
}
const from = Number(process.argv[process.argv.indexOf('--from') + 1] || 0);
const ui = await openBrowser({ port: state.port, spki: state.spki, artifacts: join(root, 'qa/artifacts/B7') });
state.data.member = { email: `ui-m-${Date.now() % 100000}@example.com`, name: `UI Member ${Date.now() % 1000}`, password: `Synth-${Date.now()}-ui` };
state.data.mui = await openBrowser({ port: state.port, spki: state.spki, artifacts: join(root, 'qa/artifacts/B7/member') });
const steps = flowSteps(ui, state.data);
const ok = await runSteps(ui, steps, (name, status, detail) => console.log(JSON.stringify({ step: name, status, ...(detail ? { detail } : {}) })), { from, skip: process.argv.filter((v, i) => process.argv[i - 1] === '--skip'), ...(process.argv.includes('--only') ? { only: process.argv.filter((v, i) => process.argv[i - 1] === '--only') } : {}) });
console.log(JSON.stringify(await ui.summary()));
console.log('MEMBER ' + JSON.stringify(await state.data.mui.summary()));
console.log(JSON.stringify({ problems: { csp: ui.problems.csp.length, exceptions: ui.problems.exceptions, console: ui.problems.console, network: ui.problems.network.slice(0, 8) } }));
state.mfaState = mfaState;
writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
await ui.close();
await state.data.mui.close();
process.exitCode = ok ? 0 : 1;
