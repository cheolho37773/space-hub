import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { openF22Database } from './f22-fixture-support.mjs';

const [mode, manifestArgument] = process.argv.slice(2);
if (!['inspect', 'refresh'].includes(mode) || !manifestArgument) throw new Error('F27_SESSION_ARGUMENT_INVALID');
const manifestPath = resolve(manifestArgument);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (!manifest.ready || !manifest.syntheticOnly || !manifest.cleanupOwnedOnly
  || !/^f22-[0-9a-f-]{36}$/.test(manifest.namespace)) throw new Error('F27_SESSION_MANIFEST_INVALID');
const client = await openF22Database({ readOnly: mode === 'inspect' });
const normalRoles = ['admin', 'member', 'attendee', 'outsider'];
try {
  await client.query(mode === 'inspect' ? 'BEGIN READ ONLY' : 'BEGIN');
  if (mode === 'refresh') await client.query('SELECT 1 FROM pg_advisory_xact_lock(193674,9)');
  const output = [];
  for (const role of normalRoles) {
    const cookie = manifest.roles[role]?.cookie;
    if (typeof cookie !== 'string' || !/^sh_session_dev=[A-Za-z0-9_-]{43}$/.test(cookie)) throw new Error('F27_SESSION_ROLE_INVALID');
    const hash = createHash('sha256').update(cookie.slice('sh_session_dev='.length)).digest('hex');
    const row = (await client.query(`SELECT s.id,s."userId",s."absoluteExpiresAt",s."idleExpiresAt",s."revokedAt",
      s."authVersion"=u."authVersion" AS "versionValid",u.status,u.role,
      s."mfaVerifiedAt" IS NOT NULL AND s."mfaFactorVersion"=f."factorVersion" AND f.state='ACTIVE'
        AND s."mfaRecoveryUntil" IS NULL AS "proofValid",
      s."absoluteExpiresAt">now() AS "absoluteValid",s."idleExpiresAt">now() AS "idleValid"
      FROM app.sessions s JOIN app.users u ON u.id=s."userId"
      LEFT JOIN app.mfa_factors f ON f."userId"=u.id
      WHERE s."tokenHash"=$1 AND s.id=ANY($2::uuid[]) AND u.id=ANY($3::uuid[]) AND u.email=$4`,
    [hash, manifest.owned.sessionIds, manifest.owned.userIds, manifest.namespace + '.' + role + '@space-hub.invalid'])).rows[0];
    if (!row || row.status !== 'ACTIVE' || row.role !== (role === 'admin' ? 'SUPER_ADMIN' : 'MEMBER')) throw new Error('F27_SESSION_OWNERSHIP_INVALID');
    output.push({ role, absoluteValid: row.absoluteValid, idleValid: row.idleValid,
      revoked: Boolean(row.revokedAt), versionValid: row.versionValid, adminProofValid: role === 'admin' ? row.proofValid === true : null });
    if (mode === 'refresh') {
      if (!row.absoluteValid || row.revokedAt || !row.versionValid || role === 'admin' && !row.proofValid) throw new Error('F27_SESSION_NOT_REFRESHABLE');
      const updated = await client.query(`UPDATE app.sessions SET "lastSeenAt"=now(),
        "idleExpiresAt"=LEAST(now()+interval '30 minutes',"absoluteExpiresAt"),
        "mfaVerifiedAt"=CASE WHEN $2::boolean THEN now() ELSE "mfaVerifiedAt" END
        WHERE id=$1 AND "revokedAt" IS NULL AND "absoluteExpiresAt">now()`, [row.id, role === 'admin']);
      if (updated.rowCount !== 1) throw new Error('F27_SESSION_UPDATE_FAILED');
    }
  }
  await client.query(mode === 'refresh' ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ event: mode === 'inspect' ? 'F27_SESSION_INSPECTED' : 'F27_SESSION_REFRESHED',
    roles: output, syntheticOnly: true, absoluteUnchanged: true, invalidRolesUntouched: true }));
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  const code = /^F27_SESSION_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'F27_SESSION_FAILED';
  console.error(JSON.stringify({ event: code, values: 'hidden', state: 'preserved' }));
  process.exitCode = 1;
} finally {
  await client.end();
}
