import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { IMAGE, KEYS, validateSettings, childEnvironment } from '../../backend/scripts/local-db.mjs';

// Public, deliberately synthetic inputs. This suite never reads backend/.env.
const fixture = parseEnv(`
POSTGRES_IMAGE=${IMAGE}
POSTGRES_DEV_PORT=15432
POSTGRES_TEST_PORT=15433
POSTGRES_DEV_DB=space_hub_dev
POSTGRES_TEST_DB=space_hub_test
POSTGRES_DEV_USER=space_hub_dev_admin
POSTGRES_TEST_USER=space_hub_test_admin
POSTGRES_DEV_PASSWORD='synthetic-dev-$# \\"=;!@%&-password'
POSTGRES_TEST_PASSWORD='synthetic-qa-$# \\"=;!@%&-different'
`);
assert.equal(fixture.POSTGRES_DEV_PASSWORD, 'synthetic-dev-$# \\"=;!@%&-password');
assert.deepEqual(validateSettings(fixture), fixture);
let cases = 1;
function rejects(change,
  inherited = {}) {
  const input = { ...fixture, ...change };
  assert.throws(() => validateSettings(input, inherited),
    error => {
      assert.ok(!error.message.includes(fixture.POSTGRES_DEV_PASSWORD));
      assert.ok(!error.message.includes(fixture.POSTGRES_TEST_PASSWORD));
      return true;
    });
  cases++;
}
for (const key of KEYS) {
  rejects({ [key]: undefined });
  rejects({ [key]: '' });
  rejects({ [key]: 'REPLACE_WITH_SECRET' });
}
rejects({ POSTGRES_DEV_PORT: '5432' });
rejects({ POSTGRES_TEST_PORT: '15432' });
rejects({ POSTGRES_DEV_DB: 'db; SELECT 1' });
rejects({ POSTGRES_TEST_USER: '../user' });
rejects({ POSTGRES_DEV_PASSWORD: 'short' });
rejects({ POSTGRES_DEV_PASSWORD: `${fixture.POSTGRES_DEV_PASSWORD}\nextra` });
rejects({ POSTGRES_TEST_PASSWORD: fixture.POSTGRES_DEV_PASSWORD });
rejects({ POSTGRES_TEST_DB: fixture.POSTGRES_DEV_DB });
rejects({ POSTGRES_TEST_USER: fixture.POSTGRES_DEV_USER });
rejects({ POSTGRES_IMAGE: 'postgres:latest' });
rejects({}, { POSTGRES_DEV_PASSWORD: 'synthetic-conflicting-secret' });
for (const key of ['COMPOSE_FILE',
  'COMPOSE_PROJECT_NAME',
  'COMPOSE_PROFILES',
  'COMPOSE_ENV_FILES',
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
  'SPACE_HUB_DB_OWNER']) rejects({}, { [key]: 'synthetic-override' });
assert.deepEqual(validateSettings(fixture, fixture), fixture);
cases++;
const child = childEnvironment(fixture,
  {
    PATH: '/synthetic/bin',
    HOME: '/synthetic/home',
    DOCKER_CONFIG: '/synthetic/docker',
    PGPASSWORD: 'synthetic-unrelated',
    DATABASE_URL: 'synthetic-unrelated',
    COMPOSE_FILE: 'synthetic-unrelated',
    DOCKER_HOST: 'synthetic-unrelated',
  });
for (const key of ['PGPASSWORD', 'DATABASE_URL', 'COMPOSE_FILE', 'DOCKER_HOST']) assert.equal(child[key], undefined);
for (const key of KEYS) assert.equal(child[key], fixture[key]);
assert.equal(child.PATH, '/synthetic/bin');
assert.match(child.SPACE_HUB_DB_OWNER, /^[a-f0-9]{20}$/);
cases++;
for (const [file, own, other] of [['compose.yaml', 'DEV', 'TEST'], ['compose.test.yaml', 'TEST', 'DEV']]) {
  const text = readFileSync(new URL(`../../backend/infra/docker/local/${file}`, import.meta.url), 'utf8');
  assert.ok(text.includes(`POSTGRES_PASSWORD: \${POSTGRES_${own}_PASSWORD:?Required}`));
  assert.ok(!text.includes(`POSTGRES_${other}_PASSWORD`));
  assert.ok(!/env_file:|container_name:|external:|build:/.test(text));
  assert.ok(text.includes('127.0.0.1:'));
  assert.ok(text.includes('postgres-data:/var/lib/postgresql'));
  assert.ok(text.includes('PGDATA: /var/lib/postgresql/18/docker'));
  assert.ok(text.includes('--auth-host=scram-sha-256'));
  cases++;
}
const script = fileURLToPath(new URL('../../backend/scripts/local-db.mjs', import.meta.url));
const invalid = spawnSync(process.execPath,
  [script, 'up', 'not-a-target'],
  { encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 5000 });
assert.equal(invalid.status, 1);
assert.equal(invalid.stderr.trim(), 'Unknown target; use dev or test');
assert.equal(invalid.stdout, '');
cases++;
console.log(JSON.stringify({ scope: 'F01-offline-safeguards', cases, result: 'passed', databaseAccess: false, realEnvironmentRead: false }));
