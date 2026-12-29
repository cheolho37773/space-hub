import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import {
  OperatingController, koreanToday, operatingDraftError, parseAvailability,
  parseClosures, parseOperatingPolicy, parseOperatingWindows, validOperatingDate,
} from '../src/features/buildings/operating.ts';
import type { Availability, OperatingPolicy, OperatingTarget, OperatingWindow } from '../src/features/buildings/operating.ts';
import { parseDeletionPreview } from '../src/features/buildings/deletion.ts';

const buildingId = '11111111-1111-4111-8111-111111111111';
const target: OperatingTarget = {
  scope: 'SPACE', buildingId, floorId: '22222222-2222-4222-8222-222222222222',
  targetId: '33333333-3333-4333-8333-333333333333',
};
const fullWeek: OperatingWindow[] = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
const identity: AuthState = {
  user: { id: 'synthetic', name: '합성 운영자', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'PASSWORD_TOTP', authenticationMethod: 'PASSWORD', loginMethods: { password: true, google: false },
  passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T00:05:00Z', freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
const initialPolicy = (): OperatingPolicy => ({
  scope: 'SPACE', targetId: target.targetId, timeZone: 'Asia/Seoul', version: 0, mode: 'INHERIT', windows: [],
  floorPolicy: { version: 0, mode: 'INHERIT', windows: [] },
  buildingPolicy: { version: 1, windows: fullWeek },
});
const available = (date: string, version = 0): Availability => ({
  timeZone: 'Asia/Seoul', buildingVersion: 1, floorVersion: 0, policyVersion: version,
  days: [{ date, intervals: [{ start: '00:00', end: '24:00' }], reason: null }],
});

function fixture(options: { admin?: boolean; failure?: number | 'lost'; mismatch?: boolean; auth?: AuthState } = {}) {
  const session = new SessionController();
  session.acceptAuth(options.auth ?? identity);
  let policy = initialPolicy();
  let closed = false;
  let failure = options.failure;
  let changed = 0;
  const writes: { path: string; init: RequestInit }[] = [];
  const reads: string[] = [];
  const receivers: unknown[] = [];
  const transport: AuthTransport = async function (this: undefined, path, init) {
    receivers.push(this);
    assert.equal(this, undefined);
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    if (init.method !== 'GET') {
      writes.push({ path, init });
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), identity.csrfToken);
      if (failure === 'lost') {
        throw new Error('synthetic response loss');
      }
      if (failure) {
        return Response.json({ error: { code: failure === 409 ? 'OPERATING_POLICY_CONFLICT' : 'VALIDATION_FAILED' } }, { status: failure });
      }
      const body = JSON.parse(String(init.body));
      assert.equal(body.expectedVersion, policy.version);
      if (path.endsWith('/operating-policy')) {
        assert.deepEqual(Object.keys(body).sort(), ['expectedVersion', 'mode', 'windows']);
        policy = { ...policy, version: policy.version + 1, mode: body.mode, windows: body.windows };
        return Response.json(policy);
      }
      assert.deepEqual(Object.keys(body), ['expectedVersion']);
      closed = init.method === 'PUT';
      policy = { ...policy, version: policy.version + 1 };
      return Response.json({ version: policy.version, date: path.split('/').at(-1), closed });
    }
    reads.push(path);
    assert.equal(init.body, undefined);
    if (path.endsWith('/operating-policy')) {
      return Response.json(policy);
    }
    const date = new URL(path, 'http://synthetic.invalid').searchParams.get('from')!;
    if (path.includes('/closures?')) {
      return Response.json({ version: policy.version, from: date, to: date, dates: closed ? [date] : [] });
    }
    return Response.json(closed ? { ...available(date, policy.version), days: [{ date, intervals: [], reason: 'CLOSED' }] }
      : available(date, options.mismatch ? policy.version + 1 : policy.version));
  };
  const controller = new OperatingController(session, target, options.admin ?? true, () => { changed += 1; }, transport);
  return { controller, session, writes, reads, receivers, changed: () => changed, recover: () => { failure = undefined; } };
}

test('F22 strict DTO·24:00 종료·최대4·요일/겹침/날짜/nullable 경계를 검증한다', () => {
  assert.deepEqual(parseOperatingPolicy(initialPolicy(), target), initialPolicy());
  assert.equal(operatingDraftError({ mode: 'INHERIT', windows: [] }, 'SPACE'), null);
  assert.ok(operatingDraftError({ mode: 'INHERIT', windows: [] }, 'BUILDING'));
  assert.equal(parseOperatingWindows(fullWeek).length, 7);
  assert.equal(validOperatingDate('2028-02-29'), true);
  for (const date of ['2026-02-29', '2026-04-31', '2026-2-01', '', '0000-01-01']) {
    assert.equal(validOperatingDate(date), false);
  }
  for (const windows of [
    [{ weekday: 1, start: '24:00', end: '24:00' }],
    [{ weekday: 1, start: '22:00', end: '02:00' }],
    [{ weekday: '1', start: '00:00', end: '24:00' }],
    [{ weekday: 7, start: '00:00', end: '24:00' }],
    [{ weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '11:00', end: '13:00' }],
    Array.from({ length: 5 }, (_, i) => ({ weekday: 1, start: `0${i}:00`, end: `0${i}:30` })),
  ]) {
    assert.throws(() => parseOperatingWindows(windows));
  }
  assert.equal(parseOperatingWindows([{ weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '12:00', end: '24:00' }]).length, 2);
  for (const patch of [{ version: '0' }, { targetId: buildingId }, { timeZone: 'UTC' }, { mode: 'OTHER' },
    { mode: 'WEEKLY' }, { actor: 'unexpected' }, { windows: fullWeek }]) {
    assert.throws(() => parseOperatingPolicy({ ...initialPolicy(), ...patch }, target));
  }
  const date = koreanToday();
  assert.deepEqual(parseClosures({ version: 0, from: date, to: date, dates: [] }, date).dates, []);
  assert.throws(() => parseClosures({ version: 0, from: date, to: date, dates: [date, date] }, date));
  assert.throws(() => parseAvailability({ ...available(date), days: [{ date, intervals: [], reason: null }] }, date));
  assert.throws(() => parseAvailability({ ...available(date), days: [{ date, intervals: [{ start: '00:00', end: '24:00' }], reason: 'CLOSED' }] }, date));
  assert.throws(() => parseAvailability({ ...available(date), status: 'OPEN' }, date));
});

test('F22 native receiver·상속·명시저장/휴무/해제 재조회·취소0·공유 version 경계', async () => {
  const f = fixture();
  try {
    await f.controller.load();
    assert.equal(f.controller.getSnapshot().policy?.mode, 'INHERIT');
    assert.equal(f.writes.length, 0);
    f.controller.edit();
    f.controller.cancel();
    assert.equal(f.writes.length, 0);
    f.controller.edit();
    f.controller.draft({ mode: 'WEEKLY', windows: [{ weekday: 1, start: '09:00', end: '24:00' }] });
    assert.equal(await f.controller.save(), true);
    assert.equal(f.controller.getSnapshot().policy?.version, 1);
    assert.equal(f.changed(), 1);
    assert.equal(await f.controller.closure(true), true);
    assert.equal(f.controller.getSnapshot().availability?.days[0]?.reason, 'CLOSED');
    assert.equal(await f.controller.closure(false), true);
    assert.equal(f.controller.getSnapshot().availability?.days[0]?.reason, null);
    assert.equal(f.writes.length, 3);
    assert.equal(f.changed(), 3);
    assert.equal(f.reads.length, 12);
    assert.equal(f.receivers.every((receiver) => receiver === undefined), true);
    assert.ok(f.writes[0]!.path.startsWith('/api/admin/buildings/'));
    assert.equal(f.writes[2]!.init.method, 'DELETE');
  } finally {
    f.controller.dispose();
  }
});

test('F22 400은 초안보존·409/응답유실은 쓰기차단과 명시재조회, 자동재시도0', async () => {
  for (const failure of [400, 409, 'lost'] as const) {
    const f = fixture({ failure });
    try {
      await f.controller.load();
      f.controller.edit();
      const draft = { mode: 'WEEKLY' as const, windows: fullWeek };
      f.controller.draft(draft);
      assert.equal(await f.controller.save(), false);
      assert.deepEqual(f.controller.getSnapshot().draft, draft);
      assert.equal(f.writes.length, 1);
      assert.equal(f.controller.getSnapshot().blocked, failure !== 400);
      if (failure !== 400) {
        await f.controller.save();
        assert.equal(f.writes.length, 1);
      }
      await f.controller.load();
      assert.deepEqual(f.controller.getSnapshot().draft, draft);
      assert.equal(f.controller.getSnapshot().blocked, false);
      f.recover();
      assert.equal(await f.controller.save(), true);
      assert.equal(f.writes.length, 2);
    } finally {
      f.controller.dispose();
    }
  }
});

test('F22 일반회원·fresh만료는 읽기전용이며 잘못된 날짜·초안은 쓰기0', async () => {
  for (const options of [
    { admin: false, auth: {
      ...identity,
      user: { ...identity.user!, role: 'MEMBER' as const },
      assurance: 'PASSWORD_ONLY' as const,
      mfa: { required: false, verified: false, factorState: 'NONE' as const, freshUntil: null, freshnessPolicy: 'RECENT' as const },
    } },
    { auth: { ...identity, mfa: { ...identity.mfa, freshUntil: '2020-01-01T00:00:00Z' } } },
  ]) {
    const f = fixture(options);
    try {
      await f.controller.load();
      assert.ok(f.controller.getSnapshot().policy);
      f.controller.edit();
      assert.equal(f.controller.getSnapshot().draft, null);
      assert.equal(await f.controller.closure(true), false);
      assert.equal(f.writes.length, 0);
      if (options.admin === false) {
        assert.ok(f.reads.every((path) => !path.startsWith('/api/admin/')));
      }
    } finally {
      f.controller.dispose();
    }
  }
  const f = fixture();
  try {
    await f.controller.load();
    f.controller.edit();
    f.controller.draft({ mode: 'WEEKLY', windows: [{ weekday: 1, start: '24:00', end: '24:00' }] });
    assert.equal(await f.controller.save(), false);
    await f.controller.load('2026-02-29');
    assert.equal(f.reads.length, 3);
    f.controller.cancel();
    await f.controller.load('2000-01-01');
    assert.equal(await f.controller.closure(true), false);
    assert.equal(f.writes.length, 0);
  } finally {
    f.controller.dispose();
  }
});

test('F22 actor전환/dispose는 abort·초안폐기·지연응답무시, 불일치snapshot거절', async () => {
  const f = fixture({ mismatch: true });
  await f.controller.load();
  assert.equal(f.controller.getSnapshot().policy, null);
  assert.ok(f.controller.getSnapshot().message);
  f.controller.dispose();
  for (const change of ['actor', 'dispose']) {
    const session = new SessionController();
    session.acceptAuth(identity);
    const resolvers: ((response: Response) => void)[] = [];
    const signals: (AbortSignal | null | undefined)[] = [];
    const transport: AuthTransport = async (_path, init) => {
      signals.push(init.signal);
      return new Promise<Response>((resolve) => { resolvers.push(resolve); });
    };
    const controller = new OperatingController(session, target, true, () => {}, transport);
    const date = controller.getSnapshot().date;
    const pending = controller.load();
    if (change === 'actor') {
      session.acceptAuth({ ...identity, user: { ...identity.user!, id: 'other' } });
    } else {
      controller.dispose();
    }
    assert.equal(signals.every((signal) => signal?.aborted), true);
    resolvers[0]!(Response.json(initialPolicy()));
    resolvers[1]!(Response.json({ version: 0, from: date, to: date, dates: [] }));
    resolvers[2]!(Response.json(available(date)));
    await pending;
    assert.equal(controller.getSnapshot().policy, null);
    assert.equal(controller.getSnapshot().draft, null);
    controller.dispose();
  }
  const actor = fixture();
  await actor.controller.load();
  actor.controller.edit();
  actor.session.acceptAuth({ ...identity, user: { ...identity.user!, id: 'other' } });
  assert.equal(actor.controller.getSnapshot().draft, null);
  actor.controller.dispose();
});

test('F22 삭제영향 count12·hasRelatedData exact13과 정책4count 누락을 거절한다', () => {
  const impact = { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 0, reservations: 0, spaceBlocks: 0, reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0, spacePhotos: 0,
    operatingPolicies: 1, operatingWindows: 7, operatingClosures: 1, operatingPolicyEvents: 2,
    buildingEvents: 0, floorEvents: 0, spaceEvents: 0, hasRelatedData: true };
  const preview = { target: { kind: 'SPACE', id: target.targetId, name: '합성 공간', version: 2 }, impact,
    confirmationToken: 'synthetic', expiresAt: '2030-01-01T00:00:00Z' };
  assert.equal(parseDeletionPreview(preview, 'SPACE', target.targetId).impact.operatingPolicies, 1);
  for (const key of ['operatingPolicies', 'operatingWindows', 'operatingClosures', 'operatingPolicyEvents'] as const) {
    const without = { ...impact } as Record<string, unknown>;
    delete without[key];
    assert.throws(() => parseDeletionPreview({ ...preview, impact: without }, 'SPACE', target.targetId));
  }
});

test('F22 주간입력·상속/교집합·휴무실제결과·한국표준시 표시와 내부필드비노출', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/F22/ssr',
    server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/OperatingHours.tsx') as typeof import('../src/features/buildings/OperatingHours.tsx');
    const date = koreanToday();
    const summary = renderToStaticMarkup(createElement(ui.OperatingSummary, { policy: initialPolicy(), availability: {
      ...available(date), days: [{ date, intervals: [], reason: 'CLOSED' }],
    } }));
    assert.match(summary, /층 설정 따름/);
    assert.match(summary, /매일 24시간 운영/);
    assert.match(summary, /24:00/);
    assert.match(summary, /요일별 시간 보기/);
    assert.doesNotMatch(summary, /공간의 실제 운영 시간/);
    assert.doesNotMatch(summary, /예약·점검과의 충돌/);
    assert.doesNotMatch(summary, /<button|<input|targetId|expectedVersion|33333333|개발 단계/);
    const editor = renderToStaticMarkup(createElement(ui.OperatingEditor, { draft: { mode: 'WEEKLY', windows: fullWeek },
      scope: 'SPACE', disabled: false, onChange: () => {} }));
    assert.equal((editor.match(/시작<\/label>/g) || []).length, 7);
    assert.match(editor, /층 설정 상속/);
    assert.match(editor, /최대 4개/);
    assert.match(editor, /종료에만 24:00/);
    assert.doesNotMatch(editor, /targetId|expectedVersion|33333333/);
  } finally {
    await vite.close();
  }
});
