import { Controller, Get, Inject, Injectable, Param, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { BuildingService } from '../buildings/building.service.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { cancelReasonVisible } from './admin-reservation-policy.js';
import { reservationEditable } from './reservation-edit-policy.js';
import { fullParticipants, reservationAccess, reservationDisplayName } from './reservation-detail-policy.js';

function unavailable(): never {
  throw new AuthError('RESERVATION_NOT_FOUND', 404);
}
const MEMBER_DISPLAY = { name: true, status: true } as const;

@Injectable()
export class ReservationDetailService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService
  ) { }

  async read(request: Request, value: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const id = reviewUuid(value);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
      await this.gate.actor(tx, request, initial, false, false);
      // First fetch only identifiers needed for the established ancestor lock order.
      const scope = await tx.reservation.findUnique({ where: { id }, select: {
        spaceId: true, space: { select: { floorId: true, floor: { select: { buildingId: true } } } }
      } });
      if (!scope) unavailable();
      const spaceId = scope.spaceId, floorId = scope.space.floorId, buildingId = scope.space.floor.buildingId;
      const building = (await tx.$queryRaw<{ name: string; status: string }[]>`SELECT name,status FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`)[0];
      if (!building || building.status !== 'ACTIVE') unavailable();
      const floor = (await tx.$queryRaw<{ name: string; status: string }[]>`SELECT name,status FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR SHARE`)[0];
      if (!floor || floor.status !== 'ACTIVE') unavailable();
      const space = (await tx.$queryRaw<{ name: string; status: string; type: 'MEETING_ROOM' | 'CONSULTATION_ROOM' }[]>`SELECT name,status,type FROM app.spaces WHERE id=${spaceId}::uuid AND "floorId"=${floorId}::uuid FOR SHARE`)[0];
      if (!space || space.status !== 'ACTIVE') unavailable();
      // App SELECT/INSERT privileges cannot take reservation row locks. All future
      // participant/status writers must take this exact transaction lock after ancestors.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))::text`;
      const acl = await tx.reservation.findUnique({ where: { id }, select: {
        spaceId: true, organizerId: true, visibility: true,
        participants: { where: { memberId: initial.id, kind: 'MEMBER' }, select: { memberId: true, kind: true } }
      } });
      if (!acl || acl.spaceId !== spaceId) unavailable();
      const access = reservationAccess(initial.id, { ...acl, spaceType: space.type });
      if (access === 'NONE') unavailable();
      // Sensitive columns are selected only after access is established. The final
      // snapshot includes current ACL so no SUMMARY response ever selects those columns.
      const row = await tx.reservation.findUnique({ where: { id }, select: {
        id: true, version: true, status: true, startAt: true, endAt: true, title: true,
        organizerId: true, visibility: true, spaceId: true, cancelledAt: true, cancelSource: true,
        organizer: { select: MEMBER_DISPLAY },
        participants: { where: { memberId: initial.id, kind: 'MEMBER' }, select: { memberId: true, kind: true } }
      } });
      if (!row || row.spaceId !== spaceId || !['CONFIRMED', 'CANCELLED'].includes(row.status)) unavailable();
      const currentAccess = reservationAccess(initial.id, {
        organizerId: row.organizerId, visibility: row.visibility, spaceType: space.type,
        participants: row.participants ?? []
      });
      if (currentAccess !== access) unavailable();
      const full = access === 'FULL' ? await tx.reservation.findUnique({ where: { id }, select: {
        description: true,
        ...(cancelReasonVisible(row.cancelSource, row.organizerId === initial.id) ? { cancelReason: true } : {}),
        participants: { orderBy: { id: 'asc' }, select: { id: true, memberId: true, kind: true, displayName: true, affiliation: true, member: { select: MEMBER_DISPLAY } } }
      } }) : null;
      if (access === 'FULL' && !full) unavailable();
      // Start-time decisions use the database clock, like the edit and cancel writers.
      const now = (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0].now;
      await this.gate.actor(tx, request, initial, false, false);
      const common = {
        id: row.id, version: row.version, status: row.status, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(), title: row.title,
        space: { id: spaceId, name: space.name, type: space.type, buildingId, buildingName: building.name, floorId, floorName: floor.name },
        organizer: reservationDisplayName(row.organizer)
      };
      const editable = access === 'FULL' && reservationEditable(row, initial.id, now);
      return access === 'FULL' ? {
        ...common, access, description: full!.description,
        participants: fullParticipants(full!.participants, editable),
        cancelledAt: row.cancelledAt?.toISOString() ?? null,
        editable,
        ...(editable ? { publicSummary: row.visibility === 'PUBLIC' } : {}),
        cancelSource: row.cancelSource ?? null,
        // SELF reasons reach only the organizer; operator and block reasons reach every full-access party.
        ...(cancelReasonVisible(row.cancelSource, row.organizerId === initial.id) ? { cancelReason: (full as { cancelReason?: string | null }).cancelReason ?? null } : {})
      } : { ...common, access };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 }));
  }
}

@Controller('reservations')
export class ReservationDetailController {
  constructor(@Inject(ReservationDetailService) private readonly details: ReservationDetailService) { }

  @Get(':reservationId')
  read(@Req() request: Request, @Param('reservationId') id: string) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.details.read(request, id);
  }
}
