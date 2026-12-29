import { randomBytes } from 'node:crypto';
import { lstatSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND, targetOf, readPrivateEnv, loadTargetEnv } from './settings.mjs';
import { IMAGE, validateSettings } from './local-db.mjs';
import { pendingMemberInput } from '../dist/src/modules/members/member-policy.js';

export const BOOTSTRAP_KEYS = Object.freeze([
  'BOOTSTRAP_TARGET',
  'BOOTSTRAP_EMAIL',
  'BOOTSTRAP_NAME',
  'BOOTSTRAP_PASSWORD',
  'BOOTSTRAP_CREATED_AT',
  'BOOTSTRAP_EXPIRES_AT'
]);
function invalid() {
  throw new Error('Invalid bootstrap settings; values hidden');

}
export function validateBootstrapSettings(values, target, inherited = process.env, now = Date.now()) {
  targetOf(target);
  if (Object.keys(values).length !== BOOTSTRAP_KEYS.length
    || Object.keys(values).some(k => !BOOTSTRAP_KEYS.includes(k))
    || BOOTSTRAP_KEYS.some(k => inherited[k] !== undefined)) invalid();
  if (values.BOOTSTRAP_TARGET !== target) invalid();
  const expectedEmail = `initial-admin.${target}@space-hub.invalid`;
  const expectedName = `Space Hub ${target} initial operator`;
  const member = pendingMemberInput({ email: values.BOOTSTRAP_EMAIL, name: values.BOOTSTRAP_NAME });
  if (member.email !== expectedEmail || values.BOOTSTRAP_EMAIL !== expectedEmail
    || member.name !== expectedName
    || values.BOOTSTRAP_NAME !== expectedName) invalid();
  if (!/^[A-Za-z0-9_-]{43}$/.test(values.BOOTSTRAP_PASSWORD ?? '')
    || Buffer.from(values.BOOTSTRAP_PASSWORD, 'base64url').toString('base64url') !== values.BOOTSTRAP_PASSWORD) invalid();
  const created = Date.parse(values.BOOTSTRAP_CREATED_AT), expires = Date.parse(values.BOOTSTRAP_EXPIRES_AT);
  if (!Number.isFinite(created) || !Number.isFinite(expires)
    || new Date(created).toISOString() !== values.BOOTSTRAP_CREATED_AT
    || new Date(expires).toISOString() !== values.BOOTSTRAP_EXPIRES_AT
    || created > now
    || expires <= now
    || expires <= created
    || expires - created > 3600000
    || now - created > 3600000) invalid();
  return {
    email: member.email,
    name: member.name,
    password: values.BOOTSTRAP_PASSWORD,
    expiresAt: expires
  };
}
export function readBootstrapInput(target) {
  targetOf(target);
  const path = join(BACKEND, `.env.bootstrap.${target}`);
  if (lstatSync(path).size > 4096) invalid();
  return validateBootstrapSettings(readPrivateEnv(path), target);
}
export function prepareBootstrapFile(target) {
  targetOf(target);
  if (BOOTSTRAP_KEYS.some(k => process.env[k] !== undefined)) invalid();
  const now = Date.now();
  const values = {
    BOOTSTRAP_TARGET: target,
    BOOTSTRAP_EMAIL: `initial-admin.${target}@space-hub.invalid`,
    BOOTSTRAP_NAME: `Space Hub ${target} initial operator`,
    BOOTSTRAP_PASSWORD: randomBytes(32).toString('base64url'),
    BOOTSTRAP_CREATED_AT: new Date(now).toISOString(),
    BOOTSTRAP_EXPIRES_AT: new Date(now + 3600000).toISOString()
  };
  validateBootstrapSettings(values, target, {}, now);
  writeFileSync(
    join(BACKEND, `.env.bootstrap.${target}`),
    Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
    { flag: 'wx', mode: 0o600 }
  );
}
export function createTargetClient(kind, target) {
  const values = loadTargetEnv(kind, target);
  return new pg.Client({
    connectionString: values[kind === 'migrate' ? 'MIGRATION_DATABASE_URL' : 'DATABASE_URL'],
    connectionTimeoutMillis: 2000,
    statement_timeout: 10000,
    query_timeout: 12000
  });
}
export async function assertDatabaseIdentity(client, target) {
  const t = targetOf(target);
  const safeEnv = Object.fromEntries(['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'DOCKER_CONFIG'].filter(k => process.env[k] !== undefined).map(k => [k, process.env[k]]));
  // status has no writes; unlike the historical F01 verifier it supports migrated DBs.
  const status = spawnSync(
    process.execPath,
    [join(BACKEND, 'scripts/local-db.mjs'), 'status', target],
    {
      cwd: BACKEND,
      env: safeEnv,
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024
    }
  );
  if (status.error || status.status !== 0) throw new Error('Database ownership check failed; details hidden');
  const snapshot = JSON.parse(status.stdout.trim());
  const c = snapshot.containers?.[0];
  if (snapshot.project !== t.project || snapshot.containers.length !== 1 || c.state !== 'running'
    || c.health !== 'healthy'
    || c.image !== IMAGE
    || c.ports?.['5432/tcp']?.length !== 1
    || c.ports['5432/tcp'][0].HostIp !== '127.0.0.1'
    || c.ports['5432/tcp'][0].HostPort !== t.dbPort
    || !c.volumes.includes(`${t.project}_postgres-data`)
    || !c.networks.includes(`${t.project}_default`)) throw new Error('Database ownership mismatch');
  // Existing F01 administrator is used only for this read-only marker check.
  // All application/bootstrap writes use the existing migrator, never this role.
  const settings = validateSettings(readPrivateEnv(join(BACKEND, '.env')), process.env);
  const prefix = target === 'dev' ? 'DEV' : 'TEST';
  if (settings[`POSTGRES_${prefix}_DB`] !== t.db || settings[`POSTGRES_${prefix}_PORT`] !== t.dbPort) throw new Error('Database marker target mismatch');
  const admin = new pg.Client({
    host: '127.0.0.1',
    port: Number(t.dbPort),
    database: t.db,
    user: settings[`POSTGRES_${prefix}_USER`],
    password: settings[`POSTGRES_${prefix}_PASSWORD`],
    connectionTimeoutMillis: 2000,
    statement_timeout: 2000
  });
  try {
    await admin.connect();
    const marker = await admin.query("SELECT value FROM public.f01_probe WHERE id='F01'");
    if (marker.rowCount !== 1 || marker.rows[0].value !== t.project) throw new Error('F01 marker mismatch');
  } finally {
    await admin.end().catch(() => { });

  }
  const identity = await client.query("SELECT current_database() AS db, current_user AS role, current_setting('server_version_num') AS version, inet_server_port() AS port");
  const row = identity.rows[0];
  if (row.db !== t.db || row.role !== 'space_hub_migrator' || row.version !== '180007'
    || row.port !== 5432) throw new Error('Bootstrap database identity mismatch');
  const probe = await client.query("SELECT marker FROM app.foundation_probe WHERE id='F02'");
  if (probe.rowCount !== 1 || probe.rows[0].marker !== `F02-${target}`) throw new Error('F02 marker mismatch');
}
