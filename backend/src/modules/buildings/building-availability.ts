import type { Prisma } from '../../generated/prisma/client.js';
import { AuthError } from '../auth/auth-security.js';

// Future callers must hold actor locks first and retain this transaction while
// locking building -> floor/space -> reservation. This does not create a booking.
export async function requireOperatingBuilding(
  tx: Prisma.TransactionClient,
  id: string
): Promise<{ id: string }> {
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id,status FROM app.buildings WHERE id=${id}::uuid FOR SHARE
  `;
  const row = rows[0];
  if (!row) throw new AuthError('BUILDING_NOT_FOUND', 404);
  if (row.status !== 'ACTIVE') throw new AuthError('BUILDING_STATE_CONFLICT', 409);
  return { id: row.id };
}
