import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from '../buildings/building.service.js';
import {
  ADMIN_ITEM_SELECT, ADMIN_PAGE_SIZE, BLOCK_GROUP_MAX, BLOCK_MAX_CONFLICTS, adminCursorEncode, adminReservationItem, blockInput, blockListQuery,
  blockReleaseInput, blockStartAllowed, sameIdSet, type BlockInput
} from './admin-reservation-policy.js';
import { cancelByOperator, databaseClock } from './admin-reservation.service.js';
import { noQuery } from './reservation-edit-policy.js';
import { reservationDatabaseError } from './reservation.service.js';

type Tx = Prisma.TransactionClient;

@Injectable()
export class SpaceBlockService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  // Lock order: building -> floors (id order) -> spaces (id order). `exclusive` blocks concurrent creators/editors on the spaces.
  private async lockTargets(tx: Tx, input: BlockInput, exclusive: boolean) {
    const spaces = await tx.space.findMany({ where: { id: { in: input.spaceIds } }, select: { id: true, floorId: true, floor: { select: { buildingId: true } } } });
    if (!await tx.building.findUnique({ where: { id: input.buildingId }, select: { id: true } })) throw new AuthError('BUILDING_NOT_FOUND', 404);
    if (spaces.length !== input.spaceIds.length || spaces.some(space => space.floor.buildingId !== input.buildingId)) {
      throw new AuthError('BLOCK_SPACES_INVALID', 400);
    }
    const floorIds = [...new Set(spaces.map(space => space.floorId))].sort();
    const building = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.buildings WHERE id=${input.buildingId}::uuid FOR SHARE`)[0];
    const floors = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.floors WHERE id=ANY(${floorIds}::uuid[]) AND "buildingId"=${input.buildingId}::uuid ORDER BY id FOR SHARE`;
    const lock = exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const locked = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT status FROM app.spaces WHERE id=ANY(${input.spaceIds}::uuid[]) ORDER BY id ${lock}`);
    if (building?.status !== 'ACTIVE' || floors.length !== floorIds.length || floors.some(row => row.status !== 'ACTIVE')
      || locked.length !== input.spaceIds.length || locked.some(row => row.status !== 'ACTIVE')) {
      throw new AuthError('BLOCK_SPACES_INVALID', 400);
    }
  }

  private async overlappingBlocks(tx: Tx, input: BlockInput) {
    return tx.spaceBlock.findMany({
      where: { spaceId: { in: input.spaceIds }, status: 'ACTIVE', startAt: { lt: input.endAt }, endAt: { gt: input.startAt } },
      select: { spaceId: true, startAt: true, endAt: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }]
    });
  }

  private conflictIds(tx: Tx, input: BlockInput, take: number) {
    return tx.reservation.findMany({
      where: { spaceId: { in: input.spaceIds }, status: 'CONFIRMED', startAt: { lt: input.endAt }, endAt: { gt: input.startAt } },
      select: { id: true }, orderBy: { id: 'asc' }, take
    });
  }

  private checkStart(input: BlockInput, now: Date) {
    if (!blockStartAllowed(input.startAt, now)) throw new AuthError('BLOCK_TIME_INVALID', 400);
  }

  async preview(request: Request, value: unknown) {
    const initial = await this.gate.initial(request, true, false);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initial.tokenHash);
    noQuery(request);
    const input = blockInput(value, false);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, true, false);
      await this.lockTargets(tx, input, false);
      const now = await databaseClock(tx);
      this.checkStart(input, now);
      const ids = await this.conflictIds(tx, input, BLOCK_MAX_CONFLICTS + 1);
      if (ids.length > BLOCK_MAX_CONFLICTS) throw new AuthError('BLOCK_TOO_MANY_CONFLICTS', 400);
      const rows = await tx.reservation.findMany({
        where: { id: { in: ids.map(row => row.id) } }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], select: ADMIN_ITEM_SELECT
      });
      const blocked = await this.overlappingBlocks(tx, input);
      await this.gate.actor(tx, request, initial, true, false);
      return {
        conflicts: rows.map(row => adminReservationItem(row, now)),
        blockedAlready: blocked.map(row => ({ spaceId: row.spaceId, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString() }))
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }

  async create(request: Request, value: unknown) {
    const initial = await this.gate.initial(request, true, true);
    noQuery(request);
    const input = blockInput(value, true);
    const reviewed = input.cancelReservationIds as string[];
    const reason = input.reason as string;
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        const actor = await this.gate.actor(tx, request, initial, true, true);
        await this.lockTargets(tx, input, true);
        const now = await databaseClock(tx);
        this.checkStart(input, now);
        if ((await this.overlappingBlocks(tx, input)).length) throw new AuthError('BLOCK_OVERLAP', 409);
        // Lock every currently overlapping reservation (id order), then recompute: the set must equal the reviewed one exactly.
        const first = await this.conflictIds(tx, input, BLOCK_MAX_CONFLICTS + 1);
        if (first.length > BLOCK_MAX_CONFLICTS) throw new AuthError('BLOCK_TOO_MANY_CONFLICTS', 400);
        for (const { id } of first) {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))::text`;
          await tx.$queryRaw`SELECT id FROM app.reservations WHERE id=${id}::uuid FOR UPDATE`;
        }
        const current = (await this.conflictIds(tx, input, BLOCK_MAX_CONFLICTS + 1)).map(row => row.id);
        if (!sameIdSet(current, reviewed)) throw new AuthError('BLOCK_CONFLICTS_CHANGED', 409);
        const groupId = randomUUID();
        for (const id of current) await cancelByOperator(tx, id, actor.id, now, reason, 'BLOCK', groupId);
        const blocks = input.spaceIds.map(spaceId => ({ id: randomUUID(), spaceId }));
        await tx.spaceBlock.createMany({ data: blocks.map(block => ({
          id: block.id, spaceId: block.spaceId, createdById: actor.id, startAt: input.startAt, endAt: input.endAt, reason, groupId
        })) });
        // Exclusion waits may cross authentication boundaries; roll everything back if so.
        await this.gate.actor(tx, request, initial, true, true);
        return { groupId, blocks: blocks.map(block => ({ id: block.id, spaceId: block.spaceId, version: 1 })), cancelledReservationIds: current };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }

  async list(request: Request) {
    const initial = await this.gate.initial(request, true, false);
    const query = blockListQuery(request.query, Date.now());
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, true, false);
      if (!await tx.building.findUnique({ where: { id: query.buildingId }, select: { id: true } })) throw new AuthError('BUILDING_NOT_FOUND', 404);
      const keyset = query.cursor ? { OR: [
        { startAt: { gt: query.cursor.startAt } }, { startAt: query.cursor.startAt, id: { gt: query.cursor.id } }
      ] } : null;
      const size = query.groupId ? BLOCK_GROUP_MAX : ADMIN_PAGE_SIZE;
      const rows = await tx.spaceBlock.findMany({
        where: { AND: [
          query.groupId
            ? { space: { floor: { buildingId: query.buildingId } }, groupId: query.groupId }
            : { space: { floor: { buildingId: query.buildingId } }, startAt: { lt: query.to }, endAt: { gt: query.from } },
          ...(query.status === 'all' ? [] : [{ status: query.status === 'active' ? 'ACTIVE' : 'RELEASED' }]),
          ...(keyset ? [keyset] : [])
        ] },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: size + 1,
        select: {
          id: true, groupId: true, version: true, startAt: true, endAt: true, status: true, reason: true, createdAt: true, releasedAt: true,
          space: { select: { id: true, name: true, floor: { select: { id: true, name: true } } } },
          createdBy: { select: { name: true } }, releasedBy: { select: { name: true } }
        }
      });
      await this.gate.actor(tx, request, initial, true, false);
      const page = rows.slice(0, size);
      return {
        items: page.map(row => ({
          id: row.id, groupId: row.groupId, version: row.version, space: { id: row.space.id, name: row.space.name },
          floor: { id: row.space.floor.id, name: row.space.floor.name },
          startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(), status: row.status, reason: row.reason,
          createdAt: row.createdAt.toISOString(), createdBy: { name: row.createdBy.name },
          releasedAt: row.releasedAt?.toISOString() ?? null, releasedBy: row.releasedBy ? { name: row.releasedBy.name } : null
        })),
        nextCursor: rows.length > size ? adminCursorEncode(page[page.length - 1]) : null
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }

  async release(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, true, true);
    noQuery(request);
    const id = reviewUuid(idValue);
    const input = blockReleaseInput(value);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        const actor = await this.gate.actor(tx, request, initial, true, true);
        const scope = await tx.spaceBlock.findUnique({ where: { id }, select: { spaceId: true, space: { select: { floorId: true, floor: { select: { buildingId: true } } } } } });
        if (!scope) throw new AuthError('BLOCK_NOT_FOUND', 404);
        const buildingId = scope.space.floor.buildingId, floorId = scope.space.floorId;
        await tx.$queryRaw`SELECT id FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM app.floors WHERE id=${floorId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM app.spaces WHERE id=${scope.spaceId}::uuid FOR SHARE`;
        const row = (await tx.$queryRaw<{ id: string; spaceId: string; status: string; version: number; endAt: Date; releasedAt: Date | null }[]>`
          SELECT id,"spaceId",status,version,"endAt","releasedAt" FROM app.space_blocks WHERE id=${id}::uuid FOR UPDATE
        `)[0];
        if (!row) throw new AuthError('BLOCK_NOT_FOUND', 404);
        const now = await databaseClock(tx);
        const shape = (version: number, releasedAt: Date | null) => ({ id, spaceId: row.spaceId, status: 'RELEASED' as const, version, releasedAt: releasedAt?.toISOString() ?? null });
        // A repeated release (the request version was the one before release) returns the stored state.
        if (row.status === 'RELEASED') {
          if (input.version === row.version - 1) return shape(row.version, row.releasedAt);
          throw new AuthError('BLOCK_VERSION_CONFLICT', 409);
        }
        if (row.version !== input.version) throw new AuthError('BLOCK_VERSION_CONFLICT', 409);
        if (row.endAt.getTime() <= now.getTime()) throw new AuthError('BLOCK_NOT_RELEASABLE', 409);
        const updated = await tx.spaceBlock.update({ where: { id }, data: { status: 'RELEASED', releasedAt: now, releasedById: actor.id, version: { increment: 1 } } });
        await this.gate.actor(tx, request, initial, true, true);
        return shape(updated.version, updated.releasedAt);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }
}

@Controller('admin/space-blocks')
export class SpaceBlockController {
  constructor(@Inject(SpaceBlockService) private readonly service: SpaceBlockService) { }
  @Post('preview')
  @HttpCode(200)
  preview(@Req() request: Request, @Body() body: unknown) {
    return this.service.preview(request, body);
  }
  @Post()
  @HttpCode(201)
  create(@Req() request: Request, @Body() body: unknown) {
    return this.service.create(request, body);
  }
  @Get()
  list(@Req() request: Request) {
    return this.service.list(request);
  }
  @Post(':blockId/release')
  @HttpCode(200)
  release(@Req() request: Request, @Param('blockId') id: string, @Body() body: unknown) {
    return this.service.release(request, id, body);
  }
}
