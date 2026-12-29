import { randomUUID } from 'node:crypto';
import { Body, Controller, HttpCode, Inject, Injectable, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from '../buildings/building.service.js';
import { loadOperatingSnapshot } from '../buildings/operating.service.js';
import { changeSummary, enqueueReservationEvent } from '../notifications/outbox-writer.js';
import { reservationDates, reservationVisibility, validateReservation } from './reservation-policy.js';
import {
  cancelInput, mergeReservation, noQuery, patchReplacesGuests, patchReplacesMembers, reservationEditable, reservationPatch, sameReservation
} from './reservation-edit-policy.js';
import { reservationDatabaseError } from './reservation.service.js';

type Locked = {
  id: string; spaceId: string; organizerId: string; status: string; version: number; title: string | null; description: string | null;
  startAt: Date; endAt: Date; visibility: string; cancelledAt: Date | null;
};
function notFound(): never {
  throw new AuthError('RESERVATION_NOT_FOUND', 404);
}
function iso(row: { startAt: Date; endAt: Date }) {
  return { startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString() };
}

@Injectable()
export class ReservationEditService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  // Row lock after the shared detail advisory lock; all start/status decisions use one database clock reading.
  private async lockReservation(tx: Prisma.TransactionClient, id: string): Promise<{ row: Locked; now: Date }> {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))::text`;
    const rows = await tx.$queryRaw<Locked[]>`
      SELECT id,"spaceId","organizerId",status,version,title,description,"startAt","endAt",visibility,"cancelledAt"
      FROM app.reservations WHERE id=${id}::uuid FOR UPDATE
    `;
    if (!rows[0]) notFound();
    return { row: rows[0], now: await this.clock(tx) };
  }

  private async clock(tx: Prisma.TransactionClient): Promise<Date> {
    return (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0].now;
  }

  async update(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const authorizeBrowser = () => {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, initial.tokenHash);
    };
    authorizeBrowser();
    noQuery(request);
    const id = reviewUuid(idValue);
    const patch = reservationPatch(value);
    if (patch.fields.memberParticipantIds && (patch.fields.memberParticipantIds as string[]).some(memberId => memberId.toLowerCase() === initial.id)) {
      throw new AuthError('RESERVATION_PARTICIPANTS_INVALID', 400);
    }
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        await this.gate.actor(tx, request, initial, false, false);
        const scope = await tx.reservation.findUnique({ where: { id }, select: { organizerId: true, spaceId: true } });
        if (!scope || scope.organizerId !== initial.id) notFound();
        for (const memberId of (patch.fields.memberParticipantIds as string[] | undefined) ?? []) {
          const member = (await tx.$queryRaw<{ status: string }[]>`
            SELECT status FROM app.users WHERE id=${memberId}::uuid FOR UPDATE
          `)[0];
          if (member?.status !== 'ACTIVE') throw new AuthError('RESERVATION_PARTICIPANTS_UNAVAILABLE', 409);
        }
        const spaceId = patch.spaceId ?? scope.spaceId;
        const target = await tx.space.findUnique({ where: { id: spaceId }, select: { floorId: true, floor: { select: { buildingId: true } } } });
        if (!target) throw new AuthError('SPACE_NOT_FOUND', 404);
        const buildingId = target.floor.buildingId, floorId = target.floorId;
        const building = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`)[0];
        if (!building || building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
        const floor = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR SHARE`)[0];
        if (!floor || floor.status !== 'ACTIVE') throw new AuthError('FLOOR_NOT_FOUND', 404);
        const space = (await tx.$queryRaw<{ status: string; capacity: number; type: string }[]>`SELECT status,capacity,type FROM app.spaces WHERE id=${spaceId}::uuid AND "floorId"=${floorId}::uuid FOR SHARE`)[0];
        if (!space || space.status !== 'ACTIVE') throw new AuthError('SPACE_NOT_FOUND', 404);
        const { row, now } = await this.lockReservation(tx, id);
        if (row.organizerId !== initial.id) notFound();
        if (!reservationEditable(row, initial.id, now)) throw new AuthError('RESERVATION_NOT_EDITABLE', 409);
        if (row.version !== patch.version || (patch.spaceId === undefined && row.spaceId !== scope.spaceId)) {
          throw new AuthError('RESERVATION_VERSION_CONFLICT', 409);
        }
        const participants = await tx.reservationParticipant.findMany({
          where: { reservationId: id }, select: { kind: true, memberId: true, displayName: true, affiliation: true }
        });
        const current = {
          ...row,
          memberIds: participants.filter(item => item.kind === 'MEMBER' && item.memberId && item.memberId !== initial.id).map(item => item.memberId as string),
          guests: participants.filter(item => item.kind === 'GUEST').map(item => ({ name: item.displayName ?? '', affiliation: item.affiliation }))
        };
        const input = mergeReservation(current, patch);
        const visibility = reservationVisibility(input.publicSummary, space.type);
        if (sameReservation(current, { ...input, spaceId, visibility })) {
          return { reservationId: id, spaceId: row.spaceId, ...iso(row), status: 'CONFIRMED' as const, version: row.version, warnings: [] as string[] };
        }
        const loaded = await loadOperatingSnapshot(tx, { buildingId, floorId, spaceId }, true, reservationDates(input));
        await this.gate.actor(tx, request, initial, false, false);
        authorizeBrowser();
        validateReservation(input, loaded.snapshot, space.capacity, now.getTime());
        const overlap = await tx.reservation.findFirst({ where: {
          id: { not: id }, organizerId: initial.id, status: 'CONFIRMED', spaceId: { not: spaceId },
          startAt: { lt: input.endAt }, endAt: { gt: input.startAt }
        }, select: { id: true } });
        const warnings = overlap ? ['ORGANIZER_TIME_OVERLAP'] : [];
        const updated = await tx.reservation.update({ where: { id }, data: {
          spaceId, title: input.title, description: input.description, startAt: input.startAt, endAt: input.endAt,
          visibility, version: { increment: 1 }
        } });
        if (patchReplacesMembers(patch)) {
          await tx.reservationParticipant.deleteMany({ where: { reservationId: id, kind: 'MEMBER', memberId: { not: initial.id } } });
          if (input.memberParticipantIds?.length) {
            await tx.reservationParticipant.createMany({ data: input.memberParticipantIds.map(memberId => ({ id: randomUUID(), reservationId: id, memberId })) });
          }
        }
        if (patchReplacesGuests(patch)) {
          await tx.reservationParticipant.deleteMany({ where: { reservationId: id, kind: 'GUEST' } });
          if (input.guestParticipants?.length) {
            await tx.reservationParticipant.createMany({ data: input.guestParticipants.map(guest => ({
              id: randomUUID(), reservationId: id, kind: 'GUEST', memberId: null, displayName: guest.name, affiliation: guest.affiliation
            })) });
          }
        }
        await tx.reservationChange.create({ data: { id: randomUUID(), reservationId: id, actorId: initial.id, action: 'UPDATED', version: updated.version } });
        const summary = changeSummary(
          { spaceId: row.spaceId, startAt: row.startAt, endAt: row.endAt, title: current.title ?? null, memberIds: current.memberIds },
          { spaceId, startAt: input.startAt, endAt: input.endAt, title: input.title, memberIds: patchReplacesMembers(patch) ? input.memberParticipantIds ?? [] : current.memberIds }
        );
        await enqueueReservationEvent(tx, { reservationId: id, kind: 'RESERVATION_UPDATED', version: updated.version, ...summary });
        // Exclusion waits may cross authentication/time boundaries; roll everything back if so.
        await this.gate.actor(tx, request, initial, false, false);
        authorizeBrowser();
        validateReservation(input, loaded.snapshot, space.capacity, (await this.clock(tx)).getTime());
        return { reservationId: id, spaceId: updated.spaceId, ...iso(updated), status: 'CONFIRMED' as const, version: updated.version, warnings };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }

  async cancel(request: Request, idValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const authorizeBrowser = () => {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, initial.tokenHash);
    };
    authorizeBrowser();
    noQuery(request);
    const id = reviewUuid(idValue);
    const input = cancelInput(value);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        await this.gate.actor(tx, request, initial, false, false);
        const scope = await tx.reservation.findUnique({ where: { id }, select: { organizerId: true } });
        if (!scope || scope.organizerId !== initial.id) notFound();
        const { row, now } = await this.lockReservation(tx, id);
        if (row.organizerId !== initial.id) notFound();
        // Repeated cancellation returns the stored state without a second history or outbox entry.
        if (row.status === 'CANCELLED') {
          return { reservationId: id, status: 'CANCELLED' as const, version: row.version, cancelledAt: row.cancelledAt?.toISOString() ?? null };
        }
        if (!reservationEditable(row, initial.id, now)) throw new AuthError('RESERVATION_NOT_EDITABLE', 409);
        if (row.version !== input.version) throw new AuthError('RESERVATION_VERSION_CONFLICT', 409);
        const updated = await tx.reservation.update({ where: { id }, data: {
          status: 'CANCELLED', cancelledAt: now, cancelledById: initial.id, cancelReason: input.reason, cancelSource: 'SELF', version: { increment: 1 }
        } });
        await tx.reservationChange.create({ data: { id: randomUUID(), reservationId: id, actorId: initial.id, action: 'CANCELLED', version: updated.version } });
        await enqueueReservationEvent(tx, { reservationId: id, kind: 'RESERVATION_CANCELLED', version: updated.version });
        await this.gate.actor(tx, request, initial, false, false);
        authorizeBrowser();
        return { reservationId: id, status: 'CANCELLED' as const, version: updated.version, cancelledAt: updated.cancelledAt?.toISOString() ?? null };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }
}

@Controller('reservations')
export class ReservationEditController {
  constructor(@Inject(ReservationEditService) private readonly edits: ReservationEditService) { }
  @Patch(':reservationId')
  update(@Req() request: Request, @Param('reservationId') id: string, @Body() body: unknown) {
    return this.edits.update(request, id, body);
  }
  @Post(':reservationId/cancel')
  @HttpCode(200)
  cancel(@Req() request: Request, @Param('reservationId') id: string, @Body() body: unknown) {
    return this.edits.cancel(request, id, body);
  }
}
