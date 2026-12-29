import { Prisma } from '../../generated/prisma/client.js';
import { AuthError } from '../auth/auth-security.js';

type Tx = Prisma.TransactionClient;
export type StateRow = { id: string; status: string; version: number };
export type FloorStateRow = StateRow & { name: string };
export type SpaceStateRow = StateRow & { floorId: string };
type Cause = 'DIRECT' | 'BUILDING_DEACTIVATION' | 'FLOOR_DEACTIVATION' | 'BULK_ACTIVATION';
export type StateOperation = { actorId: string; reason: string; operationId: string; cause: Cause };

// Caller already holds actor and building locks. Every subtree operation uses
// the same sorted floor -> space order, including reads of signed manifests.
export async function lockDescendants(
  tx: Tx,
  buildingId: string,
  floorId: string | null,
  write: boolean
) {
  const lock = write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  const floors = await tx.$queryRaw<FloorStateRow[]>(Prisma.sql`
    SELECT id,name,status,version FROM app.floors WHERE "buildingId"=${buildingId}::uuid
      ${floorId ? Prisma.sql`AND id=${floorId}::uuid` : Prisma.empty} ORDER BY id ${lock}
  `);
  const spaces = await tx.$queryRaw<SpaceStateRow[]>(Prisma.sql`
    SELECT id,"floorId",status,version FROM app.spaces
    WHERE "floorId"=ANY(${floors.map(row => row.id)}::uuid[]) ORDER BY id ${lock}
  `);
  return { floors, spaces };
}

export async function changeFloorStates(
  tx: Tx,
  rows: StateRow[],
  status: 'ACTIVE' | 'INACTIVE',
  operation: StateOperation
): Promise<number> {
  let changed = 0;
  for (const previous of rows) {
    if (previous.status === status) continue;
    const row = await tx.floor.update({ where: { id: previous.id }, data: { status }, select: { version: true } });
    if (row.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
    await tx.floorEvent.create({
      data: {
        floorId: previous.id,
        actorUserId: operation.actorId,
        action: status === 'ACTIVE' ? 'REACTIVATED' : 'DEACTIVATED',
        previousVersion: previous.version,
        nextVersion: row.version,
        changedFields: ['status'],
        reason: operation.reason,
        operationId: operation.operationId,
        cause: operation.cause
      },
      select: { id: true }
    });
    changed++;
  }
  return changed;
}

export async function changeSpaceStates(
  tx: Tx,
  rows: StateRow[],
  status: 'ACTIVE' | 'INACTIVE',
  operation: StateOperation
): Promise<number> {
  let changed = 0;
  for (const previous of rows) {
    if (previous.status === status) continue;
    const row = await tx.space.update({ where: { id: previous.id }, data: { status }, select: { version: true } });
    if (row.version !== previous.version + 1) throw new AuthError('SERVICE_NOT_READY', 503);
    await tx.spaceEvent.create({
      data: {
        spaceId: previous.id,
        actorUserId: operation.actorId,
        action: status === 'ACTIVE' ? 'REACTIVATED' : 'DEACTIVATED',
        previousVersion: previous.version,
        nextVersion: row.version,
        changedFields: ['status'],
        reason: operation.reason,
        operationId: operation.operationId,
        cause: operation.cause
      },
      select: { id: true }
    });
    changed++;
  }
  return changed;
}
