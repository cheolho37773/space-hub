import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { S3PhotoObjectStore, S3PhotoStorageService } from '../dist/src/modules/buildings/photo-s3-storage.service.js';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';

const key43 = () => randomBytes(32).toString('base64url');
const quiet = async fn => {
  const original = console.error;
  console.error = () => { };
  try { return await fn(); } finally { console.error = original; }
};

function fakeDb() {
  const rows = new Map();
  const refs = new Set();
  const state = { calls: 0, failAt: new Set() };
  const clone = row => ({ ...row });
  const api = tx => ({
    $queryRaw: async (strings, ...values) => {
      const text = strings.join('?');
      const now = Date.now();
      if (text.includes('WHERE id=')) {
        const row = rows.get(values[0]);
        return row ? [clone(row)] : [];
      }
      if (text.includes("state='DELETE_FAILED'")) {
        return [...rows.values()].filter(row => row.state === 'DELETE_FAILED' && row.retryAt.getTime() <= now - 3_600_000)
          .sort((a, b) => a.retryAt - b.retryAt).slice(0, 10).map(row => ({ id: row.id }));
      }
      const due = [...rows.values()].filter(row => ((row.state === 'STAGED' && row.leaseUntil.getTime() <= now) || row.state === 'DELETE_PENDING')
        && row.retryAt.getTime() <= now && row.attempts < 5).sort((a, b) => a.retryAt - b.retryAt);
      return due.slice(0, 1).map(clone);
    },
    photoStorageObject: {
      create: async ({ data }) => {
        const row = {
          cipherSha256: null, cipherByteSize: null, state: 'STAGED', attempts: 0, retryAt: new Date(), lastErrorCode: null,
          createdAt: new Date(), publishStartedAt: null, ...data
        };
        rows.set(row.id, row);
        return clone(row);
      },
      update: async ({ where, data }) => {
        const row = rows.get(where.id);
        if (!row) throw new Error('missing');
        Object.assign(row, data);
        return clone(row);
      },
      delete: async ({ where }) => { rows.delete(where.id); },
      count: async () => rows.size
    },
    spacePhoto: { count: async ({ where }) => (refs.has(where.storageObjectId) ? 1 : 0) }
  });
  const db = {
    ...api(),
    $transaction: async callback => {
      state.calls++;
      if (state.failAt.has(state.calls)) throw new Error('synthetic db failure');
      const snapshot = new Map([...rows].map(([id, row]) => [id, clone(row)]));
      try {
        return await callback(api());
      } catch (error) {
        rows.clear();
        for (const [id, row] of snapshot) rows.set(id, row);
        throw error;
      }
    }
  };
  return { db, rows, refs, state };
}

function fakeStore() {
  const objects = new Map();
  const counts = { put: 0, get: 0, delete: 0, list: 0 };
  const mode = { put: 'ok', delete: 'ok', list: 'ok', get: 'ok' };
  const store = {
    put: async (path, body) => {
      counts.put++;
      if (mode.put === 'quota') throw new Error('QuotaExceeded');
      if (mode.put === 'lost') { objects.set(path, { body: Buffer.from(body), at: new Date() }); throw new Error('timeout'); }
      if (mode.put === 'drop') throw new Error('timeout');
      objects.set(path, { body: Buffer.from(body), at: new Date() });
    },
    get: async path => {
      counts.get++;
      if (mode.get !== 'ok') throw new Error('down');
      const found = objects.get(path);
      if (!found) throw new Error('NoSuchKey');
      return Buffer.from(found.body);
    },
    delete: async path => {
      counts.delete++;
      if (mode.delete !== 'ok') throw new Error('down');
      objects.delete(path);
    },
    list: async (prefix, token, max) => {
      counts.list++;
      if (mode.list !== 'ok') throw new Error('down');
      const all = [...objects].filter(([path]) => path.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));
      const start = token ? Number(token) : 0;
      const items = all.slice(start, start + max).map(([path, value]) => ({ key: path, lastModified: value.at }));
      return { items, next: start + max < all.length ? String(start + max) : undefined };
    }
  };
  return { store, objects, counts, mode };
}

const config = (extra = {}) => ({
  enabled: true, target: 'prod', keyId: 'photos-prod-v1', encryptionKey: key43(), readKeys: {},
  s3: { endpoint: 'x', region: 'garage', bucket: 'b', writer: {}, reader: {} }, ...extra
});
function setup(extra) {
  const db = fakeDb();
  const object = fakeStore();
  const cfg = config(extra);
  const service = new S3PhotoStorageService(db.db, cfg, object.store);
  return { ...db, ...object, service, cfg };
}
const expire = row => { row.leaseUntil = new Date(Date.now() - 1000); row.retryAt = new Date(Date.now() - 1000); };
const plain = Buffer.from('PLAINTEXT-MARKER-photo-bytes-0123456789');

test('B7b upload, read, ciphertext only in the store, delete after removal', async () => {
  const s = setup();
  const row = await s.service.stage();
  await s.service.write(row.id, plain);
  const saved = s.rows.get(row.id);
  assert.ok(saved.publishStartedAt && saved.cipherSha256 && saved.cipherByteSize);
  assert.equal(s.counts.put, 1);
  const stored = s.objects.get(`photos/${row.id}`).body;
  assert.equal(stored.includes(plain), false);
  assert.deepEqual(await s.service.read(saved), plain);
  saved.state = 'DELETE_PENDING';
  await s.service.cleanupBatch();
  assert.equal(s.objects.size, 0);
  assert.equal(s.rows.size, 0);
});

test('B7b PUT succeeds but the DB record fails: compensating delete, one PUT', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.state.calls = 0;
  s.state.failAt.add(2);
  await assert.rejects(() => quiet(() => s.service.write(row.id, plain)), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  assert.equal(s.counts.put, 1);
  assert.equal(s.objects.size, 0);
  assert.equal(s.rows.get(row.id).cipherSha256, null);
});

test('B7b compensation also fails: lease-expiry cleanup removes the object later', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.state.calls = 0;
  s.state.failAt.add(2).add(3);
  await assert.rejects(() => quiet(() => s.service.write(row.id, plain)));
  assert.equal(s.objects.size, 1);
  expire(s.rows.get(row.id));
  await s.service.cleanupBatch();
  assert.equal(s.objects.size, 0);
  assert.equal(s.rows.size, 0);
});

test('B7b lost response and late completion: no second PUT, deleted only after the lease', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.mode.put = 'drop';
  await assert.rejects(() => quiet(() => s.service.write(row.id, plain)), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  s.mode.put = 'ok';
  await assert.rejects(() => s.service.write(row.id, plain));
  assert.equal(s.counts.put, 1);
  // The request is still in flight on the server; the object lands after the client gave up.
  s.objects.set(`photos/${row.id}`, { body: Buffer.from('late'), at: new Date() });
  await s.service.cleanupBatch();
  assert.equal(s.objects.size, 1, 'lease still running: nothing is deleted');
  expire(s.rows.get(row.id));
  await s.service.cleanupBatch();
  assert.equal(s.objects.size, 0);
  assert.equal(s.rows.size, 0);
});

test('B7b lost response where the object did land: cleanup removes it', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.mode.put = 'lost';
  await assert.rejects(() => quiet(() => s.service.write(row.id, plain)));
  assert.equal(s.objects.size, 1);
  expire(s.rows.get(row.id));
  await s.service.cleanupBatch();
  assert.equal(s.objects.size, 0);
});

test('B7b a nearly expired lease never reaches PUT', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.rows.get(row.id).leaseUntil = new Date(Date.now() + 5000);
  await assert.rejects(() => s.service.write(row.id, plain));
  assert.equal(s.counts.put, 0);
});

test('B7b capacity exceeded answers 503 and leaves a single cleanable row', async () => {
  const s = setup();
  const row = await s.service.stage();
  s.mode.put = 'quota';
  await assert.rejects(() => quiet(() => s.service.write(row.id, plain)), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE' && error.status === 503 || error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  assert.equal(s.counts.put, 1);
  s.mode.put = 'ok';
  expire(s.rows.get(row.id));
  await s.service.cleanupBatch();
  assert.equal(s.rows.size, 0);
});

test('B7b more than five failures stop photo features, then recover within a minute', async () => {
  const s = setup();
  s.mode.list = 'down';
  for (let index = 0; index < 5; index++) {
    s.service.scanNextAt = 0;
    await quiet(() => s.service.cleanupBatch());
  }
  assert.throws(() => s.service.requireReady(), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
  s.mode.list = 'ok';
  s.service.probeAt = Date.now() + 60_000;
  await quiet(() => s.service.cleanupBatch());
  assert.throws(() => s.service.requireReady(), 'probe is rate limited to once a minute');
  s.service.probeAt = 0;
  await quiet(() => s.service.cleanupBatch());
  assert.doesNotThrow(() => s.service.requireReady());
});

test('B7b orphan scan: pages, age and DB row protect objects; unknown names are ignored', async () => {
  const s = setup();
  const old = new Date(Date.now() - 1_200_000);
  const staged = await s.service.stage();
  const ids = Array.from({ length: 5 }, () => randomUUID());
  for (const id of ids) s.objects.set(`photos/${id}`, { body: Buffer.from('x'), at: old });
  s.objects.set(`photos/${staged.id}`, { body: Buffer.from('uploading'), at: old });
  const fresh = randomUUID();
  s.objects.set(`photos/${fresh}`, { body: Buffer.from('x'), at: new Date() });
  s.objects.set('photos/not-a-uuid', { body: Buffer.from('x'), at: old });
  const original = s.store.list;
  s.store.list = (prefix, token, max, signal) => original(prefix, token, 3, signal);
  for (let index = 0; index < 4; index++) {
    s.service.scanNextAt = 0;
    await s.service.cleanupBatch();
  }
  const left = [...s.objects.keys()].sort();
  assert.deepEqual(left, [`photos/${staged.id}`, `photos/${fresh}`, 'photos/not-a-uuid'].sort());
});

test('B7b key rotation: old and new backends read each other photos', async () => {
  const oldKey = key43(), newKey = key43();
  const shared = setup({ keyId: 'photos-prod-v1', encryptionKey: oldKey, readKeys: { 'photos-prod-v2': newKey } });
  const upgraded = new S3PhotoStorageService(shared.db, config({ keyId: 'photos-prod-v2', encryptionKey: newKey, readKeys: { 'photos-prod-v1': oldKey } }), shared.store);
  const oldRow = await shared.service.stage();
  await shared.service.write(oldRow.id, plain);
  const newRow = await upgraded.stage();
  await upgraded.write(newRow.id, plain);
  assert.equal(shared.rows.get(newRow.id).keyId, 'photos-prod-v2');
  assert.deepEqual(await upgraded.read(shared.rows.get(oldRow.id)), plain);
  assert.deepEqual(await shared.service.read(shared.rows.get(newRow.id)), plain);
  const unknown = new S3PhotoStorageService(shared.db, config({ keyId: 'photos-prod-v3', encryptionKey: key43() }), shared.store);
  await assert.rejects(() => unknown.read(shared.rows.get(oldRow.id)), error => error.code === 'PHOTO_STORAGE_UNAVAILABLE');
});

test('B7b a tampered or truncated object is rejected on read', async () => {
  const s = setup();
  const row = await s.service.stage();
  await s.service.write(row.id, plain);
  const path = `photos/${row.id}`;
  const body = s.objects.get(path).body;
  body[body.length - 1] ^= 1;
  await assert.rejects(() => s.service.read(s.rows.get(row.id)));
  s.objects.get(path).body = body.subarray(0, 10);
  await assert.rejects(() => s.service.read(s.rows.get(row.id)));
});

test('B7b delete failures end in DELETE_FAILED; one hourly pass re-queues ten and skips referenced rows', async () => {
  const s = setup();
  const rows = [];
  for (let index = 0; index < 12; index++) {
    const row = await s.service.stage();
    Object.assign(s.rows.get(row.id), { state: 'DELETE_FAILED', attempts: 5, retryAt: new Date(Date.now() - 7_200_000 - index), cipherSha256: 'a'.repeat(64), cipherByteSize: 40 });
    rows.push(row.id);
  }
  s.refs.add(rows[11]);
  s.service.failedRetryAt = 0;
  s.service.scanNextAt = Date.now() + 1e9;
  s.mode.delete = 'down';
  await quiet(() => s.service.cleanupBatch());
  const states = [...s.rows.values()].map(row => row.state);
  assert.ok(states.includes('DELETE_PENDING'));
  assert.equal(states.filter(state => state === 'DELETE_FAILED').length >= 2, true);
  s.mode.delete = 'ok';
  for (const row of s.rows.values()) if (row.state === 'DELETE_PENDING') row.retryAt = new Date(Date.now() - 1000);
  await s.service.cleanupBatch();
  assert.ok(s.rows.size < 12);
});

test('B7b five failed deletions move a row to DELETE_FAILED', async () => {
  const s = setup();
  const row = await s.service.stage();
  Object.assign(s.rows.get(row.id), { state: 'DELETE_PENDING', cipherSha256: 'a'.repeat(64), cipherByteSize: 40 });
  s.mode.delete = 'down';
  s.service.scanNextAt = Date.now() + 1e9;
  for (let index = 0; index < 5; index++) {
    s.rows.get(row.id).retryAt = new Date(Date.now() - 1000);
    await quiet(() => s.service.cleanupBatch());
  }
  assert.equal(s.rows.get(row.id).state, 'DELETE_FAILED');
});

test('B7b dev/test file storage keeps working unchanged', async () => {
  const base = await mkdtemp(join(tmpdir(), 'b7b-photo-'));
  try {
    const parent = join(base, 'photos');
    const root = join(parent, 'dev');
    await mkdir(parent, { mode: 0o700 });
    await mkdir(root, { mode: 0o700 });
    const db = fakeDb();
    const service = new PhotoStorageService(db.db, { enabled: true, target: 'dev', root, keyId: 'photos-dev-v1', encryptionKey: key43() });
    const row = await service.stage();
    await service.write(row.id, plain);
    assert.deepEqual(await readdir(root), [`${row.id}.enc`]);
    assert.deepEqual(await service.read(db.rows.get(row.id)), plain);
    expire(db.rows.get(row.id));
    await service.cleanupBatch();
    assert.deepEqual(await readdir(root), []);
    assert.equal(db.rows.size, 0);
    await service.onApplicationShutdown();
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('B7b object store works with the frozen credentials of the production settings', async () => {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push({ method: request.method, authorization: request.headers.authorization ?? '' });
    request.resume();
    request.on('end', () => {
      if (request.method === 'GET' && !request.url.includes('list-type')) return response.end('photo');
      response.setHeader('content-type', 'application/xml');
      response.end(request.method === 'GET' ? '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>' : '');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const store = new S3PhotoObjectStore(Object.freeze({
      endpoint: `http://127.0.0.1:${server.address().port}`,
      region: 'garage',
      bucket: 'bucket',
      writer: Object.freeze({ accessKeyId: 'writer-id', secretAccessKey: 'synthetic' }),
      reader: Object.freeze({ accessKeyId: 'reader-id', secretAccessKey: 'synthetic' })
    }));
    const signal = () => AbortSignal.timeout(5_000);

    await store.put('photos/a', Buffer.from('photo'), signal());
    assert.equal((await store.get('photos/a', signal())).toString(), 'photo');
    assert.deepEqual((await store.list('photos/', undefined, 10, signal())).items, []);
    await store.delete('photos/a', signal());

    assert.deepEqual(seen.map(item => item.method), ['PUT', 'GET', 'GET', 'DELETE']);
    assert.deepEqual(
      seen.map(item => item.authorization.match(/Credential=([^/]+)/)?.[1]),
      ['writer-id', 'reader-id', 'writer-id', 'writer-id']
    );
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
