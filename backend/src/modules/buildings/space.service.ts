import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { resetCursor, resetPage } from '../auth/password-reset-policy.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import { buildingTransition } from './building-policy.js';
import { spaceInput, spaceQuery } from './space-policy.js';

type Tx = Prisma.TransactionClient;
type Parent = { building: { id: string; status: string } | undefined; floor: { id: string; status: string } | undefined };
const SELECT = {
  id: true,
  floorId: true,
  name: true,
  type: true,
  capacity: true,
  guide: true,
  status: true,
  version: true,
  amenitySet: true,
  createdAt: true,
  updatedAt: true,
  amenities: { select: { amenity: { select: { id: true, code: true, name: true, sortOrder: true } } } }
} as const;
type Row = Prisma.SpaceGetPayload<{ select: typeof SELECT }>;

function summary(row: Row, buildingId: string, admin: boolean) {
  const common = {
    id: row.id,
    buildingId,
    floorId: row.floorId,
    name: row.name,
    type: row.type,
    capacity: row.capacity,
    guide: row.guide,
    amenities: row.amenities.map(link => link.amenity).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)).map(({ id, code, name }) => ({ id, code, name }))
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
export class SpaceService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  private async parents(tx: Tx, buildingId: string, floorId: string, write: boolean) {
    const buildings = write
      ? await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id,status FROM app.buildings WHERE id=${buildingId}::uuid FOR UPDATE`
      : await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id,status FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`;
    const floors = write
      ? await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id,status FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR UPDATE`
      : await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id,status FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR SHARE`;
    return { building: buildings[0], floor: floors[0] };
  }

  private available(parent: Parent, admin: boolean, write: boolean): void {
    if (!parent.building || !admin && parent.building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
    if (!parent.floor || !admin && parent.floor.status !== 'ACTIVE') throw new AuthError('FLOOR_NOT_FOUND', 404);
    if (write && parent.building.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
    if (write && parent.floor.status !== 'ACTIVE') throw new AuthError('FLOOR_STATE_CONFLICT', 409);
  }

  async amenities(request: Request) {
    const initial = await this.gate.initial(request, false, false);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, false, false);
      return {
        items: await tx.amenity.findMany({
          select: { id: true, code: true, name: true, sortOrder: true },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }]
        })
      };
    }));
  }

  async read(
    request: Request,
    buildingValue: unknown,
    floorValue: unknown,
    spaceValue: unknown,
    query: unknown,
    admin: boolean
  ) {
    const initial = await this.gate.initial(request, admin, false);
    const buildingId = reviewUuid(buildingValue), floorId = reviewUuid(floorValue);
    const id = spaceValue === undefined ? null : reviewUuid(spaceValue);
    const input = spaceQuery(query, admin);
    const page = resetPage(input.page, JSON.stringify(['spaces', initial.id, buildingId, floorId, admin, input.status]), this.auth.security);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, admin, false);
      const parent = await this.parents(tx, buildingId, floorId, false);
      await this.gate.actor(tx, request, initial, admin, false);
      this.available(parent, admin, false);
      if (id) {
        const row = await tx.space.findFirst({ where: { id, floorId, ...(!admin ? { status: 'ACTIVE' } : {}) }, select: SELECT });
        if (!row) throw new AuthError('SPACE_NOT_FOUND', 404);
        return { space: summary(row, buildingId, admin) };
      }
      const rows = await tx.space.findMany({
        where: {
          floorId,
          ...(input.status === 'ALL' ? {} : { status: input.status }),
          ...(page.boundary ? {
            OR: [{ createdAt: { gt: page.boundary.at } }, { createdAt: page.boundary.at, id: { gt: page.boundary.id } }]
          } : {})
        },
        select: SELECT,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => summary(row, buildingId, admin)),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async write(
    request: Request,
    buildingValue: unknown,
    floorValue: unknown,
    spaceValue: unknown,
    value: unknown,
    mode: 'CREATE' | 'UPDATE' | 'DEACTIVATE' | 'REACTIVATE'
  ) {
    const initial = await this.gate.initial(request, true, true);
    const buildingId = reviewUuid(buildingValue), floorId = reviewUuid(floorValue);
    const id = mode === 'CREATE' ? null : reviewUuid(spaceValue);
    const input = mode === 'CREATE' || mode === 'UPDATE' ? spaceInput(value, mode === 'UPDATE') : null;
    const transition = input ? null : buildingTransition(value);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, true, true);
      const parent = await this.parents(tx, buildingId, floorId, true);
      await this.gate.actor(tx, request, initial, true, true);
      this.available(parent, true, true);
      if (input && await tx.amenity.count({ where: { id: { in: input.amenityIds } } }) !== input.amenityIds.length) throw new AuthError('VALIDATION_FAILED', 400);
      let row: Row;
      let previousVersion: number | null = null;
      let changedFields: string[];
      if (!id && input) {
        row = await tx.space.create({
          data: {
            floorId,
            name: input.name,
            nameKey: input.nameKey,
            type: input.type,
            capacity: input.capacity,
            guide: input.guide,
            amenitySet: input.amenityIds.join(',')
          },
          select: SELECT
        });
        if (input.amenityIds.length) await tx.spaceAmenity.createMany({ data: input.amenityIds.map(amenityId => ({ spaceId: row.id, amenityId })) });
        changedFields = ['name', 'type', 'capacity', 'guide', 'amenities', 'status'];
      } else {
        if (!id) throw new AuthError('VALIDATION_FAILED', 400);
        await tx.$queryRaw`SELECT id FROM app.spaces WHERE id=${id}::uuid AND "floorId"=${floorId}::uuid FOR UPDATE`;
        await this.gate.actor(tx, request, initial, true, true);
        const previous = await tx.space.findFirst({ where: { id, floorId }, select: SELECT });
        if (!previous) throw new AuthError('SPACE_NOT_FOUND', 404);
        if (previous.version !== (input ? input.expectedVersion : transition?.expectedVersion)) throw new AuthError('SPACE_VERSION_CONFLICT', 409);
        previousVersion = previous.version;
        if (input) {
          changedFields = (['name', 'type', 'capacity', 'guide'] as const).filter(field => previous[field] !== input[field]);
          const amenitySet = input.amenityIds.join(',');
          if (previous.amenitySet !== amenitySet) changedFields.push('amenities');
          if (!changedFields.length) return { space: summary(previous, buildingId, true) };
          row = await tx.space.update({
            where: { id },
            data: {
              name: input.name,
              nameKey: input.nameKey,
              type: input.type,
              capacity: input.capacity,
              guide: input.guide,
              amenitySet
            },
            select: SELECT
          });
          if (changedFields.includes('amenities')) {
            await tx.spaceAmenity.deleteMany({ where: { spaceId: id } });
            if (input.amenityIds.length) await tx.spaceAmenity.createMany({ data: input.amenityIds.map(amenityId => ({ spaceId: id, amenityId })) });
          }
        } else {
          const status = mode === 'REACTIVATE' ? 'ACTIVE' : 'INACTIVE';
          if (previous.status === status) throw new AuthError('SPACE_STATE_CONFLICT', 409);
          changedFields = ['status'];
          row = await tx.space.update({ where: { id }, data: { status }, select: SELECT });
        }
        if (row.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      }
      const actor = await this.gate.actor(tx, request, initial, true, true);
      await tx.spaceEvent.create({
        data: {
          spaceId: row.id,
          actorUserId: actor.id,
          action: mode === 'CREATE' ? 'CREATED' : mode === 'UPDATE' ? 'UPDATED' : mode === 'REACTIVATE' ? 'REACTIVATED' : 'DEACTIVATED',
          previousVersion,
          nextVersion: row.version,
          changedFields,
          reason: transition?.reason ?? null
        },
        select: { id: true }
      });
      const current = await tx.space.findUniqueOrThrow({ where: { id: row.id }, select: SELECT });
      await this.gate.actor(tx, request, initial, true, true);
      return { space: summary(current, buildingId, true) };
    }));
  }
}
