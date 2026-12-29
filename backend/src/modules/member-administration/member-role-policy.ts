import type { Prisma } from '../../generated/prisma/client.js';
import { AuthError } from '../auth/auth-security.js';
import { rejectionReason, reviewObject, reviewVersion } from '../membership-review/review-policy.js';

export function memberRoleInput(value: unknown): {
  expectedVersion: number;
  role: 'MEMBER' | 'SUPER_ADMIN';
  reason: string;
} {
  const data = reviewObject(value, ['expectedVersion', 'role', 'reason']);
  if (data.role !== 'MEMBER' && data.role !== 'SUPER_ADMIN') {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return {
    expectedVersion: reviewVersion(data.expectedVersion),
    role: data.role,
    reason: rejectionReason(data.reason)
  };
}

export async function roleAvailability(
  tx: Prisma.TransactionClient,
  row: { id: string; status: string; role: string },
  actorId: string
) {
  let roleRestrictionCode: string | null = null;
  let allowedRoleChanges: ('MEMBER' | 'SUPER_ADMIN')[] = [];
  if (row.id === actorId) {
    roleRestrictionCode = 'SELF_ROLE_CHANGE_FORBIDDEN';
  } else if (row.status !== 'ACTIVE') {
    roleRestrictionCode = 'MEMBER_STATE_INVALID';
  } else if (row.role === 'SUPER_ADMIN') {
    if (await tx.user.count({ where: { status: 'ACTIVE', role: 'SUPER_ADMIN' } }) <= 1) {
      roleRestrictionCode = 'LAST_ADMIN_PROTECTED';
    } else {
      allowedRoleChanges = ['MEMBER'];
    }
  } else if (await tx.passwordCredential.count({ where: { userId: row.id } }) !== 1) {
    roleRestrictionCode = 'ADMIN_LOGIN_METHOD_UNSUPPORTED';
  } else {
    allowedRoleChanges = ['SUPER_ADMIN'];
  }
  return { allowedRoleChanges, roleRestrictionCode };
}
