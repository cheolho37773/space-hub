import assert from 'node:assert/strict';
import test from 'node:test';
import { fork } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, writeFile, unlink, symlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { createPhotoFixture } from '../scripts/f21-qa-fixture.mjs';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
const absent = async path => lstat(path).then(() => false, error => { if (error.code === 'ENOENT') return true; throw error; });
const diagnosticPath = '.cache/F21/journal5-events-' + randomUUID() + '.jsonl';
const record = value => appendFileSync(diagnosticPath, JSON.stringify({ ...value, at: new Date().toISOString() }) + '\n', { mode: 0o600 });
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
function childWriter(id, mode) {
  const child = fork(resolve('scripts/f21-late-io-child.mjs'), [id, mode], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const events = [];
  const listeners = new Set();
  let exited;
  child.on('message', message => {
    record({ mode, event: message.event, childAt: message.at, code: message.code ?? null, intact: message.intact ?? null });
    events.push(message);
    for (const notify of listeners) notify();
  });
  child.on('exit', code => { record({ mode, event: 'CHILD_EXIT', code }); exited = code; for (const notify of listeners) notify(); });
  const wait = event => new Promise((done, fail) => {
    record({ mode, event: 'WAIT', expected: event });
    const timer = setTimeout(() => { listeners.delete(check); fail(new Error('Bounded child event deadline: ' + event)); }, 15000);
    const check = () => {
      const value = events.find(value => value.event === event);
      if (value || exited !== undefined) {
        clearTimeout(timer); listeners.delete(check);
        if (value) done(value); else fail(new Error('Child exited before expected safe event'));
      }
    };
    listeners.add(check); check();
  });
  const exit = () => new Promise((done, fail) => {
    if (exited !== undefined) return done(exited);
    const timer = setTimeout(() => fail(new Error('Child exit deadline')), 15000);
    child.once('exit', code => { clearTimeout(timer); done(code); });
  });
  return { child, wait, exit };
}

test('F21 v1.1 real DB timeout and late FS completion preserve ownership; crash is recovered by bounded restart orphan scan', { timeout: 90000 }, async () => {
  const f = await createPhotoFixture();
  clearInterval(f.storage.timer); await f.storage.work;
  const workers = [];
  const children = [];
  const extras = [];
  try {
    for (const mode of ['open-clean', 'open-crash', 'write-delay']) {
      const id = randomUUID(); f.objects.add(id);
      await writeFile(`.cache/F21/journal-owned-${id}.json`, JSON.stringify({ id, scope: 'v1.1', mode }), { flag: 'wx', mode: 0o600 });
      await f.client.query('INSERT INTO app.photo_storage_objects(id,"keyId","leaseUntil") VALUES($1,$2,clock_timestamp()+interval \'1 second\')', [id, f.config.keyId]);
      const writer = childWriter(id, mode); children.push(writer);
      await writer.wait(mode === 'write-delay' ? 'WRITE_WAITING' : 'OPEN_WAITING');
      await assert.rejects(() => f.client.query('SELECT id FROM app.photo_storage_objects WHERE id=$1 FOR UPDATE NOWAIT', [id]), error => error.code === '55P03');
      record({ mode, event: 'INITIAL_JOURNAL_LOCK_CONFIRMED' });
      await pause(5200);
      const worker = new PhotoStorageService(f.storage.db, f.config); workers.push(worker);
      await worker.cleanupBatch();
      assert.ok(await f.journal(id) === null, 'Owned journal cleanup must be confirmed');
      record({ mode, event: 'SAME_JOURNAL_WORKER_LOCK_AND_CLEANUP_CONFIRMED' });
      writer.child.send('release');
      record({ mode, event: 'RELEASED' });
      assert.equal((await writer.wait('TX_PROBE')).code, 'P2028');
      if (mode === 'open-crash') {
        await writer.wait('LATE_CREATED');
        assert.equal(await writer.exit(), 74);
        assert.equal(await absent(join(f.config.root, id + '.tmp')), false);
        const restarted = new PhotoStorageService(f.storage.db, f.config); workers.push(restarted);
        await restarted.cleanupBatch();
      } else {
        assert.equal((await writer.wait('WRITE_RESULT')).code, 'PHOTO_STORAGE_UNAVAILABLE');
        if (mode === 'write-delay') assert.equal((await writer.wait('CIPHER_OWNERSHIP')).intact, true);
        assert.equal(await writer.exit(), 0);
      }
      assert.ok(await absent(join(f.config.root, id + '.tmp')));
      assert.ok(await absent(join(f.config.root, id + '.enc')));
    }
    const admin = await f.create({ role: 'SUPER_ADMIN' }), staff = await f.login(admin), room = await f.room(staff);
    const source = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#557766' } }).png().toBuffer();
    const photo = await f.upload(staff, room, source, 1);
    assert.equal(photo.status, 201);
    const attached = (await f.client.query('SELECT "storageObjectId" FROM app.space_photos WHERE id=$1', [photo.body.photo.id])).rows[0].storageObjectId;
    const staged = await f.storage.stage();
    await f.storage.write(staged.id, Buffer.from('owned staged encrypted bytes'));
    const sentinel = resolve('.cache/F21/outside-' + randomUUID() + '.enc');
    const unknown = join(f.config.root, 'unknown-' + randomUUID());
    const badMode = join(f.config.root, randomUUID() + '.tmp');
    const symbolic = join(f.config.root, randomUUID() + '.enc');
    for (const path of [sentinel, unknown]) { await writeFile(path, Buffer.from('owned sentinel'), { flag: 'wx', mode: 0o600 }); extras.push(path); }
    await writeFile(badMode, Buffer.from('owned sentinel'), { flag: 'wx', mode: 0o644 }); extras.push(badMode);
    await symlink(sentinel, symbolic); extras.push(symbolic);
    const candidates = [];
    for (let index = 0; index < 12; index++) {
      const id = randomUUID(); f.objects.add(id);
      const path = join(f.config.root, id + '.tmp'); candidates.push(path);
      await writeFile(path, Buffer.from('owned orphan'), { flag: 'wx', mode: 0o600 });
    }
    const scanner = new PhotoStorageService(f.storage.db, f.config); workers.push(scanner);
    const remaining = async () => (await Promise.all(candidates.map(absent))).filter(value => !value).length;
    for (let cycle = 0; cycle < 6; cycle++) {
      const before = await remaining();
      await scanner.cleanupBatch();
      assert.ok(before - await remaining() <= 10);
    }
    assert.equal(await remaining(), 0);
    assert.ok(!await absent(join(f.config.root, attached + '.enc')));
    assert.ok(!await absent(join(f.config.root, staged.id + '.enc')));
    assert.ok((await readFile(sentinel)).equals(Buffer.from('owned sentinel')));
    assert.ok(!await absent(unknown)); assert.ok(!await absent(badMode));
    assert.ok((await lstat(symbolic)).isSymbolicLink());
    record({ event: 'BOUNDED_SCAN_AND_REFERENCED_OTHER_ROOT_PROTECTION_PASSED' });
  } finally {
    for (const child of children) { if (child.child.exitCode === null) child.child.kill('SIGTERM'); }
    for (const worker of workers) await worker.onApplicationShutdown();
    for (const path of extras) await unlink(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await f.close();
    record({ event: 'OWN_FIXTURE_CLOSED_PRESERVED' });
  }
});
