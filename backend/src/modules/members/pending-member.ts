import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { enqueueMembershipEvent } from '../notifications/outbox-writer.js';

// Explicit allowlist: never include credentials or internal event relations.
export const PUBLIC_MEMBER_SELECT = Object.freeze({
  id: true,
  email: true,
  name: true,
  department: true,
  status: true,
  role: true,
  createdAt: true,
  updatedAt: true
} as const);

export async function createPendingMemberWithinTransaction(
  tx: Prisma.TransactionClient,
  member: { email: string; name: string; department?: string },
  reasonCode: 'SIGNUP_PENDING_APPROVAL' | 'DIRECT_SIGNUP_LOCAL_V1',
  passwordHash?: string,
  requestId: string = randomUUID(),
  source: 'DIRECT_SIGNUP' | 'GOOGLE_SIGNUP' = 'DIRECT_SIGNUP'
) {
  const user = await tx.user.create({
    data: { ...member, status: 'PENDING', role: 'MEMBER' },
    select: PUBLIC_MEMBER_SELECT
  });

  if (passwordHash !== undefined) {
    await tx.passwordCredential.create({
      data: { userId: user.id, passwordHash },
      select: { userId: true }
    });
  }

  await tx.memberSecurityEvent.create({
    data: { userId: user.id, kind: 'MEMBER_CREATED', nextStatus: 'PENDING', reasonCode },
    select: { id: true }
  });

  await createPendingReview(tx, user, 1, requestId, source);
  return user;
}

export async function createPendingReview(
  tx: Prisma.TransactionClient,
  member: { id: string; name: string; department: string | null },
  round: number,
  requestId: string,
  source: 'DIRECT_SIGNUP' | 'GOOGLE_SIGNUP' = 'DIRECT_SIGNUP'
) {
  const submittedAt = new Date();
  const review = await tx.membershipReview.create({
    data: {
      userId: member.id,
      round,
      status: 'PENDING',
      snapshotName: member.name,
      snapshotDepartment: member.department,
      source: round === 1 ? source : 'RESUBMISSION',
      submittedAt,
      sortAt: submittedAt
    },
    select: { id: true, round: true, version: true }
  });

  await tx.membershipReviewEvent.create({
    data: {
      userId: member.id,
      reviewId: review.id,
      round,
      kind: round === 1 ? 'SUBMITTED' : 'RESUBMITTED',
      previousStatus: round === 1 ? null : 'REJECTED',
      nextStatus: 'PENDING',
      actorId: round === 1 ? null : member.id,
      requestId
    },
    select: { id: true }
  });

  await enqueueMembershipEvent(tx, review.id, 'MEMBERSHIP_SUBMITTED', review.version);
  return review;
}
