import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { PhotosController, parsePhoto, parsePhotos, photoFileError } from '../src/features/buildings/photos.ts';
import { parseDeletionPreview } from '../src/features/buildings/deletion.ts';
import type { ManagedSpace } from '../src/features/buildings/spaces.ts';

const space: ManagedSpace = {
  id: '11111111-1111-4111-8111-111111111111', buildingId: '22222222-2222-4222-8222-222222222222',
  floorId: '33333333-3333-4333-8333-333333333333', name: '합성 공간', type: 'MEETING_ROOM', capacity: 2,
  guide: null, amenities: [], status: 'ACTIVE', version: 1, createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};
const identity: AuthState = {
  user: { id: 'synthetic', name: '합성 운영자', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'PASSWORD_TOTP', authenticationMethod: 'PASSWORD', loginMethods: { password: true, google: false },
  passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
const prefix = `/api/admin/buildings/${space.buildingId}/floors/${space.floorId}/spaces/${space.id}`;
const ids = ['44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555'];
const photo = (id = ids[0]!, position = 0) => ({ id, position, width: 32, height: 24, byteSize: 12, contentUrl: `${prefix}/photos/${id}/content` });
const file = () => new File(['synthetic'], 'test.png', { type: 'image/png' });
function setup(options: { active?: boolean; failWrite?: string; identity?: AuthState; failImage?: boolean } = {}) {
  const session = new SessionController();
  session.acceptAuth(options.identity ?? identity);
  const writes: RequestInit[] = [];
  let photos = [photo(), photo(ids[1], 1)];
  let latest = space;
  let observed = space;
  const reads: string[] = [];
  const transport: AuthTransport = async (path, init) => {
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    if (init.method !== 'GET') {
      writes.push(init);
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), identity.csrfToken);
      if (options.failWrite === 'lost') throw new Error('synthetic response loss');
      if (options.failWrite) return Response.json({ error: { code: options.failWrite } }, { status: 409 });
      latest = { ...latest, version: latest.version + 1 };
      if (init.method === 'POST') {
        assert.ok(init.body instanceof FormData);
        assert.equal(new Headers(init.headers).get('Content-Type'), null);
        assert.equal(init.body.get('expectedVersion'), String(latest.version - 1));
        return Response.json({ photo: photo(), spaceVersion: latest.version }, { status: 201 });
      }
      if (init.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        assert.equal(body.expectedVersion, latest.version - 1);
        photos = body.photoIds.map((id: string, position: number) => photo(id, position));
        return Response.json({ photos, spaceVersion: latest.version });
      }
      photos = photos.filter((item) => !path.endsWith(`/${item.id}`)).map((item, index) => photo(item.id, index));
      return Response.json({ spaceVersion: latest.version });
    }
    reads.push(path);
    if (path === prefix) return Response.json({ space: latest });
    if (path.endsWith('/content')) {
      if (options.failImage) return Response.json({ error: { code: 'PHOTO_STORAGE_UNAVAILABLE' } }, { status: 503 });
      return new Response('synthetic-image', { headers: { 'Content-Type': 'image/webp' } });
    }
    return Response.json({ photos, spaceVersion: latest.version });
  };
  const controller = new PhotosController(session, space, true, options.active ?? true, (value) => { observed = value as ManagedSpace; }, transport);
  return { controller, session, writes, reads, observed: () => observed };
}

test('F21 receiver: 목록·공간·내용·업로드 transport는 수신자 없이 호출한다', async () => {
  const session = new SessionController();
  session.acceptAuth(identity);
  const calls: string[] = [];
  let version = space.version;
  const transport: AuthTransport = async function (this: undefined, path, init) {
    assert.equal(this, undefined);
    calls.push(`${init.method} ${path}`);

    if (init.method === 'POST') {
      version += 1;
      return Response.json({ photo: photo(), spaceVersion: version }, { status: 201 });
    }

    if (path === prefix) {
      return Response.json({ space: { ...space, version } });
    }

    if (path.endsWith('/content')) {
      return new Response('synthetic-image', { headers: { 'Content-Type': 'image/webp' } });
    }

    return Response.json({ photos: [photo()], spaceVersion: version });
  };
  const controller = new PhotosController(session, space, true, true, () => {}, transport);

  try {
    await controller.load();
    assert.equal(controller.getSnapshot().photos?.length, 1);
    assert.equal(Object.keys(controller.getSnapshot().urls).length, 1);
    controller.choose(file());
    assert.equal(await controller.upload(), true);
    assert.ok(calls.includes(`GET ${prefix}/photos`));
    assert.ok(calls.includes(`GET ${prefix}`));
    assert.ok(calls.includes(`GET ${photo().contentUrl}`));
    assert.equal(calls.filter((call) => call === `POST ${prefix}/photos`).length, 1);
  } finally {
    controller.dispose();
  }
});

test('F21 exact6 DTO와 URL·순서·파일·삭제 impact13 경계를 거절한다', () => {
  assert.deepEqual(parsePhoto(photo(), prefix), photo());
  for (const patch of [{ contentUrl: `https://evil.invalid${photo().contentUrl}` }, { contentUrl: `${photo().contentUrl}?x=1` },
    { contentUrl: photo().contentUrl.replace(space.floorId, space.id) }, { originalName: 'private' }, { width: 2049 }, { position: 5 }]) {
    assert.throws(() => parsePhoto({ ...photo(), ...patch }, prefix));
  }
  assert.throws(() => parsePhotos({ photos: [photo(), photo()] , spaceVersion: 1 }, prefix, true));
  assert.throws(() => parsePhotos({ photos: [photo(ids[0], 1)], spaceVersion: 1 }, prefix, true));
  assert.equal(photoFileError(file()), null);
  assert.ok(photoFileError(new File(['x'], 'x.svg', { type: 'image/svg+xml' })));
  assert.ok(photoFileError(new File([new Uint8Array(5_000_001)], 'x.png', { type: 'image/png' })));
  const preview = { target: { kind: 'SPACE', id: space.id, name: space.name, version: 1 },
    impact: { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 0, reservations: 0, spaceBlocks: 0, reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0, spacePhotos: 2, operatingPolicies: 0, operatingWindows: 0, operatingClosures: 0, operatingPolicyEvents: 0,
      buildingEvents: 0, floorEvents: 0, spaceEvents: 0, hasRelatedData: true }, confirmationToken: 'synthetic', expiresAt: '2030-01-01T00:00:00Z' };
  assert.equal(parseDeletionPreview(preview, 'SPACE', space.id).impact.spacePhotos, 2);
  const { spacePhotos, ...old } = preview.impact;
  assert.throws(() => parseDeletionPreview({ ...preview, impact: old }, 'SPACE', space.id));
});

test('F21 선택·취소 쓰기0, 명시 multipart·정렬·삭제와 공간 단건 최신조회', async () => {
  const fixture = setup();
  const { controller, writes, reads } = fixture;
  await controller.load();
  assert.equal(controller.getSnapshot().selected, ids[0]);
  assert.equal(Object.keys(controller.getSnapshot().urls).length, 2);
  controller.choose(file());
  assert.ok(controller.getSnapshot().preview);
  assert.equal(writes.length, 0);
  controller.cancelFile();
  assert.equal(controller.getSnapshot().preview, null);
  controller.choose(file());
  assert.equal(await controller.upload(), true);
  assert.equal(controller.getSnapshot().file, null);
  assert.equal(fixture.observed().version, 2);
  controller.move(ids[0]!, 1);
  assert.equal(writes.length, 1);
  assert.equal(await controller.saveOrder(), true);
  assert.equal(controller.getSnapshot().selected, ids[1]);
  controller.confirmDelete(ids[0]!);
  assert.equal(writes.length, 2);
  assert.equal(await controller.remove(), true);
  assert.equal(controller.getSnapshot().photos?.length, 1);
  assert.equal(reads.filter((path) => path === prefix).length, 4);
  controller.dispose();
});

test('F21 stale·응답유실 이후 자동쓰기0와 명시 reload만 차단해제', async () => {
  for (const failWrite of ['SPACE_VERSION_CONFLICT', 'lost']) {
    const { controller, writes } = setup({ failWrite });
    await controller.load();
    controller.choose(file());
    assert.equal(await controller.upload(), false);
    assert.equal(controller.getSnapshot().blocked, true);
    assert.equal(controller.getSnapshot().file, null);
    await controller.upload();
    await controller.saveOrder();
    assert.equal(writes.length, 1);
    await controller.load();
    assert.equal(controller.getSnapshot().blocked, false);
    controller.dispose();
  }
});

test('F21 이미지 오류는 빈 목록과 구분하고 inactive는 삭제만·fresh만료는 쓰기0', async () => {
  const inactive = setup({ active: false, failImage: true });
  await inactive.controller.load();
  assert.equal(inactive.controller.getSnapshot().photos?.length, 2);
  assert.equal(inactive.controller.getSnapshot().imageErrors.length, 2);
  inactive.controller.choose(file());
  await inactive.controller.saveOrder();
  assert.equal(inactive.writes.length, 0);
  inactive.controller.confirmDelete(ids[0]!);
  assert.equal(await inactive.controller.remove(), true);
  inactive.controller.dispose();
  const expired = setup({ identity: { ...identity, mfa: { ...identity.mfa, freshUntil: '2020-01-01T00:00:00Z' } } });
  await expired.controller.load();
  expired.controller.confirmDelete(ids[0]!);
  assert.equal(await expired.controller.remove(), false);
  assert.equal(expired.writes.length, 0);
  expired.controller.dispose();
});

test('F21 actor 변경과 dispose는 요청취소·선택/확인/파일/URL 폐기 및 늦은응답 무시', async () => {
  const { controller, session } = setup();
  await controller.load();
  const urls = Object.values(controller.getSnapshot().urls);
  controller.choose(file());
  urls.push(controller.getSnapshot().preview!);
  controller.confirmDelete(ids[0]!);
  session.acceptAuth({ ...identity, user: { ...identity.user, id: 'other-synthetic' } });
  assert.equal(controller.getSnapshot().photos, null);
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().file, null);
  assert.equal(controller.getSnapshot().deleting, null);
  for (const url of urls) await assert.rejects(fetch(url));
  controller.dispose();
  const resolvers: ((response: Response) => void)[] = [];
  let signal: AbortSignal | null | undefined;
  const delayed = new PhotosController(session, space, true, true, () => {}, async (_path, init) => {
    signal = init.signal;
    return new Promise<Response>((done) => { resolvers.push(done); });
  });
  const pending = delayed.load();
  delayed.dispose();
  assert.equal(signal?.aborted, true);
  resolvers[0]!(Response.json({ photos: [photo()], spaceVersion: 1 }));
  resolvers[1]!(Response.json({ space }));
  await pending;
  assert.equal(delayed.getSnapshot().photos, null);
});
