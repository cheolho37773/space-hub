import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { operatingPath, parseOperatingPolicy, loadUpcomingClosures, koreanToday, operatingMonthRange } from '../src/features/buildings/operating.ts';
import type { OperatingPolicy, OperatingTarget } from '../src/features/buildings/operating.ts';
const buildingId = '11111111-1111-4111-8111-111111111111';
const floorId = '22222222-2222-4222-8222-222222222222';
const target: OperatingTarget = { scope: 'SPACE', buildingId, floorId, targetId: '33333333-3333-4333-8333-333333333333' };
const week = (start: string, end: string) => Array.from({ length: 7 }, (_, weekday) => ({ weekday, start, end }));
const policy: OperatingPolicy = { scope: 'SPACE', targetId: target.targetId, timeZone: 'Asia/Seoul', mode: 'WEEKLY', version: 1,
  windows: week('11:00', '17:00'), floorPolicy: { version: 2, mode: 'WEEKLY', windows: week('10:00', '16:00') },
  buildingPolicy: { version: 3, windows: week('09:00', '18:00') } };

test('F22 FLOOR exact paths and strict parent policy shape/version reject missing or invalid floor data', () => {
  const floor: OperatingTarget = { scope: 'FLOOR', buildingId, targetId: floorId };
  assert.equal(operatingPath(floor, true), `/api/admin/buildings/${buildingId}/floors/${floorId}`);
  assert.deepEqual(parseOperatingPolicy(policy, target), policy);
  const { floorPolicy, ...missing } = policy;
  assert.throws(() => parseOperatingPolicy(missing, target));
  for (const invalid of [{ ...floorPolicy, version: -1 }, { ...floorPolicy, version: 0 }, { ...floorPolicy, mode: 'INHERIT' }, { ...floorPolicy, extra: true }]) {
    assert.throws(() => parseOperatingPolicy({ ...policy, floorPolicy: invalid }, target));
  }
  assert.equal(parseOperatingPolicy({ ...missing, scope: 'FLOOR', targetId: floorId, version: 0, mode: 'INHERIT', windows: [] }, floor).version, 0);
});

test('F22 FLOOR monthly closures retain all three sources and reject a stale floor version', async () => {
  const today = koreanToday(), month = today.slice(0, 7), range = operatingMonthRange(month);
  const read = async (stale = false) => loadUpcomingClosures(target, true, policy, month, new AbortController().signal, async function (this: undefined, path) {
    assert.equal(this, undefined);
    return Response.json({ ...range, version: path.includes('/spaces/') ? 1 : path.includes('/floors/') ? stale ? 1 : 2 : 3, dates: [today] });
  });
  assert.deepEqual(await read(), [
    { date: today, inherited: false, source: 'SPACE' },
    { date: today, inherited: true, source: 'BUILDING' },
    { date: today, inherited: true, source: 'FLOOR' },
  ]);
  await assert.rejects(read(true), /Inconsistent closure versions/);
});

test('F22 FLOOR summary intersects building/floor/space and inherited space follows the floor', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/F22-FLOOR/ssr', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const ui = await vite.ssrLoadModule('/src/features/buildings/OperatingHours.tsx') as typeof import('../src/features/buildings/OperatingHours.tsx');
    assert.deepEqual(ui.effectiveWeeklyWindows(policy), week('11:00', '16:00'));
    const inherited = { ...policy, mode: 'INHERIT' as const, windows: [] };
    assert.deepEqual(ui.effectiveWeeklyWindows(inherited), week('10:00', '16:00'));
    const markup = renderToStaticMarkup(createElement(ui.OperatingSummary, { policy: inherited }));
    assert.match(markup, /층 설정 따름/);
    assert.match(markup, /10:00~16:00/);
    assert.match(markup, /층 운영 시간 제한/);
  } finally { await vite.close(); }
});
