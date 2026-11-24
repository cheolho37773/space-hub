import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import {
  BuildingsController, buildingFieldsError, buildingReasonError, buildingQueryError,
  canReadBuildings, parseBuilding,
} from '../src/features/buildings/buildings.ts';
import type { ManagedBuilding } from '../src/features/buildings/buildings.ts';

const building: ManagedBuilding = {
  id: '11111111-1111-4111-8111-111111111111', name: '합성 건물', address: null,
  locationGuide: null, timeZone: 'Asia/Seoul', status: 'ACTIVE', version: 1,
  createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};
const auth: AuthState = {
  user: { id: 'synthetic-admin', name: '합성 운영자', email: 'admin@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'GOOGLE_TOTP', authenticationMethod: 'GOOGLE',
  loginMethods: { password: true, google: true }, passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
const fields = { name: building.name, address: '', locationGuide: '' };
function session(value = auth) {
  const controller = new SessionController(async () => Response.json(value));
  controller.acceptAuth(value);
  return controller;
}
function detail(value = building) {
  return Response.json({ building: value, reservationImpact: { state: 'NOT_IMPLEMENTED' } });
}
function list(value = building) {
  return Response.json({ items: [value], nextCursor: null });
}

test('F18 public decoder excludes management data; access denies restricted sessions and unverified management', () => {
  const { status, version, createdAt, updatedAt, ...publicBuilding } = building;
  assert.deepEqual(parseBuilding(publicBuilding), publicBuilding);
  assert.throws(() => parseBuilding(building));
  assert.throws(() => parseBuilding({ ...publicBuilding, timeZone: 'UTC' }));
  assert.equal(canReadBuildings(auth, true), true);
  assert.equal(canReadBuildings({ ...auth, assurance: 'RECOVERY_ONLY' }), false);
  assert.equal(canReadBuildings({ ...auth, access: 'PASSWORD_CHANGE_ONLY' }), false);
  assert.equal(canReadBuildings({ ...auth, access: 'SELF_ONLY' }), false);
  assert.equal(canReadBuildings({ ...auth, mfa: { ...auth.mfa, verified: false } }, true), false);
});

test('F18 limits count Unicode codepoints and preserve permitted multiline controls', () => {
  assert.equal(buildingFieldsError({ name: '😀'.repeat(100), address: '😀'.repeat(300), locationGuide: '😀'.repeat(1000) }), null);
  assert.ok(buildingFieldsError({ ...fields, name: '😀'.repeat(101) }));
  assert.ok(buildingFieldsError({ ...fields, address: '😀'.repeat(301) }));
  assert.ok(buildingFieldsError({ ...fields, locationGuide: '😀'.repeat(1001) }));
  assert.equal(buildingFieldsError({ ...fields, locationGuide: '\t안내\r\n다음 줄' }), null);
  assert.ok(buildingFieldsError({ ...fields, name: '\t이름' }));
  assert.equal(buildingReasonError('😀'.repeat(500)), null);
  assert.ok(buildingReasonError('😀'.repeat(501)));
  assert.equal(buildingReasonError('이유\r\n\t추가'), null);
  assert.equal(buildingQueryError('%_\\😀'), null);
  assert.ok(buildingQueryError('😀'.repeat(101)));
});

test('F18 expired RECENT proof still permits management reads/history but blocks every write', async () => {
  const stale = session({ ...auth, mfa: { ...auth.mfa, freshUntil: '2020-01-01T00:00:00Z' } });
  const paths: string[] = [];
  const controller = new BuildingsController(stale, true, async (path, init) => {
    assert.equal(init.method, 'GET');
    paths.push(path);
    if (path.includes('/events?')) return Response.json({ items: [], nextCursor: null });
    return path.includes(building.id) ? detail() : list();
  });
  await controller.search();
  await controller.select(building.id);
  assert.equal(paths.some((path) => path.includes('/events')), false);
  await controller.history();
  assert.equal(controller.getSnapshot().history?.items.length, 0);
  assert.equal(await controller.save(fields), false);
  assert.equal(await controller.save(fields, true), false);
  assert.equal(await controller.transition('중지 사유'), false);
  assert.equal(paths.length, 3);
  controller.dispose();
});

test('F18 create accepts only 201, PATCH exact fields/version and status transitions always include reason without retry', async () => {
  let latest = building;
  const writes: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const controller = new BuildingsController(session(), true, async (path, init) => {
    if (init.method !== 'GET') {
      const body = JSON.parse(String(init.body));
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
      writes.push({ method: init.method!, path, body });
      const create = path === '/api/admin/buildings';
      if (!create) latest = { ...latest, version: latest.version + 1 };
      if (path.endsWith('/deactivate')) latest = { ...latest, status: 'INACTIVE' };
      if (path.endsWith('/reactivate')) latest = { ...latest, status: 'ACTIVE' };
      return Response.json({ building: latest }, { status: create ? 201 : 200 });
    }
    return path.includes(building.id) ? detail(latest) : list(latest);
  });
  assert.equal(await controller.save(fields, true), true);
  assert.deepEqual(writes[0]!.body, { name: building.name, address: null, locationGuide: null });
  assert.equal(await controller.save(fields), true);
  assert.deepEqual(writes[1]!.body, { name: building.name, address: null, locationGuide: null, expectedVersion: 1 });
  assert.equal(await controller.transition(''), false);
  assert.equal(await controller.transition(' 사유 '), true);
  assert.deepEqual(writes[2]!.body, { expectedVersion: 2, reason: '사유' });
  assert.equal(await controller.transition('복구 사유'), true);
  assert.deepEqual(writes[3]!.body, { expectedVersion: 3, reason: '복구 사유' });
  assert.equal(writes.length, 4);
  controller.dispose();
});

test('F18 stale no-op conflict fetches latest detail/list without replay; ambiguous write blocks further writes', async () => {
  let writes = 0;
  let uncertain = false;
  const controller = new BuildingsController(session(), true, async (path, init) => {
    if (init.method !== 'GET') {
      ++writes;
      return uncertain
        ? Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 })
        : Response.json({ error: { code: 'BUILDING_VERSION_CONFLICT' } }, { status: 409 });
    }
    return path.includes(building.id) ? detail({ ...building, version: 2 }) : list();
  });
  await controller.select(building.id);
  assert.equal(await controller.save(fields), false);
  assert.equal((controller.getSnapshot().selected as ManagedBuilding).version, 2);
  assert.match(controller.getSnapshot().message, /다른 작업/);
  assert.equal(writes, 1);
  uncertain = true;
  assert.equal(await controller.transition('사유'), false);
  assert.equal(controller.getSnapshot().uncertain, true);
  await controller.transition('사유');
  assert.equal(writes, 2);
  await controller.select(building.id);
  assert.equal(controller.getSnapshot().uncertain, false);
  controller.dispose();
});

test('F18 search treats wildcard characters literally and public requests cannot request inactive status', async () => {
  const member = { ...auth, user: { ...auth.user!, role: 'MEMBER' as const }, assurance: 'GOOGLE_ONLY' as const,
    mfa: { ...auth.mfa, required: false, verified: false, factorState: 'NONE' as const, freshUntil: null } };
  const controller = new BuildingsController(session(member), false, async (path, init) => {
    const url = new URL(path, 'http://synthetic.invalid');
    assert.equal(url.pathname, '/api/buildings');
    assert.equal(url.searchParams.get('q'), '%_\\');
    assert.equal(url.searchParams.has('status'), false);
    assert.equal(init.body, undefined);
    return Response.json({ items: [], nextCursor: null });
  });
  await controller.search({ q: '%_\\', status: 'INACTIVE' });
  assert.equal(controller.getSnapshot().list?.items.length, 0);
  controller.dispose();
});

test('F18 identity generation aborts pending history and discards late result/cached management state', async () => {
  const identity = session();
  let resolve!: (value: Response) => void;
  const signals: AbortSignal[] = [];
  const controller = new BuildingsController(identity, true, async (path, init) => {
    if (path.includes('/events?')) {
      signals.push(init.signal!);
      return new Promise<Response>((done) => { resolve = done; });
    }
    return detail();
  });
  await controller.select(building.id);
  const pending = controller.history();
  identity.acceptAuth({ ...auth, user: { ...auth.user!, id: 'other-synthetic' } });
  assert.equal(signals[0]!.aborted, true);
  resolve(Response.json({ items: [], nextCursor: null }));
  await pending;
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().history, null);
  controller.dispose();
});

test('F18 history refresh clears its prior error and distinguishes empty result without automatic retry', async () => {
  let attempts = 0;
  const controller = new BuildingsController(session(), true, async (path) => {
    if (!path.includes('/events?')) return detail();
    ++attempts;
    return attempts === 1
      ? Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 })
      : Response.json({ items: [], nextCursor: null });
  });
  await controller.select(building.id);
  await controller.history();
  assert.equal(attempts, 1);
  assert.equal(controller.getSnapshot().history, null);
  assert.ok(controller.getSnapshot().historyMessage);
  await controller.history();
  assert.equal(attempts, 2);
  assert.equal(controller.getSnapshot().historyMessage, '');
  assert.deepEqual(controller.getSnapshot().history?.items, []);
  controller.dispose();
});

test('F18 invalid create success status is uncertain and is never retried automatically', async () => {
  let writes = 0;
  const controller = new BuildingsController(session(), true, async () => {
    ++writes;
    return Response.json({ building });
  });
  assert.equal(await controller.save(fields, true), false);
  assert.equal(controller.getSnapshot().uncertain, true);
  await controller.save(fields, true);
  assert.equal(writes, 1);
  controller.dispose();
});
