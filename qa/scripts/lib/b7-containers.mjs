// Shared by the B7-d container checks. No npm dependencies: docker CLI and node built-ins only.
// Every container, network and anonymous volume carries the space-hub-b7- prefix and is removed with `docker rm -f -v`.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chartInitSql } from '../../../backend/scripts/b7-docker-support.mjs';

export { chartInitSql };
export const hex = bytes => randomBytes(bytes).toString('hex');
export const key43 = () => randomBytes(32).toString('base64url');
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export const ORIGIN = 'https://space-hub.jsnspace.com';
export const PG_ALIAS = 'space-hub-postgres';
export const S3_ALIAS = 'garage.storage.svc.cluster.local';

export function docker(args, input, timeout = 180000) {
  return execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], timeout });
}
// Returns status and both streams instead of throwing.
export function dockerRun(args, input, timeout = 180000) {
  const result = spawnSync('docker', args, { encoding: 'utf8', input, timeout });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export async function until(label, check, tries = 60, delay = 1000) {
  for (let index = 0; index < tries; index++) {
    try { if (await check()) return; } catch { /* retry */ }
    await pause(delay);
  }
  throw new Error(`TIMEOUT_${label}`);
}

export function createRun(prefix) {
  const names = { containers: new Set(), networks: new Set() };
  const scrubbers = [];
  return {
    names,
    remember(value) { if (value) scrubbers.push(value); return value; },
    leaks(text) { return scrubbers.some(value => String(text).includes(value)); },
    scrub(text) { return scrubbers.reduce((out, value) => out.split(value).join('<hidden>'), String(text)).replace(/postgres(ql)?:\/\/[^\s"']+/g, '<url>'); },
    name(suffix) { return `${prefix}${suffix}`; },
    track(name) { names.containers.add(name); return name; },
    network(name, internal) {
      docker(['network', 'create', ...(internal ? ['--internal'] : []), name]);
      names.networks.add(name);
    },
    cleanup() {
      for (const name of names.containers) { try { docker(['rm', '-f', '-v', name]); } catch { /* absent */ } }
      for (const name of names.networks) { try { docker(['network', 'rm', name]); } catch { /* absent */ } }
    },
    leftovers() {
      try {
        const containers = docker(['ps', '-a', '--filter', `name=${prefix}`, '--format', '{{.Names}}']).trim();
        const networks = docker(['network', 'ls', '--filter', `name=${prefix}`, '--format', '{{.Name}}']).trim();
        return containers || networks ? `${containers} ${networks}`.trim() : 'none';
      } catch { return 'unknown'; }
    }
  };
}

// Disposable PostgreSQL 18.7 with the platform chart's roles; reachable only through the network alias.
export async function startPostgres(run, network, secrets, name, { persist = false, aliases = [PG_ALIAS] } = {}) {
  run.track(name);
  docker(['run', '-d', '--name', name, '--network', network, ...aliases.flatMap(alias => ['--network-alias', alias]), ...(persist ? [] : ['--tmpfs', '/var/lib/postgresql']),
    '-e', 'POSTGRES_DB=space_hub', '-e', `POSTGRES_PASSWORD=${secrets.superPw}`, 'postgres:18.7']);
  await until('PG', () => docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'space_hub']).includes('accepting'), 90);
  await pause(2500);
  docker(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'space_hub'], chartInitSql(secrets));
}

export const psql = (name, sql, user = 'postgres', extra = []) =>
  docker(['exec', '-i', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-U', user, '-d', 'space_hub', ...extra], sql);
export const dbUrl = (user, password) => `postgres://${user}:${password}@${PG_ALIAS}:5432/space_hub?schema=app`;

// The same hardening the chart applies to Pods: read-only root, /tmp only, no capabilities, no extra privileges.
export const hardened = ['--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=256m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];

export function prodEnv(secrets, keys) {
  return {
    NODE_ENV: 'production', PORT: '8080', APP_ORIGIN: ORIGIN,
    DATABASE_URL: dbUrl('space_hub_app', secrets.appPw),
    AUTH_SECRET: keys.auth, MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: keys.mfa, MFA_RECOVERY_SECRET: keys.recovery,
    GOOGLE_OAUTH_ENABLED: 'false', GOOGLE_FLOW_ENCRYPTION_KEY: keys.flow,
    PHOTO_KEY_ID: 'photos-prod-v1', PHOTO_ENCRYPTION_KEY: keys.photo,
    S3_ENDPOINT: `http://${S3_ALIAS}:3900`, S3_PUBLIC_ENDPOINT: 'https://media.example.invalid', S3_REGION: 'garage', S3_BUCKET: 'space-hub-media', S3_MAX_UPLOAD_MIB: '10',
    S3_RW_ACCESS_KEY_ID: keys.s3rwId ?? 'GKsyntheticrw0001', S3_RW_SECRET_ACCESS_KEY: keys.s3rwSecret ?? hex(16),
    S3_RO_ACCESS_KEY_ID: keys.s3roId ?? 'GKsyntheticro0002', S3_RO_SECRET_ACCESS_KEY: keys.s3roSecret ?? hex(16),
    SLACK_ENABLED: 'false'
  };
}
export const envFlags = env => Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);

export const newKeys = () => ({ auth: key43(), mfa: key43(), recovery: key43(), flow: key43(), photo: key43() });
export const newSecrets = () => ({ ownerPw: hex(16), appPw: hex(16), superPw: hex(16) });
export const lastJson = text => { try { return JSON.parse(text.trim().split('\n').filter(Boolean).at(-1)); } catch { return {}; } };

// Runs a one-off node script inside a container of the given image on the network (the internal network has no host route).
export function probe(image, network, script, extraArgs = [], prefix = 'space-hub-b7-') {
  return dockerRun(['run', '--rm', '--name', `${prefix}probe-${hex(4)}`, '--network', network, ...hardened, '--entrypoint', 'node', ...extraArgs, image, '-e', script], undefined, 120000);
}
