import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openF22Database} from '../../backend/scripts/f22-fixture-support.mjs';
const m=JSON.parse(readFileSync(process.argv[2],'utf8'));
const db=await openF22Database();
try {
  const hash=createHash('sha256').update(m.roles.admin.cookie.split('=')[1]).digest('hex');
  const row=(await db.query('SELECT u.status=\'ACTIVE\' AS active,u."authVersion"=s."authVersion" AS version_matches,s."revokedAt" IS NULL AS unrevoked,s."idleExpiresAt">clock_timestamp()+interval \'30 seconds\' AS idle_future,s."absoluteExpiresAt">clock_timestamp()+interval \'30 seconds\' AS absolute_future,s.id,s."userId" FROM app.sessions s JOIN app.users u ON u.id=s."userId" WHERE s."tokenHash"=$1',[hash])).rows[0];
  assert.ok(row&&row.active&&row.version_matches&&row.unrevoked&&row.idle_future&&row.absolute_future);assert.ok(m.owned.userIds.includes(row.userId)&&m.owned.sessionIds.includes(row.id));
  const blocks=(await db.query('SELECT id,"createdById","createdAt" FROM app.space_blocks WHERE "spaceId"=$1',[m.targets.primary.spaceId])).rows;
  assert.equal(blocks.length,1);assert.ok(m.owned.userIds.includes(blocks[0].createdById));assert.equal(blocks[0].createdAt.toISOString(),'2026-12-04T05:57:27.101Z');
  const deleted=await db.query('DELETE FROM app.space_blocks WHERE id=$1 AND "spaceId"=$2 AND "createdAt"=$3 RETURNING id',[blocks[0].id,m.targets.primary.spaceId,blocks[0].createdAt]);assert.equal(deleted.rowCount,1);
  writeFileSync(new URL('../reports/F25/admin-preparation.json',import.meta.url),JSON.stringify({date:new Date().toISOString(),active:row.active,versionMatches:row.version_matches,unrevoked:row.unrevoked,idleFuture30Seconds:row.idle_future,absoluteFuture30Seconds:row.absolute_future,ownedUser:true,ownedSession:true,deletedExactOwnedBlock:1,status:'PASS'},null,2));
  console.log('F25 admin precondition and exact owned block cleanup PASS');
} finally {await db.end();}
