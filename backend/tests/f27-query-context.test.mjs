import assert from 'node:assert/strict';
import test from 'node:test';
import { trackFixtureThrottleKeys } from '../scripts/f27-raw-query-tracker.mjs';
import { PrismaClient } from '../dist/src/generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

test('F27 fixture raw tracking preserves real Prisma interactive receiver and exact keys without a DB connection', () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://unused:unused@127.0.0.1:1/space_hub_dev' }) });
  const receivers = [];
  db.$queryRaw = function (sql, ...values) {
    receivers.push(this);
    return { sql, values };
  };
  const owned = new Set();
  trackFixtureThrottleKeys(db, owned);
  const tx = db._createItxClient({ id: 'probe' }, 'scope', { closed: false });
  const key = 'a'.repeat(64);
  const result = tx.$queryRaw`INSERT INTO app.auth_throttles(key,count,"expiresAt") VALUES(${key},1,now())`;
  assert.equal(receivers[0], tx);
  assert.notEqual(receivers[0], db);
  assert.deepEqual(result.values, [key]);
  assert.deepEqual([...owned], [key]);
  db.$queryRaw`SELECT 1`;
  assert.equal(receivers[1], db);
  assert.equal(owned.size, 1);
});
