import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';

// Events are written inside the caller's business transaction, so a rollback leaves no event behind.
type ReservationEventInput = {
  reservationId: string;
  kind: 'RESERVATION_CREATED' | 'RESERVATION_UPDATED' | 'RESERVATION_CANCELLED';
  version?: number;
  addedMemberIds?: string[];
  removedMemberIds?: string[];
  notifyChanged?: boolean;
  batchId?: string;
};
export async function enqueueReservationEvent(tx: Prisma.TransactionClient, input: ReservationEventInput): Promise<void> {
  await tx.outboxEvent.create({ data: {
    id: randomUUID(), reservationId: input.reservationId, kind: input.kind,
    ...(input.version === undefined ? {} : { version: input.version }),
    ...(input.addedMemberIds?.length ? { addedMemberIds: input.addedMemberIds } : {}),
    ...(input.removedMemberIds?.length ? { removedMemberIds: input.removedMemberIds } : {}),
    ...(input.notifyChanged ? { notifyChanged: true } : {}),
    ...(input.batchId ? { batchId: input.batchId } : {})
  } });
}

export async function enqueueMembershipEvent(
  tx: Prisma.TransactionClient, reviewId: string, kind: 'MEMBERSHIP_SUBMITTED' | 'MEMBERSHIP_DECIDED', version: number
): Promise<void> {
  await tx.outboxEvent.create({ data: { id: randomUUID(), reviewId, kind, version } });
}

export type ChangeSummary = { addedMemberIds: string[]; removedMemberIds: string[]; notifyChanged: boolean };
type Comparable = { spaceId: string; startAt: Date; endAt: Date; title: string | null; memberIds: string[] };
// Only time, space or title changes are announced as a change; roster differences become separate add/remove events.
export function changeSummary(before: Comparable, after: { spaceId: string; startAt: Date; endAt: Date; title: string; memberIds: string[] }): ChangeSummary {
  const was = new Set(before.memberIds.map(id => id.toLowerCase()));
  const now = new Set(after.memberIds.map(id => id.toLowerCase()));
  return {
    addedMemberIds: [...now].filter(id => !was.has(id)).sort(),
    removedMemberIds: [...was].filter(id => !now.has(id)).sort(),
    notifyChanged: before.spaceId !== after.spaceId
      || before.startAt.getTime() !== after.startAt.getTime()
      || before.endAt.getTime() !== after.endAt.getTime()
      || (before.title ?? '') !== after.title
  };
}
