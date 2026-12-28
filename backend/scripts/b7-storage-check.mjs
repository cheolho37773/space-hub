// B7-b real-store check: disposable Garage (dxflrs/garage:v2.6.0) and disposable PostgreSQL 18.7 in Docker.
// Containers use the space-hub-b7- prefix, bind 127.0.0.1 only, and are removed at the end (also on failure).
// Credentials are random per run and never printed. Run after `pnpm run build`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { S3PhotoObjectStore, S3PhotoStorageService } from '../dist/src/modules/buildings/photo-s3-storage.service.js';

const PG_NAME = 'space-hub-b7-pg';
const GARAGE_NAME = 'space-hub-b7-garage';
const PG_PORT = 25432;
const S3_PORT = 13900;
const hex = bytes => randomBytes(bytes).toString('hex');
const work = mkdtempSync(join(BACKEND, '.cache', 'b7-check-'));
const results = [];
const note = (name, detail = '') => { results.push(name); console.log(JSON.stringify({ check: name, result: 'PASS', ...(detail ? { detail } : {}) })); };

function docker(args, input) {
  return execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000 });
}
const garage = (...args) => docker(['exec', GARAGE_NAME, '/garage', ...args]).replace(/^.*\bINFO\b.*$/gm, '');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(label, check, tries = 60) {
  for (let index = 0; index < tries; index++) {
    try { if (await check()) return; } catch { /* retry */ }
    await pause(1000);
  }
  throw new Error(`TIMEOUT_${label}`);
}

function cleanup() {
  for (const name of [PG_NAME, GARAGE_NAME]) {
    try { docker(['rm', '-f', '-v', name]); } catch { /* absent */ }
  }
  rmSync(work, { recursive: true, force: true });
}

const secrets = { ownerPw: hex(16), appPw: hex(16), superPw: hex(16), rpc: hex(32) };
let prisma;

async function main() {
  // --- PostgreSQL with the platform chart's roles (schema=app, appDefaultGrants=false, readRole=false)
  docker(['run', '-d', '--name', PG_NAME, '-p', `127.0.0.1:${PG_PORT}:5432`, '--tmpfs', '/var/lib/postgresql',
    '-e', 'POSTGRES_DB=space_hub', '-e', `POSTGRES_PASSWORD=${secrets.superPw}`, 'postgres:18.7']);
  await until('PG', () => docker(['exec', PG_NAME, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'space_hub']).includes('accepting'), 90);
  await pause(2000);
  docker(['exec', '-i', PG_NAME, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'space_hub'], `
    CREATE ROLE space_hub_owner LOGIN PASSWORD '${secrets.ownerPw}' CONNECTION LIMIT 5;
    ALTER ROLE space_hub_owner SET lock_timeout = '10s';
    ALTER ROLE space_hub_owner SET statement_timeout = '5min';
    CREATE ROLE space_hub_app LOGIN PASSWORD '${secrets.appPw}' CONNECTION LIMIT 20;
    ALTER DATABASE space_hub OWNER TO space_hub_owner;
    REVOKE ALL ON DATABASE space_hub FROM PUBLIC;
    GRANT CONNECT ON DATABASE space_hub TO space_hub_owner, space_hub_app;
    ALTER SCHEMA public OWNER TO space_hub_owner;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO space_hub_app;
    CREATE SCHEMA "app" AUTHORIZATION space_hub_owner;
    REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
    GRANT USAGE ON SCHEMA "app" TO space_hub_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE space_hub_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
  `);
  const url = (user, password) => `postgresql://${user}:${password}@127.0.0.1:${PG_PORT}/space_hub?schema=app`;
  const ownerUrl = url('space_hub_owner', secrets.ownerPw);
  const appUrl = url('space_hub_app', secrets.appPw);
  const migrate = spawnSync(join(BACKEND, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: BACKEND, env: toolEnvironment({ MIGRATION_DATABASE_URL: ownerUrl }), encoding: 'utf8', timeout: 180000
  });
  assert.equal(migrate.status, 0, 'MIGRATE_FAILED');
  const owner = new pg.Client({ connectionString: ownerUrl });
  owner.on('error', () => { });
  await owner.connect();
  const applied = Number((await owner.query('SELECT count(*) FROM app._prisma_migrations WHERE finished_at IS NOT NULL')).rows[0].count);
  assert.equal(applied, readdirSync(join(BACKEND, 'prisma/migrations')).filter(name => /^\d/.test(name)).length);
  note('migrations applied as owner', `${applied}`);
  const again = spawnSync(join(BACKEND, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: BACKEND, env: toolEnvironment({ MIGRATION_DATABASE_URL: ownerUrl }), encoding: 'utf8', timeout: 120000
  });
  assert.equal(again.status, 0);
  assert.match(again.stdout, /No pending migrations/);
  note('migration rerun is a no-op');

  const app = new pg.Client({ connectionString: appUrl, options: '-c search_path=app' });
  app.on('error', () => { });
  await app.connect();
  const denied = async sql => app.query(sql).then(() => false, error => error.code === '42501');
  assert.equal(await denied('CREATE TABLE app.b7_ddl_probe(id int)'), true);
  assert.equal(await denied('SELECT * FROM app._prisma_migrations'), true);
  assert.equal(await denied('UPDATE app.bootstrap_state SET "initializedAt"=now()'), true);
  await app.query('SELECT id FROM app.bootstrap_state');
  await app.query('DELETE FROM app.sessions WHERE false');
  const ready = await app.query("SELECT marker FROM app.foundation_probe WHERE id='F02-PROD'");
  assert.equal(ready.rows[0]?.marker, 'F02-prod');
  const execFns = (await app.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace='app'::regnamespace
    AND has_function_privilege('space_hub_app', p.oid, 'EXECUTE')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e') ORDER BY 1`)).rows.map(row => row.proname);
  assert.deepEqual(execFns, ['building_name', 'building_name_key', 'building_trim']);
  note('app role: no DDL, no migration history, bootstrap_state read-only, readiness row, only three SQL helpers executable (extension functions excluded)', execFns.join(','));
  await app.end();

  // --- Garage
  const configPath = join(work, 'garage.toml');
  writeFileSync(configPath, [
    'metadata_dir = "/var/lib/garage/meta"', 'data_dir = "/var/lib/garage/data"', 'db_engine = "sqlite"', 'replication_factor = 1',
    'rpc_bind_addr = "127.0.0.1:3901"', `rpc_secret = "${secrets.rpc}"`, '[s3_api]', 's3_region = "garage"', 'api_bind_addr = "0.0.0.0:3900"', ''
  ].join('\n'), { mode: 0o600 });
  docker(['run', '-d', '--name', GARAGE_NAME, '-p', `127.0.0.1:${S3_PORT}:3900`, '-v', '/var/lib/garage',
    '-v', `${configPath}:/etc/garage.toml:ro`, 'dxflrs/garage:v2.6.0']);
  await until('GARAGE', () => /^[0-9a-f]{16}/m.test(garage('status')), 30);
  const node = garage('status').match(/^([0-9a-f]{16})/m)[1];
  garage('layout', 'assign', '-z', 'dc1', '-c', '1G', node);
  garage('layout', 'apply', '--version', '1');
  garage('bucket', 'create', 'space-hub-media');
  const makeKey = (name, flags) => {
    const out = garage('key', 'create', name);
    const id = out.match(/Key ID:\s+(\S+)/)[1];
    const secret = out.match(/Secret key:\s+(\S+)/)[1];
    garage('bucket', 'allow', ...flags, 'space-hub-media', '--key', name);
    return { accessKeyId: id, secretAccessKey: secret };
  };
  const writer = makeKey('b7-rw', ['--read', '--write']);
  const reader = makeKey('b7-ro', ['--read']);
  const s3 = { endpoint: `http://127.0.0.1:${S3_PORT}`, region: 'garage', bucket: 'space-hub-media', writer, reader };
  await pause(1500);

  const config = { enabled: true, target: 'prod', keyId: 'photos-prod-v1', encryptionKey: randomBytes(32).toString('base64url'), readKeys: {}, s3 };
  prisma = new PrismaService({ databaseUrl: appUrl, target: 'prod', marker: 'F02-prod' });
  const store = new S3PhotoObjectStore(s3);
  const counting = { puts: 0 };
  const wrapped = {
    put: (...args) => { counting.puts++; return store.put(...args); },
    get: (...args) => store.get(...args),
    delete: (...args) => store.delete(...args),
    list: (...args) => store.list(...args)
  };
  const service = new S3PhotoStorageService(prisma, config, wrapped);
  const signal = () => AbortSignal.timeout(10000);
  const marker = 'B7-PLAINTEXT-MARKER-' + hex(8);
  const plain = Buffer.concat([Buffer.from(marker), randomBytes(250_000)]);
  const rowOf = id => prisma.photoStorageObject.findUnique({ where: { id } });

  // upload, read, no plaintext, new service instance, read-only key cannot write
  const staged = await service.stage();
  await service.write(staged.id, plain);
  let row = await rowOf(staged.id);
  assert.ok(row.publishStartedAt && row.cipherSha256 && row.cipherByteSize);
  const stored = await store.get(`photos/${staged.id}`, signal());
  assert.equal(createHash('sha256').update(stored).digest('hex'), row.cipherSha256);
  assert.equal(stored.length, row.cipherByteSize);
  assert.equal(stored.includes(Buffer.from(marker)), false);
  assert.deepEqual(await service.read(row), plain);
  const replacement = new S3PhotoStorageService(prisma, config, new S3PhotoObjectStore(s3));
  assert.deepEqual(await replacement.read(row), plain);
  await assert.rejects(() => new S3PhotoObjectStore({ ...s3, writer: reader }).put(`photos/${randomUUID()}`, Buffer.from('x'), signal()));
  await assert.rejects(() => service.read({ ...row, cipherSha256: '0'.repeat(64) }));
  note('upload, read-back, ciphertext only, second instance, read-only key cannot write, wrong hash rejected');

  // delete after removal
  await prisma.photoStorageObject.update({ where: { id: staged.id }, data: { state: 'DELETE_PENDING' } });
  await service.cleanupBatch();
  assert.equal(await rowOf(staged.id), null);
  await assert.rejects(() => store.get(`photos/${staged.id}`, signal()));
  note('deleted object and journal row after removal');

  // orphan scan: age and a journal row protect objects; unknown names are ignored
  const orphan = randomUUID(), fresh = randomUUID(), inProgress = await service.stage();
  for (const id of [orphan, fresh, inProgress.id]) await store.put(`photos/${id}`, Buffer.from('synthetic'), signal());
  await store.put('photos/not-a-uuid', Buffer.from('synthetic'), signal());
  const listed = async () => (await store.list('photos/', undefined, 100, signal())).items.map(item => item.key);
  service.scanNextAt = 0;
  await service.cleanupBatch();
  assert.equal((await listed()).length, 4, 'young objects are kept');
  const realNow = Date.now;
  Date.now = () => realNow() + 11 * 60_000;
  try {
    service.scanNextAt = 0;
    await service.cleanupBatch();
  } finally { Date.now = realNow; }
  const names = await listed();
  assert.deepEqual(names.sort(), [`photos/${inProgress.id}`, 'photos/not-a-uuid'].sort());
  note('orphan scan: young objects kept; aged objects without a row removed; journaled and unknown names kept');
  await store.delete('photos/not-a-uuid', signal());
  await store.delete(`photos/${inProgress.id}`, signal());
  await prisma.photoStorageObject.delete({ where: { id: inProgress.id } });

  // lost response: object lands, client sees failure; no second PUT; deleted only after the lease
  const lostRow = await service.stage();
  const lostService = new S3PhotoStorageService(prisma, config, { ...wrapped, put: async (...args) => { counting.puts++; await store.put(...args); throw new Error('response lost'); } });
  const before = counting.puts;
  await assert.rejects(() => lostService.write(lostRow.id, plain), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  await assert.rejects(() => lostService.write(lostRow.id, plain));
  assert.equal(counting.puts - before, 1);
  assert.ok((await store.get(`photos/${lostRow.id}`, signal())).length > 0);
  await service.cleanupBatch();
  assert.ok(await rowOf(lostRow.id), 'row kept until the lease ends');
  await owner.query('ALTER TABLE app.photo_storage_objects DISABLE TRIGGER photo_storage_protected');
  await owner.query(`UPDATE app.photo_storage_objects SET "leaseUntil"=clock_timestamp()-interval '1 second' WHERE id=$1`, [lostRow.id]);
  await owner.query('ALTER TABLE app.photo_storage_objects ENABLE TRIGGER photo_storage_protected');
  await service.cleanupBatch();
  assert.equal(await rowOf(lostRow.id), null);
  await assert.rejects(() => store.get(`photos/${lostRow.id}`, signal()));
  note('lost response: single PUT, kept during lease, deleted after lease');

  // capacity exceeded
  garage('bucket', 'set-quotas', '--max-size', '1MiB', 'space-hub-media');
  let refused = false;
  const filled = [];
  for (let index = 0; index < 20 && !refused; index++) {
    const item = await service.stage();
    filled.push(item.id);
    try { await service.write(item.id, Buffer.concat([Buffer.from(marker), randomBytes(400_000)])); }
    catch (error) { assert.equal(error.code, 'PHOTO_STORAGE_UNAVAILABLE'); refused = true; }
    await pause(1200);
  }
  garage('bucket', 'set-quotas', '--max-size', 'none', 'space-hub-media');
  assert.equal(refused, true, 'QUOTA_NOT_ENFORCED');
  note('capacity exceeded answered PHOTO_STORAGE_UNAVAILABLE', `after ${filled.length} uploads`);
  await pause(1500);
  const after = await service.stage();
  await service.write(after.id, plain);
  note('writes resume after quota removal');

  // interruption: stop Garage, failures turn into 503, restart, automatic recovery
  docker(['stop', GARAGE_NAME]);
  const down = await service.stage();
  await assert.rejects(() => service.write(down.id, plain), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  const originalError = console.error;
  console.error = () => { };
  try {
    for (let index = 0; index < 5; index++) {
      service.scanNextAt = 0;
      await service.cleanupBatch();
    }
  } finally { console.error = originalError; }
  assert.throws(() => service.requireReady(), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  docker(['start', GARAGE_NAME]);
  await until('GARAGE_RESTART', () => /^[0-9a-f]{16}/m.test(garage('status')) && !garage('status').includes('NO ROLE'), 40);
  await pause(2000);
  console.error = () => { };
  try {
    service.probeAt = 0;
    await service.cleanupBatch();
  } finally { console.error = originalError; }
  assert.doesNotThrow(() => service.requireReady());
  const resumed = await service.stage();
  await service.write(resumed.id, plain);
  assert.deepEqual(await new S3PhotoStorageService(prisma, config, new S3PhotoObjectStore(s3)).read(await rowOf(resumed.id)), plain);
  note('Garage stop: 503, five failures stop the feature, restart recovers automatically and old data is readable');

  // no plaintext anywhere in Garage's files
  const copy = join(work, 'garage-data');
  docker(['cp', `${GARAGE_NAME}:/var/lib/garage`, copy]);
  let scanned = 0;
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && statSync(path).size < 20_000_000) {
        scanned++;
        assert.equal(readFileSync(path).includes(Buffer.from(marker)), false, 'PLAINTEXT_FOUND');
      }
    }
  };
  walk(copy);
  note('no plaintext marker in Garage data files', `${scanned} files`);
  await owner.end();
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  console.error(JSON.stringify({ check: 'FAILED', code: String(error?.message ?? error).slice(0, 200).replace(/postgresql:\/\/\S+/g, '<url>') }));
} finally {
  try { await prisma?.$disconnect(); } catch { /* ignore */ }
  cleanup();
  const left = (() => { try { return docker(['ps', '-a', '--filter', 'name=space-hub-b7-', '--format', '{{.Names}}']).trim(); } catch { return 'unknown'; } })();
  console.log(JSON.stringify({ summary: failed ? 'FAILED' : 'PASSED', checks: results.length, leftoverContainers: left || 'none' }));
  process.exitCode = failed ? 1 : 0;
}
