import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { BuildingService } from './building.service.js';
import {
  closureDate, dateRange, effectiveDay, operatingDate, operatingVersion,
  publicWindows, weeklyInput, type OperatingMode, type OperatingSnapshot, type OperatingWindow
} from './operating-policy.js';

type Tx = Prisma.TransactionClient;
export type OperatingTarget = { buildingId: string; floorId: string | null; spaceId: string | null };
type Policy = { id: string; floorId: string | null; buildingId: string | null; spaceId: string | null; mode: OperatingMode; version: number };
type WindowRow = OperatingWindow & { policyId: string };
type ClosureRow = { policyId: string; date: Date };
type Parent = { id: string; status: string; version: number };

// Caller holds actor -> building -> floor -> space locks. This shared loader then locks policy rows.
export async function loadOperatingSnapshot(tx: Tx, target: OperatingTarget, active: boolean, dates: string[] = []) {
  const policies = await tx.$queryRaw<Policy[]>`SELECT id,"buildingId","floorId","spaceId",mode,version
    FROM app.operating_policies WHERE "buildingId"=${target.buildingId}::uuid OR "floorId"=${target.floorId}::uuid OR "spaceId"=${target.spaceId}::uuid ORDER BY id FOR SHARE`;
  const building = policies.find(row => row.buildingId === target.buildingId);
  const floor = target.floorId ? policies.find(row => row.floorId === target.floorId) ?? null : null;
  const space = target.spaceId ? policies.find(row => row.spaceId === target.spaceId) ?? null : null;
  if (!building || building.mode !== 'WEEKLY') throw new AuthError('SERVICE_NOT_READY', 503);
  const ids = policies.map(row => row.id);
  const windows = await tx.$queryRaw<WindowRow[]>`SELECT "policyId",weekday,"startMinute","endMinute" FROM app.operating_windows
    WHERE "policyId"=ANY(${ids}::uuid[]) ORDER BY "policyId",weekday,"startMinute"`;
  const closures = dates.length ? await tx.$queryRaw<ClosureRow[]>`SELECT "policyId",date FROM app.operating_closures
    WHERE "policyId"=ANY(${ids}::uuid[]) AND date BETWEEN ${dates[0]}::date AND ${dates.at(-1)}::date ORDER BY "policyId",date` : [];
  const windowsFor = (id: string) => windows.filter(row => row.policyId === id).map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute }));
  const closuresFor = (id: string) => closures.filter(row => row.policyId === id).map(row => row.date.toISOString().slice(0, 10));
  const snapshot: OperatingSnapshot = {
    active,
    building: { windows: windowsFor(building.id), closures: closuresFor(building.id) },
    floor: target.floorId ? { mode: floor?.mode ?? 'INHERIT', windows: floor ? windowsFor(floor.id) : [], closures: floor ? closuresFor(floor.id) : [] } : null,
    space: target.spaceId ? { mode: space?.mode ?? 'INHERIT', windows: space ? windowsFor(space.id) : [], closures: space ? closuresFor(space.id) : [] } : null
  };
  return { building, floor, policy: target.spaceId ? space : target.floorId ? floor : building, snapshot };
}

function policyResponse(target: OperatingTarget, loaded: Awaited<ReturnType<typeof loadOperatingSnapshot>>) {
  return {
    scope: target.spaceId ? 'SPACE' as const : target.floorId ? 'FLOOR' as const : 'BUILDING' as const,
    targetId: target.spaceId ?? target.floorId ?? target.buildingId,
    timeZone: 'Asia/Seoul' as const,
    version: loaded.policy?.version ?? 0,
    mode: loaded.policy?.mode ?? 'INHERIT',
    windows: publicWindows(target.spaceId ? loaded.snapshot.space!.windows : target.floorId ? loaded.snapshot.floor!.windows : loaded.snapshot.building.windows),
    ...(target.spaceId ? { floorPolicy: { version: loaded.floor?.version ?? 0, mode: loaded.snapshot.floor!.mode, windows: publicWindows(loaded.snapshot.floor!.windows) } } : {}),
    buildingPolicy: { version: loaded.building.version, windows: publicWindows(loaded.snapshot.building.windows) }
  };
}

@Injectable()
export class OperatingService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  private target(values: { buildingId?: unknown; floorId?: unknown; spaceId?: unknown }): OperatingTarget {
    const buildingId = reviewUuid(values.buildingId);
    if (values.floorId === undefined && values.spaceId === undefined) return { buildingId, floorId: null, spaceId: null };
    return { buildingId, floorId: reviewUuid(values.floorId), spaceId: values.spaceId === undefined ? null : reviewUuid(values.spaceId) };
  }

  private async actor(tx: Tx, request: Request, initial: Actor, admin: boolean, write: boolean) {
    const actor = await this.gate.actor(tx, request, initial, admin, write);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    return actor;
  }

  private async parents(tx: Tx, target: OperatingTarget, admin: boolean, write: boolean): Promise<boolean> {
    const lock = write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const building = (await tx.$queryRaw<Parent[]>(Prisma.sql`SELECT id,status,version FROM app.buildings WHERE id=${target.buildingId}::uuid ${lock}`))[0];
    if (!building || !admin && building.status !== 'ACTIVE') throw new AuthError('BUILDING_NOT_FOUND', 404);
    let active = building.status === 'ACTIVE';
    if (target.floorId) {
      const floor = (await tx.$queryRaw<Parent[]>(Prisma.sql`SELECT id,status,version FROM app.floors WHERE id=${target.floorId}::uuid AND "buildingId"=${target.buildingId}::uuid ${lock}`))[0];
      if (!floor || !admin && floor.status !== 'ACTIVE') throw new AuthError('FLOOR_NOT_FOUND', 404);
      active = active && floor.status === 'ACTIVE';
    }
    if (target.spaceId) {
      const space = (await tx.$queryRaw<Parent[]>(Prisma.sql`SELECT id,status,version FROM app.spaces WHERE id=${target.spaceId}::uuid AND "floorId"=${target.floorId}::uuid ${lock}`))[0];
      if (!space || !admin && space.status !== 'ACTIVE') throw new AuthError('SPACE_NOT_FOUND', 404);
      active = active && space.status === 'ACTIVE';
    }
    return active;
  }

  async read(request: Request, values: Parameters<OperatingService['target']>[0], query: unknown, admin: boolean, kind: 'policy' | 'closures' | 'availability') {
    const initial = await this.gate.initial(request, admin, false);
    const target = this.target(values);
    const input = reviewObject(query, kind === 'policy' ? [] : ['from', 'to']);
    const dates = kind === 'policy' ? [] : dateRange(input.from, input.to);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, admin, false);
      const active = await this.parents(tx, target, admin, false);
      const loaded = await loadOperatingSnapshot(tx, target, active, dates);
      await this.actor(tx, request, initial, admin, false);
      if (kind === 'policy') return policyResponse(target, loaded);
      if (kind === 'closures') return {
        version: loaded.policy?.version ?? 0, from: dates[0], to: dates.at(-1),
        dates: target.spaceId ? loaded.snapshot.space!.closures : target.floorId ? loaded.snapshot.floor!.closures : loaded.snapshot.building.closures
      };
      return {
        timeZone: 'Asia/Seoul', buildingVersion: loaded.building.version,
        ...(target.floorId ? { floorVersion: loaded.floor?.version ?? 0 } : {}),
        policyVersion: loaded.policy?.version ?? 0, days: dates.map(date => effectiveDay(loaded.snapshot, date))
      };
    }));
  }

  async write(request: Request, values: Parameters<OperatingService['target']>[0], value: unknown, action: 'POLICY_UPDATED' | 'CLOSURE_ADDED' | 'CLOSURE_REMOVED', dateValue?: unknown) {
    const initial = await this.gate.initial(request, true, true);
    const target = this.target(values);
    const weekly = action === 'POLICY_UPDATED' ? weeklyInput(value, !target.floorId) : null;
    const expectedVersion = weekly?.expectedVersion ?? operatingVersion(reviewObject(value, ['expectedVersion']).expectedVersion);
    const date = weekly ? null : operatingDate(dateValue);
    return this.gate.safe(() => this.db.$transaction(async tx => {
      await this.actor(tx, request, initial, true, true);
      const active = await this.parents(tx, target, true, true);
      await tx.$queryRaw`SELECT id FROM app.operating_policies WHERE "buildingId"=${target.buildingId}::uuid OR "floorId"=${target.floorId}::uuid OR "spaceId"=${target.spaceId}::uuid ORDER BY id FOR UPDATE`;
      const loaded = await loadOperatingSnapshot(tx, target, active, date ? [date] : []);
      const actor = await this.actor(tx, request, initial, true, true);
      const previousVersion = loaded.policy?.version ?? 0;
      if (previousVersion !== expectedVersion) throw new AuthError('OPERATING_POLICY_CONFLICT', 409);
      const previous = target.spaceId ? loaded.snapshot.space! : target.floorId ? loaded.snapshot.floor! : { mode: 'WEEKLY', ...loaded.snapshot.building };
      if (weekly && loaded.policy && previous.mode === weekly.mode && JSON.stringify(previous.windows) === JSON.stringify(weekly.windows)) {
        return policyResponse(target, loaded);
      }
      const alreadyClosed = date !== null && previous.closures.includes(date);
      if (!weekly && alreadyClosed === (action === 'CLOSURE_ADDED')) return { version: previousVersion, date, closed: alreadyClosed };
      if (action === 'CLOSURE_ADDED') closureDate(date);
      const id = loaded.policy?.id ?? randomUUID();
      const version = previousVersion + 1;
      if (!loaded.policy) {
        if (target.spaceId) {
          await tx.$executeRaw`INSERT INTO app.operating_policies(id,"spaceId",mode) VALUES(${id}::uuid,${target.spaceId}::uuid,${weekly?.mode ?? 'INHERIT'})`;
        } else {
          await tx.$executeRaw`INSERT INTO app.operating_policies(id,"floorId",mode) VALUES(${id}::uuid,${target.floorId}::uuid,${weekly?.mode ?? 'INHERIT'})`;
        }
      }
      if (weekly) {
        await tx.$executeRaw`DELETE FROM app.operating_windows WHERE "policyId"=${id}::uuid`;
        if (loaded.policy) {
          await tx.$executeRaw`UPDATE app.operating_policies SET mode=${weekly.mode},version=${version},"updatedAt"=clock_timestamp() WHERE id=${id}::uuid`;
        }
        for (const row of weekly.windows) {
          await tx.$executeRaw`INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES(${id}::uuid,${row.weekday},${row.startMinute},${row.endMinute})`;
        }
      } else if (action === 'CLOSURE_ADDED') {
        await tx.$executeRaw`INSERT INTO app.operating_closures("policyId",date) VALUES(${id}::uuid,${date}::date)`;
      } else {
        await tx.$executeRaw`DELETE FROM app.operating_closures WHERE "policyId"=${id}::uuid AND date=${date}::date`;
      }
      if (loaded.policy && !weekly) {
        await tx.$executeRaw`UPDATE app.operating_policies SET mode=${loaded.policy.mode},version=${version},"updatedAt"=clock_timestamp() WHERE id=${id}::uuid`;
      }
      if (target.spaceId) {
        await tx.$executeRaw`UPDATE app.spaces SET "operatingRevision"="operatingRevision"+1,"updatedAt"=clock_timestamp() WHERE id=${target.spaceId}::uuid`;
      } else if (target.floorId) {
        await tx.$executeRaw`UPDATE app.floors SET "operatingRevision"="operatingRevision"+1,"updatedAt"=clock_timestamp() WHERE id=${target.floorId}::uuid`;
      } else {
        await tx.$executeRaw`UPDATE app.buildings SET "operatingRevision"="operatingRevision"+1,"updatedAt"=clock_timestamp() WHERE id=${target.buildingId}::uuid`;
      }
      await tx.$executeRaw`INSERT INTO app.operating_policy_events(id,"policyId","actorUserId",action,"previousVersion","nextVersion","changedFields")
        VALUES(${randomUUID()}::uuid,${id}::uuid,${actor.id}::uuid,${action},${previousVersion},${version},${weekly ? ['mode', 'windows'] : ['closures']}::text[])`;
      await this.actor(tx, request, initial, true, true);
      if (!weekly) return { version, date, closed: action === 'CLOSURE_ADDED' };
      return policyResponse(target, await loadOperatingSnapshot(tx, target, active));
    }));
  }
}
