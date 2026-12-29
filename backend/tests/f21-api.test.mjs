import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { createPhotoFixture } from '../scripts/f21-qa-fixture.mjs';

const image = format => sharp({ create: { width: 64, height: 32, channels: 3, background: '#426688' } })[format]().toBuffer();
const error = (result, status, code) => {
  assert.equal(result.status, status);
  assert.equal(result.body.error.code, code);
};
async function setup() {
  const fixture = await createPhotoFixture();
  try {
  const admin = await fixture.create({ role: 'SUPER_ADMIN' }), member = await fixture.create();
  const staff = await fixture.login(admin), web = await fixture.login(member);
  return { fixture, admin, member, staff, web, room: await fixture.room(staff) };
  } catch (error) {
    console.error(JSON.stringify({ event: 'F21_SETUP_FAILED', kind: error?.constructor?.name ?? 'Error' }));
    await fixture.close();
    throw error;
  }
}

test('F21 real HTTP upload/list/content/reorder/noop/version, inactive visibility and delete semantics', async () => {
  const { fixture: f, staff, web, room } = await setup();
  try {
    const empty = await staff.request(room.path + '/photos');
    assert.deepEqual(empty.body, { photos: [], spaceVersion: 1 });
    const a = await f.upload(staff, room, await image('png'), 1);
    assert.equal(a.status, 201);
    assert.equal(a.body.spaceVersion, 2);
    assert.equal(Object.keys(a.body.photo).length, 6);
    const b = await f.upload(staff, room, await image('jpeg'), 2, { filename: 'synthetic.jpg', type: 'image/jpeg' });
    assert.equal(b.status, 201);
    assert.equal(b.body.spaceVersion, 3);
    const list = (await web.request(room.publicPath + '/photos')).body;
    assert.deepEqual(Object.keys(list), ['photos']);
    assert.equal(list.photos.length, 2);
    const binary = await f.raw(web, list.photos[0].contentUrl, 'GET');
    assert.equal(binary.status, 200);
    for (const [name, value] of [['content-type', 'image/webp'], ['cache-control', 'no-store'], ['x-content-type-options', 'nosniff'], ['content-disposition', 'inline; filename="photo.webp"']]) assert.equal(binary.headers.get(name), value);
    assert.equal(binary.headers.get('etag'), null);
    assert.equal((await sharp(binary.body).metadata()).format, 'webp');
    let events = (await f.inspectSpace(room.space.id)).events;
    assert.equal(events.length, 3);
    assert.ok(events.slice(1).every(event => event.action === 'UPDATED' && event.changedFields.join(',') === 'photos'));
    const ids = [a.body.photo.id, b.body.photo.id];
    const noop = await f.raw(staff, room.path + '/photos/order', 'PUT', JSON.stringify({ expectedVersion: 3, photoIds: ids }), { 'Content-Type': 'application/json' });
    assert.equal(noop.status, 200);
    assert.equal(noop.body.spaceVersion, 3);
    assert.equal((await f.inspectSpace(room.space.id)).events.length, 3);
    const reordered = await f.raw(staff, room.path + '/photos/order', 'PUT', JSON.stringify({ expectedVersion: 3, photoIds: [...ids].reverse() }), { 'Content-Type': 'application/json' });
    assert.equal(reordered.status, 200);
    assert.equal(reordered.body.spaceVersion, 4);
    assert.deepEqual(reordered.body.photos.map(photo => photo.id), [...ids].reverse());
    error(await staff.request(room.path + '/photos/order', 'PUT', { expectedVersion: 3, photoIds: [] }), 409, 'SPACE_VERSION_CONFLICT');
    error(await staff.request(room.path + '/photos/order', 'PUT', { expectedVersion: 4, photoIds: [ids[0], ids[0]] }), 400, 'VALIDATION_FAILED');
    const stopped = await staff.request(room.path + '/deactivate', 'POST', { expectedVersion: 4, reason: 'Synthetic F21 stop' });
    assert.equal(stopped.status, 200);
    error(await web.request(room.publicPath + '/photos'), 404, 'SPACE_NOT_FOUND');
    error(await f.raw(web, list.photos[0].contentUrl, 'GET'), 404, 'SPACE_NOT_FOUND');
    assert.equal((await f.raw(staff, a.body.photo.contentUrl, 'GET')).status, 200);
    error(await f.upload(staff, room, await image('png'), 5), 409, 'SPACE_STATE_CONFLICT');
    const removed = await staff.request(room.path + '/photos/' + ids[0], 'DELETE', { expectedVersion: 5 });
    assert.equal(removed.status, 200);
    assert.equal(removed.body.spaceVersion, 6);
    error(await f.raw(staff, a.body.photo.contentUrl, 'GET'), 404, 'PHOTO_NOT_FOUND');
    const preview = (await staff.request(room.path + '/deletion-preview')).body;
    assert.equal(Object.keys(preview.impact).length, 9);
    assert.equal(preview.impact.spacePhotos, 1);
    assert.equal((await staff.request(room.path, 'DELETE', { confirmationToken: preview.confirmationToken })).status, 204);
  } finally {
    await f.close();
  }
});

test('F21 six-photo cap and concurrent upload serialize to one version/event, exact permutations reject foreign IDs', async () => {
  const { fixture: f, staff, room } = await setup();
  try {
    const bytes = await image('webp');
    const upload = version => f.upload(staff, room, bytes, version, { filename: 'synthetic.webp', type: 'image/webp' });
    for (let version = 1; version <= 4; version++) assert.equal((await upload(version)).status, 201);
    const outcomes = await Promise.all([upload(5), upload(5)]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), [201, 409]);
    const stale = outcomes.find(result => result.status === 409);
    assert.equal(stale.body.error.code, 'SPACE_VERSION_CONFLICT');
    const list = (await staff.request(room.path + '/photos')).body;
    assert.equal(list.photos.length, 5);
    assert.equal(list.spaceVersion, 6);
    error(await upload(6), 409, 'PHOTO_LIMIT_REACHED');
    error(await upload(5), 409, 'SPACE_VERSION_CONFLICT');
    error(await staff.request(room.path + '/photos/order', 'PUT', { expectedVersion: 6, photoIds: [randomUUID(), ...list.photos.slice(1).map(photo => photo.id)] }), 400, 'VALIDATION_FAILED');
    error(await staff.request(room.path + '/photos/' + randomUUID(), 'DELETE', { expectedVersion: 5 }), 409, 'SPACE_VERSION_CONFLICT');
    error(await staff.request(room.path + '/photos/' + randomUUID(), 'DELETE', { expectedVersion: 6 }), 404, 'PHOTO_NOT_FOUND');
    assert.equal((await f.inspectSpace(room.space.id)).events.length, 6);
  } finally {
    await f.close();
  }
});

test('F21 parser guard blocks anonymous/member/Origin/CSRF before stage; multipart bytes and shape preserve errors', async () => {
  const { fixture: f, staff, web, room } = await setup();
  try {
    const bytes = await image('png');
    const before = f.objects.size;
    error(await f.raw(null, room.path + '/photos', 'POST', 'not multipart', { 'Content-Type': 'multipart/form-data; boundary=bad' }), 401, 'SESSION_REQUIRED');
    error(await f.upload(web, room, bytes, 1), 403, 'FORBIDDEN');
    error(await f.raw(staff, room.path + '/photos', 'POST', '', { Origin: 'http://evil.invalid', 'Content-Type': 'multipart/form-data; boundary=x' }), 403, 'ORIGIN_FORBIDDEN');
    error(await f.raw(staff, room.path + '/photos', 'POST', '', { 'X-CSRF-Token': 'invalid', 'Content-Type': 'multipart/form-data; boundary=x' }), 403, 'CSRF_INVALID');
    assert.equal(f.objects.size, before);
    error(await f.upload(staff, room, bytes, 1, { extra: true }), 400, 'PHOTO_INPUT_INVALID');
    error(await f.upload(staff, room, bytes, 1, { field: 'wrong' }), 400, 'PHOTO_INPUT_INVALID');
    error(await f.upload(staff, room, bytes, '01'), 400, 'VALIDATION_FAILED');
    error(await f.upload(staff, room, Buffer.alloc(5_000_001), 1), 413, 'PHOTO_TOO_LARGE');
    error(await f.upload(staff, room, bytes, 1, { filename: 'synthetic.jpg', type: 'image/jpeg' }), 415, 'PHOTO_TYPE_UNSUPPORTED');
    const missing = new FormData(); missing.set('expectedVersion', '1');
    error(await f.raw(staff, room.path + '/photos', 'POST', missing), 400, 'PHOTO_INPUT_INVALID');
    const a = f.photos.processor.acquire(), b = f.photos.processor.acquire();
    error(await f.upload(staff, room, bytes, 1), 503, 'PHOTO_PROCESSING_BUSY');
    a(); b();
    const state = staff.snapshot();
    const largeChunked = await fetch(f.origin + room.path + '/photos', {
      method: 'POST', body: Readable.from([Buffer.from('--x\r\n'), Buffer.alloc(6_000_001)]), duplex: 'half',
      headers: { Origin: 'http://127.0.0.1:5174', Cookie: state.cookie, 'X-CSRF-Token': state.csrf, 'Content-Type': 'multipart/form-data; boundary=x', Connection: 'close' },
      signal: AbortSignal.timeout(10000)
    });
    assert.equal(largeChunked.status, 413);
    assert.equal((await largeChunked.json()).error.code, 'PHOTO_TOO_LARGE');
    const good = await f.upload(staff, room, bytes, 1);
    assert.equal(good.status, 201);
    const latest = (await staff.request(room.path + '/photos')).body;
    assert.equal(latest.spaceVersion, 2);
    assert.equal(latest.photos.length, 1);
  } finally {
    await f.close();
  }
});
