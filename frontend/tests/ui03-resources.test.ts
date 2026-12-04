import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { BuildingsController } from '../src/features/buildings/buildings.ts';
import type { ManagedBuilding } from '../src/features/buildings/buildings.ts';
import { FloorsController, parseFloor } from '../src/features/buildings/floors.ts';
import type { ManagedFloor } from '../src/features/buildings/floors.ts';
import { SpacesController, amenityNames } from '../src/features/buildings/spaces.ts';
import type { Amenity, ManagedSpace } from '../src/features/buildings/spaces.ts';
import { ActivationController, parseActivationPreview } from '../src/features/buildings/activation.ts';
import type { ActivationTarget } from '../src/features/buildings/activation.ts';
import { DeletionController, parseDeletionPreview } from '../src/features/buildings/deletion.ts';

const building: ManagedBuilding = {
  id: '11111111-1111-4111-8111-111111111111', name: '합성 건물', address: null, locationGuide: '합성 안내',
  status: 'ACTIVE', timeZone: 'Asia/Seoul', version: 1, createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};
const floor: ManagedFloor = {
  id: '22222222-2222-4222-8222-222222222222', buildingId: building.id, name: 'B1', sortOrder: 0,
  status: 'ACTIVE', version: 1, createdAt: building.createdAt, updatedAt: building.updatedAt,
};
const other: ManagedFloor = { ...floor, id: '33333333-3333-4333-8333-333333333333', name: '다른 층', sortOrder: 1 };
const amenities = Object.entries(amenityNames).map(([code, name], index) => ({
  id: `44444444-4444-4444-8444-00000000000${index}`, code: code as Amenity['code'], name, sortOrder: index,
}));
const space: ManagedSpace = {
  id: '55555555-5555-4555-8555-555555555555', buildingId: building.id, floorId: floor.id, name: '합성 회의실',
  type: 'MEETING_ROOM', capacity: 4, guide: null, amenities: [], status: 'INACTIVE', version: 1,
  createdAt: building.createdAt, updatedAt: building.updatedAt,
};
const auth: AuthState = {
  user: { id: 'synthetic-admin', name: '합성 운영자', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'GOOGLE_TOTP', authenticationMethod: 'GOOGLE', loginMethods: { password: true, google: true },
  passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
function session(value = auth) {
  const result = new SessionController();
  result.acceptAuth(value);
  return result;
}
function activation(target: ActivationTarget, reason = '합성 사유') {
  return {
    target, reason, impact: { floorsToActivate: target.kind === 'BUILDING' ? 1 : 0, spacesToActivate: 2,
      floorsAlreadyActive: target.kind === 'BUILDING' ? 3 : 0, spacesAlreadyActive: 1 },
    confirmationToken: 'synthetic-activation-token', expiresAt: '2030-01-01T00:05:00Z',
  };
}
const target: ActivationTarget = { kind: 'BUILDING', id: building.id, name: building.name, version: 1 };

test('UI03 Floor 일반 DTO는 그대로이고 관리 status는 필수 enum이다', () => {
  const { status, version, createdAt, updatedAt, ...publicFloor } = floor;
  assert.deepEqual(parseFloor(publicFloor, building.id), publicFloor);
  assert.equal((parseFloor(floor, building.id, true) as ManagedFloor).status, 'ACTIVE');
  assert.throws(() => parseFloor(floor, building.id));
  for (const status of [undefined, null, 'UNKNOWN']) assert.throws(() => parseFloor({ ...floor, status }, building.id, true));
});

test('UI03 층 상세/양방향 전이는 버전·사유/층만 활성화 응답을 사용하고 bulk를 자동 호출하지 않는다', async () => {
  let latest = floor;
  const writes: { path: string; body: unknown }[] = [];
  const controller = new FloorsController(session(), building, true, async (path, init) => {
    if (init.method === 'POST') {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      latest = { ...latest, status: path.endsWith('/deactivate') ? 'INACTIVE' : 'ACTIVE', version: latest.version + 1 };
      return Response.json({ floor: latest });
    }
    return path.includes('?') ? Response.json({ items: [latest], nextCursor: null }) : Response.json({ floor: latest });
  });
  await controller.load();
  latest = { ...floor, name: '최신 층', version: 2 };
  await controller.select(floor.id);
  assert.equal(controller.getSnapshot().selected?.id, floor.id);
  assert.equal(controller.getSnapshot().page?.items[0]?.name, '최신 층');
  assert.equal((controller.getSnapshot().page?.items[0] as ManagedFloor).version, 2);
  assert.equal(await controller.transition('중지'), true);
  assert.equal(controller.getSnapshot().selected, null);
  await controller.select(floor.id);
  assert.equal(await controller.transition('활성화'), true);
  assert.deepEqual(writes[0]!.body, { expectedVersion: 2, reason: '중지' });
  assert.deepEqual(writes[1]!.body, { expectedVersion: 3, reason: '활성화' });
  assert.equal(writes.some((item) => item.path.includes('descendants')), false);
  assert.equal(building.version, 1);
  controller.dispose();
});

test('UI03 단일 refresh는 부모/첫층페이지/페이지밖 선택층/공간첫페이지를 한 generation에서 읽고 함께 취소하며 필터·유효 선택을 유지한다', async () => {
  const signals: AbortSignal[] = [];
  const parents: ManagedBuilding[] = [];
  const controller = new SpacesController(session(), building, null, true, async (path, init) => {
    signals.push(init.signal!);
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    if (path === '/api/amenities') return Response.json({ items: amenities });
    if (path.includes('/spaces?')) {
      const url = new URL(path, 'http://synthetic.invalid');
      assert.equal(url.searchParams.get('status'), 'INACTIVE');
      assert.equal(url.searchParams.has('cursor'), false);
      return Response.json({ items: [space], nextCursor: 'new-space-cursor' });
    }
    if (path.includes(`/floors/${floor.id}`)) return Response.json({ floor });
    if (path.includes('/floors?')) return Response.json({ items: [other], nextCursor: 'first-floor-cursor' });
    return Response.json({ building: { ...building, name: '최신 부모', version: 2 } });
  }, (value) => parents.push(value as ManagedBuilding));
  await controller.refresh(floor.id, 'INACTIVE');
  assert.equal(signals.every((signal) => !signal.aborted), true);
  assert.equal(signals.length, 5);
  assert.equal(controller.getSnapshot().floor?.id, floor.id);
  assert.equal(controller.getSnapshot().floors?.items.some((item) => item.id === floor.id), false);
  assert.equal(controller.getSnapshot().items?.[0]?.id, space.id);
  assert.equal(controller.getSnapshot().status, 'INACTIVE');
  assert.equal(controller.getSnapshot().nextCursor, 'new-space-cursor');
  assert.equal(parents[0]?.name, '최신 부모');
  controller.dispose();
  assert.equal(signals.every((signal) => signal.aborted), true);
});

test('UI03 selected floor404는 선택/공간/cursor를 비우고 부분조회실패는 전체성공이나 쓰기허용으로 표시하지 않는다', async () => {
  for (const failure of ['floor404', 'floorList503', 'spaces503']) {
    let callbacks = 0;
    const controller = new SpacesController(session(), building, floor, true, async (path) => {
      if (path === '/api/amenities') return Response.json({ items: amenities });
      if (path.includes('/spaces?')) return failure === 'spaces503'
        ? Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 }) : Response.json({ items: [space], nextCursor: null });
      if (path.includes('/floors?')) return failure === 'floorList503'
        ? Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 }) : Response.json({ items: [other], nextCursor: null });
      if (path.includes(`/floors/${floor.id}`)) return Response.json(failure === 'floor404' ? { error: { code: 'FLOOR_NOT_FOUND' } } : { floor }, { status: failure === 'floor404' ? 404 : 200 });
      return Response.json({ building });
    }, () => { ++callbacks; });
    await controller.refresh();
    const result = controller.getSnapshot();
    assert.equal(result.floor, null);
    assert.equal(result.items, null);
    assert.equal(result.nextCursor, null);
    if (failure === 'floor404') {
      assert.equal(result.blocked, false);
      assert.equal(callbacks, 1);
      assert.match(result.message, /선택과 공간 목록을 비웠습니다/);
    } else {
      assert.equal(result.blocked, true);
      assert.equal(callbacks, 0);
      assert.match(result.message, /완료되지 않았습니다/);
    }
    controller.dispose();
  }
});

test('UI03 parent404와 actor 전환은 선택·후기 refresh callback을 폐기한다', async () => {
  let missing = 0;
  const absent = new SpacesController(session(), building, null, true, async (path) => path === '/api/amenities'
    ? Response.json({ items: amenities }) : Response.json({ error: { code: 'BUILDING_NOT_FOUND' } }, { status: 404 }), undefined, () => { ++missing; });
  await absent.refresh();
  assert.equal(missing, 1);
  assert.equal(absent.getSnapshot().floor, null);
  absent.dispose();
  const actor = session();
  let resolve!: (response: Response) => void;
  let parents = 0;
  const signals: AbortSignal[] = [];
  const held = new SpacesController(actor, building, null, true, async (path, init) => {
    signals.push(init.signal!);
    if (path === '/api/amenities') return Response.json({ items: amenities });
    if (path.includes('/floors?')) return Response.json({ items: [floor], nextCursor: null });
    return new Promise<Response>((done) => { resolve = done; });
  }, () => { ++parents; });
  const pending = held.refresh();
  actor.acceptAuth({ ...auth, user: { ...auth.user!, id: 'another-synthetic' } });
  assert.equal(signals[0]!.aborted, true);
  resolve(Response.json({ building }));
  await pending;
  assert.equal(parents, 0);
  assert.equal(held.getSnapshot().items, null);
  held.dispose();
});

test('UI03 갱신된 inactive Floor는 공간 쓰기를 차단하고 읽기·삭제를 혼동하지 않는다', async () => {
  let writes = 0;
  const controller = new SpacesController(session(), building, null, true, async (path, init) => {
    if (init.method !== 'GET') ++writes;
    if (path === '/api/amenities') return Response.json({ items: amenities });
    if (path.includes('/spaces?')) return Response.json({ items: [space], nextCursor: null });
    if (path.includes('/floors?')) return Response.json({ items: [{ ...floor, status: 'INACTIVE' }], nextCursor: null });
    if (path.includes(`/floors/${floor.id}`)) return Response.json({ floor: { ...floor, status: 'INACTIVE' } });
    return Response.json({ building });
  });
  await controller.refresh(floor.id);
  assert.equal(controller.getSnapshot().items?.length, 1);
  assert.equal(await controller.save({ name: '공간', type: 'MEETING_ROOM', capacity: '1', guide: '', amenityIds: [] }), false);
  assert.equal(writes, 0);
  controller.dispose();
});

test('UI03 일괄 preview는 정확4건수/전체하위/사유를 검사하고 층target의층건수·타사유·추가필드를 거절한다', () => {
  assert.equal(parseActivationPreview(activation(target), target, ' 합성 사유 ').reason, '합성 사유');
  const floorTarget: ActivationTarget = { kind: 'FLOOR', id: floor.id, name: floor.name, version: 1 };
  assert.equal(parseActivationPreview(activation(floorTarget), floorTarget, '합성 사유').impact.floorsToActivate, 0);
  for (const patch of [{ impact: { ...activation(floorTarget).impact, floorsToActivate: 1 } },
    { impact: { ...activation(floorTarget).impact, spacesToActivate: -1 } },
    { reason: '다른 사유' }, { extra: 0 }]) {
    assert.throws(() => parseActivationPreview({ ...activation(floorTarget), ...patch }, floorTarget, '합성 사유'));
  }
});

test('UI03 일괄은 reason만preview·token과같은reason만confirm·0건도no-op200이며 상위활성화와 분리한다', async () => {
  for (const zero of [false, true]) {
    const writes: { path: string; body: unknown }[] = [];
    const value = activation(target);
    if (zero) Object.assign(value.impact, { floorsToActivate: 0, spacesToActivate: 0 });
    const controller = new ActivationController(session(), building.id, target, true, async (path, init) => {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      assert.equal(init.method, 'POST');
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
      return Response.json(path.endsWith('/activation-preview') ? value
        : { affected: { floors: value.impact.floorsToActivate, spaces: value.impact.spacesToActivate } });
    });
    assert.equal(await controller.confirm(), false);
    await controller.preview(' 합성 사유 ');
    assert.equal(await controller.confirm(), true);
    assert.equal(await controller.confirm(), false);
    assert.deepEqual(writes[0]!.body, { reason: '합성 사유' });
    assert.deepEqual(writes[1]!.body, { confirmationToken: 'synthetic-activation-token', reason: '합성 사유' });
    assert.equal(writes[1]!.path, `/api/admin/buildings/${building.id}/descendants/activate`);
    controller.dispose();
  }
});

test('UI03 일괄 stale/유실은 preview폐기·자동재전송0, inactive/만료fresh는preview도요청0이다', async () => {
  for (const status of [409, 503]) {
    let writes = 0;
    const controller = new ActivationController(session(), building.id, target, true, async (path) => {
      if (path.endsWith('/activation-preview')) return Response.json(activation(target));
      ++writes;
      return Response.json({ error: { code: status === 409 ? 'ACTIVATION_PREVIEW_STALE' : 'SERVICE_NOT_READY' } }, { status });
    });
    await controller.preview('합성 사유');
    assert.equal(await controller.confirm(), false);
    assert.equal(controller.getSnapshot().preview, null);
    await controller.confirm();
    assert.equal(writes, 1);
    assert.equal(controller.getSnapshot().uncertain, status === 503);
    controller.dispose();
  }
  for (const [identity, active] of [[auth, false], [{ ...auth, mfa: { ...auth.mfa, freshUntil: '2020-01-01T00:00:00Z' } }, true]] as const) {
    let requests = 0;
    const controller = new ActivationController(session(identity), building.id, target, active, async () => { ++requests; return Response.json(activation(target)); });
    await controller.preview('합성 사유');
    await controller.confirm();
    assert.equal(requests, 0);
    controller.dispose();
  }
});

test('UI03 SPACE 삭제는부모건수0/공간1·경로관계·204본문없음·token원문폐기를 유지한다', async () => {
  const value = { target: { kind: 'SPACE' as const, id: space.id, name: space.name, version: 1 },
    impact: { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 0, reservations: 0, spaceBlocks: 0, reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0, spacePhotos: 0, operatingPolicies: 0, operatingWindows: 0, operatingClosures: 0, operatingPolicyEvents: 0, buildingEvents: 0, floorEvents: 0, spaceEvents: 1, hasRelatedData: true },
    confirmationToken: 'synthetic-delete-token', expiresAt: '2030-01-01T00:05:00Z' };
  assert.equal(parseDeletionPreview(value, 'SPACE', space.id).impact.spaces, 1);
  assert.throws(() => parseDeletionPreview({ ...value, impact: { ...value.impact, floors: 1 } }, 'SPACE', space.id));
  let deletes = 0;
  const controller = new DeletionController(session(), building.id, value.target, async (path, init) => {
    assert.ok(path.startsWith(`/api/admin/buildings/${building.id}/floors/${floor.id}/spaces/${space.id}`));
    if (init.method === 'GET') return Response.json(value);
    ++deletes;
    assert.deepEqual(JSON.parse(String(init.body)), { confirmationToken: 'synthetic-delete-token' });
    const response = new Response(null, { status: 204 });
    response.json = async () => { throw new Error('204 parse forbidden'); };
    return response;
  }, floor.id);
  await controller.preview();
  assert.equal(await controller.confirm(), true);
  assert.equal(deletes, 1);
  assert.equal(controller.getSnapshot().preview, null);
  controller.dispose();
});

test('UI07 5탭/기본구획·층row아래accordion은header안작업버튼0·초기폼0·평문을 유지한다', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/ui03/ssr',
    server: { middlewareMode: true, ws: false, watch: null } });
  const parent = new BuildingsController(session(), true);
  try {
    const pages = await vite.ssrLoadModule('/src/features/buildings/BuildingPages.tsx') as typeof import('../src/features/buildings/BuildingPages.tsx');
    const floors = await vite.ssrLoadModule('/src/features/buildings/FloorPages.tsx') as typeof import('../src/features/buildings/FloorPages.tsx');
    const { AuthProvider } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx') as typeof import('../src/features/auth/AuthProvider.tsx');
    const markup = renderToStaticMarkup(createElement(AuthProvider, null, createElement(pages.ManagedBuildingDetail, { building, controller: parent, writable: true, view: parent.getSnapshot() })));
    assert.equal((markup.match(/role="tab"/g) || []).length, 5);
    for (const title of ['건물 정보', '운영 관리', '전체 층 활성화', '건물 삭제']) assert.ok(markup.includes(title));
    assert.equal((markup.match(/class="resource-basic-card"/g) || []).length, 2);
    assert.equal((markup.match(/<dt>주소<\/dt>/g) || []).length, 1);
    assert.match(markup, /<dt>위치 안내<\/dt>/);
    assert.doesNotMatch(markup, /<h3>주소·위치 안내|resource-delete-card/);
    assert.match(markup, /운영 시간·휴무/);
    assert.doesNotMatch(markup, /aria-label="운영 시간 편집"|activationReason|<dialog/);
    assert.equal(pages.buildingTabIndex(0, 'ArrowLeft'), 4);
    assert.equal(pages.buildingTabIndex(4, 'ArrowRight'), 0);
    assert.equal(pages.buildingTabIndex(0, 'End'), 4);
    assert.equal(pages.buildingTabIndex(4, 'Home'), 0);
    assert.doesNotMatch(markup, /class="operating-hours/);
    assert.doesNotMatch(markup, />운영 시간·휴무 관리<\/button>/);
    const row = renderToStaticMarkup(createElement(floors.FloorItem, {
      floor: { ...floor, name: '<img src=x>' }, admin: true, busy: false, expanded: true, panelId: 'synthetic-detail', onToggle: () => {},
    }, createElement('button', { type: 'button' }, '상세 동작')));
    const firstClose = row.indexOf('</button>');
    assert.equal((row.slice(0, firstClose).match(/<button/g) || []).length, 1);
    assert.ok(row.indexOf('floor-accordion-detail') > firstClose);
    assert.match(row, /aria-expanded="true"/);
    assert.match(row, /&lt;img/);
    assert.doesNotMatch(row, /<img/);
    const closed = renderToStaticMarkup(createElement(floors.FloorItem, { floor, admin: true, busy: false, expanded: false, onToggle: () => {} }));
    assert.doesNotMatch(closed, /floor-accordion-detail|층 삭제|층 정보 수정/);
  } finally {
    parent.dispose();
    await vite.close();
  }
});


test('UI07 페이지 밖 비활성 공간 직접 조회·더보기·최신 부모 버전·폐기 시 취소', async () => {
  const signals: AbortSignal[] = [];
  const parents: number[] = [];
  const controller = new SpacesController(session(), building, null, true, async (path, init) => {
    signals.push(init.signal!);
    if (path === '/api/amenities') return Response.json({ items: amenities });
    if (path.endsWith(`/spaces/${space.id}`)) return Response.json({ space });
    if (path.includes('/spaces?')) return Response.json({ items: [], nextCursor: path.includes('cursor=') ? null : 'next-page' });
    if (path.endsWith(`/floors/${floor.id}`)) return Response.json({ floor });
    if (path.includes('/floors?')) return Response.json({ items: [other], nextCursor: null });
    return Response.json({ building: { ...building, version: 2 } });
  }, value => parents.push((value as ManagedBuilding).version));
  await controller.refresh(floor.id);
  assert.equal(controller.getSnapshot().items?.length, 0);
  await controller.select(space.id);
  assert.equal(controller.getSnapshot().selected?.id, space.id);
  assert.equal((controller.getSnapshot().selected as ManagedSpace).status, 'INACTIVE');
  assert.equal(parents.at(-1), 2);
  await controller.load('ALL', true);
  assert.equal(controller.getSnapshot().nextCursor, null);
  assert.equal(controller.getSnapshot().selected, null);
  controller.dispose();
  assert.ok(signals.every(signal => signal.aborted));
});
