import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { FloorsController, floorFieldsError, parseFloor } from '../src/features/buildings/floors.ts';
import type { ManagedFloor } from '../src/features/buildings/floors.ts';
import type { ManagedBuilding } from '../src/features/buildings/buildings.ts';
import { BuildingsController } from '../src/features/buildings/buildings.ts';

const building: ManagedBuilding = {
  id: '11111111-1111-4111-8111-111111111111', name: '합성 건물', address: null,
  locationGuide: null, timeZone: 'Asia/Seoul', status: 'ACTIVE', version: 1,
  createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};
const floor: ManagedFloor = {
  status: 'ACTIVE', id: '22222222-2222-4222-8222-222222222222', buildingId: building.id, name: 'B1', sortOrder: 0,
  version: 1, createdAt: building.createdAt, updatedAt: building.updatedAt,
};
const auth: AuthState = {
  user: { id: 'synthetic-admin', name: '합성 운영자', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'GOOGLE_TOTP', authenticationMethod: 'GOOGLE',
  loginMethods: { password: true, google: true }, passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
const member: AuthState = {
  ...auth, user: { ...auth.user!, role: 'MEMBER' }, assurance: 'GOOGLE_ONLY',
  mfa: { ...auth.mfa, required: false, verified: false, factorState: 'NONE', freshUntil: null },
};
function session(value = auth) {
  const controller = new SessionController();
  controller.acceptAuth(value);
  return controller;
}
function page(items = [floor], nextCursor: string | null = null) {
  return Response.json({ items, nextCursor });
}

test('F19 DTO는 부모 관계/일반과 관리 필드를 구분하고 숫자 범위를 엄격히 검사한다', () => {
  const { status, version, createdAt, updatedAt, ...publicFloor } = floor;
  assert.deepEqual(parseFloor(publicFloor, building.id), publicFloor);
  assert.throws(() => parseFloor(floor, building.id));
  assert.throws(() => parseFloor(publicFloor, floor.id));
  for (const patch of [{ sortOrder: '0' }, { sortOrder: -1 }, { sortOrder: 1.5 }, { sortOrder: 10000 }, { nameKey: 'b1' }]) {
    assert.throws(() => parseFloor({ ...floor, ...patch }, building.id, true));
  }
  assert.equal((parseFloor(floor, building.id, true) as ManagedFloor).version, 1);
});

test('F19 이름은100 코드포인트·자유 표시명이고 순서는0~9999 정수다', () => {
  assert.equal(floorFieldsError('😀'.repeat(100), '0'), null);
  assert.ok(floorFieldsError('😀'.repeat(101), '0'));
  assert.ok(floorFieldsError('\tB1', '0'));
  assert.ok(floorFieldsError(' ', '0'));
  for (const order of ['', '-1', '1.5', '10000', 'NaN']) {
    assert.ok(floorFieldsError('별관', order));
  }
  assert.equal(floorFieldsError(' B1  별관 ', '9999'), null);
});

test('F19 일반 목록은 일반 경로/GET body0·서버 정렬/서명cursor를 보존한다', async () => {
  const { status, version, createdAt, updatedAt, ...publicFloor } = floor;
  let reads = 0;
  const controller = new FloorsController(session(member), building, false, async (path, init) => {
    ++reads;
    const url = new URL(path, 'http://synthetic.invalid');
    assert.equal(url.pathname, `/api/buildings/${building.id}/floors`);
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    if (reads === 1) {
      assert.equal(url.searchParams.has('cursor'), false);
      return Response.json({ items: [publicFloor], nextCursor: 'signed+/=opaque' });
    }
    assert.equal(url.searchParams.get('cursor'), 'signed+/=opaque');
    return Response.json({ items: [{ ...publicFloor, id: building.id, name: '별관', sortOrder: 0 }], nextCursor: null });
  });
  assert.equal(controller.getSnapshot().page, null);
  await controller.load();
  await controller.load(true);
  assert.deepEqual(controller.getSnapshot().page?.items.map((item) => item.name), ['B1', '별관']);
  assert.equal(await controller.save('변경', '1'), false);
  assert.equal(reads, 2);
  controller.dispose();
});

test('F19 비활성 부모와 만료 RECENT는 관리 읽기만 허용하고 제한 세션은 요청0이다', async () => {
  let reads = 0;
  const transport: AuthTransport = async (_path, init) => {
    ++reads;
    assert.equal(init.method, 'GET');
    return page();
  };
  for (const [identity, parent] of [
    [auth, { ...building, status: 'INACTIVE' as const }],
    [{ ...auth, mfa: { ...auth.mfa, freshUntil: '2020-01-01T00:00:00Z' } }, building],
  ] as const) {
    const controller = new FloorsController(session(identity), parent, true, transport);
    await controller.load();
    assert.equal(await controller.save('층', '0'), false);
    assert.equal(controller.getSnapshot().page?.items.length, 1);
    controller.dispose();
  }
  assert.equal(reads, 2);
  const restricted: AuthState[] = [
    {
      ...member, access: 'PASSWORD_CHANGE_ONLY', authenticationMethod: 'PASSWORD', assurance: 'PASSWORD_ONLY',
      loginMethods: { password: true, google: false },
      passwordChangeRequired: true, passwordChangeExpiresAt: member.session!.absoluteExpiresAt,
    },
    { ...member, access: 'SELF_ONLY', user: { ...member.user!, status: 'PENDING' } },
    {
      ...auth, assurance: 'RECOVERY_ONLY',
      mfa: { ...auth.mfa, verified: false, freshUntil: null, factorState: 'RECOVERY_REQUIRED' },
    },
    { ...auth, assurance: 'GOOGLE_ONLY', mfa: { ...auth.mfa, verified: false, freshUntil: null } },
  ];
  for (const identity of restricted) {
    const controller = new FloorsController(session(identity), building, true, transport);
    await controller.load();
    await controller.save('층', '0');
    controller.dispose();
  }
  assert.equal(reads, 2);
});

test('F19 생성201/수정200 exact body·같은 값 no-op 버전 유지·쓰기 후 첫 페이지 조회', async () => {
  let latest = floor;
  let writes = 0;
  const controller = new FloorsController(session(), building, true, async (path, init) => {
    const url = new URL(path, 'http://synthetic.invalid');
    if (init.method !== 'GET') {
      ++writes;
      const body = JSON.parse(String(init.body));
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
      if (init.method === 'POST') {
        assert.deepEqual(body, { name: 'B1', sortOrder: 0 });
        assert.equal(url.pathname.endsWith('/floors'), true);
      } else {
        assert.equal(url.pathname.endsWith(`/floors/${floor.id}`), true);
        assert.deepEqual(body, { name: 'B1', sortOrder: 0, expectedVersion: 1 });
        latest = { ...floor };
      }
      return Response.json({ floor: latest }, { status: init.method === 'POST' ? 201 : 200 });
    }
    assert.equal(url.searchParams.has('cursor'), false);
    return page([latest], 'signed-next');
  });
  assert.equal(await controller.save(' B1 ', '0'), true);
  assert.equal(await controller.save('B1', '0', floor), true);
  assert.equal(writes, 2);
  assert.equal((controller.getSnapshot().page?.items[0] as ManagedFloor).version, 1);
  assert.equal(building.version, 1);
  controller.dispose();
});

test('F19 stale/동명409·응답유실503은 자동 재전송0·명시 첫 페이지 재조회 뒤에만 다시 변경한다', async () => {
  for (const [status, code] of [[409, 'FLOOR_VERSION_CONFLICT'], [409, 'FLOOR_NAME_CONFLICT'], [503, 'SERVICE_NOT_READY'], [409, 'BUILDING_STATE_CONFLICT']] as const) {
    let writes = 0;
    let reads = 0;
    const controller = new FloorsController(session(), building, true, async (_path, init) => {
      if (init.method === 'GET') {
        ++reads;
        return page();
      }
      ++writes;
      return Response.json({ error: { code } }, { status });
    });
    await controller.load();
    assert.equal(await controller.save('B1', '0', floor), false);
    assert.equal(controller.getSnapshot().needsReload, true);
    await controller.save('B1', '0', floor);
    assert.equal(writes, 1);
    assert.equal(reads, 1);
    await controller.load();
    assert.equal(controller.getSnapshot().needsReload, false);
    assert.equal(reads, 2);
    if (code === 'BUILDING_STATE_CONFLICT') {
      assert.equal(controller.getSnapshot().parentChanged, true);
      await controller.save('B1', '0', floor);
      assert.equal(writes, 1);
    }
    controller.dispose();
  }
});

test('F19 타 부모/이전 목록의 층을 쓰지 않고 잘못된201응답을 성공으로 추정하지 않는다', async () => {
  let writes = 0;
  const controller = new FloorsController(session(), building, true, async (_path, init) => {
    if (init.method === 'GET') return page();
    ++writes;
    return Response.json({ floor });
  });
  await controller.load();
  assert.equal(await controller.save('층', '0', { ...floor, buildingId: floor.id }), false);
  assert.equal(await controller.save('층', '0', { ...floor, version: 2 }), false);
  assert.equal(writes, 0);
  assert.equal(await controller.save('층', '0'), false);
  assert.equal(writes, 1);
  assert.equal(controller.getSnapshot().needsReload, true);
  controller.dispose();
});

test('F19 건물/탭 해제와 계정 전환은 GET·POST를 취소하고 후기 응답/쓰기 후속 조회를 폐기한다', async () => {
  for (const write of [false, true]) {
    const identity = session();
    let resolve!: (response: Response) => void;
    const signals: AbortSignal[] = [];
    let requests = 0;
    const controller = new FloorsController(identity, building, true, async (_path, init) => {
      ++requests;
      signals.push(init.signal!);
      return new Promise<Response>((done) => { resolve = done; });
    });
    const pending = write ? controller.save('층', '0') : controller.load();
    if (write) controller.dispose();
    else identity.acceptAuth({ ...auth, user: { ...auth.user!, id: 'other-synthetic' } });
    assert.equal(signals[0]!.aborted, true);
    resolve(write ? Response.json({ floor }, { status: 201 }) : page());
    await pending;
    assert.equal(controller.getSnapshot().page, null);
    assert.equal(requests, 1);
    controller.dispose();
  }
});

test('F19 폼/일반행·관리5탭/일반4탭은 평문·서버소유필드 미입력·초기층요청0을 보존한다', async () => {
  const vite = await createServer({
    configFile: false, appType: 'custom', cacheDir: '.cache/f19/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const parent = new BuildingsController(session(), true);
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/FloorPages.tsx') as
      typeof import('../src/features/buildings/FloorPages.tsx');
    const pages = await vite.ssrLoadModule('/src/features/buildings/BuildingPages.tsx') as
      typeof import('../src/features/buildings/BuildingPages.tsx');
    const form = renderToStaticMarkup(createElement(ui.FloorForm, {
      busy: false, blocked: false, onSave: async () => {}, onCancel: () => {},
    }));
    assert.match(form, /name="floorName"/);
    const order = form.match(/<input[^>]*name="sortOrder"[^>]*>/)![0];
    for (const attribute of ['value="0"', 'min="0"', 'max="9999"', 'step="1"']) {
      assert.ok(order.includes(attribute));
    }
    assert.doesNotMatch(form, /maxLength|maxlength|name="(?:id|buildingId|version|status|expectedVersion)"/);
    const row = renderToStaticMarkup(createElement(ui.FloorItem, {
      floor: { ...floor, name: '<img src=x>별관' }, admin: false, busy: false, writable: false, onEdit: () => {},
    }));
    assert.match(row, /&lt;img/);
    assert.match(row, /<button/);
    assert.match(row, /aria-expanded="false"/);
    assert.doesNotMatch(row, /<img|version|22222222|예약|공간|운영 중/);
    const managed = renderToStaticMarkup(createElement(pages.ManagedBuildingDetail, {
      building, view: { ...parent.getSnapshot(), selected: building }, controller: parent, writable: true,
    }));
    assert.equal((managed.match(/role="tab"/g) || []).length, 5);
    assert.equal((managed.match(/role="tabpanel"/g) || []).length, 5);
    assert.match(managed, />층<\/button>/);
    assert.doesNotMatch(managed, /name="floorName"|층 목록 새로고침/);
    const { AuthProvider } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx') as typeof import('../src/features/auth/AuthProvider.tsx');
    const general = renderToStaticMarkup(createElement(AuthProvider, null, createElement(pages.PublicBuildingDetail, { building })));
    assert.equal((general.match(/role="tab"/g) || []).length, 4);
    assert.doesNotMatch(general, /class="operating-hours/);
    assert.equal((general.match(/aria-selected="true"/g) || []).length, 1);
    assert.doesNotMatch(general, /name="floorName"|층 등록|표시 순서|층 목록 새로고침/);
    assert.equal(pages.buildingTabIndex(0, 'ArrowLeft'), 4);
    assert.equal(pages.buildingTabIndex(4, 'ArrowRight'), 0);
    assert.equal(pages.buildingTabIndex(1, 'End'), 4);
    assert.equal(pages.buildingTabIndex(0, 'ArrowLeft', 2), 1);
    assert.equal(pages.buildingTabIndex(1, 'ArrowRight', 2), 0);
  } finally {
    parent.dispose();
    await vite.close();
  }
});


test('UI08 일반 층 상세 GET·접기·404·인증 전환 후기 응답 폐기는 쓰기 없이 동작한다', async () => {
  const { status, version, createdAt, updatedAt, ...publicFloor } = floor;
  const actor = session(member);
  const calls: string[] = [];
  let fail = false;
  let resolveLate: ((response: Response) => void) | undefined;
  let hold = false;
  let signal: AbortSignal | undefined;
  const controller = new FloorsController(actor, building, false, async (path, init) => {
    calls.push(path);
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    assert.equal(path.includes('/admin/'), false);
    signal = init.signal!;
    if (hold) return new Promise<Response>(resolve => { resolveLate = resolve; });
    return fail ? Response.json({ error: { code: 'FLOOR_NOT_FOUND' } }, { status: 404 }) : Response.json({ floor: publicFloor });
  });
  await controller.select(floor.id);
  assert.deepEqual(controller.getSnapshot().selected, publicFloor);
  assert.equal(calls[0], `/api/buildings/${building.id}/floors/${floor.id}`);
  controller.deselect();
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(signal?.aborted, true);
  fail = true;
  await controller.select(floor.id);
  assert.equal(controller.getSnapshot().selected, null);
  assert.ok(controller.getSnapshot().message);
  hold = true;
  const pending = controller.select(floor.id);
  actor.acceptAuth({ ...member, user: { ...member.user!, id: 'different-member' } });
  assert.equal(signal?.aborted, true);
  resolveLate!(Response.json({ floor: publicFloor }));
  await pending;
  assert.equal(controller.getSnapshot().selected, null);
  controller.dispose();
});

test('UI08 공개 층 상세는 이름/건물/순서만 표시하고 관리 정보·버튼을 노출하지 않는다', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/UI08/ssr', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/FloorPages.tsx') as typeof import('../src/features/buildings/FloorPages.tsx');
    const detail = renderToStaticMarkup(createElement(ui.PublicFloorDetails, { floor, building }));
    assert.match(detail, /층 이름|소속 건물|표시 순서/);
    assert.doesNotMatch(detail, /운영 상태|등록 시각|최근 수정|version|<button|2030/);
    const expanded = renderToStaticMarkup(createElement(ui.FloorItem, { floor, admin: false, busy: false, expanded: true, panelId: 'public-detail' }, createElement(ui.PublicFloorDetails, { floor, building })));
    assert.match(expanded, /aria-expanded="true"/);
    assert.match(expanded, /aria-controls="public-detail"/);
    assert.match(expanded, /role="region"/);
    assert.doesNotMatch(expanded, /운영 중|층 정보 수정|층 삭제/);
  } finally { await vite.close(); }
});
