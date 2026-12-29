import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { SpacesController, amenityNames, parseAmenities, parseSpace, spaceFieldsError } from '../src/features/buildings/spaces.ts';
import type { Amenity, ManagedSpace, SpaceFields } from '../src/features/buildings/spaces.ts';
import { DeletionController, parseDeletionPreview } from '../src/features/buildings/deletion.ts';
import type { DeletionTarget } from '../src/features/buildings/deletion.ts';
import type { ManagedBuilding } from '../src/features/buildings/buildings.ts';
import { BuildingsController } from '../src/features/buildings/buildings.ts';

const building: ManagedBuilding = {
  id: '11111111-1111-4111-8111-111111111111', name: '합성 건물', address: null, locationGuide: null,
  timeZone: 'Asia/Seoul', status: 'ACTIVE', version: 1, createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};
const floor = { status: 'ACTIVE' as const, version: 1, createdAt: building.createdAt, updatedAt: building.updatedAt, id: '22222222-2222-4222-8222-222222222222', buildingId: building.id, name: 'B1', sortOrder: 0 };
const options: Amenity[] = Object.entries(amenityNames).map(([code, name], index) => ({
  id: `33333333-3333-4333-8333-00000000000${index}`, code: code as Amenity['code'], name,
}));
const catalog = { items: options.map((item, sortOrder) => ({ ...item, sortOrder })) };
const space: ManagedSpace = {
  id: '44444444-4444-4444-8444-444444444444', buildingId: building.id, floorId: floor.id,
  name: '합성 상담실', type: 'CONSULTATION_ROOM', capacity: 2, guide: null, amenities: [options[0]!],
  status: 'ACTIVE', version: 1, createdAt: building.createdAt, updatedAt: building.updatedAt,
};
const fields: SpaceFields = { name: space.name, type: space.type, capacity: '2', guide: '', amenityIds: [options[0]!.id] };
const auth: AuthState = {
  user: { id: 'synthetic-admin', name: '합성 운영자', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'GOOGLE_TOTP', authenticationMethod: 'GOOGLE', loginMethods: { password: true, google: true },
  passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
function session(value = auth) {
  const controller = new SessionController();
  controller.acceptAuth(value);
  return controller;
}
const target: DeletionTarget = { kind: 'BUILDING', id: building.id, name: building.name, version: 1 };
function preview(value = target) {
  return {
    target: value,
    impact: { buildings: value.kind === 'BUILDING' ? 1 : 0, floors: value.kind === 'FLOOR' ? 1 : 0,
      spaces: 0, spaceAmenityLinks: 0, reservations: 0, spaceBlocks: 0, reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0, spacePhotos: 0, operatingPolicies: 0, operatingWindows: 0, operatingClosures: 0, operatingPolicyEvents: 0, buildingEvents: value.kind === 'BUILDING' ? 1 : 0,
      floorEvents: value.kind === 'FLOOR' ? 1 : 0, spaceEvents: 0, hasRelatedData: true },
    confirmationToken: 'synthetic-memory-token', expiresAt: '2030-01-01T00:05:00Z',
  };
}

test('F20 일반/관리 DTO·부모관계·공통4설비와 Unicode 입력 경계를 엄격히 구분한다', () => {
  const { status, version, createdAt, updatedAt, ...publicSpace } = space;
  assert.deepEqual(parseSpace(publicSpace, building.id, floor.id), publicSpace);
  assert.throws(() => parseSpace(space, building.id, floor.id));
  assert.throws(() => parseSpace(publicSpace, building.id, building.id));
  assert.throws(() => parseSpace({ ...space, nameKey: 'private' }, building.id, floor.id, true));
  assert.equal(parseAmenities(catalog).length, 4);
  assert.throws(() => parseAmenities({ items: catalog.items.slice(0, 3) }));
  assert.throws(() => parseAmenities({ items: [...catalog.items.slice(0, 3), catalog.items[0]] }));
  assert.equal(spaceFieldsError({ ...fields, name: '😀'.repeat(100), guide: '😀'.repeat(1000), capacity: '1000' }), null);
  for (const patch of [{ name: '😀'.repeat(101) }, { capacity: '0' }, { capacity: '1001' },
    { guide: '😀'.repeat(1001) }, { amenityIds: [options[0]!.id, options[0]!.id] }]) {
    assert.ok(spaceFieldsError({ ...fields, ...patch }));
  }
  assert.equal(spaceFieldsError({ ...fields, guide: '줄\n\t안내' }), null);
});

test('F20 exact 생성201/PATCH200·설비만 수정·상태 양방향 사유/버전과 첫 페이지 재조회를 보존한다', async () => {
  let latest = space;
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const controller = new SpacesController(session(), building, floor, true, async (path, init) => {
    if (path === '/api/amenities') return Response.json(catalog);
    if (init.method !== 'GET') {
      const body = JSON.parse(String(init.body));
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
      writes.push({ path, body });
      if (init.method === 'PATCH') latest = { ...latest, amenities: [options[1]!], version: latest.version + 1 };
      if (path.endsWith('/deactivate')) latest = { ...latest, status: 'INACTIVE', version: latest.version + 1 };
      if (path.endsWith('/reactivate')) latest = { ...latest, status: 'ACTIVE', version: latest.version + 1 };
      return Response.json({ space: latest }, { status: path.endsWith('/spaces') ? 201 : 200 });
    }
    return path.includes(`/${space.id}`) ? Response.json({ space: latest }) : Response.json({ items: [latest], nextCursor: null });
  });
  await controller.load();
  assert.equal(await controller.save(fields), true);
  assert.deepEqual(writes[0]!.body, { name: space.name, type: space.type, capacity: 2, guide: null, amenityIds: fields.amenityIds });
  await controller.select(space.id);
  assert.equal(await controller.save({ ...fields, amenityIds: [options[1]!.id] }, space), true);
  assert.deepEqual(Object.keys(writes[1]!.body).sort(), ['amenityIds', 'capacity', 'expectedVersion', 'guide', 'name', 'type']);
  assert.equal(writes[1]!.body.expectedVersion, 1);
  await controller.select(space.id);
  assert.equal(await controller.transition('😀'.repeat(501)), false);
  assert.equal(await controller.transition('😀'.repeat(500)), true);
  assert.equal(writes[2]!.body.expectedVersion, 2);
  await controller.select(space.id);
  assert.equal(await controller.transition('복구'), true);
  assert.equal(writes[3]!.body.expectedVersion, 3);
  assert.equal(building.version, 1);
  controller.dispose();
});

test('F20 관리 읽기는 inactive/만료 fresh에 허용되고 공간 쓰기만 차단한다', async () => {
  for (const [identity, parent] of [
    [auth, { ...building, status: 'INACTIVE' as const }],
    [{ ...auth, mfa: { ...auth.mfa, freshUntil: '2020-01-01T00:00:00Z' } }, building],
  ] as const) {
    let writes = 0;
    const controller = new SpacesController(session(identity), parent, floor, true, async (path, init) => {
      if (init.method !== 'GET') ++writes;
      return Response.json(path === '/api/amenities' ? catalog : { items: [space], nextCursor: null });
    });
    await controller.load();
    assert.equal(controller.getSnapshot().items?.length, 1);
    assert.equal(await controller.save(fields), false);
    assert.equal(writes, 0);
    controller.dispose();
  }
});

test('F20 일반 GET은 관리 필터/설비 원본 요청0·signed cursor만 전달하고 쓰기는 없다', async () => {
  const identity: AuthState = {
    ...auth, user: { ...auth.user!, role: 'MEMBER' }, assurance: 'GOOGLE_ONLY',
    mfa: { ...auth.mfa, required: false, verified: false, factorState: 'NONE', freshUntil: null },
  };
  const { status, version, createdAt, updatedAt, ...publicSpace } = space;
  let reads = 0;
  const controller = new SpacesController(session(identity), building, floor, false, async (path, init) => {
    ++reads;
    const url = new URL(path, 'http://synthetic.invalid');
    assert.equal(url.pathname, `/api/buildings/${building.id}/floors/${floor.id}/spaces`);
    assert.equal(url.searchParams.has('status'), false);
    assert.equal(init.body, undefined);
    if (reads === 2) assert.equal(url.searchParams.get('cursor'), 'signed+/opaque');
    return Response.json({ items: [publicSpace], nextCursor: reads === 1 ? 'signed+/opaque' : null });
  });
  await controller.load('INACTIVE');
  await controller.load('ACTIVE', true);
  assert.equal(await controller.save(fields), false);
  assert.equal(reads, 2);
  controller.dispose();
});

test('F20 충돌/응답유실 뒤 공간 쓰기 재전송0·부모 상태 충돌은 단순 공간 재조회로 풀리지 않는다', async () => {
  for (const [status, code] of [[409, 'SPACE_NAME_CONFLICT'], [409, 'SPACE_VERSION_CONFLICT'], [503, 'SERVICE_NOT_READY'], [409, 'BUILDING_STATE_CONFLICT']] as const) {
    let writes = 0;
    const controller = new SpacesController(session(), building, floor, true, async (path, init) => {
      if (path === '/api/amenities') return Response.json(catalog);
      if (init.method === 'GET') return Response.json({ items: [space], nextCursor: null });
      ++writes;
      return Response.json({ error: { code } }, { status });
    });
    await controller.load();
    await controller.save(fields);
    assert.equal(controller.getSnapshot().blocked, true);
    await controller.save(fields);
    assert.equal(writes, 1);
    await controller.load();
    assert.equal(controller.getSnapshot().blocked, false);
    if (code === 'BUILDING_STATE_CONFLICT') {
      await controller.save(fields);
      assert.equal(writes, 1);
    }
    controller.dispose();
  }
});

test('F20 preview 정확4/9필드·자신1건·생성이력 관련flag·타대상·불명확0건을 검사한다', () => {
  const value = preview();
  assert.equal(parseDeletionPreview(value, 'BUILDING', building.id).impact.hasRelatedData, true);
  for (const patch of [
    { impact: { ...value.impact, hasRelatedData: false } },
    { impact: { ...value.impact, buildings: 0 } },
    { impact: { ...value.impact, spaces: -1 } },
    { impact: { ...value.impact, reservationSubjects: 0 } },
    { target: { ...value.target, kind: 'FLOOR' } },
    { target: { ...value.target, id: floor.id } },
    { confirmationToken: '' },
  ]) assert.throws(() => parseDeletionPreview({ ...value, ...patch }, 'BUILDING', building.id));
});

test('F20 취소/해제는 DELETE0·명시 최종 DELETE exact body1/204 JSON0이며 inactive 층도 삭제 가능하다', async () => {
  const scope: DeletionTarget = { kind: 'FLOOR', id: floor.id, name: floor.name, version: 1 };
  let deletes = 0;
  const transport: AuthTransport = async (path, init) => {
    assert.ok(path.startsWith(`/api/admin/buildings/${building.id}/floors/${floor.id}`));
    if (init.method === 'GET') return Response.json(preview(scope));
    ++deletes;
    assert.equal(init.method, 'DELETE');
    assert.deepEqual(JSON.parse(String(init.body)), { confirmationToken: 'synthetic-memory-token' });
    assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
    const response = new Response(null, { status: 204 });
    response.json = async () => { throw new Error('204 must not be parsed'); };
    return response;
  };
  const cancelled = new DeletionController(session(), building.id, scope, transport);
  await cancelled.preview();
  cancelled.dispose();
  assert.equal(deletes, 0);
  const confirmed = new DeletionController(session(), building.id, scope, transport);
  assert.equal(await confirmed.confirm(), false);
  await confirmed.preview();
  assert.equal(await confirmed.confirm(), true);
  assert.equal(await confirmed.confirm(), false);
  assert.equal(confirmed.getSnapshot().preview, null);
  assert.equal(deletes, 1);
  confirmed.dispose();
});

test('F20 stale/만료·응답유실 삭제는 token폐기/자동재전송0·새preview도 새확정이 필요하다', async () => {
  for (const [status, code] of [[409, 'DELETE_PREVIEW_STALE'], [503, 'SERVICE_NOT_READY']] as const) {
    let reads = 0;
    let deletes = 0;
    const controller = new DeletionController(session(), building.id, target, async (_path, init) => {
      if (init.method === 'GET') { ++reads; return Response.json(preview()); }
      ++deletes;
      return Response.json({ error: { code } }, { status });
    });
    await controller.preview();
    assert.equal(await controller.confirm(), false);
    assert.equal(controller.getSnapshot().preview, null);
    assert.equal(await controller.confirm(), false);
    assert.equal(deletes, 1);
    await controller.preview();
    assert.equal(reads, status === 409 ? 2 : 1);
    assert.equal(deletes, 1);
    controller.dispose();
  }
  const expired = new DeletionController(session(), building.id, target, async () => Response.json({ ...preview(), expiresAt: '2020-01-01T00:00:00Z' }));
  await expired.preview();
  assert.equal(await expired.confirm(), false);
  expired.dispose();
  const oldMfa = session({ ...auth, mfa: { ...auth.mfa, freshUntil: '2020-01-01T00:00:00Z' } });
  const readOnly = new DeletionController(oldMfa, building.id, target, async () => Response.json(preview()));
  await readOnly.preview();
  assert.ok(readOnly.getSnapshot().preview);
  assert.equal(await readOnly.confirm(), false);
  readOnly.dispose();
});

test('F20 계정/부모 해제는 공간·preview 후기응답을 버리고 token을 남기지 않는다', async () => {
  const identity = session();
  let resolve!: (value: Response) => void;
  const signals: AbortSignal[] = [];
  const deletion = new DeletionController(identity, building.id, target, async (_path, init) => {
    signals.push(init.signal!);
    return new Promise<Response>((done) => { resolve = done; });
  });
  const pending = deletion.preview();
  identity.acceptAuth({ ...auth, user: { ...auth.user!, id: 'other-synthetic' } });
  assert.equal(signals[0]!.aborted, true);
  resolve(Response.json(preview()));
  await pending;
  assert.equal(deletion.getSnapshot().preview, null);
  deletion.dispose();
  let finish!: (value: Response) => void;
  const spaces = new SpacesController(session(), building, floor, false, async () => new Promise<Response>((done) => { finish = done; }));
  const reading = spaces.load();
  spaces.dispose();
  const { status, version, createdAt, updatedAt, ...publicSpace } = space;
  finish(Response.json({ items: [publicSpace], nextCursor: null }));
  await reading;
  assert.equal(spaces.getSnapshot().items, null);
});

test('F20 폼/평문/삭제summary는 서버소유·token·예약PII를 노출하지 않고 현행5/4탭을 연결한다', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/f20/ssr',
    server: { middlewareMode: true, ws: false, watch: null } });
  const parent = new BuildingsController(session(), true);
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/SpacePages.tsx') as typeof import('../src/features/buildings/SpacePages.tsx');
    const deletion = await vite.ssrLoadModule('/src/features/buildings/DeletionDialog.tsx') as typeof import('../src/features/buildings/DeletionDialog.tsx');
    const pages = await vite.ssrLoadModule('/src/features/buildings/BuildingPages.tsx') as typeof import('../src/features/buildings/BuildingPages.tsx');
    const form = renderToStaticMarkup(createElement(ui.SpaceForm, {
      floor, amenities: options, busy: false, blocked: false, onSave: async () => {}, onCancel: () => {},
    }));
    assert.equal((form.match(/type="checkbox"/g) || []).length, 4);
    for (const name of ['spaceName', 'type', 'capacity', 'guide', 'amenityIds']) assert.ok(form.includes(`name="${name}"`));
    assert.doesNotMatch(form, /name="(?:floorId|buildingId|status|version|expectedVersion)"|maxLength|maxlength/);
    const info = renderToStaticMarkup(createElement(ui.SpaceInformation, { space: { ...space, name: '<img src=x>', guide: '<script>test</script>' }, admin: false }));
    assert.match(info, /&lt;script/);
    assert.doesNotMatch(info, /<img|<script|version|운영 상태|참석자|예약 수/);
    const summary = renderToStaticMarkup(createElement(deletion.DeletionSummary, { preview: preview() }));
    assert.equal((summary.match(/<dt>/g) || []).length, 18);
    assert.match(summary, /공간 사진/);
    assert.match(summary, /예약/);
    assert.match(summary, /이용 제한/);
    assert.match(summary, /물리 파일 정리는 지연될 수 있습니다/);
    assert.match(summary, /관련 데이터가 있습니다/);
    assert.doesNotMatch(summary, /synthetic-memory-token|confirmationToken|version/);
    const floorsUi = await vite.ssrLoadModule('/src/features/buildings/FloorPages.tsx') as typeof import('../src/features/buildings/FloorPages.tsx');
    const inactiveRow = renderToStaticMarkup(createElement(floorsUi.FloorItem, {
      floor, admin: true, writable: false, busy: false, onEdit: () => {}, onDelete: () => {},
    }));
    assert.doesNotMatch(inactiveRow, /층 삭제|account-menu/);

    const { AuthProvider } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx') as typeof import('../src/features/auth/AuthProvider.tsx');
    const managed = renderToStaticMarkup(createElement(AuthProvider, null, createElement(pages.ManagedBuildingDetail, { building, controller: parent, writable: true, view: parent.getSnapshot() })));
    const general = renderToStaticMarkup(createElement(AuthProvider, null, createElement(pages.PublicBuildingDetail, { building })));
    assert.equal((managed.match(/role="tab"/g) || []).length, 5);
    assert.equal((general.match(/role="tab"/g) || []).length, 4);
    assert.match(managed, /운영 시간·휴무/);
    assert.match(general, /운영 시간·휴무/);
    assert.doesNotMatch(managed, /<dialog|name="spaceName"/);
  } finally {
    parent.dispose();
    await vite.close();
  }
});


test('UI04 선택 해제는 목록/층/필터를 유지하고 진행 중 단건과 이전 계정 응답을 폐기한다', async () => {
  const identity = session();
  let finish: ((response: Response) => void) | undefined;
  let signal: AbortSignal | null | undefined;
  let hold = false;
  const controller = new SpacesController(identity, building, floor, true, async (path, init) => {
    if (path === '/api/amenities') {
      return Response.json(catalog);
    }
    if (path.endsWith(`/${space.id}`)) {
      if (hold) {
        signal = init.signal;
        return new Promise<Response>((resolve) => { finish = resolve; });
      }
      return Response.json({ space: { ...space, name: '최신 공간', version: 2 } });
    }
    return Response.json({ items: [space], nextCursor: null });
  });
  await controller.load();
  await controller.select(space.id);
  assert.equal(controller.getSnapshot().items?.[0]?.name, '최신 공간');
  const before = controller.getSnapshot();
  controller.deselect();
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().items, before.items);
  assert.equal(controller.getSnapshot().floor, before.floor);
  assert.equal(controller.getSnapshot().status, before.status);

  hold = true;
  const pending = controller.select(space.id);
  assert.equal(controller.getSnapshot().busy, true);
  controller.deselect();
  assert.equal(signal?.aborted, true);
  finish!(Response.json({ space }));
  await pending;
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().busy, false);
  assert.equal(controller.getSnapshot().items, before.items);

  const late = controller.select(space.id);
  identity.acceptAuth({ ...auth, user: { ...auth.user!, id: 'another-synthetic-actor' } });
  finish!(Response.json({ space }));
  await late;
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().items, null);
  controller.dispose();
});
