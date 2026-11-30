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
  const target = space ? { id: space.id, name: '', version: space.version } : floor ?? parent;
  if (space) {
    const named = await tx.space.findUniqueOrThrow({ where: { id: space.id }, select: { name: true } });
    target.name = named.name;
  }
  return { parent, floors: descendants.floors, spaces, target, buildingEvents, floorEvents, spaceEvents, links, photos };
}
