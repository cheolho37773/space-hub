import { Controller, Get, Inject, Injectable, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { resetCursor, resetPage } from '../auth/password-reset-policy.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from '../buildings/building.service.js';
import { reservationAccess } from './reservation-detail-policy.js';
import { timetableQuery, dayBounds, timetableIntervals, type BusyRecord } from './timetable-policy.js';
import type { OperatingMode, OperatingWindow, OperatingSnapshot } from '../buildings/operating-policy.js';

type Policy = { id: string; buildingId: string | null; floorId: string | null; spaceId: string | null; mode: OperatingMode };
@Injectable()
export class TimetableService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  async read(request: Request, buildingValue: unknown, query: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const buildingId = reviewUuid(buildingValue), input = timetableQuery(query);
    const page = resetPage(input.page, JSON.stringify(['F24', initial.id, buildingId, input.floorId, input.type, input.capacity, input.amenityIds, input.date, input.start, input.end, input.page.limit ?? '20', ...(input.detailLinks ? ['F26-detailLinks'] : [])]), this.auth.security);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.gate.actor(tx, request, initial, false, false);
      const buildings = await tx.$queryRaw<{ id: string; name: string; status: string }[]>`SELECT id,name,status FROM app.buildings WHERE id=${buildingId}::uuid FOR SHARE`;
      const building = buildings[0];
      if (!building || building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
      // Shared ancestor locks follow the existing write lock order and prevent resource edits during this search.
      const floors = await tx.$queryRaw<{ id: string; name: string }[]>(Prisma.sql`SELECT id,name FROM app.floors
        WHERE "buildingId"=${buildingId}::uuid AND status='ACTIVE'
        ${input.floorId ? Prisma.sql`AND id=${input.floorId}::uuid` : Prisma.empty} ORDER BY id FOR SHARE`);
      if (input.floorId && !floors.length) throw new AuthError('FLOOR_NOT_FOUND', 404);
      const floorIds = floors.map(row => row.id);
      const candidates = await tx.space.findMany({
        where: {
          floorId: { in: floorIds }, status: 'ACTIVE',
          ...(input.type ? { type: input.type } : {}),
          ...(input.capacity ? { capacity: { gte: input.capacity } } : {}),
          AND: input.amenityIds.map(amenityId => ({ amenities: { some: { amenityId } } })),
          ...(page.boundary ? { OR: [{ createdAt: { gt: page.boundary.at } }, { createdAt: page.boundary.at, id: { gt: page.boundary.id } }] } : {})
        },
        select: { id: true, floorId: true, name: true, type: true, capacity: true, guide: true, createdAt: true,
          amenities: { select: { amenity: { select: { id: true, code: true, name: true } } } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: page.limit + 1
      });
      const scanned = candidates.slice(0, page.limit), ids = scanned.map(row => row.id);
      // Hold active space rows after ancestors; references are an ACL snapshot only.
      await tx.$queryRaw`SELECT id FROM app.spaces WHERE id=ANY(${ids}::uuid[]) ORDER BY id FOR SHARE`;
      const policies = await tx.$queryRaw<Policy[]>`SELECT id,"buildingId","floorId","spaceId",mode FROM app.operating_policies
        WHERE "buildingId"=${buildingId}::uuid OR "floorId"=ANY(${floorIds}::uuid[]) OR "spaceId"=ANY(${ids}::uuid[]) ORDER BY id FOR SHARE`;
      const parent = policies.find(row => row.buildingId === buildingId);
      if (!parent || parent.mode !== 'WEEKLY') throw new AuthError('SERVICE_NOT_READY', 503);
      const policyIds = policies.map(row => row.id);
      const windows = await tx.$queryRaw<(OperatingWindow & { policyId: string })[]>`SELECT "policyId",weekday,"startMinute","endMinute" FROM app.operating_windows WHERE "policyId"=ANY(${policyIds}::uuid[])`;
      const closures = await tx.$queryRaw<{ policyId: string }[]>`SELECT "policyId" FROM app.operating_closures WHERE "policyId"=ANY(${policyIds}::uuid[]) AND date=${input.date}::date`;
      const windowsById = new Map<string, OperatingWindow[]>();
      for (const row of windows) windowsById.set(row.policyId, [...(windowsById.get(row.policyId) ?? []), row]);
      const closed = new Set(closures.map(row => row.policyId));
      const layer = (policy?: Policy) => ({ mode: policy?.mode ?? 'INHERIT' as const, windows: policy ? windowsById.get(policy.id) ?? [] : [], closures: policy && closed.has(policy.id) ? [input.date] : [] });
      const floorPolicy = new Map(policies.filter(row => row.floorId).map(row => [row.floorId, row]));
      const spacePolicy = new Map(policies.filter(row => row.spaceId).map(row => [row.spaceId, row]));
      const floorNames = new Map(floors.map(row => [row.id, row.name]));
      const day = dayBounds(input.date);
      const where = { spaceId: { in: ids }, startAt: { lt: new Date(day.end) }, endAt: { gt: new Date(day.start) } };
      const select = { spaceId: true, startAt: true, endAt: true } as const;
      const reservations = await tx.reservation.findMany({ where: { ...where, status: 'CONFIRMED' }, select: { ...select, ...(input.detailLinks ? { id: true, organizerId: true, visibility: true,
        participants: { where: { memberId: initial.id, kind: 'MEMBER' }, select: { memberId: true, kind: true } } } : {}) }, take: 5001 });
      const blocks = await tx.spaceBlock.findMany({ where: { ...where, status: 'ACTIVE' }, select, take: 5001 });
      if (reservations.length > 5000 || blocks.length > 5000) throw new AuthError('TIMETABLE_LIMIT_EXCEEDED', 503);
      const bySpace = new Map<string, BusyRecord[]>();
      const spaceTypes = new Map(scanned.map(row => [row.id, row.type]));
      for (const row of reservations) {
        const detailAccess = input.detailLinks ? reservationAccess(initial.id, {
          organizerId: row.organizerId!, visibility: row.visibility!, spaceType: spaceTypes.get(row.spaceId)!, participants: row.participants ?? []
        }) : undefined;
        const busy: BusyRecord = { startAt: row.startAt, endAt: row.endAt, kind: 'RESERVED',
          ...(detailAccess ? { detailAccess, ...(detailAccess !== 'NONE' ? { reservationId: row.id } : {}) } : {}) };
        bySpace.set(row.spaceId, [...(bySpace.get(row.spaceId) ?? []), busy]);
      }
      for (const row of blocks) {
        bySpace.set(row.spaceId, [...(bySpace.get(row.spaceId) ?? []), { startAt: row.startAt, endAt: row.endAt, kind: 'BLOCKED' }]);
      }
      const items = scanned.map(row => {
        const snapshot: OperatingSnapshot = { active: true, building: layer(parent), floor: layer(floorPolicy.get(row.floorId)), space: layer(spacePolicy.get(row.id)) };
        return {
          space: { id: row.id, buildingId, floorId: row.floorId, name: row.name, type: row.type, capacity: row.capacity, guide: row.guide,
            amenities: row.amenities.map(link => link.amenity), buildingName: building.name, floorName: floorNames.get(row.floorId)! },
          ...timetableIntervals(snapshot, input.date, bySpace.get(row.id) ?? [])
        };
      });
      await this.gate.actor(tx, request, initial, false, false);
      return { items, nextCursor: candidates.length > page.limit ? resetCursor(scanned.at(-1)!, page.scope, this.auth.security) : null,
        date: input.date, timeZone: 'Asia/Seoul' as const, asOf: new Date().toISOString() };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }));
  }
}

@Controller('buildings/:buildingId/timetable')
export class TimetableController {
  constructor(@Inject(TimetableService) private readonly timetable: TimetableService) { }
  @Get()
  search(@Req() request: Request, @Param('buildingId') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.timetable.read(request, id, query);
  }
}
