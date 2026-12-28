import { Prisma } from '../../generated/prisma/client.js';
import { AuthError } from '../auth/auth-security.js';
import { lockDescendants } from './resource-state.js';

export async function resourceManifest(
  tx: Prisma.TransactionClient,
  buildingId: string,
  floorId: string | null,
  spaceId: string | null,
  write: boolean
) {
  const lock = write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  const parents = await tx.$queryRaw<{ id: string; name: string; status: string; version: number }[]>(Prisma.sql`
    SELECT id,name,status,version FROM app.buildings WHERE id=${buildingId}::uuid ${lock}
  `);
  const parent = parents[0];
  if (!parent) throw new AuthError('BUILDING_NOT_FOUND', 404);
  const descendants = await lockDescendants(tx, buildingId, floorId, write);
  const floor = floorId ? descendants.floors[0] : null;
  if (floorId && !floor) throw new AuthError('FLOOR_NOT_FOUND', 404);
  const spaces = spaceId ? descendants.spaces.filter(row => row.id === spaceId) : descendants.spaces;
  const space = spaceId ? spaces[0] : null;
  if (spaceId && !space) throw new AuthError('SPACE_NOT_FOUND', 404);
  const floorIds = descendants.floors.map(row => row.id);
  const spaceIds = spaces.map(row => row.id);
  const buildingEvents = floorId ? [] : await tx.buildingEvent.findMany({ where: { buildingId }, orderBy: { id: 'asc' } });
  const floorEvents = spaceId ? [] : await tx.floorEvent.findMany({
    where: { floorId: { in: floorIds } }, orderBy: { id: 'asc' }
  });
  const spaceEvents = await tx.spaceEvent.findMany({ where: { spaceId: { in: spaceIds } }, orderBy: { id: 'asc' } });
  const links = await tx.spaceAmenity.findMany({
    where: { spaceId: { in: spaceIds } }, orderBy: [{ spaceId: 'asc' }, { amenityId: 'asc' }]
  });
  const photos = await tx.spacePhoto.findMany({
    where: { spaceId: { in: spaceIds } }, orderBy: [{ spaceId: 'asc' }, { position: 'asc' }, { id: 'asc' }]
  });
  const operatingPolicies = await tx.$queryRaw<{ id: string; floorId: string | null; buildingId: string | null; spaceId: string | null; mode: string; version: number; updatedAt: Date }[]>(Prisma.sql`
    SELECT id,"buildingId","floorId","spaceId",mode,version,"updatedAt" FROM app.operating_policies
    WHERE "buildingId"=${floorId ? null : buildingId}::uuid OR "floorId"=ANY(${spaceId ? [] : floorIds}::uuid[]) OR "spaceId"=ANY(${spaceIds}::uuid[]) ORDER BY id ${lock}
  `);
  const policyIds = operatingPolicies.map(row => row.id);
  const operatingWindows = await tx.$queryRaw<unknown[]>`SELECT "policyId",weekday,"startMinute","endMinute" FROM app.operating_windows WHERE "policyId"=ANY(${policyIds}::uuid[]) ORDER BY "policyId",weekday,"startMinute"`;
  const operatingClosures = await tx.$queryRaw<unknown[]>`SELECT "policyId",date,"createdAt" FROM app.operating_closures WHERE "policyId"=ANY(${policyIds}::uuid[]) ORDER BY "policyId",date`;
  const operatingPolicyEvents = await tx.$queryRaw<unknown[]>`SELECT id,"policyId","actorUserId",action,"previousVersion","nextVersion","changedFields","createdAt" FROM app.operating_policy_events WHERE "policyId"=ANY(${policyIds}::uuid[]) ORDER BY "policyId",id`;
  const timetableSelect = { id: true, spaceId: true, version: true, status: true, startAt: true, endAt: true, updatedAt: true } as const;
  const reservations = await tx.reservation.findMany({ where: { spaceId: { in: spaceIds } }, select: timetableSelect, orderBy: { id: 'asc' } });
  const spaceBlocks = await tx.spaceBlock.findMany({ where: { spaceId: { in: spaceIds } }, select: timetableSelect, orderBy: { id: 'asc' } });
  const reservationIds = reservations.map(row => row.id);
  const reservationParticipants = await tx.reservationParticipant.findMany({ where: { reservationId: { in: reservationIds } }, orderBy: { id: 'asc' } });
  const spaceOccupancies = await tx.spaceOccupancy.findMany({ where: { spaceId: { in: spaceIds } }, orderBy: { id: 'asc' } });
  const reservationChanges = await tx.reservationChange.findMany({ where: { reservationId: { in: reservationIds } }, orderBy: { id: 'asc' } });
  const outboxEvents = await tx.outboxEvent.findMany({
    // Only immutable columns: the worker changes state while a deletion preview is open.
    where: { reservationId: { in: reservationIds } }, select: { id: true, reservationId: true, version: true, kind: true, createdAt: true }, orderBy: { id: 'asc' }
  });
  const target = space ? { id: space.id, name: '', version: space.version } : floor ?? parent;
  if (space) {
    const named = await tx.space.findUniqueOrThrow({ where: { id: space.id }, select: { name: true } });
    target.name = named.name;
  }
  return {
    parent, floors: descendants.floors, spaces, target, buildingEvents, floorEvents, spaceEvents, links, photos,
    reservations, spaceBlocks, reservationParticipants, spaceOccupancies, reservationChanges, outboxEvents, operatingPolicies,
    operatingWindows,
    operatingClosures,
    operatingPolicyEvents
  };
}
