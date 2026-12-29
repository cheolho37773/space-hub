import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { fullWeek } from './operating-policy.js';

export async function createBuildingOperatingPolicy(tx: Prisma.TransactionClient, buildingId: string): Promise<void> {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO app.operating_policies(id,"buildingId",mode) VALUES(${id}::uuid,${buildingId}::uuid,'WEEKLY')`;
  for (const row of fullWeek()) {
    await tx.$executeRaw`INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES(${id}::uuid,${row.weekday},0,1440)`;
  }
}
