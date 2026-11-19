import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { parseEnv } from 'node:util';
import { childEnvironment, validateSettings } from '../../backend/scripts/local-db.mjs';

// One planned lifecycle scenario, four observations. No lifecycle/SQL writes.
const stage = process.argv[2];
assert.ok(['baseline', 'after-dev-recreate', 'test-stopped', 'after-test-recreate'].includes(stage));
const values = validateSettings(parseEnv(readFileSync(new URL('../../backend/.env', import.meta.url), 'utf8')), process.env);
const env = childEnvironment(values);
const ledgerURL = new URL('../reports/F01/lifecycle-observations.json', import.meta.url);
function docker(args,
  extraEnv = {}) {
  const result = spawnSync('docker', args, { env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 25000 });
  assert.ok(!result.error && result.status === 0,
    `Docker observation failed; status ${result.status}; raw output withheld`);
  return result.stdout.trim();
}
const context = docker(['context', 'show']);
assert.ok(docker(['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}']).startsWith('unix://'));
function hostPositive(port) {
  return new Promise((resolve,
    reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: Number(port) });
    socket.setTimeout(5000);
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('error', error => {
      socket.destroy();
      reject(new Error(`Host ${port} failed (${error.code})`));
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error(`Host ${port} timeout`));
    });
  });
}
const records = {};
for (const [target, prefix, project] of [['dev', 'DEV', 'space-hub-local'], ['test', 'TEST', 'space-hub-qa']]) {
  const ids = docker(['ps', '-a', '--filter', `label=com.docker.compose.project=${project}`, '--format', '{{.ID}}']).split(/\s+/).filter(Boolean);
  assert.equal(ids.length, 1);
  const info = JSON.parse(docker(['inspect',
    '--format',
    '{"id":{{json .Id}},"state":{{json .State.Status}},"labels":{{json .Config.Labels}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}}}',
    ids[0]]));
  assert.equal(info.labels['com.space-hub.feature'], 'F01');
  assert.equal(info.labels['com.space-hub.owner'], env.SPACE_HUB_DB_OWNER);
  assert.equal(info.labels['com.docker.compose.service'], 'postgres');
  assert.equal(info.labels['com.docker.compose.project'], project);
  const mounts = info.mounts.filter(m => m.Type === 'volume');
  assert.equal(mounts.length, 1);
  assert.equal(mounts[0].Name, `${project}_postgres-data`);
  assert.equal(mounts[0].Destination, '/var/lib/postgresql');
  assert.deepEqual(Object.keys(info.networks), [`${project}_default`]);
  const stopped = stage === 'test-stopped' && target === 'test';
  assert.equal(info.state, stopped ? 'exited' : 'running');
  if (!stopped) {
    const marker = docker(['exec',
      '--env',
      'PGPASSWORD',
      '--env',
      'PGCONNECT_TIMEOUT',
      info.id,
      'psql',
      '-X',
      '--no-password',
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      values[`POSTGRES_${prefix}_USER`],
      '-d',
      values[`POSTGRES_${prefix}_DB`],
      '-A',
      '-t',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      "SELECT value FROM public.f01_probe WHERE id='F01'"],
      { PGPASSWORD: values[`POSTGRES_${prefix}_PASSWORD`], PGCONNECT_TIMEOUT: '5' });
    assert.equal(marker, project);
    await hostPositive(values[`POSTGRES_${prefix}_PORT`]);
  }
  records[target] = {
    id: info.id,
    state: info.state,
    volume: mounts[0].Name,
    network: Object.keys(info.networks)[0],
    marker: stopped ? 'not queried while stopped' : project
  };
}
const ledger = stage === 'baseline' ? {} : JSON.parse(readFileSync(ledgerURL, 'utf8'));
assert.equal(ledger[stage], undefined, 'Passed observations must not be repeated');
if (stage !== 'baseline') {
  for (const target of ['dev', 'test']) assert.equal(records[target].volume, ledger.baseline.records[target].volume);
}
if (stage === 'after-dev-recreate') {
  assert.notEqual(records.dev.id, ledger.baseline.records.dev.id);
  assert.equal(records.test.id, ledger.baseline.records.test.id);
}
if (stage === 'test-stopped') {
  assert.equal(records.dev.id, ledger['after-dev-recreate'].records.dev.id);
  assert.equal(records.test.id, ledger.baseline.records.test.id);
}
if (stage === 'after-test-recreate') {
  assert.equal(records.dev.id, ledger['test-stopped'].records.dev.id);
  assert.notEqual(records.test.id, ledger.baseline.records.test.id);
}
ledger[stage] = { at: new Date().toISOString(), records };
writeFileSync(ledgerURL,
  `${JSON.stringify(ledger, null, 2)}\n`,
  { mode: 0o600, flag: stage === 'baseline' ? 'wx' : 'w' });
console.log(JSON.stringify({ scope: 'F01-AC06-07-lifecycle', stage, result: 'passed', records }));
