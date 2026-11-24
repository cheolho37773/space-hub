import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { validMfa } from '../auth/mfa-freshness.js';
import { resetCursor, resetPage } from '../auth/password-reset-policy.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { buildingInput, buildingLiteralPattern, buildingQuery, buildingTransition, buildingVersion } from './building-policy.js';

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
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && error.meta?.modelName === 'Building') {
        throw new AuthError('BUILDING_NAME_CONFLICT', 409);
      }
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

  private async initial(request: Request, admin: boolean, write: boolean): Promise<Actor> {
    const actor = await this.auth.authenticate(request, false);
    this.require(actor, admin, write);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    const purpose = write ? 'building-write' : 'building-read';
    const limit = write ? 20 : 100;
    await this.safe(async () => {
      await this.auth.browser.rate(purpose + '-user', actor.id, limit);
      await this.auth.browser.rate(purpose + '-ip', request.ip ?? 'unknown', limit);
    });
    return actor;
  }

  private async actor(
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
          reason: input.reason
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
}
