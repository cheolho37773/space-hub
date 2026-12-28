import { randomUUID } from 'node:crypto';
import { Body, Controller, Inject, Injectable, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from '../buildings/building.service.js';
import { loadOperatingSnapshot } from '../buildings/operating.service.js';
import { enqueueReservationEvent } from '../notifications/outbox-writer.js';
import { reservationDates, reservationFingerprint, reservationInput, reservationKey, reservationVisibility, validateReservation } from './reservation-policy.js';

type ResultRow = { id: string; spaceId: string; startAt: Date; endAt: Date; version: number };
function result(row: ResultRow, warnings: string[], replayed: boolean) {
  return { reservationId: row.id, spaceId: row.spaceId, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(),
    status: 'CONFIRMED' as const, version: row.version, warnings, replayed };
}
export function reservationDatabaseError(error: unknown): never {
  if (error instanceof AuthError) throw error;
  const candidate = error as { code?: string; meta?: unknown; cause?: unknown };
  // Prisma's driver adapter exposes PostgreSQL SQLSTATE in nested structured metadata.
  const diagnostic = JSON.stringify({ code: candidate?.code, meta: candidate?.meta, cause: candidate?.cause });
  if (diagnostic.includes('23P01') || diagnostic.includes('space_occupancies_no_overlap')) throw new AuthError('SPACE_TIME_CONFLICT', 409);
  throw new AuthError('RESERVATION_TEMPORARILY_UNAVAILABLE', 503);
}
@Injectable()
export class ReservationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  async create(request: Request, spaceValue: unknown, value: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const authorizeBrowser = () => {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, initial.tokenHash);
    };
    authorizeBrowser();
    const spaceId = reviewUuid(spaceValue);
    const key = reservationKey(request.headers['idempotency-key']);
    const input = reservationInput(value);
    if (input.memberParticipantIds?.includes(initial.id)) throw new AuthError('RESERVATION_PARTICIPANTS_INVALID', 400);
    const fingerprint = reservationFingerprint(spaceId, input);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        // Match member administration before locking any user, including mutual selections.
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
        await this.gate.actor(tx, request, initial, false, false);
        const session = await tx.session.findUniqueOrThrow({ where: { tokenHash: initial.tokenHash }, select: { id: true } });
        const previous = await tx.reservationRequest.findUnique({ where: { sessionId_key: { sessionId: session.id, key } }, include: { reservation: true } });
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new AuthError('IDEMPOTENCY_MISMATCH', 409);
          if (!previous.reservation) throw new AuthError('IDEMPOTENCY_RESULT_REMOVED', 410);
          await this.gate.actor(tx, request, initial, false, false);
          authorizeBrowser();
          return result(previous.reservation, previous.warnings, true);
        }
        for (const id of input.memberParticipantIds ?? []) {
          const member = (await tx.$queryRaw<{ status: string }[]>`
            SELECT status FROM app.users WHERE id=${id}::uuid FOR UPDATE
          `)[0];
          if (member?.status !== 'ACTIVE') throw new AuthError('RESERVATION_PARTICIPANTS_UNAVAILABLE', 409);
        }
        const scope = await tx.space.findUnique({ where: { id: spaceId }, select: { floorId: true, floor: { select: { buildingId: true } } } });
        if (!scope) throw new AuthError('SPACE_NOT_FOUND', 404);
        const buildingId = scope.floor.buildingId, floorId = scope.floorId;
        const building = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`)[0];
        if (!building || building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
        const floor = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM app.floors WHERE id=${floorId}::uuid AND "buildingId"=${buildingId}::uuid FOR SHARE`)[0];
        if (!floor || floor.status !== 'ACTIVE') throw new AuthError('FLOOR_NOT_FOUND', 404);
        const space = (await tx.$queryRaw<{ status: string; capacity: number; type: string }[]>`SELECT status,capacity,type FROM app.spaces WHERE id=${spaceId}::uuid AND "floorId"=${floorId}::uuid FOR SHARE`)[0];
        if (!space || space.status !== 'ACTIVE') throw new AuthError('SPACE_NOT_FOUND', 404);
        const loaded = await loadOperatingSnapshot(tx, { buildingId, floorId, spaceId }, true, reservationDates(input));
        await this.gate.actor(tx, request, initial, false, false);
        authorizeBrowser();
        validateReservation(input, loaded.snapshot, space.capacity);
        const overlap = await tx.reservation.findFirst({ where: {
          organizerId: initial.id, status: 'CONFIRMED', spaceId: { not: spaceId },
          startAt: { lt: input.endAt }, endAt: { gt: input.startAt }
        }, select: { id: true } });
        const warnings = overlap ? ['ORGANIZER_TIME_OVERLAP'] : [];
        const row = await tx.reservation.create({ data: {
          id: randomUUID(), spaceId, organizerId: initial.id,
          title: input.title, description: input.description, startAt: input.startAt, endAt: input.endAt,
          visibility: reservationVisibility(input.publicSummary, space.type), status: 'CONFIRMED'
        } });
        await tx.reservationParticipant.createMany({ data: [initial.id, ...(input.memberParticipantIds ?? [])].map(memberId => ({
          id: randomUUID(), reservationId: row.id, memberId
        })) });
        if (input.guestParticipants?.length) {
          await tx.reservationParticipant.createMany({ data: input.guestParticipants.map(guest => ({
            id: randomUUID(), reservationId: row.id, kind: 'GUEST', memberId: null, displayName: guest.name, affiliation: guest.affiliation
          })) });
        }
        await tx.reservationChange.create({ data: { id: randomUUID(), reservationId: row.id, actorId: initial.id } });
        await enqueueReservationEvent(tx, { reservationId: row.id, kind: 'RESERVATION_CREATED' });
        await tx.reservationRequest.create({ data: { id: randomUUID(), sessionId: session.id, key, fingerprint, reservationId: row.id, warnings } });
        // Exclusion/unique waits may cross authentication/time boundaries; rollback all writes if so.
        await this.gate.actor(tx, request, initial, false, false);
        authorizeBrowser();
        validateReservation(input, loaded.snapshot, space.capacity);
        return result(row, warnings, false);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
    } catch (error) {
      reservationDatabaseError(error);
    }
  }
}

@Controller('spaces/:spaceId/reservations')
export class ReservationController {
  constructor(@Inject(ReservationService) private readonly reservations: ReservationService) { }
  @Post()
  async create(@Req() request: Request, @Param('spaceId') id: string, @Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const created = await this.reservations.create(request, id, body);
    response.status(created.replayed ? 200 : 201);
    return created;
  }
}
