import assert from 'node:assert/strict';
import test from 'node:test';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import type { Request } from 'express';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { AuthError, AuthSecurity, tokenHash } from '../src/modules/auth/auth-security.js';
import type { Actor, AuthService } from '../src/modules/auth/auth.service.js';
import { requireFreshMfa } from '../src/modules/auth/mfa-freshness.js';
import { BuildingService } from '../src/modules/buildings/building.service.js';
import { OperatingService } from '../src/modules/buildings/operating.service.js';
import { fullWeek } from '../src/modules/buildings/operating-policy.js';

const buildingId = '11111111-1111-4111-8111-111111111111';
const floorId = '22222222-2222-4222-8222-222222222222';
const spaceId = '33333333-3333-4333-8333-333333333333';
const buildingPolicyId = '44444444-4444-4444-8444-444444444444';
const token = 'A'.repeat(43);
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

function fixture() {
  const security = new AuthSecurity({ target: 'test', origin: 'http://127.0.0.1:5174', secret: token, secure: false });
  const now = Date.now();
  const actor: Actor = {
    id: '55555555-5555-4555-8555-555555555555', email: 'f22@space-hub.invalid', name: 'Synthetic',
    status: 'ACTIVE', role: 'SUPER_ADMIN', authVersion: 0, issuedVersion: 0, tokenHash: tokenHash(token), revokedAt: null,
    idleExpiresAt: new Date(now + 1800000), absoluteExpiresAt: new Date(now + 28800000),
    mfaVerifiedAt: new Date(now - 1000), factorState: 'ACTIVE', factorVersion: 'factor', mfaFactorVersion: 'factor'
  };
  const request = new IncomingMessage(new Socket()) as Request;
  request.socket.destroy();
  request.headers = { origin: security.config.origin, cookie: 'sh_session_test=' + token, 'x-csrf-token': security.sessionCsrf(actor.tokenHash) };
  Object.defineProperty(request, 'ip', { value: '127.0.0.1' });
  const state = {
    building: { id: buildingId, status: 'ACTIVE', version: 1 },
    floor: { id: floorId, status: 'ACTIVE', version: 1 },
    space: { id: spaceId, status: 'ACTIVE', version: 1 },
    policies: [{ id: buildingPolicyId, buildingId: buildingId as string | null, floorId: null as string | null, spaceId: null as string | null, mode: 'WEEKLY', version: 1 }],
    windows: fullWeek().map(row => ({ ...row, policyId: buildingPolicyId })),
    closures: [] as { policyId: string; date: string }[],
    events: [] as unknown[],
    failEvent: false,
    expireAfterParent: false
  };
  const calls: string[] = [];
  function queryParts(input: unknown, values: unknown[]) {
    if (Array.isArray(input)) return { sql: input.join('?'), values };
    const statement = input as { sql: string; values: unknown[] };
    return { sql: statement.sql, values: statement.values };
  }
  const tx = {
    $queryRaw: async (input: unknown, ...values: unknown[]) => {
      const q = queryParts(input, values);
      calls.push(q.sql);
      if (q.sql.includes('FROM app.buildings')) {
        if (state.expireAfterParent) actor.mfaVerifiedAt = new Date(Date.now() - 300000);
        return q.values[0] === buildingId ? [state.building] : [];
      }
      if (q.sql.includes('FROM app.floors')) return q.values[0] === floorId && q.values[1] === buildingId ? [state.floor] : [];
      if (q.sql.includes('FROM app.spaces')) return q.values[0] === spaceId && q.values[1] === floorId ? [state.space] : [];
      if (q.sql.includes('FROM app.operating_policies')) return structuredClone(state.policies.filter(row => row.buildingId === q.values[0] || (row.floorId !== null && row.floorId === q.values[1]) || (row.spaceId !== null && row.spaceId === q.values[2])));
      if (q.sql.includes('FROM app.operating_windows')) return structuredClone(state.windows.filter(row => (q.values[0] as string[]).includes(row.policyId)));
      if (q.sql.includes('FROM app.operating_closures')) return state.closures.filter(row => (q.values[0] as string[]).includes(row.policyId)
        && row.date >= String(q.values[1]) && row.date <= String(q.values[2])).map(row => ({ ...row, date: new Date(row.date + 'T00:00:00Z') }));
      return [];
    },
    $executeRaw: async (input: unknown, ...values: unknown[]) => {
      const q = queryParts(input, values);
      calls.push(q.sql);
      if (q.sql.startsWith('INSERT INTO app.operating_policies')) state.policies.push({ id: String(q.values[0]), buildingId: null, floorId: q.sql.includes('"floorId"') ? String(q.values[1]) : null, spaceId: q.sql.includes('"spaceId"') ? String(q.values[1]) : null, mode: String(q.values[2]), version: 1 });
      else if (q.sql.startsWith('DELETE FROM app.operating_windows')) state.windows = state.windows.filter(row => row.policyId !== q.values[0]);
      else if (q.sql.startsWith('INSERT INTO app.operating_windows')) state.windows.push({ policyId: String(q.values[0]), weekday: Number(q.values[1]), startMinute: Number(q.values[2]), endMinute: Number(q.values[3]) });
      else if (q.sql.startsWith('UPDATE app.operating_policies')) {
        const policy = state.policies.find(row => row.id === q.values[2])!;
        policy.mode = String(q.values[0]);
        policy.version = Number(q.values[1]);
      }
      else if (q.sql.startsWith('INSERT INTO app.operating_closures')) state.closures.push({ policyId: String(q.values[0]), date: String(q.values[1]) });
      else if (q.sql.startsWith('DELETE FROM app.operating_closures')) state.closures = state.closures.filter(row => row.policyId !== q.values[0] || row.date !== q.values[1]);
      else if (q.sql.startsWith('UPDATE app.buildings')) state.building.version++;
      else if (q.sql.startsWith('UPDATE app.floors')) state.floor.version++;
      else if (q.sql.startsWith('UPDATE app.spaces')) state.space.version++;
      else if (q.sql.startsWith('INSERT INTO app.operating_policy_events')) {
        if (state.failEvent) throw new Error('SYNTHETIC_F22_EVENT_FAILURE');
        state.events.push(q.values);
      }
      else throw new Error('Unexpected synthetic mutation');
      return 1;
    }
  };
  const db = {
    $transaction: async <T>(work: (value: typeof tx) => Promise<T>) => {
      const before = structuredClone(state);
      try { return await work(tx); }
      catch (error) { Object.assign(state, before); throw error; }
    }
  } as unknown as PrismaService;
  const auth = {
    security,
    authenticate: async () => actor,
    actorInTransaction: async () => actor,
    lockMfaRows: async () => {},
    requireFreshMfa: (current: Actor) => requireFreshMfa(current),
    browser: { rate: async () => {} }
  } as unknown as AuthService;
  const gate = new BuildingService(db, auth);
  return { service: new OperatingService(db, gate, auth), state, calls, request, actor };
}

test('F22 public policy DTO, version0 space inheritance, range/closures and no actor/event exposure', async () => {
  const f = fixture();
  const policy = await f.service.read(f.request, { buildingId, floorId, spaceId }, {}, false, 'policy');
  assert.equal('version' in policy && policy.version, 0);
  assert.equal('mode' in policy && policy.mode, 'INHERIT');
  const body = JSON.stringify(policy);
  assert.equal(body.includes('actor') || body.includes(f.actor.email) || body.includes('events'), false);
  assert.equal(body.includes('24:00'), true);
  const availability = await f.service.read(f.request, { buildingId }, { from: '2026-12-02', to: '2026-12-02' }, false, 'availability');
  assert.equal('days' in availability && availability.days?.length, 1);
  await assert.rejects(f.service.read(f.request, { buildingId }, { from: '2026-12-01', to: '2027-01-01' }, false, 'availability'), code('VALIDATION_FAILED'));
});

test('F22 initial space save/version conflicts/no-op and resource version all follow one locked path', async () => {
  const f = fixture();
  const target = { buildingId, floorId, spaceId };
  const body = { expectedVersion: 0, mode: 'WEEKLY', windows: [{ weekday: 3, start: '09:00', end: '17:00' }] };
  const saved = await f.service.write(f.request, target, body, 'POLICY_UPDATED');
  assert.equal('version' in saved && saved.version, 1);
  assert.equal(f.state.space.version, 2);
  assert.equal(f.state.events.length, 1);
  await assert.rejects(f.service.write(f.request, target, body, 'POLICY_UPDATED'), code('OPERATING_POLICY_CONFLICT'));
  await f.service.write(f.request, target, { ...body, expectedVersion: 1 }, 'POLICY_UPDATED');
  assert.equal(f.state.space.version, 2);
  assert.equal(f.state.events.length, 1);
  const locks = f.calls.filter(sql => /FROM app\.(users|buildings|floors|spaces|operating_policies)/.test(sql));
  assert.match(locks[0]!, /FROM app.users/);
  assert.ok(locks.findIndex(sql => sql.includes('FROM app.buildings')) < locks.findIndex(sql => sql.includes('FROM app.floors')));
  assert.ok(locks.findIndex(sql => sql.includes('FROM app.spaces')) < locks.findIndex(sql => sql.includes('FROM app.operating_policies')));
});

test('F22 closure registration/deletion share policy version, preserve no-op and roll back event failure', async () => {
  const f = fixture();
  const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  assert.deepEqual(await f.service.write(f.request, { buildingId }, { expectedVersion: 1 }, 'CLOSURE_ADDED', date), { version: 2, date, closed: true });
  await f.service.write(f.request, { buildingId }, { expectedVersion: 2 }, 'CLOSURE_ADDED', date);
  assert.equal(f.state.events.length, 1);
  assert.equal(f.state.building.version, 2);
  await assert.rejects(f.service.write(f.request, { buildingId }, { expectedVersion: 1 }, 'CLOSURE_REMOVED', date), code('OPERATING_POLICY_CONFLICT'));
  await f.service.write(f.request, { buildingId }, { expectedVersion: 2 }, 'CLOSURE_REMOVED', date);
  assert.equal(f.state.closures.length, 0);
  f.state.failEvent = true;
  const before = JSON.stringify(f.state);
  await assert.rejects(f.service.write(f.request, { buildingId }, { expectedVersion: 3 }, 'CLOSURE_ADDED', date), code('SERVICE_NOT_READY'));
  assert.equal(JSON.stringify(f.state), before);
});

test('F22 real resource gate enforces role/Origin/CSRF/MFA including expiry after parent lock', async () => {
  for (const mutation of ['member', 'origin', 'csrf', 'stale', 'post-lock'] as const) {
    const f = fixture();
    if (mutation === 'member') f.actor.role = 'MEMBER';
    if (mutation === 'origin') f.request.headers.origin = 'http://127.0.0.1:43122';
    if (mutation === 'csrf') f.request.headers['x-csrf-token'] = 'invalid';
    if (mutation === 'stale') f.actor.mfaVerifiedAt = new Date(Date.now() - 300000);
    if (mutation === 'post-lock') f.state.expireAfterParent = true;
    const expected = { member: 'FORBIDDEN', origin: 'ORIGIN_FORBIDDEN', csrf: 'CSRF_INVALID', stale: 'MFA_FRESH_REQUIRED', 'post-lock': 'MFA_FRESH_REQUIRED' }[mutation];
    await assert.rejects(f.service.write(f.request, { buildingId }, { expectedVersion: 1, mode: 'WEEKLY', windows: [] }, 'POLICY_UPDATED'), code(expected));
    assert.equal(f.state.events.length, 0);
  }
});

test('F22 parent mismatches and non-operating public resources stay hidden; admin sees NOT_OPERATING', async () => {
  const f = fixture();
  await assert.rejects(f.service.read(f.request, { buildingId, floorId: spaceId, spaceId }, {}, false, 'policy'), code('FLOOR_NOT_FOUND'));
  f.state.building.status = 'INACTIVE';
  await assert.rejects(f.service.read(f.request, { buildingId }, {}, false, 'policy'), code('BUILDING_NOT_FOUND'));
  const availability = await f.service.read(f.request, { buildingId }, { from: '2026-12-02', to: '2026-12-02' }, true, 'availability');
  assert.equal('days' in availability && availability.days?.[0]?.reason, 'NOT_OPERATING');
});


test('F22 FLOOR lazy inheritance, resource version, downstream closures and parent guards', async () => {
  const f = fixture();
  const target = { buildingId, floorId };
  const initial = await f.service.read(f.request, target, {}, true, 'policy');
  assert.equal('scope' in initial && initial.scope, 'FLOOR');
  assert.equal('version' in initial && initial.version, 0);
  await f.service.write(f.request, target, { expectedVersion: 0, mode: 'WEEKLY', windows: [{ weekday: 3, start: '10:00', end: '16:00' }] }, 'POLICY_UPDATED');
  assert.equal(f.state.floor.version, 2);
  assert.equal(f.state.space.version, 1);
  const result = await f.service.read(f.request, { ...target, spaceId }, { from: '2026-12-02', to: '2026-12-02' }, true, 'availability');
  assert.deepEqual('days' in result && result.days?.[0]?.intervals, [{ start: '10:00', end: '16:00' }]);
  const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  await f.service.write(f.request, target, { expectedVersion: 1 }, 'CLOSURE_ADDED', date);
  const closed = await f.service.read(f.request, { ...target, spaceId }, { from: date, to: date }, true, 'availability');
  assert.equal('days' in closed && closed.days?.[0]?.reason, 'CLOSED');
  await assert.rejects(f.service.write(f.request, target, { expectedVersion: 1 }, 'CLOSURE_REMOVED', date), code('OPERATING_POLICY_CONFLICT'));
  await assert.rejects(f.service.read(f.request, { buildingId, floorId: spaceId }, {}, true, 'policy'), code('FLOOR_NOT_FOUND'));
  f.state.floor.status = 'INACTIVE';
  await assert.rejects(f.service.read(f.request, target, {}, false, 'policy'), code('FLOOR_NOT_FOUND'));
});
