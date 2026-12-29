// B8 disposable environment: PostgreSQL 18.7, Garage, backend and frontend images, HTTPS NGINX, one fake external container
// (Slack + Google). Same layout as the B7 platform check; everything is named space-hub-b8-*, nothing outside is touched.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import https from 'node:https';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S3_ALIAS, createRun, docker, dockerRun, envFlags, hardened, hex, key43, lastJson, newKeys, newSecrets, pause, prodEnv, psql, startPostgres, until, dbUrl
} from './b7-containers.mjs';
import { freePort, ingressConfig, makeClient } from './b7-platform-infra.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const LOG_DIR = join(ROOT, '.cache/runs/B8');
export const HOSTS = ['space-hub.jsnspace.com', 'slack.com', 'accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com'];
export const TEAM = 'TQAB8TEAM1';
const openssl = (args, cwd) => execFileSync('openssl', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

// One throw-away CA signs one certificate that carries every host name (ingress + fake externals).
export function makeCertificates(dir) {
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=space-hub-b8-qa-ca'], dir);
  writeFileSync(join(dir, 'edge.ext'), `subjectAltName=${HOSTS.map(host => `DNS:${host}`).join(',')}\nbasicConstraints=CA:FALSE\n`);
  openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'edge.key', '-out', 'edge.csr', '-subj', '/CN=space-hub.jsnspace.com'], dir);
  openssl(['x509', '-req', '-in', 'edge.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'edge.pem', '-days', '2', '-extfile', 'edge.ext'], dir);
  for (const file of ['ca.pem', 'edge.pem', 'edge.key']) chmodSync(join(dir, file), 0o644);
  const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: openssl(['x509', '-pubkey', '-noout', '-in', 'edge.pem'], dir) });
  return { ca: readFileSync(join(dir, 'ca.pem')), spki: execFileSync('openssl', ['dgst', '-sha256', '-binary'], { input: der }).toString('base64') };
}

// Same as the B7 stand-in, but access and error logs go to the container output so the log scan can read them.
export const b8IngressConfig = ingressConfig
  .replace('access_log off;', `log_format qa '$remote_addr "$request" $status $body_bytes_sent "$http_referer"';\n  access_log /dev/stdout qa;`);

// Registry of synthetic secrets and personal values: used to scrub output and to scan logs, bundles and tables.
export function vault(run) {
  const items = new Map(), base = run.remember;
  run.remember = (value, kind = 'secret') => { if (value) { items.set(String(value), kind); base(value); } return value; };
  run.leakList = (text, kind) => [...items].filter(([value, k]) => (!kind || k === kind) && String(text).includes(value)).map(([value, k]) => `${k}:${value.slice(0, 3)}...(${value.length})`);
  run.count = () => items.size;
  return run;
}

export async function startEnvironment({ backend, frontend, hold = false, log = () => {} }) {
  mkdirSync(LOG_DIR, { recursive: true });
  const run = vault(createRun('space-hub-b8-'));
  const secrets = newSecrets(), keys = newKeys();
  for (const value of [...Object.values(secrets), ...Object.values(keys)]) run.remember(value);
  const NET = run.name('net'), EDGE = run.name('edge');
  const names = { pg: run.name('pg'), garage: run.name('garage'), fake: run.name('fake'), api: run.name('api1'), web: run.name('web'), ingress: run.name('ingress') };
  const work = join(LOG_DIR, `work-${hex(3)}`);
  mkdirSync(work, { recursive: true });
  const env = { run, secrets, keys, names, NET, EDGE, work, backend, frontend };
  try {
    const certs = makeCertificates(work);
    env.CA = certs.ca; env.SPKI = certs.spki;
    copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'b8-fake-external.mjs'), join(work, 'b8-fake-external.mjs'));
    writeFileSync(join(work, 'ingress.conf'), b8IngressConfig);
    run.network(NET, true);
    run.network(EDGE, false);
    await startPostgres(run, NET, secrets, names.pg, { persist: true });
    log('postgres up');

    const garageCmd = (...args) => docker(['exec', names.garage, '/garage', ...args]).replace(/^.*\bINFO\b.*$/gm, '');
    writeFileSync(join(work, 'garage.toml'), ['metadata_dir = "/var/lib/garage/meta"', 'data_dir = "/var/lib/garage/data"', 'db_engine = "sqlite"', 'replication_factor = 1',
      'rpc_bind_addr = "127.0.0.1:3901"', `rpc_secret = "${hex(32)}"`, '[s3_api]', 's3_region = "garage"', 'api_bind_addr = "0.0.0.0:3900"', ''].join('\n'), { mode: 0o644 });
    run.track(names.garage);
    docker(['run', '-d', '--name', names.garage, '--network', NET, '--network-alias', S3_ALIAS, '-v', '/var/lib/garage', '-v', `${join(work, 'garage.toml')}:/etc/garage.toml:ro`, 'dxflrs/garage:v2.6.0']);
    await until('GARAGE', () => /^[0-9a-f]{16}/m.test(garageCmd('status')), 40);
    garageCmd('layout', 'assign', '-z', 'dc1', '-c', '1G', garageCmd('status').match(/^([0-9a-f]{16})/m)[1]);
    garageCmd('layout', 'apply', '--version', '1');
    garageCmd('bucket', 'create', 'space-hub-media');
    const rw = {}, ro = {};
    for (const [name, flags, target] of [['qa-rw', ['--read', '--write'], rw], ['qa-ro', ['--read'], ro]]) {
      const out = garageCmd('key', 'create', name);
      target.id = out.match(/Key ID:\s+(\S+)/)[1]; target.secret = run.remember(out.match(/Secret key:\s+(\S+)/)[1]);
      garageCmd('bucket', 'allow', ...flags, 'space-hub-media', '--key', name);
    }
    env.rw = rw; env.ro = ro;
    await pause(1500);
    log('garage up');

    // fake Slack + Google: reachable by the product through network aliases and by the harness/browser through a published port
    env.clientId = `qa-${hex(8)}.apps.googleusercontent.com`;
    env.fakePort = await freePort();
    run.track(names.fake);
    docker(['create', '--name', names.fake, '--network', EDGE, '-p', `127.0.0.1:${env.fakePort}:443`, '--sysctl', 'net.ipv4.ip_unprivileged_port_start=0', '--read-only', '--cap-drop', 'ALL',
      '-e', `FAKE_TEAM=${TEAM}`, '-e', `FAKE_CLIENT_ID=${env.clientId}`, '-v', `${work}:/qa:ro`, '--entrypoint', 'node', backend, '/qa/b8-fake-external.mjs']);
    docker(['network', 'connect', ...['slack.com', 'accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com'].flatMap(alias => ['--alias', alias]), NET, names.fake]);
    docker(['start', names.fake]);
    log('fake external up');

    env.ownerUrl = dbUrl('space_hub_owner', secrets.ownerPw);
    env.ownerSql = sql => psql(names.pg, sql, 'space_hub_owner');
    env.job = (command, jobEnv) => dockerRun(['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', NET, ...hardened, ...envFlags(jobEnv), '--entrypoint', 'node', backend, command]);
    const migrated = env.job('dist/scripts/prod-migrate.js', { DATABASE_URL: env.ownerUrl });
    if (migrated.status !== 0) throw new Error('MIGRATE_FAILED ' + run.scrub(migrated.stdout + migrated.stderr).slice(-200));

    env.backendEnv = (extra = {}) => {
      const base = { ...prodEnv(secrets, { ...keys, s3rwId: rw.id, s3rwSecret: rw.secret, s3roId: ro.id, s3roSecret: ro.secret }),
        GOOGLE_OAUTH_ENABLED: 'true', GOOGLE_CLIENT_ID: env.clientId, GOOGLE_CLIENT_SECRET: hex(16),
        SLACK_ENABLED: 'true', SLACK_ENV_LABEL: 'PROD', SLACK_TEAM_ID: TEAM, SLACK_BOT_TOKEN: `xoxb-qa-${hex(10)}`, NODE_EXTRA_CA_CERTS: '/qa/ca.pem', ...extra };
      run.remember(base.GOOGLE_CLIENT_SECRET); run.remember(base.SLACK_BOT_TOKEN);
      env.slackToken = base.SLACK_BOT_TOKEN; env.googleSecret = base.GOOGLE_CLIENT_SECRET;
      return base;
    };
    env.startApi = (name = names.api, extra = {}) => {
      run.track(name);
      docker(['run', '-d', '--name', name, '--network', NET, '--network-alias', 'api', ...hardened, '-v', `${join(work, 'ca.pem')}:/qa/ca.pem:ro`, ...envFlags(env.backendEnv(extra)), backend]);
    };
    env.startApi();
    run.track(names.web);
    docker(['run', '-d', '--name', names.web, '--network', NET, '--network-alias', 'web', ...hardened, frontend]);
    env.edgePort = await freePort();
    run.track(names.ingress);
    docker(['create', '--name', names.ingress, '--network', EDGE, '-p', `127.0.0.1:${env.edgePort}:8443`, ...hardened, '-v', `${work}:/qa:ro`, '--entrypoint', 'nginx', frontend, '-c', '/qa/ingress.conf', '-g', 'daemon off;']);
    docker(['network', 'connect', '--alias', 'ingress', NET, names.ingress]);
    docker(['start', names.ingress]);

    env.clients = [];
    env.web = ip => { const client = makeClient({ via: 'edge', port: env.edgePort, ca: env.CA, ip }); env.clients.push(client); return client; };
    await until('EDGE_READY', async () => (await env.web('203.0.113.1').request('health/ready')).status === 200, 60);
    log('backend ready');
    return env;
  } catch (error) { await shutdown(env, { keep: false }); throw error; }
}

// Fake external control (host side, HTTPS to the published port with the QA CA).
export function fakeCall(env, host, path, method = 'GET', body) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port: env.fakePort, servername: host, ca: env.CA, method, path, headers: { Host: host, ...(body ? { 'Content-Type': 'application/json' } : {}) } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
export const fakeIdentity = (env, identity) => fakeCall(env, 'accounts.google.com', '/__qa/identity', 'POST', identity);
export const fakePostMode = (env, post) => fakeCall(env, 'slack.com', '/__qa/mode', 'POST', { post });
export const fakeMessages = async env => JSON.parse((await fakeCall(env, 'slack.com', '/__qa/messages')).text);
export const fakeEvents = async env => JSON.parse((await fakeCall(env, 'accounts.google.com', '/__qa/events')).text);

export async function shutdown(env, { keep }) {
  if (keep) return;
  env.run.cleanup();
  return env.run.leftovers();
}
export { lastJson, key43, hex };

// Hold / attach: the state file (mode 600, under .cache) carries everything another process needs to reuse the running environment.
export function writeHoldState(env, extra = {}) {
  const state = { edgePort: env.edgePort, fakePort: env.fakePort, spki: env.SPKI, work: env.work, names: env.names, NET: env.NET, EDGE: env.EDGE, backend: env.backend, frontend: env.frontend,
    clientId: env.clientId, secrets: env.secrets, keys: env.keys, googleSecret: env.googleSecret, rw: env.rw, ro: env.ro, slackToken: env.slackToken, ...extra };
  const file = join(LOG_DIR, 'hold-state.json');
  writeFileSync(file, JSON.stringify(state, null, 1), { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}
export function attachEnvironment(file = join(LOG_DIR, 'hold-state.json')) {
  const state = JSON.parse(readFileSync(file, 'utf8'));
  const run = vault(createRun('space-hub-b8-'));
  for (const name of Object.values(state.names)) run.track(name);
  run.networks = null; run.names.networks.add(state.NET); run.names.networks.add(state.EDGE);
  for (const value of [...Object.values(state.secrets), ...Object.values(state.keys ?? {}), state.slackToken, state.googleSecret, state.rw?.secret, state.ro?.secret]) run.remember(value);
  const env = { ...state, run, CA: readFileSync(join(state.work, 'ca.pem')) };
  env.ownerSql = sql => psql(state.names.pg, sql, 'space_hub_owner');
  env.clients = [];
  env.web = ip => { const client = makeClient({ via: 'edge', port: env.edgePort, ca: env.CA, ip }); env.clients.push(client); return client; };
  env.job = (command, jobEnv) => dockerRun(['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', state.NET, ...hardened, ...envFlags(jobEnv), '--entrypoint', 'node', state.backend, command]);
  env.ownerUrl = dbUrl('space_hub_owner', state.secrets.ownerPw);
  return env;
}
