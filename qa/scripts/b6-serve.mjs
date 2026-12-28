// B6 browser fixture server: real backend on 43121 + scripted fake Slack. Worker limited to this run's events, timer off.
// Control (127.0.0.1:43197): /seed creates 2 reservations and processes them. Stops (deletes own events, restores shared rows) on stdin "close" or SIGTERM.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createFakeSlack, createHarness, snapshotShared, verifyRestored, ORIGIN, TEAM } from './lib/b5-harness.mjs';
import { createFront, at } from './lib/b6-harness.mjs';
const ROOT = new URL('../../', import.meta.url).pathname;
const DIR = join(ROOT, '.cache/runs/B6'); mkdirSync(DIR, { recursive: true });
const slack = createFakeSlack(); const sb = await slack.listen(); const front = await createFront(sb);
const scope = { eventIds: [], timer: false };
const h = await createHarness({ port: 43121, slackBase: front.base, prefix: 'qa-b6b-', worker: scope });
const snap = await snapshotShared(h.client);
const { NotificationDeliveryService } = await import(pathToFileURL(join(ROOT, 'backend/dist/src/modules/notifications/notification-delivery.service.js')).href);
const svc = h.module.get(NotificationDeliveryService, { strict: false });
const admin = await h.createUser('admin', 'ACTIVE', 'SUPER_ADMIN'); const A = await h.createSession(admin);
const member = await h.createUser('member'); const M = await h.createSession(member);
const call = async (s, path, method = 'GET', body, headers = {}) => {
  const r = await fetch(h.baseUrl + path, { method, headers: { Origin: ORIGIN, Cookie: s.cookie, 'X-CSRF-Token': s.csrf, Connection: 'close', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const b = await h.createBuilding('browser', A);
const fl = (await call(A, `/api/admin/buildings/${b.id}/floors`, 'POST', { name: 'F1', sortOrder: 0 })).body.floor.id;
const space = (await call(A, `/api/admin/buildings/${b.id}/floors/${fl}/spaces`, 'POST', { name: 'M1', type: 'MEETING_ROOM', capacity: 4, guide: null, amenityIds: [] })).body.space.id;
slack.addChannel('CQAB6PUB01', 'qa-b6-public'); slack.addChannel('CQAB6ADM01', 'qa-b6-admin');
await call(A, '/api/admin/slack/check', 'POST');
const g = (await call(A, '/api/admin/notification-settings')).body;
const EV = ['MEMBERSHIP_SUBMITTED', 'MEMBERSHIP_DECIDED', 'RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED', 'PARTICIPANT_REMOVED', 'RESERVATION_CANCELLED', 'ADMIN_CANCELLED', 'BLOCK_IMPACT', 'DELIVERY_FAILED'];
const on = { RESERVATION_CREATED: [1, 1, 0], ADMIN_CANCELLED: [1, 0, 0], BLOCK_IMPACT: [1, 0, 0], MEMBERSHIP_SUBMITTED: [0, 0, 0] };
const put = await call(A, '/api/admin/notification-settings', 'PUT', { version: g.version, defaultPublicChannelId: 'CQAB6PUB01', adminChannelId: 'CQAB6ADM01',
  rules: EV.map(e => ({ event: e, dm: !!on[e]?.[0], publicChannel: !!on[e]?.[1], adminChannel: false })), buildingChannels: [], allowExternalChannelIds: [] });
const own = [];
async function seed() {
  for (let i = 0; i < 2; i++) {
    const r = await call(M, `/api/spaces/${space}/reservations`, 'POST', { title: 'browser', startAt: at(3 + i, 10), endAt: at(3 + i, 10, '30') }, { 'Idempotency-Key': randomUUID() });
    own.push(r.body.reservationId);
    const ev = (await h.client.query(`SELECT id FROM app.outbox_events WHERE "reservationId"=ANY($1::uuid[])`, [own])).rows.map(x => x.id);
    for (const id of ev) if (!scope.eventIds.includes(id)) scope.eventIds.push(id);
    if (i === 1) front.script({ error: 'channel_not_found' });
    await svc.runOnce();
  }
}
http.createServer(async (req, res) => { try { if (req.url === '/seed') await seed(); res.writeHead(200); res.end('{}'); } catch (e) { res.writeHead(500); res.end(String(e?.message)); } }).listen(43197, '127.0.0.1');
let closing = false;
async function stop() {
  if (closing) return; closing = true;
  await h.client.query(`DELETE FROM app.outbox_events WHERE id=ANY($1::uuid[])`, [scope.eventIds]).catch(() => {});
  const c = await h.close(snap); await front.close(); await slack.close();
  console.log(JSON.stringify({ event: 'B6_SERVE_CLOSED', problems: c.problems, restored: verifyRestored(snap, c.after) }));
  process.exit(0);
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.stdin.setEncoding('utf8'); process.stdin.on('data', d => { if (d.includes('close')) void stop(); });
writeFileSync(join(DIR, 'serve.json'), JSON.stringify({ ready: true, put: put.status, admin: A, namespace: h.namespace }), { mode: 0o600 });
console.log(JSON.stringify({ event: 'B6_SERVE_READY', put: put.status }));
