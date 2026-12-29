import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { from } from 'rxjs';
import { PhotoProcessor, PhotoWork } from '../dist/src/modules/buildings/photo-image.js';
import { PhotoService } from '../dist/src/modules/buildings/photo.service.js';
import { PhotoMultipartInterceptor } from '../dist/src/modules/buildings/photo.controller.js';
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const png = () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const upload = () => { const buffer = png(); return { buffer, originalname: 'synthetic.png', mimetype: 'image/png', size: buffer.length }; };

test('F21 v1.1 metadata belongs to the five-second deadline and pending native Promise retains input until settlement', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const metadata = deferred(), processor = new PhotoProcessor(), file = upload();
  let destroyed = 0, converted = 0, finished = false;
  const image = { on() { return this; }, destroy() { destroyed++; }, metadata: () => metadata.promise, autoOrient() { converted++; return this; } };
  processor.createImage = () => image;
  const work = new PhotoWork(Date.now() + 30000, processor.acquire()); work.claim(file);
  const actual = processor.encode(file, work).then(() => 'unexpected-success', error => error.code).finally(() => { finished = true; work.finish(); });
  t.mock.timers.tick(5001);
  await flush();
  assert.equal(finished, false);
  assert.ok(destroyed >= 1);
  assert.ok(file.buffer.some(value => value !== 0));
  metadata.resolve({ format: 'png', width: 1, height: 1, pages: 1 });
  assert.equal(await actual, 'PHOTO_INPUT_INVALID');
  assert.equal(converted, 0);
  assert.ok(file.buffer.every(value => value === 0));
});

test('F21 v1.1 receive29s then HTTP timeout keeps two actual work slots and buffers until service Promise settles; cancelled work never attaches', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.now() });
  const parse = deferred(), writes = [deferred(), deferred()];
  const tasks = [], inputs = [], encoded = [], errors = [];
  let transactions = 0, writeCalls = 0, returned = 0;
  const db = { $transaction: async callback => { transactions++; return callback({ spacePhoto: { count: async () => 0 } }); } };
  const gate = { safe: callback => callback() };
  const storage = { stage: async () => ({ id: 'synthetic' }), write: async (_id, buffer) => { encoded.push(buffer); return writes[writeCalls++].promise; } };
  const photos = new PhotoService(db, gate, {}, storage);
  photos.context = async () => ({ id: 'synthetic-space', version: 1 });
  photos.processor.encode = async () => ({ buffer: Buffer.from('synthetic encoded result'), width: 1, height: 1, byteSize: 24 });
  const base = Object.getPrototypeOf(PhotoMultipartInterceptor.prototype);
  const original = base.intercept;
  base.intercept = async (_context, next) => { await parse.promise; return next.handle(); };
  const streams = [];
  try {
    for (let index = 0; index < 2; index++) {
      const file = upload(); inputs.push(file.buffer);
      const request = Object.assign(new EventEmitter(), { headers: { 'content-type': 'multipart/form-data; boundary=synthetic' }, body: { expectedVersion: '1' }, photoActor: {}, photoDeadline: Date.now() + 30000, file, complete: true });
      request.on('error', () => { });
      const release = photos.processor.acquire();
      request.photoWork = new PhotoWork(request.photoDeadline, () => { returned++; release(); });
      const response = new EventEmitter();
      const context = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) };
      const next = { handle: () => {
        const task = photos.upload(request, { buildingId: 'synthetic', floorId: 'synthetic', spaceId: 'synthetic' });
        tasks.push(task.then(() => 'unexpected-success', error => error.code));
        return from(task);
      } };
      streams.push(new PhotoMultipartInterceptor().intercept(context, next));
    }
    t.mock.timers.tick(29000);
    parse.resolve();
    const observables = await Promise.all(streams);
    for (const observable of observables) observable.subscribe({ error: error => errors.push(error.code) });
    await flush(); await flush();
    assert.equal(writeCalls, 2);
    assert.equal(transactions, 2);
    t.mock.timers.tick(1001);
    await flush();
    assert.deepEqual(errors, ['PHOTO_INPUT_INVALID', 'PHOTO_INPUT_INVALID']);
    assert.equal(returned, 0);
    assert.throws(() => photos.processor.acquire(), error => error.code === 'PHOTO_PROCESSING_BUSY');
    assert.ok(inputs.every(buffer => buffer.some(value => value !== 0)));
    assert.ok(encoded.every(buffer => buffer.some(value => value !== 0)));
    for (const write of writes) write.resolve();
    assert.deepEqual(await Promise.all(tasks), ['PHOTO_INPUT_INVALID', 'PHOTO_INPUT_INVALID']);
    assert.equal(transactions, 2);
    assert.equal(returned, 2);
    assert.ok(inputs.every(buffer => buffer.every(value => value === 0)));
    assert.ok(encoded.every(buffer => buffer.every(value => value === 0)));
    const one = photos.processor.acquire(), two = photos.processor.acquire(); one(); two();
  } finally {
    base.intercept = original;
    for (const write of writes) write.resolve();
    await Promise.allSettled(tasks);
  }
});
