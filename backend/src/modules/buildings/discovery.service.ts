import { Controller, Get, Inject, Injectable, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { resetCursor, resetPage } from '../auth/password-reset-policy.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import { discoveryQuery, matchesOperating } from './discovery-policy.js';
import type { OperatingMode, OperatingWindow, OperatingSnapshot } from './operating-policy.js';

type Policy = { id: string; buildingId: string | null; floorId: string | null; spaceId: string | null; mode: OperatingMode };
@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  async search(request: Request, buildingValue: unknown, query: unknown) {
    const initial = await this.gate.initial(request, false, false);
    const buildingId = reviewUuid(buildingValue), input = discoveryQuery(query);
    const page = resetPage(input.page, JSON.stringify(['F23', initial.id, buildingId, input.floorId, input.type, input.capacity, input.amenityIds, input.date, input.start, input.end, input.page.limit ?? '20']), this.auth.security);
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
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 201
      });
      const scanned = candidates.slice(0, 200), ids = scanned.map(row => row.id);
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
      const items = [];
      let last: typeof scanned[number] | undefined;
      for (const row of scanned) {
        last = row;
        const snapshot: OperatingSnapshot = { active: true, building: layer(parent), floor: layer(floorPolicy.get(row.floorId)), space: layer(spacePolicy.get(row.id)) };
        if (matchesOperating(snapshot, input)) items.push({
          id: row.id, buildingId, floorId: row.floorId, name: row.name, type: row.type, capacity: row.capacity, guide: row.guide,
          amenities: row.amenities.map(link => link.amenity), buildingName: building.name, floorName: floorNames.get(row.floorId)!
        });
        if (items.length === page.limit) break;
      }
      const hasMore = last !== undefined && (candidates.length > scanned.indexOf(last) + 1);
      await this.gate.actor(tx, request, initial, false, false);
      return { items, nextCursor: hasMore ? resetCursor(last!, page.scope, this.auth.security) : null, date: input.date, availabilityScope: 'OPERATING_POLICY_ONLY' as const };
    }));
  }
}

@Controller('buildings/:buildingId/spaces/search')
export class DiscoveryController {
  constructor(@Inject(DiscoveryService) private readonly discovery: DiscoveryService) { }
  @Get()
  search(@Req() request: Request, @Param('buildingId') id: string, @Query() query: unknown) {
    if (request.body !== undefined) throw new AuthError('VALIDATION_FAILED', 400);
    return this.discovery.search(request, id, query);
  }
}
