import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createSpaceFixture } from './f20-qa-fixture.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadPhotoSettings } from './photo-settings.mjs';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
import { PhotoService } from '../dist/src/modules/buildings/photo.service.js';

export async function createPhotoFixture({ port = 0 } = {}) {
  const base = await createSpaceFixture();
  const config = loadPhotoSettings('test');
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const objects = new Set();
  const enrollmentSeeds = new Map();
  const artifact = '.cache/F21/fixture-' + randomUUID() + '.json';
  const evidence = { namespace: base.buildingNamespace, pid: process.pid, startedAt: new Date().toISOString(), users: [], buildings: [], floors: [], spaces: [], objects: [], stages: [] };
  const record = (stage, result) => {
    evidence.stages.push({ at: new Date().toISOString(), stage, status: result?.status, code: result?.body?.error?.code ?? null });
    writeFileSync(artifact, JSON.stringify(evidence, null, 2), { mode: 0o600 });
  };
  record('created');
  const filesBefore = (await readdir(config.root)).sort();
  const journalBefore = JSON.stringify((await client.query('SELECT to_jsonb(t) AS row FROM app.photo_storage_objects t ORDER BY id')).rows);
  let storage, photos;
  const server = await base.startApi({ port, photoConfig: config, onApp(app) {
    storage = app.get(PhotoStorageService);
    photos = app.get(PhotoService);
    const stage = storage.stage.bind(storage);
    storage.stage = async () => {
      const row = await stage();
      objects.add(row.id);
      evidence.objects.push(row.id);
      record('staged');
      return row;
    };
  } });
  async function raw(browser, path, method, body, headers = {}) {
    const state = browser?.snapshot() ?? {};
    const response = await fetch(server.origin + path, {
      method, body, redirect: 'manual',
      headers: {
        Origin: 'http://127.0.0.1:5174', Connection: 'close',
        ...(state.cookie ? { Cookie: state.cookie } : {}), ...(state.csrf ? { 'X-CSRF-Token': state.csrf } : {}), ...headers
      }, signal: AbortSignal.timeout(35000)
    });
    const content = response.headers.get('content-type') ?? '';
    const value = content.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
    const result = { status: response.status, body: value, headers: response.headers };
    record('raw-' + method, result);
    return result;
  }
  return {
    ...base, ...server, raw, client, config, storage, photos, objects,
    async create(options = {}) {
      const user = { ...await base.create(options), role: options.role ?? 'MEMBER' };
      evidence.users.push(user.id);
      record('user-created');
      return user;
    },
    syntheticMfaSeed(user) {
      if (!evidence.users.includes(user.id) || !enrollmentSeeds.has(user.id)) throw new Error('Owned synthetic enrollment required');
      return enrollmentSeeds.get(user.id);
    },
    async login(user) {
      const browser = base.browser();
      await browser.auth('session');
      const login = await browser.auth('login', 'POST', { email: user.email, password: user.password });
      record('login', login);
      assert.equal(login.status, 200);
      if (user.role === 'SUPER_ADMIN') {
        const started = await browser.auth('mfa/enrollment/start', 'POST', { password: user.password });
        record('mfa-start', started);
        assert.equal(started.status, 200);
        const enrollment = started.body;
        enrollmentSeeds.set(user.id, enrollment.secret);
        assert.equal((await browser.auth('mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.enrollmentId, code: base.otp(enrollment.secret) })).status, 200);
      }
      return browser;
    },
    async room(staff, suffix = 'main') {
      const created = await staff.request('/api/admin/buildings', 'POST', { name: base.name(suffix) });
      record('building-create', created);
      assert.equal(created.status, 201);
      const building = created.body.building;
      evidence.buildings.push(building.id);
      const floorResult = await staff.request(`/api/admin/buildings/${building.id}/floors`, 'POST', { name: 'F21', sortOrder: 0 });
      record('floor-create', floorResult);
      assert.equal(floorResult.status, 201);
      const floor = floorResult.body.floor;
      evidence.floors.push(floor.id);
      const root = `/api/admin/buildings/${building.id}/floors/${floor.id}/spaces`;
      const spaceResult = await staff.request(root, 'POST', { name: 'Synthetic room', type: 'MEETING_ROOM', capacity: 5, guide: null, amenityIds: [] });
      record('space-create', spaceResult);
      assert.equal(spaceResult.status, 201);
      const room = spaceResult.body.space;
      evidence.spaces.push(room.id);
      record('room-ready');
      const path = root + '/' + room.id;
      return { building, floor, space: room, path, publicPath: path.replace('/admin/', '/') };
    },
    async upload(browser, room, bytes, version, { filename = 'synthetic.png', type = 'image/png', extra, field = 'file' } = {}) {
      const form = new FormData();
      form.set('expectedVersion', String(version));
      form.set(field, new Blob([bytes], { type }), filename);
      if (extra) form.append('extra', 'x');
      return raw(browser, room.path + '/photos', 'POST', form);
    },
    async journal(id) {
      if (!objects.has(id)) throw new Error('Owned journal required');
      return (await client.query('SELECT * FROM app.photo_storage_objects WHERE id=$1', [id])).rows[0] ?? null;
    },
    async close() {
      try {
        await base.close();
        // Only IDs recorded by this fixture's stage instrumentation are cleaned.
        for (const id of objects) {
          for (const suffix of ['.tmp', '.enc']) await unlink(join(config.root, id + suffix)).catch(error => { if (error.code !== 'ENOENT') throw error; });
          await client.query('DELETE FROM app.photo_storage_objects WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM app.space_photos WHERE "storageObjectId"=$1)', [id]);
        }
        assert.equal(JSON.stringify((await client.query('SELECT to_jsonb(t) AS row FROM app.photo_storage_objects t ORDER BY id')).rows), journalBefore);
        assert.deepEqual((await readdir(config.root)).sort(), filesBefore);
        evidence.closedAt = new Date().toISOString();
        record('closed-preserved');
      } catch (error) {
        record('cleanup-failed');
        console.error(JSON.stringify({ event: 'F21_FIXTURE_CLEANUP_FAILED', kind: error?.constructor?.name ?? 'Error' }));
        throw error;
      } finally {
        await client.end();
      }
    }
  };
}
