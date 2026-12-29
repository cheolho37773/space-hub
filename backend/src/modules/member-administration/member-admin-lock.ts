import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthService } from '../auth/auth.service.js';

export async function lockMemberAdministration(
  tx: Prisma.TransactionClient,
  auth: AuthService,
  ids: string[]
): Promise<void> {
  // Both F09 state changes and F10 role changes take this lock before User locks.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
  const sorted = [...new Set(ids)].sort();
  for (const id of sorted) {
    await tx.$queryRaw`SELECT id FROM app.users WHERE id=${id}::uuid FOR UPDATE`;
  }
  for (const id of sorted) {
    await auth.lockMfaRows(tx, id);
  }
  for (const id of sorted) {
    await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${id}::uuid ORDER BY id FOR UPDATE`;
  }
}
