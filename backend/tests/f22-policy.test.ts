import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError } from '../src/modules/auth/auth-security.js';
import {
  closureDate, dateRange, effectiveDay, fullWeek, koreaDate, operatingDate,
  operatingIntervalAllowed, weeklyInput, type OperatingSnapshot
} from '../src/modules/buildings/operating-policy.js';
import { deletionImpact } from '../src/modules/buildings/deletion-policy.js';

const invalid = (error: unknown) => error instanceof AuthError && error.code === 'VALIDATION_FAILED';
const snapshot = (): OperatingSnapshot => ({ active: true, building: { windows: fullWeek(), closures: [] }, space: null });

test('F22 strict weekly input normalizes adjacent intervals and retains Sunday0/full day/default inheritance', () => {
  const parsed = weeklyInput({ expectedVersion: 1, mode: 'WEEKLY', windows: [
    { weekday: 0, start: '12:00', end: '24:00' }, { weekday: 0, start: '00:00', end: '12:00' }
  ] }, true);
  assert.deepEqual(parsed.windows, [{ weekday: 0, startMinute: 0, endMinute: 1440 }]);
  assert.deepEqual(effectiveDay(snapshot(), '2026-12-06'), { date: '2026-12-06', intervals: [{ start: '00:00', end: '24:00' }], reason: null });
  assert.equal(weeklyInput({ expectedVersion: 0, mode: 'INHERIT', windows: [] }, false).mode, 'INHERIT');
  assert.deepEqual(weeklyInput({ expectedVersion: 1, mode: 'WEEKLY', windows: [] }, true).windows, []);
});

test('F22 input rejects unknown/numeric-string fields, inverse/overlap/duplicate/cross-midnight and raw limits', () => {
  const base = { expectedVersion: 1, mode: 'WEEKLY', windows: [{ weekday: 0, start: '09:00', end: '10:00' }] };
  for (const input of [
    { ...base, expectedVersion: '1' }, { ...base, expectedVersion: -1 }, { ...base, extra: true },
    { ...base, mode: 'INHERIT' }, { ...base, mode: 'unknown' },
    ...[
      { weekday: '0', start: '09:00', end: '10:00' },
      { weekday: 7, start: '09:00', end: '10:00' },
      { weekday: 0, start: '24:00', end: '24:00' },
      { weekday: 0, start: '10:00', end: '09:00' },
      { weekday: 0, start: '09:00', end: '09:00' },
      { weekday: 0, start: '9:00', end: '10:00' },
      { weekday: 0, start: '09:00', end: '24:01' },
      { weekday: 0, start: '09:00', end: '10:00', extra: 1 }
    ].map(row => ({ ...base, windows: [row] })),
    { ...base, windows: [...base.windows, ...base.windows] },
    { ...base, windows: [...base.windows, { weekday: 0, start: '09:30', end: '10:30' }] },
    { ...base, windows: Array.from({ length: 5 }, (_, n) => ({ weekday: 0, start: `0${n}:00`, end: `0${n}:30` })) },
    { ...base, windows: Array.from({ length: 29 }, () => base.windows[0]) }
  ]) assert.throws(() => weeklyInput(input, true), invalid);
  assert.throws(() => weeklyInput({ ...base, mode: 'INHERIT' }, false), invalid);
});

test('F22 dates enforce real Gregorian dates, inclusive31, KST midnight/leap-day and closure366 boundary', () => {
  assert.equal(operatingDate('2028-02-29'), '2028-02-29');
  assert.deepEqual(dateRange('2028-02-28', '2028-03-01'), ['2028-02-28', '2028-02-29', '2028-03-01']);
  assert.equal(dateRange('2026-12-01', '2026-12-31').length, 31);
  for (const date of ['2026-02-29', '2026-04-31', '2026-2-01', '', '2026-12-01T00:00:00Z', '0000-01-01']) assert.throws(() => operatingDate(date), invalid);
  assert.throws(() => dateRange('2026-12-01', '2027-01-01'), invalid);
  assert.throws(() => dateRange('2026-12-02', '2026-12-01'), invalid);
  const midnight = Date.parse('2026-12-01T15:00:00Z');
  assert.equal(koreaDate(midnight - 1), '2026-12-01');
  assert.equal(koreaDate(midnight), '2026-12-02');
  assert.equal(closureDate('2026-12-02', midnight), '2026-12-02');
  assert.equal(closureDate('2027-12-03', midnight), '2027-12-03');
  assert.throws(() => closureDate('2026-12-01', midnight), invalid);
  assert.throws(() => closureDate('2027-12-04', midnight), invalid);
});

test('F22 status/closure precedence, inherited limits and weekly intersection never reopen the building', () => {
  const state = snapshot();
  state.building.windows = [{ weekday: 3, startMinute: 540, endMinute: 1080 }];
  state.space = { mode: 'INHERIT', windows: [], closures: [] };
  assert.deepEqual(effectiveDay(state, '2026-12-02').intervals, [{ start: '09:00', end: '18:00' }]);
  state.space = { mode: 'WEEKLY', windows: [{ weekday: 3, startMinute: 480, endMinute: 600 }, { weekday: 3, startMinute: 1020, endMinute: 1200 }], closures: [] };
  assert.deepEqual(effectiveDay(state, '2026-12-02').intervals, [{ start: '09:00', end: '10:00' }, { start: '17:00', end: '18:00' }]);
  assert.equal(effectiveDay(state, '2026-12-03').reason, 'OUTSIDE_HOURS');
  state.space.closures = ['2026-12-02'];
  assert.equal(effectiveDay(state, '2026-12-02').reason, 'CLOSED');
  state.space.closures = [];
  state.building.closures = ['2026-12-02'];
  assert.equal(effectiveDay(state, '2026-12-02').reason, 'CLOSED');
  state.active = false;
  assert.equal(effectiveDay(state, '2026-12-02').reason, 'NOT_OPERATING');
});

test('F22 whole-interval predicate is half-open, includes every KST day and does not ignore seconds/gaps', () => {
  const state = snapshot();
  assert.equal(operatingIntervalAllowed(state, new Date('2026-12-01T14:30Z'), new Date('2026-12-01T15:30Z')), true);
  state.building.closures = ['2026-12-02'];
  assert.equal(operatingIntervalAllowed(state, new Date('2026-12-01T14:30Z'), new Date('2026-12-01T15:00Z')), true);
  assert.equal(operatingIntervalAllowed(state, new Date('2026-12-01T14:30Z'), new Date('2026-12-01T15:00:00.001Z')), false);
  state.building.closures = [];
  state.building.windows = [{ weekday: 3, startMinute: 540, endMinute: 600 }];
  assert.equal(operatingIntervalAllowed(state, new Date('2026-12-02T00:00Z'), new Date('2026-12-02T01:00Z')), true);
  assert.equal(operatingIntervalAllowed(state, new Date('2026-12-02T00:00Z'), new Date('2026-12-02T01:00:00.001Z')), false);
  assert.throws(() => operatingIntervalAllowed(state, new Date('invalid'), new Date()), invalid);
  assert.throws(() => operatingIntervalAllowed(state, new Date(1), new Date(1)), invalid);
});

test('F22 deletion count contract includes policy/windows/closures/events in related-data detection', () => {
  const impact = deletionImpact({ buildings: 1, floors: 0, spaces: 0, spaceAmenityLinks: 0, spacePhotos: 0, buildingEvents: 0, floorEvents: 0, spaceEvents: 0,
    operatingPolicies: 1, operatingWindows: 7, operatingClosures: 1, operatingPolicyEvents: 1 });
  assert.equal(impact.hasRelatedData, true);
  assert.equal(impact.operatingWindows, 7);
});


test('F22 FLOOR three-way intersections, inherited restrictions and closure priority', () => {
  const snapshot = { active: true,
    building: { windows: [{ weekday: 3, startMinute: 540, endMinute: 1080 }], closures: [] as string[] },
    floor: { mode: 'WEEKLY' as const, windows: [{ weekday: 3, startMinute: 600, endMinute: 960 }], closures: [] as string[] },
    space: { mode: 'WEEKLY' as const, windows: [{ weekday: 3, startMinute: 660, endMinute: 1020 }], closures: [] as string[] } };
  assert.deepEqual(effectiveDay(snapshot, '2026-12-02').intervals, [{ start: '11:00', end: '16:00' }]);
  snapshot.floor.closures.push('2026-12-02');
  assert.equal(effectiveDay(snapshot, '2026-12-02').reason, 'CLOSED');
  assert.equal(operatingIntervalAllowed(snapshot, new Date('2026-12-02T02:00:00Z'), new Date('2026-12-02T03:00:00Z')), false);
});
