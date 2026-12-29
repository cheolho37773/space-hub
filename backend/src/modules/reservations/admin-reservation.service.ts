import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from '../buildings/building.service.js';
import { literalMemberPattern } from '../member-administration/member-admin-policy.js';
import {
  ADMIN_ITEM_SELECT, ADMIN_PAGE_SIZE, adminCancelInput, adminCanCancel, adminCursorEncode, adminListQuery, adminReservationItem, upcomingCountQuery
} from './admin-reservation-policy.js';
import { noQuery } from './reservation-edit-policy.js';
import { enqueueReservationEvent } from '../notifications/outbox-writer.js';
import { reservationDatabaseError } from './reservation.service.js';

type Locked = { id: string; spaceId: string; status: string; version: number; endAt: Date; cancelledAt: Date | null; cancelSource: string | null; cancelledById: string | null };
function notFound(): never {
  throw new AuthError('RESERVATION_NOT_FOUND', 404);
}
export async function databaseClock(tx: Prisma.TransactionClient): Promise<Date> {
  return (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0].now;
}
// Shared by operator cancel and block creation: status, history and outbox change together; occupancy is released by trigger.
export async function cancelByOperator(
  tx: Prisma.TransactionClient, id: string, actorId: string, now: Date, reason: string, source: 'ADMIN' | 'BLOCK', batchId?: string
) {
  const updated = await tx.reservation.update({ where: { id }, data: {
    status: 'CANCELLED', cancelledAt: now, cancelledById: actorId, cancelReason: reason, cancelSource: source, version: { increment: 1 }
  } });
  await tx.reservationChange.create({ data: { id: randomUUID(), reservationId: id, actorId, action: 'CANCELLED', version: updated.version } });
  await enqueueReservationEvent(tx, { reservationId: id, kind: 'RESERVATION_CANCELLED', version: updated.version, batchId });
  return updated;
}

@Injectable()
export class AdminReservationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService
  ) { }

  async list(request: Request) {
    const initial = await this.gate.initial(request, true, false);
    // Filters (including organizer names) are validated here and never logged.
    const query = adminListQuery(request.query, Date.now());
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, true, false);
      if (!await tx.building.findUnique({ where: { id: query.buildingId }, select: { id: true } })) throw new AuthError('BUILDING_NOT_FOUND', 404);
      if (query.spaceId && !await tx.space.findFirst({ where: { id: query.spaceId, floor: { buildingId: query.buildingId } }, select: { id: true } })) {
        throw new AuthError('SPACE_NOT_FOUND', 404);
      }
      let organizerIds: string[] | null = null;
      if (query.organizer !== null) {
        const pattern = literalMemberPattern(query.organizer);
        const suspended = query.organizerSuspended;
        organizerIds = (await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM app.users WHERE name ILIKE ${pattern} ESCAPE ${'\\'} AND (${suspended}::boolean IS FALSE OR status='SUSPENDED') ORDER BY id LIMIT 1000
        `).map(row => row.id);
      }
      const keyset = query.cursor ? { OR: [
        { startAt: { gt: query.cursor.startAt } }, { startAt: query.cursor.startAt, id: { gt: query.cursor.id } }
      ] } : null;
      const now = await databaseClock(tx);
      const rows = await tx.reservation.findMany({
        where: { AND: [
          { space: { floor: { buildingId: query.buildingId } }, startAt: { gte: query.from, lt: query.to } },
          ...(query.spaceId ? [{ spaceId: query.spaceId }] : []),
          ...(query.status === 'all' ? [] : [{ status: query.status === 'confirmed' ? 'CONFIRMED' : 'CANCELLED' }]),
          ...(organizerIds ? [{ organizerId: { in: organizerIds } }] : query.organizerSuspended ? [{ organizer: { status: 'SUSPENDED' as const } }] : []),
          ...(keyset ? [keyset] : [])
        ] },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: ADMIN_PAGE_SIZE + 1, select: ADMIN_ITEM_SELECT
      });
      await this.gate.actor(tx, request, initial, true, false);
      const page = rows.slice(0, ADMIN_PAGE_SIZE);
      return {
        items: page.map(row => adminReservationItem(row, now)),
        nextCursor: rows.length > ADMIN_PAGE_SIZE ? adminCursorEncode(page[page.length - 1]) : null
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }

  // Future confirmed reservation count for deactivation previews (no automatic cancellation, R-15).
  async upcomingCount(request: Request) {
    const initial = await this.gate.initial(request, true, false);
    const query = upcomingCountQuery(request.query);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, true, false);
      if (!await tx.building.findUnique({ where: { id: query.buildingId }, select: { id: true } })) throw new AuthError('BUILDING_NOT_FOUND', 404);
      if (query.floorId && !await tx.floor.findFirst({ where: { id: query.floorId, buildingId: query.buildingId }, select: { id: true } })) {
        throw new AuthError('FLOOR_NOT_FOUND', 404);
      }
      if (query.spaceId && !await tx.space.findFirst({
        where: { id: query.spaceId, floor: { buildingId: query.buildingId, ...(query.floorId ? { id: query.floorId } : {}) } }, select: { id: true }
      })) throw new AuthError('SPACE_NOT_FOUND', 404);
      const now = await databaseClock(tx);
      const count = await tx.reservation.count({ where: {
        status: 'CONFIRMED', endAt: { gt: now },
        ...(query.spaceId ? { spaceId: query.spaceId } : { space: { floor: { buildingId: query.buildingId, ...(query.floorId ? { id: query.floorId } : {}) } } })
      } });
      await this.gate.actor(tx, request, initial, true, false);
      return { upcomingConfirmed: count };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }

  async cancel(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, true, true);
    noQuery(request);
    const id = reviewUuid(idValue);
    const input = adminCancelInput(value);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        const actor = await this.gate.actor(tx, request, initial, true, true);
        const scope = await tx.reservation.findUnique({ where: { id }, select: {
          spaceId: true, space: { select: { floorId: true, floor: { select: { buildingId: true } } } }
        } });
        if (!scope) notFound();
        // Ancestors may be inactive: operators must still be able to cancel there.
        const buildingId = scope.space.floor.buildingId, floorId = scope.space.floorId;
        if (!(await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`)[0]) notFound();
        if (!(await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR SHARE`)[0]) notFound();
        if (!(await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app.spaces WHERE id=${scope.spaceId}::uuid AND "floorId"=${floorId}::uuid FOR SHARE`)[0]) notFound();
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))::text`;
        const row = (await tx.$queryRaw<Locked[]>`
          SELECT id,"spaceId",status,version,"endAt","cancelledAt","cancelSource","cancelledById"
          FROM app.reservations WHERE id=${id}::uuid FOR UPDATE
        `)[0];
        if (!row || row.spaceId !== scope.spaceId) notFound();
        const now = await databaseClock(tx);
        // A repeated operator cancel by the same operator returns the stored state without new history.
        if (row.status === 'CANCELLED' && row.cancelSource === 'ADMIN' && row.cancelledById === actor.id) {
          return { reservationId: id, status: 'CANCELLED' as const, version: row.version, cancelledAt: row.cancelledAt?.toISOString() ?? null, cancelSource: 'ADMIN' as const };
        }
        if (!adminCanCancel(row, now)) throw new AuthError('RESERVATION_NOT_EDITABLE', 409);
        if (row.version !== input.version) throw new AuthError('RESERVATION_VERSION_CONFLICT', 409);
        const updated = await cancelByOperator(tx, id, actor.id, now, input.reason, 'ADMIN');
        await this.gate.actor(tx, request, initial, true, true);
        return { reservationId: id, status: 'CANCELLED' as const, version: updated.version, cancelledAt: updated.cancelledAt?.toISOString() ?? null, cancelSource: 'ADMIN' as const };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }
}

@Controller('admin/reservations')
export class AdminReservationController {
  constructor(@Inject(AdminReservationService) private readonly service: AdminReservationService) { }
  @Get()
  list(@Req() request: Request) {
    return this.service.list(request);
  }
  @Get('upcoming-count')
  upcomingCount(@Req() request: Request) {
    return this.service.upcomingCount(request);
  }
  @Post(':reservationId/cancel')
  @HttpCode(200)
  cancel(@Req() request: Request, @Param('reservationId') id: string, @Body() body: unknown) {
    return this.service.cancel(request, id, body);
  }
}
