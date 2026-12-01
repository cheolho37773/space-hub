import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, writeFile, unlink, symlink, link } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { createPhotoFixture } from '../scripts/f21-qa-fixture.mjs';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const absent = async path => {
  try { await lstat(path); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; }
};
async function manualFixture() {
  const f = await createPhotoFixture();
  clearInterval(f.storage.timer);
  await f.storage.work;
  return f;
}
async function shortStage(f, milliseconds = 1000) {
  const id = randomUUID();
  f.objects.add(id);
  await writeFile(`.cache/F21/journal-owned-${id}.json`, JSON.stringify({ id, target: 'test', createdAt: new Date().toISOString() }), { flag: 'wx', mode: 0o600 });
  await f.client.query('INSERT INTO app.photo_storage_objects(id,"keyId","leaseUntil") VALUES($1,$2,clock_timestamp()+make_interval(secs=>$3))', [id, f.config.keyId, milliseconds / 1000]);
  return id;
}
const synthetic = () => sharp({ create: { width: 30, height: 15, channels: 3, background: '#448866' } }).webp().toBuffer();

test('F21 real encrypted files, orphan/restarted duplicate workers, exclusive publication and symlink safety with five bounded retries/CLI', async () => {
  const f = await manualFixture();
  const sentinel = join(f.config.root, 'f21-sentinel-' + randomUUID());
  try {
    const plaintext = await synthetic();
    await writeFile(sentinel, Buffer.from('owned synthetic sentinel'), { flag: 'wx', mode: 0o600 });
    const id = await shortStage(f);
    assert.ok(await absent(join(f.config.root, id + '.enc')));
    await f.storage.write(id, plaintext);
    const row = await f.journal(id);
    assert.equal(row.state, 'STAGED');
    assert.equal((await lstat(join(f.config.root, id + '.enc'))).mode & 0o777, 0o600);
    assert.ok(!(await readFile(join(f.config.root, id + '.enc'))).includes(plaintext));
    assert.ok((await f.storage.read(row)).equals(plaintext));
    await pause(Math.max(0, row.leaseUntil.getTime() - Date.now() + 20));
    const a = new PhotoStorageService(f.storage.db, f.config), b = new PhotoStorageService(f.storage.db, f.config);
    await Promise.all([a.cleanupBatch(), b.cleanupBatch()]);
    assert.equal(await f.journal(id), null);
    assert.ok(await absent(join(f.config.root, id + '.enc')));
    const pair = await f.storage.stage();
    await f.storage.write(pair.id, plaintext);
    await link(join(f.config.root, pair.id + '.enc'), join(f.config.root, pair.id + '.tmp'));
    await f.client.query("UPDATE app.photo_storage_objects SET state='DELETE_PENDING' WHERE id=$1", [pair.id]);
    await new PhotoStorageService(f.storage.db, f.config).cleanupBatch();
    assert.ok(await absent(join(f.config.root, pair.id + '.tmp')));
    assert.ok(await absent(join(f.config.root, pair.id + '.enc')));
    const noOverwrite = await f.storage.stage();
    const collision = join(f.config.root, noOverwrite.id + '.enc');
    await writeFile(collision, Buffer.from('owned existing encrypted placeholder'), { flag: 'wx', mode: 0o600 });
    await assert.rejects(() => f.storage.write(noOverwrite.id, plaintext), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
    assert.ok((await readFile(collision)).equals(Buffer.from('owned existing encrypted placeholder')));
    await f.client.query("UPDATE app.photo_storage_objects SET state='DELETE_PENDING' WHERE id=$1", [noOverwrite.id]);
    await f.storage.cleanupBatch();
    const broken = await shortStage(f, 50);
    const dangerous = join(f.config.root, broken + '.enc');
    await symlink(sentinel, dangerous);
    await pause(70);
    for (let attempt = 1; attempt <= 5; attempt++) {
      if (attempt > 1) await f.client.query('UPDATE app.photo_storage_objects SET "retryAt"=clock_timestamp() WHERE id=$1', [broken]);
      await f.storage.cleanupBatch();
      const current = await f.journal(broken);
      assert.equal(current.attempts, attempt);
      assert.equal(current.state, attempt === 5 ? 'DELETE_FAILED' : 'DELETE_PENDING');
      if (attempt < 5) assert.ok(current.retryAt.getTime() - Date.now() > [0, 9000, 59000, 299000, 1799000][attempt]);
    }
    await f.storage.cleanupBatch();
    assert.equal((await f.journal(broken)).attempts, 5);
    assert.ok((await readFile(sentinel)).equals(Buffer.from('owned synthetic sentinel')));
    assert.equal((await f.client.query("SELECT count(*)::int AS n FROM app.photo_storage_objects WHERE state='DELETE_FAILED' AND id<>$1", [broken])).rows[0].n, 0);
    await unlink(dangerous);
    const cli = spawnSync(process.execPath, ['scripts/photo-cleanup.mjs', 'retry-failed', 'test', '--confirm'], { encoding: 'utf8', timeout: 15000 });
    assert.equal(cli.status, 0);
    assert.equal(await f.journal(broken), null);
    assert.ok((await readFile(sentinel)).equals(Buffer.from('owned synthetic sentinel')));
  } finally {
    await unlink(sentinel).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await f.close();
  }
});

test('F21 expired writer after journal lock wait publishes no file and cannot race cleanup', async () => {
  const f = await manualFixture();
  try {
    const id = await shortStage(f, 1000), bytes = await synthetic();
    await f.client.query('BEGIN');
    await f.client.query('SELECT id FROM app.photo_storage_objects WHERE id=$1 FOR UPDATE', [id]);
    const writing = f.storage.write(id, bytes);
    const outcome = writing.then(() => 'unexpected-success', error => error.code);
    await pause(1100);
    await new PhotoStorageService(f.storage.db, f.config).cleanupBatch();
    await f.client.query('COMMIT');
    assert.equal(await outcome, 'PHOTO_STORAGE_UNAVAILABLE');
    assert.ok(await absent(join(f.config.root, id + '.tmp')));
    assert.ok(await absent(join(f.config.root, id + '.enc')));
    await f.storage.cleanupBatch();
    assert.equal(await f.journal(id), null);
  } finally {
    await f.client.query('ROLLBACK').catch(() => { });
    await f.close();
  }
});

test('F21 same-count replacement stales deletion/activation; journal-only cleanup does not stale and parent cascade preserves other resources', async () => {
  const f = await manualFixture();
  try {
    const admin = await f.create({ role: 'SUPER_ADMIN' }), staff = await f.login(admin);
    const room = await f.room(staff), outside = await f.room(staff, 'outside');
    const bytes = await sharp({ create: { width: 32, height: 16, channels: 3, background: '#886644' } }).png().toBuffer();
    const a = await f.upload(staff, room, bytes, 1), other = await f.upload(staff, outside, bytes, 1);
    assert.equal(a.status, 201); assert.equal(other.status, 201);
    const old = (await staff.request(room.path + '/deletion-preview')).body;
    const activationPath = `/api/admin/buildings/${room.building.id}/descendants`;
    const activation = (await staff.request(activationPath + '/activation-preview', 'POST', { reason: 'Synthetic F21 activation' })).body;
    assert.equal(Object.keys(activation.impact).length, 4);
    assert.equal((await staff.request(room.path + '/photos/' + a.body.photo.id, 'DELETE', { expectedVersion: 2 })).status, 200);
    assert.equal((await f.upload(staff, room, bytes, 3)).status, 201);
    const stale = await staff.request(room.path, 'DELETE', { confirmationToken: old.confirmationToken });
    assert.equal(stale.body.error.code, 'DELETE_PREVIEW_STALE');
    const staleActivation = await staff.request(activationPath + '/activate', 'POST', { reason: 'Synthetic F21 activation', confirmationToken: activation.confirmationToken });
    assert.equal(staleActivation.body.error.code, 'ACTIVATION_PREVIEW_STALE');
    const fresh = (await staff.request(room.path + '/deletion-preview')).body;
    const orphan = await f.storage.stage();
    await f.storage.write(orphan.id, await synthetic());
    await f.client.query("UPDATE app.photo_storage_objects SET state='DELETE_PENDING' WHERE id=$1", [orphan.id]);
    await new PhotoStorageService(f.storage.db, f.config).cleanupBatch();
    assert.equal((await staff.request(room.path, 'DELETE', { confirmationToken: fresh.confirmationToken })).status, 204);
    const publicOutside = other.body.photo.contentUrl;
    assert.equal((await f.raw(staff, publicOutside, 'GET')).status, 200);
    const outsideRow = (await f.client.query('SELECT "storageObjectId" FROM app.space_photos WHERE "spaceId"=$1', [outside.space.id])).rows[0];
    const encryptedPath = join(f.config.root, outsideRow.storageObjectId + '.enc');
    const encrypted = await readFile(encryptedPath);
    const tampered = Buffer.from(encrypted); tampered[tampered.length - 1] ^= 1;
    await writeFile(encryptedPath, tampered, { flag: 'r+' });
    const corrupt = await f.raw(staff, publicOutside, 'GET');
    assert.equal(corrupt.status, 503);
    assert.equal(corrupt.body.error.code, 'PHOTO_STORAGE_UNAVAILABLE');
    await writeFile(encryptedPath, encrypted, { flag: 'r+' });
    await f.client.query('DELETE FROM app.buildings WHERE id=$1', [outside.building.id]);
    assert.equal((await f.journal(outsideRow.storageObjectId)).state, 'DELETE_PENDING');
    assert.ok(!await absent(join(f.config.root, outsideRow.storageObjectId + '.enc')));
    await new PhotoStorageService(f.storage.db, f.config).cleanupBatch();
    assert.equal(await f.journal(outsideRow.storageObjectId), null);
    assert.ok(await absent(join(f.config.root, outsideRow.storageObjectId + '.enc')));
  } finally {
    await f.close();
  }
});


test('F21 file I/O wait rechecks current session before returning any plaintext', async () => {
  const f = await manualFixture();
  try {
    const admin = await f.create({ role: 'SUPER_ADMIN' }), staff = await f.login(admin);
    const room = await f.room(staff);
    const bytes = await sharp({ create: { width: 32, height: 16, channels: 3, background: '#885544' } }).png().toBuffer();
    const uploaded = await f.upload(staff, room, bytes, 1);
    assert.equal(uploaded.status, 201);
    const read = f.storage.read.bind(f.storage);
    f.storage.read = async row => {
      const data = await read(row);
      await pause(1100);
      return data;
    };
    await f.prepareBuildingDeadline(admin, 'IDLE', 1000);
    const result = await f.raw(staff, uploaded.body.photo.contentUrl, 'GET');
    assert.equal(result.status, 401);
    assert.equal(result.body.error.code, 'SESSION_INVALID');
    assert.equal(Buffer.isBuffer(result.body), false);
    assert.equal((await f.inspectSpace(room.space.id)).exists, true);
  } finally {
    await f.close();
  }
});


test('F21 DB outages stop automatic cleanup after five consecutive failures without leaking source errors', async () => {
  let calls = 0;
  const db = { $transaction: async () => { calls++; throw new Error('SYNTHETIC_DRIVER_DETAIL_MUST_NOT_ESCAPE'); } };
  const storage = new PhotoStorageService(db, { enabled: true, target: 'test', root: '/unused-private-root', keyId: 'photos-test-v1', encryptionKey: Buffer.alloc(32).toString('base64url') });
  const lines = [];
  const original = console.error;
  console.error = value => lines.push(String(value));
  try {
    for (let index = 0; index < 6; index++) await storage.cleanupBatch();
    assert.equal(calls, 5);
    assert.equal(lines.length, 5);
    assert.equal(JSON.parse(lines[4]).terminal, true);
    assert.ok(lines.every(line => !line.includes('SYNTHETIC_DRIVER_DETAIL_MUST_NOT_ESCAPE')));
    assert.throws(() => storage.requireReady(), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  } finally {
    console.error = original;
    await storage.onApplicationShutdown();
  }
});
