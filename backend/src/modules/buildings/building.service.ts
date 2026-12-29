import { randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from '../auth/rate-limits.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { APP_CONFIG, resourceRateLimitDisabled, type RuntimeConfig } from '../../common/config/runtime.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { validMfa } from '../auth/mfa-freshness.js';
import { resetCursor, resetPage } from '../auth/password-reset-policy.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { buildingInput, buildingLiteralPattern, buildingQuery, buildingTransition, buildingVersion } from './building-policy.js';
import { floorCursor, floorInput, floorPage } from './floor-policy.js';
import { changeFloorStates, changeSpaceStates, lockDescendants } from './resource-state.js';
import { createBuildingOperatingPolicy } from './operating-store.js';

const BUILDING_SELECT = {
  id: true,
  name: true,
  address: true,
  locationGuide: true,
  timeZone: true,
  status: true,
  version: true,
  createdAt: true,
  updatedAt: true
} as const;

type Tx = Prisma.TransactionClient;
type BuildingRow = Prisma.BuildingGetPayload<{ select: typeof BUILDING_SELECT }>;
export const FLOOR_SELECT = {
  id: true,
  buildingId: true,
  name: true,
  sortOrder: true,
  status: true,
  version: true,
  createdAt: true,
  updatedAt: true
} as const;
type FloorRow = Prisma.FloorGetPayload<{ select: typeof FLOOR_SELECT }>;

export function floorSummary(row: FloorRow, admin: boolean) {
  const common = { id: row.id, buildingId: row.buildingId, name: row.name, sortOrder: row.sortOrder };
  return admin ? {
    ...common,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  } : common;
}

function summary(row: BuildingRow, admin: boolean) {
  const common = {
    id: row.id,
    name: row.name,
    address: row.address,
    locationGuide: row.locationGuide,
    timeZone: row.timeZone
  };
  return admin ? {
    ...common,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  } : common;
}

@Injectable()
export class BuildingService {
  private readonly disableResourceRateLimit: boolean;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Optional() @Inject(APP_CONFIG) runtime?: RuntimeConfig
  ) {
    this.disableResourceRateLimit = resourceRateLimitDisabled(runtime);
    if (this.disableResourceRateLimit && auth.security.config.target !== 'dev') {
      throw new Error('Resource rate authentication target mismatch; values hidden');
    }
  }

  async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && error.meta?.modelName === 'Building') {
        throw new AuthError('BUILDING_NAME_CONFLICT', 409);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && error.meta?.modelName === 'Floor') {
        throw new AuthError('FLOOR_NAME_CONFLICT', 409);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && error.meta?.modelName === 'Space') throw new AuthError('SPACE_NAME_CONFLICT', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private require(actor: Actor, admin: boolean, write: boolean): void {
    if (actor.status !== 'ACTIVE') throw new AuthError('FORBIDDEN', 403);
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (admin) {
      if (actor.role !== 'SUPER_ADMIN') throw new AuthError('FORBIDDEN', 403);
      if (!validMfa(actor)) throw new AuthError('MFA_REQUIRED', 403);
    }
    if (write) this.auth.requireFreshMfa(actor);
  }

  async initial(request: Request, admin: boolean, write: boolean): Promise<Actor> {
    const actor = await this.auth.authenticate(request, false);
    this.require(actor, admin, write);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    if (this.disableResourceRateLimit) return actor;
    const purpose = write ? 'building-write' : 'building-read';
    const limits = write ? RATE_LIMITS.resourceWrite : RATE_LIMITS.resourceRead;
    await this.safe(async () => {
      await this.auth.browser.rate(purpose + '-user', actor.id, limits.user);
      await this.auth.browser.rate(purpose + '-ip', clientIp(request), limits.ip);
    });
    return actor;
  }

  async actor(
    tx: Tx,
    request: Request,
    initial: Actor,
    admin: boolean,
    write: boolean
  ): Promise<Actor> {
    await tx.$queryRaw`SELECT id FROM app.users WHERE id=${initial.id}::uuid FOR UPDATE`;
    await this.auth.lockMfaRows(tx, initial.id);
    await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${initial.id}::uuid ORDER BY id FOR UPDATE`;
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    const actor = await this.auth.actorInTransaction(tx, tokenHash(token));
    if (actor.id !== initial.id || actor.authVersion !== initial.authVersion || actor.tokenHash !== initial.tokenHash) {
      throw new AuthError('SESSION_INVALID', 401);
    }
    this.require(actor, admin, write);
    return actor;
  }

  private async building(tx: Tx, id: string, admin: boolean, lock = false): Promise<BuildingRow> {
    if (lock) await tx.$queryRaw`SELECT id FROM app.buildings WHERE id=${id}::uuid FOR UPDATE`;
    const row = await tx.building.findUnique({ where: { id }, select: BUILDING_SELECT });
    if (!row || !admin && row.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
    return row;
  }

  async list(request: Request, value: unknown, admin: boolean) {
    const initial = await this.initial(request, admin, false);
    const input = buildingQuery(value, admin);
    const page = resetPage(input.page, JSON.stringify(['buildings', initial.id, admin, input.status, input.q]), this.auth.security);
    const pattern = buildingLiteralPattern(input.q);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, admin, false);
      const rows = await tx.$queryRaw<BuildingRow[]>`
        SELECT id,name,address,"locationGuide","timeZone",status,version,"createdAt","updatedAt"
        FROM app.buildings
        WHERE (${input.status}='ALL' OR status=${input.status})
          AND (name ILIKE ${pattern} ESCAPE ${'\\'} OR address ILIKE ${pattern} ESCAPE ${'\\'}
            OR "locationGuide" ILIKE ${pattern} ESCAPE ${'\\'})
          AND (${page.boundary?.at ?? null}::timestamptz IS NULL
            OR ("createdAt",id)<(${page.boundary?.at ?? null}::timestamptz,${page.boundary?.id ?? null}::uuid))
        ORDER BY "createdAt" DESC,id DESC LIMIT ${page.limit + 1}::int
      `;
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => summary(row, admin)),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async detail(request: Request, idValue: unknown, admin: boolean) {
    const initial = await this.initial(request, admin, false);
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, admin, false);
      const row = await this.building(tx, id, admin);
      return {
        building: summary(row, admin),
        ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' as const } } : {})
      };
    }));
  }

  async create(request: Request, value: unknown) {
    const initial = await this.initial(request, true, true);
    const input = buildingInput(value);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, true, true);
      const row = await tx.building.create({ data: input, select: BUILDING_SELECT });
      await createBuildingOperatingPolicy(tx, row.id);
      await tx.buildingEvent.create({
        data: {
          buildingId: row.id,
          actorUserId: actor.id,
          action: 'CREATED',
          previousVersion: null,
          nextVersion: row.version,
          changedFields: ['name', 'address', 'locationGuide', 'status']
        },
        select: { id: true }
      });
      // INSERT may wait on another transaction's name key. Revalidate time at
      // the commit boundary while retaining the actor locks already held.
      await this.actor(tx, request, initial, true, true);
      return { building: summary(row, true) };
    }));
  }

  async update(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.initial(request, true, true);
    const id = reviewUuid(idValue);
    const input = buildingInput(value, true);
    const expectedVersion = buildingVersion(reviewObject(value, ['name', 'address', 'locationGuide', 'expectedVersion']).expectedVersion);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, true, true);
      const previous = await this.building(tx, id, true, true);
      await this.actor(tx, request, initial, true, true);
      if (previous.version !== expectedVersion) throw new AuthError('BUILDING_VERSION_CONFLICT', 409);
      const changedFields = (['name', 'address', 'locationGuide'] as const).filter(field => previous[field] !== input[field]);
      if (!changedFields.length) return { building: summary(previous, true) };
      const row = await tx.building.update({ where: { id }, data: input, select: BUILDING_SELECT });
      if (row.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      await tx.buildingEvent.create({
        data: {
          buildingId: id,
          actorUserId: actor.id,
          action: 'UPDATED',
          previousVersion: previous.version,
          nextVersion: row.version,
          changedFields
        },
        select: { id: true }
      });
      await this.actor(tx, request, initial, true, true);
      return { building: summary(row, true) };
    }));
  }

  async changeStatus(request: Request, idValue: unknown, value: unknown, active: boolean) {
    const initial = await this.initial(request, true, true);
    const id = reviewUuid(idValue);
    const input = buildingTransition(value);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, true, true);
      const previous = await this.building(tx, id, true, true);
      await this.actor(tx, request, initial, true, true);
      if (previous.version !== input.expectedVersion) throw new AuthError('BUILDING_VERSION_CONFLICT', 409);
      const status = active ? 'ACTIVE' : 'INACTIVE';
      if (previous.status === status) throw new AuthError('BUILDING_STATE_CONFLICT', 409);
      const operationId = randomUUID();
      if (!active) {
        const children = await lockDescendants(tx, id, null, true);
        await this.actor(tx, request, initial, true, true);
        const operation = { actorId: actor.id, reason: input.reason, operationId, cause: 'BUILDING_DEACTIVATION' as const };
        await changeFloorStates(tx, children.floors, 'INACTIVE', operation);
        await changeSpaceStates(tx, children.spaces, 'INACTIVE', operation);
      }
      const row = await tx.building.update({ where: { id }, data: { status }, select: BUILDING_SELECT });
      if (row.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      await tx.buildingEvent.create({
        data: {
          buildingId: id,
          actorUserId: actor.id,
          action: active ? 'REACTIVATED' : 'DEACTIVATED',
          previousVersion: previous.version,
          nextVersion: row.version,
          changedFields: ['status'],
          reason: input.reason,
          operationId
        },
        select: { id: true }
      });
      await this.actor(tx, request, initial, true, true);
      return { building: summary(row, true) };
    }));
  }

  async events(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.initial(request, true, false);
    const id = reviewUuid(idValue);
    const page = resetPage(value, JSON.stringify(['building-events', initial.id, id]), this.auth.security);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, true, false);
      await this.building(tx, id, true);
      const rows = await tx.buildingEvent.findMany({
        where: {
          buildingId: id,
          ...(page.boundary ? {
            OR: [{ createdAt: { lt: page.boundary.at } }, { createdAt: page.boundary.at, id: { lt: page.boundary.id } }]
          } : {})
        },
        select: {
          id: true,
          action: true,
          previousVersion: true,
          nextVersion: true,
          changedFields: true,
          reason: true,
          actor: { select: { id: true, name: true } },
          createdAt: true
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  private async lockFloorParent(tx: Tx, buildingId: string, write: boolean): Promise<void> {
    if (write) {
      await tx.$queryRaw`SELECT id FROM app.buildings WHERE id=${buildingId}::uuid FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`;
    }
  }

  async listFloors(request: Request, buildingValue: unknown, value: unknown, admin: boolean) {
    const initial = await this.initial(request, admin, false);
    const buildingId = reviewUuid(buildingValue);
    const page = floorPage(value, JSON.stringify(['floors', initial.id, buildingId, admin]), this.auth.security);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, admin, false);
      await this.lockFloorParent(tx, buildingId, false);
      await this.actor(tx, request, initial, admin, false);
      await this.building(tx, buildingId, admin);
      const rows = await tx.floor.findMany({
        where: {
          buildingId,
          ...(!admin ? { status: 'ACTIVE' } : {}),
          ...(page.boundary ? {
            OR: [
              { sortOrder: { gt: page.boundary.sortOrder } },
              { sortOrder: page.boundary.sortOrder, createdAt: { gt: page.boundary.at } },
              { sortOrder: page.boundary.sortOrder, createdAt: page.boundary.at, id: { gt: page.boundary.id } }
            ]
          } : {})
        },
        select: FLOOR_SELECT,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => floorSummary(row, admin)),
        nextCursor: rows.length > page.limit ? floorCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async floorDetail(request: Request, buildingValue: unknown, floorValue: unknown, admin: boolean) {
    const initial = await this.initial(request, admin, false);
    const buildingId = reviewUuid(buildingValue);
    const id = reviewUuid(floorValue);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, admin, false);
      await this.lockFloorParent(tx, buildingId, false);
      await this.building(tx, buildingId, admin);
      const floor = await tx.floor.findFirst({
        where: { id, buildingId, ...(!admin ? { status: 'ACTIVE' } : {}) },
        select: FLOOR_SELECT
      });
      await this.actor(tx, request, initial, admin, false);
      if (!floor) throw new AuthError('FLOOR_NOT_FOUND', 404);
      return { floor: floorSummary(floor, admin) };
    }));
  }

  async changeFloorStatus(
    request: Request,
    buildingValue: unknown,
    floorValue: unknown,
    value: unknown,
    active: boolean
  ) {
    const initial = await this.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue);
    const id = reviewUuid(floorValue);
    const input = buildingTransition(value);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, true, true);
      await this.lockFloorParent(tx, buildingId, true);
      const parent = await this.building(tx, buildingId, true);
      const children = await lockDescendants(tx, buildingId, id, true);
      const actor = await this.actor(tx, request, initial, true, true);
      if (parent.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
      const previous = children.floors[0];
      if (!previous) throw new AuthError('FLOOR_NOT_FOUND', 404);
      if (previous.version !== input.expectedVersion) throw new AuthError('FLOOR_VERSION_CONFLICT', 409);
      const status = active ? 'ACTIVE' : 'INACTIVE';
      if (previous.status === status) throw new AuthError('FLOOR_STATE_CONFLICT', 409);
      const operation = { actorId: actor.id, reason: input.reason, operationId: randomUUID(), cause: 'DIRECT' as const };
      await changeFloorStates(tx, [previous], status, operation);
      if (!active) {
        await changeSpaceStates(tx, children.spaces, 'INACTIVE', { ...operation, cause: 'FLOOR_DEACTIVATION' });
      }
      const floor = await tx.floor.findUniqueOrThrow({ where: { id }, select: FLOOR_SELECT });
      await this.actor(tx, request, initial, true, true);
      return { floor: floorSummary(floor, true) };
    }));
  }

  async createFloor(request: Request, buildingValue: unknown, value: unknown) {
    const initial = await this.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue);
    const input = floorInput(value);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, true, true);
      await this.lockFloorParent(tx, buildingId, true);
      const actor = await this.actor(tx, request, initial, true, true);
      const parent = await this.building(tx, buildingId, true);
      if (parent.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
      const floor = await tx.floor.create({
        data: { buildingId, name: input.name, nameKey: input.nameKey, sortOrder: input.sortOrder },
        select: FLOOR_SELECT
      });
      await tx.floorEvent.create({
        data: {
          floorId: floor.id,
          actorUserId: actor.id,
          action: 'CREATED',
          previousVersion: null,
          nextVersion: floor.version,
          changedFields: ['name', 'sortOrder']
        },
        select: { id: true }
      });
      await this.actor(tx, request, initial, true, true);
      return { floor: floorSummary(floor, true) };
    }));
  }

  async updateFloor(request: Request, buildingValue: unknown, floorValue: unknown, value: unknown) {
    const initial = await this.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue);
    const id = reviewUuid(floorValue);
    const input = floorInput(value, true);
    return this.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, true, true);
      await this.lockFloorParent(tx, buildingId, true);
      await this.actor(tx, request, initial, true, true);
      const parent = await this.building(tx, buildingId, true);
      if (parent.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
      await tx.$queryRaw`SELECT id FROM app.floors WHERE id=${id}::uuid AND "buildingId"=${buildingId}::uuid FOR UPDATE`;
      const actor = await this.actor(tx, request, initial, true, true);
      const previous = await tx.floor.findFirst({ where: { id, buildingId }, select: FLOOR_SELECT });
      if (!previous) throw new AuthError('FLOOR_NOT_FOUND', 404);
      if (previous.version !== input.expectedVersion) throw new AuthError('FLOOR_VERSION_CONFLICT', 409);
      const changedFields = (['name', 'sortOrder'] as const).filter(field => previous[field] !== input[field]);
      if (!changedFields.length) return { floor: floorSummary(previous, true) };
      const floor = await tx.floor.update({
        where: { id },
        data: { name: input.name, nameKey: input.nameKey, sortOrder: input.sortOrder },
        select: FLOOR_SELECT
      });
      if (floor.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      await tx.floorEvent.create({
        data: {
          floorId: id,
          actorUserId: actor.id,
          action: 'UPDATED',
          previousVersion: previous.version,
          nextVersion: floor.version,
          changedFields
        },
        select: { id: true }
      });
      await this.actor(tx, request, initial, true, true);
      return { floor: floorSummary(floor, true) };
    }));
  }
}
