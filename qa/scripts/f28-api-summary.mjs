import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
// PUBLIC meeting-room reservation with guests: outsider SUMMARY must not expose participants/guest names.
const m = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const p = m.targets.primary;
const date = new Date(Date.now() + 2 * 86400000 + 32400000).toISOString().slice(0, 10);
const call = async (path, role, method, body, headers = {}) => {
  const r = await fetch(m.baseUrl + path, { method, headers: { Origin: m.origin, Cookie: m.roles[role].cookie, 'X-CSRF-Token': m.roles[role].csrf, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const out = { ranAt: new Date().toISOString(), reservationIds: [] };
try {
  const c = await call(`/api/spaces/${p.spaceId}/reservations`, 'member', 'POST', { title: 'B1 public', startAt: `${date}T17:00:00+09:00`, endAt: `${date}T17:30:00+09:00`, guestParticipants: [{ name: '비공개게스트', affiliation: '비공개소속' }] }, { 'Idempotency-Key': randomUUID() });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  out.reservationIds.push(c.body.reservationId);
  const db = await openF22Database();
  const up = await db.query(`UPDATE app.reservations SET visibility='PUBLIC' WHERE id=$1`, [c.body.reservationId]);
  await db.end();
  assert.equal(up.rowCount, 1);
  const s = await call(`/api/reservations/${c.body.reservationId}`, 'outsider', 'GET');
  assert.equal(s.status, 200);
  assert.equal(s.body.access, 'SUMMARY');
  assert.ok(!('participants' in s.body));
  assert.ok(!JSON.stringify(s.body).includes('비공개게스트') && !JSON.stringify(s.body).includes('비공개소속'));
  const f = await call(`/api/reservations/${c.body.reservationId}`, 'member', 'GET');
  assert.equal(f.body.access, 'FULL');
  assert.ok(f.body.participants.some(x => x.kind === 'GUEST' && x.name === '비공개게스트'));
  out.result = 'PASS';
} catch (e) { out.result = 'FAIL'; out.message = String(e.message).slice(0, 400); process.exitCode = 1; }
writeFileSync(new URL('../reports/B1/api-summary.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
