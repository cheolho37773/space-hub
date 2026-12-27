import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { AppModule } from '../dist/src/app.module.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { AuthError, AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { MfaCrypto } from '../dist/src/modules/auth/mfa-crypto.js';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';
import { GoogleAuthService } from '../dist/src/modules/auth/google.service.js';
import { SpaceBlockService } from '../dist/src/modules/reservations/space-block.service.js';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
import { configureHttp } from '../dist/src/common/http/configure.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { BACKEND, loadTargetEnv } from './settings.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
import { trackFixtureThrottleKeys } from './f27-raw-query-tracker.mjs';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const ORIGIN = 'http://127.0.0.1:43122';

export async function createOperatingFixture({ floorExceptions = false, discovery = false, timetable = false, reservations = false, reservationDetails = false, reservationEdit = false, myReservations = false, participantSearch = false, adminReservations = false, port = 43121 } = {}) {
  const client = await openF22Database();
  const namespace = 'f22-' + randomUUID();
  const directory = join(BACKEND, '.cache/F22', namespace);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const manifestPath = join(directory, 'manifest.json');
  const authConfig = { target: 'dev', secret: randomBytes(32).toString('base64url'), origin: ORIGIN, secure: false };
  const mfaConfig = {
    target: 'dev', keyId: 'local-dev-v1',
    encryptionKey: randomBytes(32).toString('base64url'), recoverySecret: randomBytes(32).toString('base64url')
  };
  const security = new AuthSecurity(authConfig);
  const crypto = new MfaCrypto(mfaConfig);
  const owned = { userIds: [], sessionIds: [], buildingIds: [], floorIds: [], spaceIds: [] };
  const users = new Map();
  const ownedThrottleKeys = new Set();
  const roles = {};
  const targets = {};
  let app;
  let listening = false;
  let preparing = true;
  let cleaning = false;
  let closed = false;
  let written = false;
  let baseUrl = 'http://127.0.0.1:43121';
  const manifest = {
    version: 1, namespace, baseUrl, origin: ORIGIN,
    syntheticOnly: true, realAuthGate: true, cleanupOwnedOnly: true, resourceRateOptIn: true,
    ready: false, roles, targets, owned, createdAt: new Date().toISOString()
  };
  function persist() {
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600, flag: written ? 'w' : 'wx' });
    written = true;
  }
  const before = (await client.query(`SELECT
    (SELECT count(*)::int FROM app.users) AS users,
    (SELECT count(*)::int FROM app.sessions) AS sessions,
    (SELECT count(*)::int FROM app.password_credentials) AS credentials,
    (SELECT count(*)::int FROM app.mfa_factors) AS factors,
    (SELECT count(*)::int FROM app.auth_throttles) AS throttles,
    (SELECT count(*)::int FROM app.buildings) AS buildings,
    (SELECT count(*)::int FROM app.floors) AS floors,
    (SELECT count(*)::int FROM app.spaces) AS spaces`)).rows[0];

  async function createUser(name, status, role) {
    const id = randomUUID();
    const credential = await hashPassword(randomBytes(32).toString('base64url'));
    await client.query('BEGIN');
    try {
      await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,now())', [id, namespace + '.' + name + '@space-hub.invalid', (participantSearch ? namespace + ' ' : 'F22 synthetic ') + name, status, role]);
      await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, credential]);
      const authVersion = (await client.query('SELECT "authVersion" FROM app.users WHERE id=$1', [id])).rows[0].authVersion;
      const user = { id, authVersion, factorVersion: null };
      if (role === 'SUPER_ADMIN') {
        user.factorVersion = randomUUID();
        const sealed = crypto.encrypt(crypto.seed(), id, 'factor:' + user.factorVersion);
        await client.query(`INSERT INTO app.mfa_factors("userId",state,"factorVersion","recoveryGeneration",ciphertext,nonce,tag,"keyId","enabledAt","lastAcceptedStep")
          VALUES($1,'ACTIVE',$2,$3,$4,$5,$6,$7,now(),0)`, [id, user.factorVersion, randomUUID(), sealed.ciphertext, sealed.nonce, sealed.tag, sealed.keyId]);
      }
      await client.query('COMMIT');
      owned.userIds.push(id);
      users.set(name, user);
      persist();
      return user;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  async function createSession(user, kind = 'normal') {
    assert.ok(owned.userIds.includes(user.id), 'Owned synthetic user required');
    const id = randomUUID(), token = randomBytes(32).toString('base64url');
    const now = Date.now(), expired = kind === 'expired';
    const lastSeen = new Date(expired ? now - 3600000 : now);
    const absolute = new Date(expired ? now - 1000 : now + 28800000);
    const idle = new Date(expired ? now - 1000 : now + 1800000);
    const verified = user.factorVersion && !['noMfa', 'recovery', 'expired'].includes(kind) ? new Date(now) : null;
    await client.query(`INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","createdAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt","mfaVerifiedAt","mfaFactorVersion","mfaRecoveryUntil","familyId","authenticationMethod")
      VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$1,'PASSWORD')`, [id, user.id, tokenHash(token), user.authVersion, lastSeen, idle, absolute, verified,
      verified ? user.factorVersion : null, kind === 'recovery' ? new Date(now + 900000) : null]);
    owned.sessionIds.push(id);
    persist();
    return { cookie: 'sh_session_dev=' + token, csrf: security.sessionCsrf(tokenHash(token)) };
  }

  async function request(role, path, method = 'GET', body) {
    const response = await fetch(baseUrl + path, {
      method, redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: { Origin: ORIGIN, Cookie: role.cookie, 'X-CSRF-Token': role.csrf, Connection: 'close', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }

  function allowed(path, method) {
    if (preparing && method === 'POST' && path === '/api/admin/buildings') return true;
    // Own-reservation list is scoped by the synthetic session user, so only fixture-created reservations appear.
    if (myReservations && method === 'GET' && path === '/api/me/reservations') return true;
    if (participantSearch && method === 'POST' && path === '/api/reservation-participants/search') return true;
    const parts = path.split('/').filter(Boolean);
    if (reservations && parts[0] === 'api' && parts[1] === 'spaces' && owned.spaceIds.includes(parts[2])
      && parts[3] === 'reservations' && parts.length === 4 && method === 'POST') return true;
    const offset = parts[1] === 'admin' ? 2 : 1;
    if (parts[0] !== 'api' || parts[offset] !== 'buildings' || !owned.buildingIds.includes(parts[offset + 1])) return false;
    if (timetable && method === 'GET' && parts.slice(offset + 2).join('/') === 'timetable') return true;
    if (discovery && method === 'GET' && parts.slice(offset + 2).join('/') === 'spaces/search') return true;
    let index = offset + 2;
    if (parts[index] === 'floors') {
      if (parts.length === index + 1) return preparing && method === 'POST';
      if (!owned.floorIds.includes(parts[index + 1])) return false;
      index += 2;
      if (parts[index] === 'spaces') {
        if (parts.length === index + 1) return preparing && method === 'POST';
        if (!owned.spaceIds.includes(parts[index + 1])) return false;
        index += 2;
      }
    }
    const suffix = parts.slice(index).join('/');
    if (['operating-policy', 'operating-availability', 'closures'].includes(suffix) || /^closures\/\d{4}-\d{2}-\d{2}$/.test(suffix)) return true;
    if (suffix === 'deletion-preview') return true;
    if (suffix === 'deactivate') return preparing && method === 'POST';
    if (!suffix && method === 'GET' && floorExceptions) return parts[index - 2] === 'floors';
    if (!suffix && method === 'DELETE') return cleaning || timetable || parts[offset + 1] === targets.deletion?.buildingId;
    return false;
  }

  async function target(name, second = false) {
    const created = await request(roles.admin, '/api/admin/buildings', 'POST', { name: namespace + ' ' + name });
    assert.equal(created.status, 201, 'Synthetic building setup must succeed');
    const building = created.body.building;
    assert.ok(UUID.test(building.id) && building.name === namespace + ' ' + name);
    owned.buildingIds.push(building.id);
    persist();
    const floor = await request(roles.admin, `/api/admin/buildings/${building.id}/floors`, 'POST', { name: 'F22', sortOrder: 0 });
    assert.equal(floor.status, 201);
    assert.ok(UUID.test(floor.body.floor.id));
    owned.floorIds.push(floor.body.floor.id);
    persist();
    const path = `/api/admin/buildings/${building.id}/floors/${floor.body.floor.id}/spaces`;
    const createSpace = async label => {
      const amenities = discovery ? (await client.query('SELECT id FROM app.amenities ORDER BY id LIMIT 2')).rows.map(row => row.id) : [];
      const second = discovery && label.includes('second');
      const space = await request(roles.admin, path, 'POST', { name: label, type: second ? 'CONSULTATION_ROOM' : 'MEETING_ROOM', capacity: second ? 8 : 4, guide: null, amenityIds: second ? amenities : amenities.slice(0, 1) });
      assert.equal(space.status, 201);
      assert.ok(UUID.test(space.body.space.id));
      owned.spaceIds.push(space.body.space.id);
      persist();
      return space.body.space.id;
    };
    const row = { buildingId: building.id, floorId: floor.body.floor.id, spaceId: await createSpace('F22 room') };
    if (second) row.secondSpaceId = await createSpace('F22 second room');
    if (name === 'primary' && floorExceptions) {
      const extraFloor = await request(roles.admin, `/api/admin/buildings/${building.id}/floors`, 'POST', { name: 'F22 other floor', sortOrder: 1 });
      assert.equal(extraFloor.status, 201);
      row.secondFloorId = extraFloor.body.floor.id;
      owned.floorIds.push(row.secondFloorId);
      const extraSpace = await request(roles.admin, `/api/admin/buildings/${building.id}/floors/${row.secondFloorId}/spaces`, 'POST',
        { name: 'Other floor room', type: 'MEETING_ROOM', capacity: 4, guide: null, amenityIds: [] });
      assert.equal(extraSpace.status, 201);
      row.otherFloorSpaceId = extraSpace.body.space.id;
      owned.spaceIds.push(row.otherFloorSpaceId);
    }
    targets[name] = row;
    persist();
    if (name === 'inactiveBuilding') assert.equal((await request(roles.admin, `/api/admin/buildings/${row.buildingId}/deactivate`, 'POST', { expectedVersion: 1, reason: 'F22 synthetic state' })).status, 200);
    if (name === 'inactiveFloor') assert.equal((await request(roles.admin, `/api/admin/buildings/${row.buildingId}/floors/${row.floorId}/deactivate`, 'POST', { expectedVersion: 1, reason: 'F22 synthetic state' })).status, 200);
    if (name === 'inactiveSpace') assert.equal((await request(roles.admin, path + '/' + row.spaceId + '/deactivate', 'POST', { expectedVersion: 1, reason: 'F22 synthetic state' })).status, 200);
  }

  async function close() {
    if (closed) return;
    closed = true;
    cleaning = true;
    let complete = false;
    try {
      if (app) {
        const admin = users.get('admin');
        if (admin && listening) {
          // Fresh proof is only for deleting this fixture's own synthetic resources.
          const cleanup = await createSession(admin);
          for (const id of [...owned.buildingIds].reverse()) {
            const path = '/api/admin/buildings/' + id;
            const preview = await request(cleanup, path + '/deletion-preview');
            if (preview.status === 404) continue;
            assert.equal(preview.status, 200);
            assert.equal((await request(cleanup, path, 'DELETE', { confirmationToken: preview.body.confirmationToken })).status, 204);
          }
        }
        await app.close();
      }
      await client.query('BEGIN');
      try {
        if (ownedThrottleKeys.size) await client.query('DELETE FROM app.auth_throttles WHERE key=ANY($1::text[])', [[...ownedThrottleKeys]]);
        await client.query('DELETE FROM app.sessions WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.mfa_factors WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[]) AND email LIKE $2', [owned.userIds, namespace + '.%@space-hub.invalid']);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      const after = (await client.query(`SELECT
        (SELECT count(*)::int FROM app.users) AS users,
        (SELECT count(*)::int FROM app.sessions) AS sessions,
        (SELECT count(*)::int FROM app.password_credentials) AS credentials,
        (SELECT count(*)::int FROM app.mfa_factors) AS factors,
        (SELECT count(*)::int FROM app.auth_throttles) AS throttles,
        (SELECT count(*)::int FROM app.buildings) AS buildings,
        (SELECT count(*)::int FROM app.floors) AS floors,
        (SELECT count(*)::int FROM app.spaces) AS spaces`)).rows[0];
      assert.deepEqual(after, before, 'Fixture must preserve pre-existing safe counts');
      complete = true;
    } finally {
      if (app) await app.close().catch(() => {});
      manifest.ready = false;
      manifest.closedAt = new Date().toISOString();
      manifest.cleanupComplete = complete;
      manifest.roles = {};
      persist();
      await client.end();
    }
  }

  try {
    persist();
    const admin = await createUser('admin', 'ACTIVE', 'SUPER_ADMIN');
    roles.admin = await createSession(admin);
    roles.noMfa = await createSession(admin, 'noMfa');
    roles.recovery = await createSession(admin, 'recovery');
    roles.expired = await createSession(admin, 'expired');
    if (reservationDetails) {
      roles.attendee = await createSession(await createUser('attendee', 'ACTIVE', 'MEMBER'));
      roles.outsider = await createSession(await createUser('outsider', 'ACTIVE', 'MEMBER'));
    }
    roles.member = await createSession(await createUser('member', 'ACTIVE', 'MEMBER'));
    roles.pending = await createSession(await createUser('pending', 'PENDING', 'MEMBER'));
    roles.suspended = await createSession(await createUser('suspended', 'SUSPENDED', 'MEMBER'));
    if (participantSearch) {
      for (let index = 0; index < 23; index++) await createUser('search-' + String(index).padStart(2, '0'), 'ACTIVE', 'MEMBER');
      await client.query('UPDATE app.users SET department=$1 WHERE id=ANY($2::uuid[])', [namespace + ' department %_\\', owned.userIds]);
    }
    const runtime = readRuntimeConfig({ ...loadTargetEnv('app', 'dev'), DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' });
    const module = await Test.createTestingModule({ imports: [AppModule.register(runtime, authConfig, mfaConfig, {
      target: 'dev', enabled: false, clientId: '', clientSecret: '', redirectUri: ORIGIN + '/api/auth/google/callback', encryptionKey: ''
    })] })
      .overrideProvider(GoogleAuthService).useValue({})
      .overrideProvider(PhotoStorageService).useValue({ cleanupBatch: async () => {} }).compile();
    if (participantSearch) {
      const db = module.get(PrismaService);
      // Capture actual inserted keys without rebinding interactive transaction queries.
      trackFixtureThrottleKeys(db, ownedThrottleKeys);
      const transaction = db.$transaction;
      db.$transaction = function (...args) {
        return Reflect.apply(transaction, this, args).catch(error => {
          const prismaCode = /^P[0-9]{4}$/.test(error?.code ?? '') ? error.code : undefined;
          const codes = new Set();
          const inspect = (value, depth = 0) => {
            if (!value || typeof value !== 'object' || depth > 5) return;
            for (const [key, item] of Object.entries(value)) {
              if (['code', 'sqlState', 'sqlstate'].includes(key) && typeof item === 'string' && /^[0-9A-Z]{5}$/.test(item)) codes.add(item);
              if (['meta', 'cause', 'driverAdapterError', 'originalError'].includes(key)) inspect(item, depth + 1);
            }
          };
          inspect(error);
          console.error(JSON.stringify({ event: 'F27_FIXTURE_TRANSACTION_DIAGNOSTIC',
            errorClass: ['PrismaClientKnownRequestError', 'PrismaClientUnknownRequestError', 'AuthError', 'Error'].includes(error?.name) ? error.name : 'OtherError',
            prismaCode, sqlStates: [...codes], values: 'hidden'
          }));
          throw error;
        });
      };
    }
    app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
    app.use(async (request, response, next) => {
      const path = new URL(request.url, baseUrl).pathname;
      if (reservationDetails && request.method === 'GET' && /^\/api\/reservations\/[^/]+$/.test(path)) {
        const id = path.split('/').at(-1).toLowerCase();
        // UUID misses/invalid values exercise the real controller without exposing existing rows.
        try {
          const found = UUID.test(id) ? (await client.query('SELECT "spaceId" FROM app.reservations WHERE id=$1', [id])).rows[0] : null;
          if (found && !owned.spaceIds.includes(found.spaceId)) return response.status(404).end();
          return next();
        } catch { return response.status(503).end(); }
      }
      // B4 operator paths: every id/scope must belong to this fixture. Space-block bodies are checked in the service wrapper below.
      if (adminReservations) {
        const query = Object.fromEntries(new URL(request.url, baseUrl).searchParams);
        const listMatch = /^\/api\/admin\/(reservations|reservations\/upcoming-count|space-blocks)$/.exec(path);
        if (listMatch && request.method === 'GET') {
          const scoped = UUID.test(query.buildingId ?? '') && owned.buildingIds.includes(query.buildingId.toLowerCase())
            && (query.spaceId === undefined || (UUID.test(query.spaceId) && owned.spaceIds.includes(query.spaceId.toLowerCase())))
            && (query.floorId === undefined || (UUID.test(query.floorId) && owned.floorIds.includes(query.floorId.toLowerCase())));
          return scoped ? next() : response.status(404).end();
        }
        if (request.method === 'POST' && (path === '/api/admin/space-blocks' || path === '/api/admin/space-blocks/preview')) return next();
        const idMatch = /^\/api\/admin\/(reservations|space-blocks)\/([^/]+)\/(cancel|release)$/.exec(path);
        if (idMatch && request.method === 'POST') {
          const id = idMatch[2].toLowerCase();
          try {
            const table = idMatch[1] === 'reservations' ? 'reservations' : 'space_blocks';
            const found = UUID.test(id) ? (await client.query(`SELECT "spaceId" FROM app.${table} WHERE id=$1`, [id])).rows[0] : null;
            if (found && !owned.spaceIds.includes(found.spaceId)) return response.status(404).end();
            return next();
          } catch { return response.status(503).end(); }
        }
      }
      const editMatch = reservationEdit && /^\/api\/reservations\/([^/]+)(\/cancel)?$/.exec(path);
      if (editMatch && (editMatch[2] ? request.method === 'POST' : request.method === 'PATCH')) {
        const id = editMatch[1].toLowerCase();
        // Same ownership gate as detail reads: only reservations on fixture-owned spaces reach the controller.
        try {
          const found = UUID.test(id) ? (await client.query('SELECT "spaceId" FROM app.reservations WHERE id=$1', [id])).rows[0] : null;
          if (found && !owned.spaceIds.includes(found.spaceId)) return response.status(404).end();
          return next();
        } catch { return response.status(503).end(); }
      }
      if (allowed(path, request.method)) next();
      else response.status(404).end();
    });
    configureHttp(app, () => {});
    await app.listen(port, '127.0.0.1');
    baseUrl = await app.getUrl();
    manifest.baseUrl = baseUrl;
    listening = true;
    for (const name of ['primary', 'secondary', 'deletion', 'inactiveBuilding', 'inactiveFloor', 'inactiveSpace']) await target(name, name === 'primary');
    preparing = false;
    manifest.ready = true;
    persist();
    let failNextReservationWrite;
    if (reservations) {
      const db = app.get(PrismaService);
      const transact = db.$transaction.bind(db);
      let armed = null;
      failNextReservationWrite = (spaceId, stage) => {
        if (!owned.spaceIds.includes(spaceId) || !['participant', 'outbox'].includes(stage) || armed) throw new Error('F25_FIXTURE_FAULT_SCOPE_INVALID');
        armed = { spaceId, stage };
      };
      db.$transaction = (work, options) => {
        if (typeof work !== 'function') return transact(work, options);
        return transact(async tx => {
          let ownedCreation = false;
          const proxy = new Proxy(tx, {
            get(target, property) {
              const model = target[property];
              if (!['reservation', 'reservationParticipant', 'outboxEvent'].includes(property)) return typeof model === 'function' ? model.bind(target) : model;
              return new Proxy(model, {
                get(delegate, method) {
                  if (!['create', 'createMany'].includes(method)) return typeof delegate[method] === 'function' ? delegate[method].bind(delegate) : delegate[method];
                  return async args => {
                    if (property === 'reservation') ownedCreation = armed?.spaceId === args.data.spaceId;
                    const stage = property === 'reservationParticipant' ? 'participant' : property === 'outboxEvent' ? 'outbox' : null;
                    if (ownedCreation && armed && armed.stage === stage) {
                      armed = null;
                      throw new Error('F25_OWNED_TRANSACTION_FAULT');
                    }
                    return delegate[method](args);
                  };
                }
              });
            }
          });
          return work(proxy);
        }, options);
      };
    }
    if (adminReservations) {
      // Space-block bodies cannot be inspected in middleware; reject any non-owned building/space before the real service runs.
      const blocks = app.get(SpaceBlockService);
      for (const method of ['preview', 'create']) {
        const original = blocks[method].bind(blocks);
        blocks[method] = (request, value) => {
          const scoped = value && typeof value === 'object' && owned.buildingIds.includes(String(value.buildingId).toLowerCase())
            && Array.isArray(value.spaceIds) && value.spaceIds.every(id => owned.spaceIds.includes(String(id).toLowerCase()));
          if (!scoped) throw new AuthError('BUILDING_NOT_FOUND', 404);
          return original(request, value);
        };
      }
    }
    // Synthetic-only: set a fixture-owned member to SUSPENDED (organizer filter and suspended badge checks).
    async function suspendFixtureUser(label) {
      const user = users.get(label);
      if (!adminReservations || !user || !owned.userIds.includes(user.id)) throw new Error('B4_FIXTURE_SUSPEND_SCOPE_INVALID');
      const done = await client.query(`UPDATE app.users SET status='SUSPENDED' WHERE id=$1 AND email LIKE $2 RETURNING id`, [user.id, namespace + '.%@space-hub.invalid']);
      if (done.rowCount !== 1) throw new Error('B4_FIXTURE_SUSPEND_SCOPE_INVALID');
    }
    // Synthetic-only: move a fixture-owned space block into the past (ended-block release rules).
    async function moveBlockToPast(blockId) {
      const id = String(blockId ?? '').toLowerCase();
      if (!adminReservations || !UUID.test(id)) throw new Error('B4_FIXTURE_MOVE_SCOPE_INVALID');
      const end = new Date(Math.floor((Date.now() - 1800000) / 1800000) * 1800000);
      const moved = await client.query(`UPDATE app.space_blocks SET "startAt"=$2,"endAt"=$3 WHERE id=$1 AND "spaceId"=ANY($4::uuid[]) AND status='ACTIVE' RETURNING id`,
        [id, new Date(end.getTime() - 1800000), end, owned.spaceIds]);
      if (moved.rowCount !== 1) throw new Error('B4_FIXTURE_MOVE_SCOPE_INVALID');
    }
    // Synthetic-only: move a fixture-owned reservation into the past to exercise the "already started" rules.
    async function moveReservationToPast(reservationId, startAt, endAt) {
      const id = String(reservationId ?? '').toLowerCase();
      if (!reservationEdit || !UUID.test(id)) throw new Error('F29_FIXTURE_MOVE_SCOPE_INVALID');
      const rounded = Math.floor((Date.now() - 3600000) / 1800000) * 1800000;
      const start = new Date(startAt ?? rounded), end = new Date(endAt ?? start.getTime() + 3600000);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end || start.getTime() > Date.now()) throw new Error('F29_FIXTURE_MOVE_TIME_INVALID');
      const moved = await client.query(`UPDATE app.reservations SET "startAt"=$2,"endAt"=$3
        WHERE id=$1 AND "spaceId"=ANY($4::uuid[]) AND status='CONFIRMED' RETURNING id`, [id, start, end, owned.spaceIds]);
      if (moved.rowCount !== 1) throw new Error('F29_FIXTURE_MOVE_SCOPE_INVALID');
      return { startAt: start.toISOString(), endAt: end.toISOString() };
    }
    return { manifestPath, baseUrl, close, namespace, ...(reservationEdit ? { moveReservationToPast } : {}), ...(adminReservations ? { suspendFixtureUser, moveBlockToPast } : {}), ...(failNextReservationWrite ? { failNextReservationWrite } : {}) };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}
