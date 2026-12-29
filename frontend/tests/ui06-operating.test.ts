import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { OperatingController, koreanToday, loadUpcomingClosures, operatingMonthRange, parseClosureRange, shiftOperatingMonth } from '../src/features/buildings/operating.ts';
import type { OperatingPolicy, OperatingTarget } from '../src/features/buildings/operating.ts';

const buildingId = '11111111-1111-4111-8111-111111111111';
const target: OperatingTarget = { scope: 'SPACE', buildingId, floorId: '22222222-2222-4222-8222-222222222222', targetId: '33333333-3333-4333-8333-333333333333' };
const full = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
const policy: OperatingPolicy = { scope: 'SPACE', targetId: target.targetId, timeZone: 'Asia/Seoul', version: 2, mode: 'INHERIT', windows: [], floorPolicy: { version: 0, mode: 'INHERIT', windows: [] }, buildingPolicy: { version: 3, windows: full } };

test('UI06 month ranges respect today, leap years, year boundaries and strict sorted closures', () => {
  assert.deepEqual(operatingMonthRange('2026-12', '2026-12-02'), { from: '2026-12-02', to: '2026-12-31' });
  assert.deepEqual(operatingMonthRange('2028-02', '2026-12-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.equal(shiftOperatingMonth('2026-12', 1), '2027-01');
  assert.equal(shiftOperatingMonth('2027-01', -1), '2026-12');
  assert.throws(() => operatingMonthRange('2026-11', '2026-12-02'));
  assert.throws(() => operatingMonthRange('2026-13'));
  const valid = { version: 1, from: '2026-12-02', to: '2026-12-31', dates: ['2026-12-03', '2026-12-25'] };
  assert.deepEqual(parseClosureRange(valid, valid.from, valid.to), valid);
  for (const dates of [['2026-12-01'], ['2026-12-25', '2026-12-03'], ['2026-12-03', '2026-12-03'], ['2026-02-29']]) {
    assert.throws(() => parseClosureRange({ ...valid, dates }, valid.from, valid.to));
  }
  assert.throws(() => parseClosureRange(valid, '2026-12-01', '2027-01-01'));
});

test('UI06 monthly requests keep own/inherited sources, native receiver and policy versions exact', async () => {
  const today = koreanToday(), month = today.slice(0, 7), range = operatingMonthRange(month);
  const paths: string[] = [];
  const transport = async function (this: undefined, path: string, init: RequestInit) {
    assert.equal(this, undefined);
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'same-origin');
    paths.push(path);
    return Response.json({ ...range, version: path.includes('/spaces/') ? 2 : path.includes('/floors/') ? 0 : 3, dates: path.includes('/floors/') && !path.includes('/spaces/') ? [] : [today] });
  };
  assert.deepEqual(await loadUpcomingClosures(target, true, policy, month, new AbortController().signal, transport), [
    { date: today, inherited: false, source: 'SPACE' }, { date: today, inherited: true, source: 'BUILDING' },
  ]);
  assert.equal(paths.length, 3);
  assert.ok(paths.every(path => path.includes(`from=${range.from}&to=${range.to}`)));
  await assert.rejects(loadUpcomingClosures(target, true, policy, month, new AbortController().signal,
    async () => Response.json({ ...range, version: 99, dates: [] })));
  await assert.rejects(loadUpcomingClosures(target, true, policy, month, new AbortController().signal,
    async () => Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 })));
  const pathsBefore = paths.length;
  const building: OperatingTarget = { scope: 'BUILDING', buildingId, targetId: buildingId };
  await loadUpcomingClosures(building, false, { ...policy, scope: 'BUILDING', targetId: buildingId, version: 3 }, month,
    new AbortController().signal, async (path, init) => {
      assert.equal(init.method, 'GET'); paths.push(path);
      return Response.json({ ...range, version: 3, dates: [] });
    });
  assert.equal(paths.length - pathsBefore, 1);
});

test('UI06 list removal reads the selected date before one exact DELETE and refuses a failed refresh', async () => {
  const now = Date.now();
  const auth: AuthState = { user: { id: 'synthetic', name: '합성', email: 'ui06@example.invalid', role: 'SUPER_ADMIN', status: 'ACTIVE' },
    session: { absoluteExpiresAt: new Date(now + 28800000).toISOString(), idleExpiresAt: new Date(now + 1800000).toISOString() },
    access: 'MEMBER', authenticationMethod: 'PASSWORD', loginMethods: { password: true, google: false }, assurance: 'PASSWORD_TOTP',
    passwordChangeRequired: false, passwordChangeExpiresAt: null, csrfToken: 'synthetic-token',
    mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: new Date(now + 300000).toISOString(), freshnessPolicy: 'RECENT' } };
  const session = new SessionController(); session.acceptAuth(auth);
  let version = 2, closed = true, fail = false, deletes = 0;
  const controller = new OperatingController(session, target, true, () => {}, async (path, init) => {
    if (init.method === 'DELETE') {
      deletes++; assert.deepEqual(JSON.parse(String(init.body)), { expectedVersion: version });
      closed = false; version++;
      return Response.json({ version, date: path.split('/').at(-1), closed });
    }
    if (fail) return Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 });
    if (path.endsWith('/operating-policy')) return Response.json({ ...policy, version });
    const date = new URL(path, 'http://synthetic.invalid').searchParams.get('from');
    return Response.json(path.includes('/closures?') ? { version, from: date, to: date, dates: closed ? [date] : [] }
      : { timeZone: 'Asia/Seoul', buildingVersion: 3, floorVersion: 0, policyVersion: version, days: [{ date, intervals: closed ? [] : [{ start: '00:00', end: '24:00' }], reason: closed ? 'CLOSED' : null }] });
  });
  try {
    assert.equal(await controller.removeClosure(koreanToday()), true);
    assert.equal(deletes, 1);
    fail = true; closed = true;
    assert.equal(await controller.removeClosure(koreanToday()), false);
    assert.equal(deletes, 1);
  } finally { controller.dispose(); session.dispose(); }
});

test('UI06 compact summary groups days and presents actual building/space intersection', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/UI06/ssr', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/OperatingHours.tsx') as typeof import('../src/features/buildings/OperatingHours.tsx');
    const html = renderToStaticMarkup(createElement(ui.OperatingSummary, { policy }));
    assert.match(html, /층 설정 따름/);
    assert.match(html, /매일 24시간 운영/);
    assert.match(html, /<details/);
    assert.doesNotMatch(html, /<details open|예약·점검/);
    const custom = { ...policy, mode: 'WEEKLY' as const, windows: full.map(row => ({ ...row, start: '08:00', end: '20:00' })),
      buildingPolicy: { version: 3, windows: full.map(row => ({ ...row, start: '09:00', end: '18:00' })) } };
    assert.match(renderToStaticMarkup(createElement(ui.OperatingSummary, { policy: custom })), /겹치는 구간/);
    assert.ok(ui.effectiveWeeklyWindows(custom).every(row => row.start === '09:00' && row.end === '18:00'));
    assert.deepEqual(ui.groupedWeeklyHours(ui.effectiveWeeklyWindows(custom)), [{ label: '매일', hours: '09:00~18:00' }]);
    assert.equal(ui.groupedWeeklyHours(full.filter(row => row.weekday > 0 && row.weekday < 6)).length, 2);
    const result = renderToStaticMarkup(createElement(ui.OperatingDayResult, { availability: {
      timeZone: 'Asia/Seoul', buildingVersion: 3, floorVersion: 0, policyVersion: 2, days: [{ date: koreanToday(), intervals: [], reason: 'CLOSED' }],
    } }));
    assert.match(result, /휴무/);
  } finally { await vite.close(); }
});
