#!/usr/bin/env node
// F01 local PostgreSQL only. No dependencies, shell evaluation, or volume deletion.
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer, createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const IMAGE = 'docker.io/library/postgres:18.7@sha256:2ea8630df176ad090ec92136dee850397c5af8781e4bcf2e4162593691c61bbc';
export const KEYS = ['POSTGRES_IMAGE', ...['DEV', 'TEST'].flatMap(t => ['PORT', 'DB', 'USER', 'PASSWORD'].map(k => `POSTGRES_${t}_${k}`))];
const BACKEND = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const ENV_FILE = join(BACKEND, '.env');
const OWNER = createHash('sha256').update(BACKEND).digest('hex').slice(0, 20);
const TARGETS = {
  dev: {
    prefix: 'DEV',
    project: 'space-hub-local',
    file: 'compose.yaml',
    port: '15432'
  },
  test: {
    prefix: 'TEST',
    project: 'space-hub-qa',
    file: 'compose.test.yaml',
    port: '15433'
  },
};
const fail = message => {
  throw new Error(message);
};

export function validateSettings(input, inherited = {}) {
  const values = {};
  for (const key of KEYS) {
    const value = input[key];
    if (typeof value !== 'string' || !value.trim() || /REPLACE_|CHANGE_ME|<[^>]+>/i.test(value)) fail(`Missing or placeholder setting: ${key}`);
    if (/[\r\n\0]/.test(value)) fail(`Unsupported control character: ${key}`);
    if (inherited[key] !== undefined && inherited[key] !== value) fail(`Conflicting inherited setting: ${key}`);
    values[key] = value;
  }
  for (const key of Object.keys(inherited)) {
    if ((key.startsWith('COMPOSE_')
      || ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH', 'SPACE_HUB_DB_OWNER'].includes(key))
      && inherited[key]) fail(`Remove inherited Docker target override: ${key}`);
  }
  if (values.POSTGRES_IMAGE !== IMAGE) fail('POSTGRES_IMAGE must use the approved PostgreSQL 18.7 digest');
  for (const t of Object.values(TARGETS)) {
    if (values[`POSTGRES_${t.prefix}_PORT`] !== t.port) fail(`Unapproved port: POSTGRES_${t.prefix}_PORT`);
    for (const suffix of ['DB', 'USER']) {
      const key = `POSTGRES_${t.prefix}_${suffix}`;
      if (!/^[a-z][a-z0-9_]{0,62}$/.test(values[key])) fail(`Invalid PostgreSQL identifier: ${key}`);
    }
    if (values[`POSTGRES_${t.prefix}_PASSWORD`].length < 24) fail(`Password requires at least 24 characters: POSTGRES_${t.prefix}_PASSWORD`);
  }
  if (values.POSTGRES_DEV_PASSWORD === values.POSTGRES_TEST_PASSWORD) fail('Development and test passwords must differ');
  if (values.POSTGRES_DEV_DB === values.POSTGRES_TEST_DB
    || values.POSTGRES_DEV_USER === values.POSTGRES_TEST_USER) fail('Development and test database/user names must differ');
  return values;
}

export function childEnvironment(values, inherited = process.env) {
  // Docker's local config and credential helper need HOME/PATH. No arbitrary shell,
  // Compose, PostgreSQL or application environment is forwarded.
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'LC_ALL', 'DOCKER_CONFIG'].filter(k => inherited[k] !== undefined).map(k => [k, inherited[k]]));
  return {
    ...env,
    ...values,
    SPACE_HUB_DB_OWNER: OWNER
  };
}

function loadSettings() {
  const stat = lstatSync(ENV_FILE);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) fail('backend/.env must be a regular file with mode 0600');
  return validateSettings(parseEnv(readFileSync(ENV_FILE, 'utf8')), process.env);
}

function initEnv() {
  // Exclusive creation preserves existing files, including symlinks. No secrets
  // are accepted on the command line or printed.
  const defaults = { POSTGRES_IMAGE: IMAGE };
  for (const [name, t] of Object.entries(TARGETS)) {
    defaults[`POSTGRES_${t.prefix}_PORT`] = t.port;
    defaults[`POSTGRES_${t.prefix}_DB`] = name === 'dev' ? 'space_hub_dev' : 'space_hub_test';
    defaults[`POSTGRES_${t.prefix}_USER`] = `${defaults[`POSTGRES_${t.prefix}_DB`]}_admin`;
    defaults[`POSTGRES_${t.prefix}_PASSWORD`] = randomBytes(32).toString('base64url');
  }
  validateSettings(defaults, process.env);
  const ignore = readFileSync(join(BACKEND, '..', '.gitignore'), 'utf8');
  if (!ignore.split(/\r?\n/).some(line => ['.env', '**/.env', 'backend/.env'].includes(line.trim()))) fail('Root .gitignore must exclude backend/.env before initialization');
  try {
    writeFileSync(ENV_FILE, `${KEYS.map(k => `${k}=${defaults[k]}`).join('\n')}\n`, { mode: 0o600, flag: 'wx' });
  }
  catch (error) {
    if (error.code === 'EEXIST') fail('backend/.env already exists; preserved without changes');
    throw error;
  }
  console.log('Created backend/.env with distinct random passwords; mode 0600. Values hidden.');
}

function dockerClient(values) {
  const env = childEnvironment(values);
  let context;
  function run(args, { allowFailure = false, extraEnv = {}, timeout = 25000 } = {}) {
    const result = spawnSync(
      'docker',
      [...(context ? ['--context', context] : []), ...args],
      {
        cwd: BACKEND,
        env: { ...env, ...extraEnv },
        encoding: 'utf8',
        timeout,
        maxBuffer: 2 * 1024 * 1024
      }
    );
    if (result.error) fail(`Docker invocation unavailable (${result.error.code ?? 'unknown'}); no output or credentials logged`);
    if (result.status !== 0 && !allowFailure) fail(`Docker ${args[0]} failed (exit ${result.status}); raw output hidden to protect credentials`);
    return {
      status: result.status,
      stdout: result.stdout.trim(),
      stderr: result.stderr
    };
  }
  context = run(['context', 'show']).stdout;
  const endpoint = run(['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}']).stdout;
  if (!endpoint.startsWith('unix://')) fail('Only a local Unix-socket Docker context is allowed');
  const server = JSON.parse(run(['version', '--format', '{{json .Server}}']).stdout);
  if (server.Os !== 'linux' || server.Arch !== 'arm64' || Number(server.Version.split('.')[0]) < 28) fail('Requires a local linux/arm64 Engine 28 or newer');
  const composeVersion = run(['compose', 'version', '--short']).stdout;
  const help = run(['compose', 'up', '--help']).stdout;
  if (!help.includes('--wait-timeout') || !help.includes('--quiet-pull')) fail('Compose plugin requires --wait-timeout and --quiet-pull support');
  return {
    run,
    context,
    server: server.Version,
    composeVersion
  };
}

function composeArgs(t) {
  // /dev/null prevents Compose independently parsing/interpolating the Node-read
  // .env a second time (notably $ and # in quoted passwords).
  return [
    'compose',
    '--project-name',
    t.project,
    '--project-directory',
    BACKEND,
    '--env-file',
    '/dev/null',
    '--file',
    join(BACKEND, 'infra/docker/local', t.file)
  ];
}

function assertOwned(labels, description, project) {
  if (labels?.['com.space-hub.feature'] !== 'F01' || labels?.['com.space-hub.owner'] !== OWNER
    || labels?.['com.docker.compose.project'] !== project) fail(`Unrecognized existing F01 resource: ${description}; no changes made`);
}

function resources(client, t) {
  const ids = client.run(['ps', '-a', '--filter', `label=com.docker.compose.project=${t.project}`, '--format', '{{.ID}}']).stdout.split(/\s+/).filter(Boolean);
  const containers = ids.map(id => {
    const fields = JSON.parse(client.run([
      'inspect',
      '--format',
      '{"id":{{json .Id}},"labels":{{json .Config.Labels}},"state":{{json .State.Status}},"health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}null{{end}},"image":{{json .Config.Image}},"ports":{{json .NetworkSettings.Ports}},"mounts":{{json .Mounts}},"networks":{{json .NetworkSettings.Networks}}}',
      id
    ]).stdout);
    assertOwned(fields.labels, `container ${id}`, t.project);
    if (fields.labels['com.docker.compose.service'] !== 'postgres') fail('Unexpected service in F01 project');
    return fields;
  });
  if (containers.length > 1) fail('Unexpected duplicate F01 PostgreSQL containers');
  for (const [kind, name] of [['volume', `${t.project}_postgres-data`], ['network', `${t.project}_default`]]) {
    const projectNames = client.run([kind, 'ls', '--filter', `label=com.docker.compose.project=${t.project}`, '--format', '{{.Name}}']).stdout.split(/\s+/).filter(Boolean);
    if (projectNames.some(existing => existing !== name)) fail(`Unexpected ${kind} in F01 project; no changes made`);
    const names = client.run([kind, 'ls', '--format', '{{.Name}}']).stdout.split(/\s+/);
    if (names.includes(name)) {
      const labels = JSON.parse(client.run([kind, 'inspect', '--format', '{{json .Labels}}', name]).stdout);
      assertOwned(labels, name, t.project);
    }
  }
  return containers;
}

async function portAvailable(port) {
  await new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.once('error', error => reject(new Error(`Port ${port} cannot be bound (${error.code}); availability not assumed`)));
    server.listen(Number(port), '127.0.0.1', () => server.close(resolvePromise));
  });
}

async function hostConnect(port) {
  await new Promise((resolvePromise, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: Number(port) });
    socket.setTimeout(5000);
    socket.once('connect', () => {
      socket.destroy();
      resolvePromise();
    });
    socket.once('error', error => {
      socket.destroy();
      reject(new Error(`Host port ${port} connection failed (${error.code})`));
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error(`Host port ${port} connection timed out`));
    });
  });
}

function psql(client, t, values, container, sql, wrongPassword = false) {
  return client.run([
    'exec',
    '--env',
    'PGPASSWORD',
    '--env',
    'PGCONNECT_TIMEOUT',
    container.id,
    'psql',
    '-X',
    '--no-password',
    '-h',
    '127.0.0.1',
    '-p',
    '5432',
    '-U',
    values[`POSTGRES_${t.prefix}_USER`],
    '-d',
    values[`POSTGRES_${t.prefix}_DB`],
    '-A',
    '-t',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    sql
  ], {
    extraEnv: { PGPASSWORD: wrongPassword ? randomBytes(32).toString('hex') : values[`POSTGRES_${t.prefix}_PASSWORD`], PGCONNECT_TIMEOUT: '5' },
    allowFailure: wrongPassword,
  });
}

async function verify(client, t, values, readOnly) {
  const container = resources(client, t)[0];
  if (!container || container.state !== 'running' || container.health !== 'healthy') fail('Expected one healthy F01 PostgreSQL container');
  const bindings = container.ports?.['5432/tcp'];
  if (bindings?.length !== 1 || bindings[0].HostIp !== '127.0.0.1' || bindings[0].HostPort !== t.port) fail('Unexpected PostgreSQL host binding');
  const image = JSON.parse(client.run([
    'image',
    'inspect',
    '--format',
    '{"arch":{{json .Architecture}},"digests":{{json .RepoDigests}}}',
    container.image
  ]).stdout);
  if (container.image !== IMAGE || image.arch !== 'arm64'
    || !image.digests.some(d => d.endsWith(IMAGE.split('@')[1]))) fail('Image digest/architecture differs from approved image');
  const expected = `${values[`POSTGRES_${t.prefix}_DB`]}|${values[`POSTGRES_${t.prefix}_USER`]}|180007`;
  if (psql(client, t, values, container, "SELECT current_database(), current_user, current_setting('server_version_num')").stdout !== expected) fail('TCP SQL identity/server version mismatch');
  const denied = psql(client, t, values, container, 'SELECT 1', true);
  if (denied.status === 0 || !/password authentication failed/i.test(denied.stderr)) fail('Wrong-password TCP authentication was not rejected as expected');
  await hostConnect(t.port);
  const unexpected = psql(
    client,
    t,
    values,
    container,
    "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') AND NOT (table_schema='public' AND table_name='f01_probe')"
  ).stdout;
  if (unexpected !== '0') fail('Unexpected user tables; F01 synthetic writes stopped');
  if (!readOnly) psql(
    client,
    t,
    values,
    container,
    `CREATE TABLE IF NOT EXISTS public.f01_probe (id text PRIMARY KEY, value text NOT NULL); INSERT INTO public.f01_probe VALUES ('F01', '${t.project}') ON CONFLICT DO NOTHING;`
  );
  if (psql(client, t, values, container, "SELECT value FROM public.f01_probe WHERE id='F01'").stdout !== t.project) fail('F01 persistent marker missing or belongs to another environment');
  console.log(JSON.stringify({
    target: t.project,
    sql: 'TCP authenticated',
    wrongPassword: 'rejected',
    hostPort: t.port,
    postgres: '18.7',
    arm64: true,
    marker: readOnly ? 'preserved' : 'written/read'
  }));
}

export async function main(args = process.argv.slice(2)) {
  const [command, target, option] = args;
  if (!command || command === 'help' || command === '--help') {
    console.log('F01 local PostgreSQL\n  init-env\n  check\n  up dev|test\n  status [dev|test]\n  verify dev|test [--read-only]\n  stop dev|test\n  recreate dev|test\nNo volume deletion, environment overrides, or automatic verification retries.');
    return;
  }
  if (command === 'init-env' && args.length === 1) return initEnv();
  if (!['check', 'up', 'status', 'verify', 'stop', 'recreate'].includes(command) || args.length > 3) fail('Unknown command or arguments; run help');
  if (command === 'check' && args.length !== 1) fail('check takes no target or options');
  if (target && !TARGETS[target]) fail('Unknown target; use dev or test');
  if (!target && !['check', 'status'].includes(command)) fail('Explicit dev or test target required');
  if (option && (command !== 'verify' || option !== '--read-only')) fail('Unknown option');
  const values = loadSettings();
  const client = dockerClient(values);
  for (const t of target ? [TARGETS[target]] : Object.values(TARGETS)) {
    const current = resources(client, t);
    client.run([...composeArgs(t), 'config', '--quiet']);
    if (command === 'check' || command === 'up' || command === 'recreate') {
      if (!current.some(c => c.state === 'running')) await portAvailable(t.port);
    }
    if (command === 'up' || command === 'recreate') {
      if (command === 'recreate' && !current.length) fail('recreate requires an existing owned F01 container');
      console.log(`${command}: ${t.project}; pinned PostgreSQL 18.7; finite readiness wait`);
      client.run([
        ...composeArgs(t),
        'up',
        '--detach',
        '--no-build',
        '--quiet-pull',
        '--wait',
        '--wait-timeout',
        '60',
        command === 'recreate' ? '--force-recreate' : '--no-recreate',
        'postgres'
      ], { timeout: 180000 });
      console.log(`${t.project}: healthy; named volume preserved`);
    } else if (command === 'stop') {
      if (!current.length) fail('No owned F01 container to stop');
      client.run([...composeArgs(t), 'stop', '--timeout', '15', 'postgres']);
      console.log(`${t.project}: stopped; named volume preserved`);
    } else if (command === 'verify') await verify(client, t, values, option === '--read-only');
    else if (command === 'status') console.log(JSON.stringify({
      project: t.project, containers: current.map(c => ({
        id: c.id,
        state: c.state,
        health: c.health,
        image: c.image,
        ports: c.ports,
        volumes: c.mounts.filter(m => m.Type === 'volume').map(m => m.Name),
        networks: Object.keys(c.networks)
      }))
    }));
    else console.log(`${t.project}: settings, ownership, quiet Compose and port checks passed`);
  }
  if (command === 'check') console.log(`Local context=${client.context}; Engine=${client.server}; Compose=${client.composeVersion}; Node=${process.versions.node}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Raw parser/OS/Docker errors may include input. Only our bounded messages are shown.
    const message = error.code ? `Local DB command failed (${error.code}); values hidden` : error.message;
    console.error(message);
    process.exitCode = 1;
  });
}
