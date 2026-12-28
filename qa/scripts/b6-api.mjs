// B6 API/DB integration (round 1). Real DB + in-process backend (real app DB account) + scripted loopback Slack. No retries.
// Isolation: worker timer off, worker limited to event ids created by this run (scope.eventIds), runOnce() called directly.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createFakeSlack, createHarness, snapshotShared, snapshotAfter, verifyRestored, FAKE_TOKEN, ORIGIN, TEAM } from './lib/b5-harness.mjs';
import { createFront, at } from './lib/b6-harness.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = join(ROOT, 'qa/reports/B6');
const ROUND = process.argv[2] ?? '1';
const decoyIds = [];
mkdirSync(OUT, { recursive: true });
const results = [];
const captured = [];
for (const s of ['stdout', 'stderr']) { const w = process[s].write.bind(process[s]); process[s].write = (c, ...r) => { captured.push(String(c)); return w(c, ...r); }; }
let current = 'setup';
function check(name, cond, detail) { results.push({ scenario: current, name, ok: !!cond, detail: cond ? undefined : detail }); }
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const code = r => r.body?.error?.code;
const bodies = [];
const allPosts = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

const slack = createFakeSlack();
const slackBase = await slack.listen();
const front = await createFront(slackBase);
const scope = { eventIds: [], timer: false };
let h, h2, h3, snap, fatal = null, cleanup = {};
try {
  h = await createHarness({ slackBase: front.base, prefix: 'qa-b6-', worker: scope });
  h2 = await createHarness({ slackBase: front.base, prefix: 'qa-b6w-', worker: scope });
  h3 = await createHarness({ slackBase: front.base, prefix: 'qa-b6d-', worker: scope, enabled: false });
  snap = await snapshotShared(h.client);
  mkdirSync(join(ROOT, '.cache/runs/B6'), { recursive: true });
  writeFileSync(join(ROOT, '.cache/runs/B6/shared-snapshot.json'), JSON.stringify(snap, null, 2));
  const db = h.client;
  const { NotificationDeliveryService } = await import(pathToFileURL(join(ROOT, 'backend/dist/src/modules/notifications/notification-delivery.service.js')).href);
  const svcA = h.module.get(NotificationDeliveryService, { strict: false });
  const svcB = h2.module.get(NotificationDeliveryService, { strict: false });
  const svcOff = h3.module.get(NotificationDeliveryService, { strict: false });
  const outsideBefore = async () => ({
    outbox: (await db.query(`SELECT state,count(*)::int n FROM app.outbox_events WHERE id<>ALL($1::uuid[]) GROUP BY 1 ORDER BY 1`, [[...scope.eventIds, ...decoyIds]])).rows,
    deliveries: (await db.query(`SELECT state,count(*)::int n FROM app.notification_deliveries WHERE "eventId"<>ALL($1::uuid[]) GROUP BY 1 ORDER BY 1`, [[...scope.eventIds, ...decoyIds]])).rows
  });
  const outside0 = await outsideBefore();
  const privs = (await db.query(`SELECT has_column_privilege('space_hub_app','app.outbox_events','state','UPDATE') st, has_column_privilege('space_hub_app','app.outbox_events','createdAt','UPDATE') ca,
    has_table_privilege('space_hub_app','app.notification_deliveries','DELETE') del, has_column_privilege('space_hub_app','app.notification_deliveries','dedupeKey','UPDATE') dk`)).rows[0];

  // ---- helpers ----
  async function call(sess, path, method = 'GET', body, headers = {}) {
    const hd = { Connection: 'close', Origin: ORIGIN, ...headers };
    if (sess) { hd.Cookie = sess.cookie; hd['X-CSRF-Token'] = sess.csrf; }
    if (body !== undefined) hd['Content-Type'] = 'application/json';
    const r = await fetch(h.baseUrl + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: hd, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text(); bodies.push(text);
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: r.status, body: json, text, headers: r.headers };
  }
  const admin = await h.createUser('admin', 'ACTIVE', 'SUPER_ADMIN'); const A = await h.createSession(admin);
  const nomfaU = await h.createUser('nomfa', 'ACTIVE', 'SUPER_ADMIN'); const NOMFA = await h.createSession(nomfaU, 'noMfa');
  const slackIds = new Map(); const sess = new Map(); const U = {};
  async function member(n, slackId, opts = {}) {
    const u = await h.createUser(n); U[n] = u; sess.set(n, await h.createSession(u));
    if (slackId) {
      await db.query(`INSERT INTO app.slack_member_links("userId","slackUserId","slackTeamId") VALUES($1,$2,$3)`, [u.id, slackId, TEAM]);
      slackIds.set(u.id, slackId);
    }
    if (opts.dmOff) await db.query(`INSERT INTO app.member_notification_prefs("userId","dmEnabled") VALUES($1,false)`, [u.id]).catch(async () => { throw new Error('prefs insert failed'); });
    return u;
  }
  await member('org', 'UQAB6ORG01'); await member('org2', 'UQAB6ORG02'); await member('p1', 'UQAB6PAR01'); await member('p2', 'UQAB6PAR02');
  await member('p3', null); await member('p4', 'UQAB6PAR04'); await member('a1', 'UQAB6ADD01'); await member('orgu', null); await member('plain', null);
  // p2 and org2 turn the DM switch off through the real API
  eq('prefs p2 off', (await call(sess.get('p2'), '/api/account/notification-prefs', 'PUT', { dmEnabled: false })).status, 200);
  const dmOf = u => slackIds.get(u.id) ? 'D' + slackIds.get(u.id).slice(1) : 'D-none';
  const dmPosts = u => front.state.posts.filter(p => p.channel === dmOf(u));

  const mkBuilding = async name => {
    const b = await h.createBuilding(name, A);
    const fl = (await call(A, `/api/admin/buildings/${b.id}/floors`, 'POST', { name: 'F1', sortOrder: 0 })).body.floor.id;
    const space = async (n, type) => (await call(A, `/api/admin/buildings/${b.id}/floors/${fl}/spaces`, 'POST', { name: n, type, capacity: 12, guide: null, amenityIds: [] })).body.space.id;
    return { id: b.id, name: b.name, M1: await space('M1', 'MEETING_ROOM'), M1b: await space('M1b', 'MEETING_ROOM'), C1: await space('C1', 'CONSULTATION_ROOM') };
  };
  const B1 = await mkBuilding('bldg1'); const B2 = await mkBuilding('bldg2');
  for (const [id, n] of [['CQAB6PUB01', 'qa-b6-public'], ['CQAB6ADM01', 'qa-b6-admin'], ['CQAB6BLD01', 'qa-b6-building'], ['CQAB6ALT01', 'qa-b6-alt']]) slack.addChannel(id, n);
  check('setup spaces', B1.M1 && B1.M1b && B1.C1 && B2.M1, { B1, B2 });
  eq('slack check connects', (await call(A, '/api/admin/slack/check', 'POST')).body?.status, 'CONNECTED');

  const EVENTS = ['MEMBERSHIP_SUBMITTED', 'MEMBERSHIP_DECIDED', 'RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED', 'PARTICIPANT_REMOVED', 'RESERVATION_CANCELLED', 'ADMIN_CANCELLED', 'BLOCK_IMPACT', 'DELIVERY_FAILED'];
  const BASE = { RESERVATION_CREATED: [1, 1, 1], RESERVATION_CHANGED: [1, 1, 1], PARTICIPANT_ADDED: [1, 1, 0], PARTICIPANT_REMOVED: [1, 1, 0], RESERVATION_CANCELLED: [1, 1, 1],
    ADMIN_CANCELLED: [1, 1, 1], BLOCK_IMPACT: [1, 1, 1], MEMBERSHIP_SUBMITTED: [0, 0, 1], MEMBERSHIP_DECIDED: [1, 0, 1], DELIVERY_FAILED: [0, 0, 0] };
  async function setSettings({ pub = 'CQAB6PUB01', adm = 'CQAB6ADM01', bld = 'CQAB6BLD01', rules = {} } = {}) {
    const g = (await call(A, '/api/admin/notification-settings')).body;
    const merged = { ...BASE, ...rules };
    const body = { version: g.version, defaultPublicChannelId: pub, adminChannelId: adm,
      rules: EVENTS.map(e => ({ event: e, dm: !!merged[e][0], publicChannel: !!merged[e][1], adminChannel: !!merged[e][2] })),
      buildingChannels: [{ buildingId: B1.id, channelId: bld }], allowExternalChannelIds: [] };
    const r = await call(A, '/api/admin/notification-settings', 'PUT', body);
    if (r.status !== 200) throw new Error('settings save failed ' + r.status + ' ' + code(r));
  }
  const ownRes = []; const signups = [];
  async function sync() {
    const revs = signups.length ? (await db.query(`SELECT id FROM app.membership_reviews WHERE "userId"=ANY($1::uuid[])`, [signups.map(s => s.id)])).rows.map(r => r.id) : [];
    const rows = (await db.query(`SELECT id FROM app.outbox_events WHERE "reservationId"=ANY($1::uuid[]) OR "reviewId"=ANY($2::uuid[])`, [ownRes, revs])).rows;
    for (const r of rows) if (!scope.eventIds.includes(r.id)) scope.eventIds.push(r.id);
  }
  const flushPosts = () => { allPosts.push(...front.state.posts); };
  async function drain(svc = svcA) { await sync(); return svc.runOnce(); }
  const rowsOf = async (resId, ev) => (await db.query(`SELECT d.id,d.event,d.route,d.state,d."reasonCode" r,d.attempts a,d."recipientUserId" u,d."channelId" c,d."nextAttemptAt",d."leaseUntil"
    FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."reservationId"=$1 ${ev ? 'AND d.event=$2' : ''} ORDER BY d.event,d.route,d."recipientUserId"`, ev ? [resId, ev] : [resId])).rows;
  const find = (rows, route, user) => rows.find(x => x.route === route && (user ? x.u === user.id : true));
  let slotN = 0;
  const slot = () => { const n = slotN++; return { day: 2 + Math.floor(n / 10), hh: 8 + (n % 10) }; };
  async function reserve(who, space, extra = {}, s = slot()) {
    const r = await call(sess.get(who), `/api/spaces/${space}/reservations`, 'POST', { title: 'B6 기본제목', startAt: at(s.day, s.hh), endAt: at(s.day, s.hh, '30'), ...extra }, { 'Idempotency-Key': randomUUID() });
    if (r.status !== 201) throw new Error('reserve failed ' + r.status + ' ' + code(r) + JSON.stringify(r.body).slice(0, 200));
    ownRes.push(r.body.reservationId);
    return { id: r.body.reservationId, version: r.body.version, slot: s, status: r.status, body: r.body };
  }
  const patch = (who, id, body) => call(sess.get(who), `/api/reservations/${id}`, 'PATCH', body);
  const dueNow = id => db.query(`UPDATE app.notification_deliveries SET "nextAttemptAt"=now()-interval '1 second' WHERE id=$1`, [id]);
  const clearNotices = () => db.query(`DELETE FROM app.notification_deliveries WHERE event='DELIVERY_FAILED' AND "eventId"=ANY($1::uuid[])`, [scope.eventIds]);
  const rowOne = async id => (await db.query(`SELECT * FROM app.notification_deliveries WHERE id=$1`, [id])).rows[0];
  async function scenario(name, fn) {
    current = name; front.reset();
    try { await fn(); } catch (e) { check('scenario threw', false, String(e?.stack ?? e).slice(0, 600)); }
    flushPosts();
  }
  const chPosts = c => front.state.posts.filter(p => p.channel === c);
  const TITLE = '공개회의<!channel>&T';

  await setSettings();
  // ============ 1. save + expand matrix (create) ============
  let res1;
  await scenario('S1 create: expansion, channels, dedupe, message', async () => {
    res1 = await reserve('org', B1.M1, { title: TITLE, description: '설명DESC-B6', publicSummary: true,
      memberParticipantIds: [U.p1.id, U.p2.id, U.p3.id, U.p4.id], guestParticipants: [{ name: '외부손님B6' }] });
    await sync();
    const ev = (await db.query(`SELECT kind,state,"notifyChanged","addedMemberIds","removedMemberIds" FROM app.outbox_events WHERE "reservationId"=$1`, [res1.id])).rows;
    eq('create stores 1 PENDING event', ev.map(e => [e.kind, e.state]), [['RESERVATION_CREATED', 'PENDING']]);
    await drain();
    const d = await rowsOf(res1.id, 'RESERVATION_CREATED');
    eq('deliveries = 5 DM + public + admin', d.length, 7);
    eq('organizer DM deduped (1)', d.filter(x => x.u === U.org.id).length, 1);
    eq('org DM SENT', find(d, 'DM', U.org)?.state, 'SENT');
    eq('p1 DM SENT', find(d, 'DM', U.p1)?.state, 'SENT');
    eq('p2 dm-off SKIPPED', [find(d, 'DM', U.p2)?.state, find(d, 'DM', U.p2)?.r], ['SKIPPED', 'DM_OFF']);
    eq('p3 unlinked SKIPPED', [find(d, 'DM', U.p3)?.state, find(d, 'DM', U.p3)?.r], ['SKIPPED', 'NOT_LINKED']);
    eq('building channel preferred', [find(d, 'PUBLIC')?.c, find(d, 'PUBLIC')?.state], ['CQAB6BLD01', 'SENT']);
    eq('admin channel', [find(d, 'ADMIN')?.c, find(d, 'ADMIN')?.state], ['CQAB6ADM01', 'SENT']);
    eq('default public channel unused when building channel set', chPosts('CQAB6PUB01').length, 0);
    eq('DM posts: org,p1,p4 once each (no p2/p3/guest)', [dmPosts(U.org).length, dmPosts(U.p1).length, dmPosts(U.p4).length, dmPosts(U.p2).length, dmPosts(U.p3).length], [1, 1, 1, 0, 0]);
    const dm = dmPosts(U.p1)[0]?.text ?? '';
    check('DM has escaped title', dm.includes('제목: 공개회의&lt;!channel&gt;&amp;T'), dm);
    check('DM has no raw <!channel>', !dm.includes('<!channel>'), dm);
    check('DM has detail link', dm.includes(`/reservations/${res1.id}`), dm);
    check('DM has no description/guest', !dm.includes('설명DESC') && !dm.includes('외부손님'), dm);
    for (const c of ['CQAB6BLD01', 'CQAB6ADM01']) {
      const t = chPosts(c).map(p => p.text).join('\n');
      eq(`channel ${c} one post`, chPosts(c).length, 1);
      check(`channel ${c} no title/names/description/guest`, !t.includes('공개회의') && !t.includes('QA B5') && !t.includes('QA B6') && !t.includes('설명DESC') && !t.includes('외부손님') && !t.includes('@space-hub'), t);
      check(`channel ${c} no raw control chars`, !/<[!@#]/.test(t), t);
    }
    check('channel has event headline and location/time', /예약이 확정되었습니다/.test(chPosts('CQAB6BLD01')[0].text) && /일시: \d{4}-\d\d-\d\d \d\d:\d\d~\d\d:\d\d/.test(chPosts('CQAB6BLD01')[0].text), chPosts('CQAB6BLD01')[0].text);
    check('time has no zone label', !/KST|Asia|GMT|UTC|\+09/.test(chPosts('CQAB6BLD01')[0].text), chPosts('CQAB6BLD01')[0].text);
    eq('events state EXPANDED', (await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [res1.id])).rows[0].state, 'EXPANDED');
    eq('all Slack calls used the fake token only', [...front.state.authHeaders], ['Bearer ' + FAKE_TOKEN]);
  });

  await scenario('S1b default channel fallback + same channel dedupe (building 2)', async () => {
    await setSettings({ adm: 'CQAB6PUB01' });
    const r = await reserve('org', B2.M1, { title: 'B2제목', publicSummary: true });
    await drain();
    const d = await rowsOf(r.id, 'RESERVATION_CREATED');
    eq('only PUBLIC to default channel (admin same channel merged)', d.filter(x => x.route !== 'DM').map(x => [x.route, x.c]), [['PUBLIC', 'CQAB6PUB01']]);
    eq('one channel post', chPosts('CQAB6PUB01').length, 1);
    await setSettings();
  });

  await scenario('S2 private / consultation DM has no title', async () => {
    const pr = await reserve('org', B1.M1b, { title: '비공개제목B6', memberParticipantIds: [U.p1.id] });
    const co = await reserve('org', B1.C1, { title: '상담제목B6', publicSummary: true, memberParticipantIds: [U.p1.id] });
    await drain();
    const texts = [...dmPosts(U.p1), ...dmPosts(U.org)].map(p => p.text);
    eq('4 DMs sent', texts.length, 4);
    check('no private/consult title in DM', texts.every(t => !t.includes('비공개제목') && !t.includes('상담제목') && !t.includes('제목:')), texts);
    check('DM links present', texts.some(t => t.includes(`/reservations/${pr.id}`)) && texts.some(t => t.includes(`/reservations/${co.id}`)), texts);
    const ch = [...chPosts('CQAB6BLD01'), ...chPosts('CQAB6ADM01')].map(p => p.text).join('\n');
    check('no titles in channels', !ch.includes('제목B6'), ch);
  });

  await scenario('S3 change events (time/title/description/roster)', async () => {
    const s = res1.slot;
    // time change
    let r = await patch('org', res1.id, { version: 1, startAt: at(s.day, 20), endAt: at(s.day, 20, '30') });
    eq('patch time 200', r.status, 200);
    await drain();
    let d = await rowsOf(res1.id, 'RESERVATION_CHANGED');
    eq('CHANGED: 5 DM + public + admin', d.length, 7);
    eq('CHANGED sent org/p1/p4 DM + 2 channels', [dmPosts(U.org).length, dmPosts(U.p1).length, dmPosts(U.p4).length, chPosts('CQAB6BLD01').length, chPosts('CQAB6ADM01').length], [1, 1, 1, 1, 1]);
    const evCount = async () => (await db.query(`SELECT count(*)::int n FROM app.outbox_events WHERE "reservationId"=$1`, [res1.id])).rows[0].n;
    // description only
    front.reset();
    const nBefore = await evCount();
    r = await patch('org', res1.id, { version: 2, description: '새설명B6' });
    eq('patch description 200', r.status, 200);
    await drain();
    const evs = (await db.query(`SELECT state,"notifyChanged",id FROM app.outbox_events WHERE "reservationId"=$1 AND version=3`, [res1.id])).rows;
    eq('description-only event SKIPPED, no deliveries, no posts', [evs.length, evs[0]?.state, evs[0]?.notifyChanged, (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE "eventId"=$1`, [evs[0]?.id])).rows[0].n, front.state.posts.length], [1, 'SKIPPED', false, 0, 0]);
    check('event count grew by 1', (await evCount()) === nBefore + 1);
    // guests only (direct input) => nothing
    front.reset();
    r = await patch('org', res1.id, { version: 3, memberParticipantIds: [U.p1.id, U.p2.id, U.p3.id, U.p4.id], guestParticipants: [{ name: '새손님B6' }] });
    eq('patch guests-only 200', r.status, 200);
    await drain();
    eq('direct-input only change sends nothing', front.state.posts.length, 0);
    // roster + title: add a1, remove p2,p4
    front.reset();
    r = await patch('org', res1.id, { version: 4, title: '변경제목<!here>B6', memberParticipantIds: [U.p1.id, U.p3.id, U.a1.id], guestParticipants: [] });
    eq('patch roster+title 200', r.status, 200);
    await drain();
    const ev5 = (await db.query(`SELECT "addedMemberIds"::text[] a,"removedMemberIds"::text[] r,"notifyChanged" n FROM app.outbox_events WHERE "reservationId"=$1 AND version=5`, [res1.id])).rows[0];
    eq('event added/removed ids exact', [ev5.a, ev5.r.sort(), ev5.n], [[U.a1.id], [U.p2.id, U.p4.id].sort(), true]);
    d = await rowsOf(res1.id);
    const forEv = (ev) => d.filter(x => x.event === ev);
    // only v5 deliveries (earlier ones share events), check by user for new events using fresh query
    const v5 = (await db.query(`SELECT d.event,d.route,d.state,d."recipientUserId" u FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."reservationId"=$1 AND o.version=5`, [res1.id])).rows;
    const dmUsers = ev => v5.filter(x => x.event === ev && x.route === 'DM').map(x => x.u).sort();
    eq('CHANGED DMs: existing members only (not a1/removed)', dmUsers('RESERVATION_CHANGED'), [U.org.id, U.p1.id, U.p3.id].sort());
    eq('ADDED DM: a1 only', dmUsers('PARTICIPANT_ADDED'), [U.a1.id]);
    eq('REMOVED DMs: p2,p4', dmUsers('PARTICIPANT_REMOVED'), [U.p2.id, U.p4.id].sort());
    const a1 = dmPosts(U.a1); eq('a1 got exactly 1 DM (added only)', a1.length, 1);
    check('a1 DM is the added message', /추가되었습니다/.test(a1[0]?.text ?? '') && !/변경되었습니다/.test(a1[0]?.text ?? ''), a1);
    const p4 = dmPosts(U.p4);
    eq('p4 removed DM 1', p4.length, 1);
    check('removed DM has no link and no title', !/상세:|제목:/.test(p4[0]?.text ?? '') && !(p4[0]?.text ?? '').includes('변경제목'), p4);
    check('title with <!here> escaped in p1 DM', dmPosts(U.p1).some(p => p.text.includes('변경제목&lt;!here&gt;B6')) && !dmPosts(U.p1).some(p => p.text.includes('<!here>')), dmPosts(U.p1));
    const pub = chPosts('CQAB6BLD01'); const t = pub.map(p => p.text).join('\n');
    eq('public channel: changed + added + removed (3 posts), admin: changed only', [pub.length, chPosts('CQAB6ADM01').length], [3, 1]);
    check('channel removed/added headline has no names', !/QA B/.test(t) && !t.includes('변경제목'), t);
  });

  await scenario('S4 cancel: self, admin (mandatory DM), channel has no reason', async () => {
    const r = await call(sess.get('org'), `/api/reservations/${res1.id}/cancel`, 'POST', { version: 5, reason: '개인사정B6' });
    eq('self cancel 200', r.status, 200);
    await drain();
    const d = await rowsOf(res1.id, 'RESERVATION_CANCELLED');
    eq('CANCELLED DM to org,p1,p3,a1 + 2 channels', d.length, 6);
    eq('DMs sent org,p1,a1', [dmPosts(U.org).length, dmPosts(U.p1).length, dmPosts(U.a1).length], [1, 1, 1]);
    check('no reason in any cancel text', front.state.posts.every(p => !p.text.includes('개인사정')), front.state.posts);
    // admin cancel with dm-off participants
    front.reset();
    const r2 = await reserve('org2', B1.M1, { title: '운영자취소대상B6', publicSummary: true, memberParticipantIds: [U.p2.id] });
    await drain(); front.reset();
    const ac = await call(A, `/api/admin/reservations/${r2.id}/cancel`, 'POST', { version: 1, reason: '운영자사유<!here>B6' });
    eq('admin cancel 200', ac.status, 200);
    await drain();
    const ad = await rowsOf(r2.id, 'ADMIN_CANCELLED');
    eq('mandatory DMs SENT despite DM off (org2 linked, p2 dm-off)', [find(ad, 'DM', U.org2)?.state, find(ad, 'DM', U.p2)?.state], ['SENT', 'SENT']);
    check('DM includes escaped reason', dmPosts(U.p2).some(p => p.text.includes('사유: 운영자사유&lt;!here&gt;B6')), dmPosts(U.p2));
    const chText = [...chPosts('CQAB6BLD01'), ...chPosts('CQAB6ADM01')].map(p => p.text).join('\n');
    eq('admin cancel channels 2 posts', chPosts('CQAB6BLD01').length + chPosts('CQAB6ADM01').length, 2);
    check('channel has no reason/title/names', !chText.includes('운영자사유') && !chText.includes('운영자취소대상') && !/QA B/.test(chText), chText);
    // rules cannot turn mandatory DM off
    const g = (await call(A, '/api/admin/notification-settings')).body;
    const bad = { version: g.version, defaultPublicChannelId: 'CQAB6PUB01', adminChannelId: 'CQAB6ADM01', rules: g.rules.map(x => x.event === 'ADMIN_CANCELLED' ? { ...x, dm: false } : x), buildingChannels: [{ buildingId: B1.id, channelId: 'CQAB6BLD01' }], allowExternalChannelIds: [] };
    check('mandatory DM cannot be disabled via settings', (await call(A, '/api/admin/notification-settings', 'PUT', bad)).status >= 400);
  });

  await scenario('S5 block: per-recipient DM + single channel summary', async () => {
    const day = 28;
    const ra = await reserve('org', B1.M1b, { title: '점검대상1B6', publicSummary: true, memberParticipantIds: [U.p1.id] }, { day, hh: 10 });
    const rb = await reserve('org2', B1.M1, { title: '점검대상2B6', publicSummary: true, memberParticipantIds: [U.p3.id] }, { day, hh: 10 });
    await drain(); front.reset();
    const body = { buildingId: B1.id, spaceIds: [B1.M1b, B1.M1], startAt: at(day, 10), endAt: at(day, 11) };
    const pv = await call(A, '/api/admin/space-blocks/preview', 'POST', body);
    eq('preview 200 with 2 conflicts', [pv.status, pv.body?.conflicts?.length], [200, 2]);
    const cr = await call(A, '/api/admin/space-blocks', 'POST', { ...body, reason: '점검사유B6', cancelReservationIds: pv.body.conflicts.map(c => c.id) });
    eq('block created', cr.status, 201);
    await drain();
    const evs = (await db.query(`SELECT kind,"batchId" FROM app.outbox_events WHERE "reservationId"=ANY($1::uuid[]) AND kind='RESERVATION_CANCELLED'`, [[ra.id, rb.id]])).rows;
    check('both cancel events share batchId', evs.length === 2 && evs[0].batchId && evs[0].batchId === evs[1].batchId, evs);
    const bd = (await db.query(`SELECT d.route,d.state,d."recipientUserId" u FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."batchId"=$1 AND d.event='BLOCK_IMPACT'`, [evs[0].batchId])).rows;
    eq('channel summaries: exactly 1 PUBLIC + 1 ADMIN for the batch', [bd.filter(x => x.route === 'PUBLIC').length, bd.filter(x => x.route === 'ADMIN').length], [1, 1]);
    eq('DM rows: org,p1,org2,p3', bd.filter(x => x.route === 'DM').map(x => x.u).sort(), [U.org.id, U.p1.id, U.org2.id, U.p3.id].sort());
    eq('DM sent to org,p1,org2 (p3 unlinked)', [dmPosts(U.org).length, dmPosts(U.p1).length, dmPosts(U.org2).length], [1, 1, 1]);
    const pub = chPosts('CQAB6BLD01'), adm = chPosts('CQAB6ADM01');
    eq('one summary per channel', [pub.length, adm.length], [1, 1]);
    check('summary says 2건', /예약 2건/.test(pub[0]?.text) && /예약 2건/.test(adm[0]?.text), [pub, adm]);
    check('public summary has NO operator link', !/\/admin/.test(pub[0]?.text), pub[0]?.text);
    check('admin summary has operator link', /\/admin\/reservations/.test(adm[0]?.text), adm[0]?.text);
    const t = pub[0].text + adm[0].text;
    check('summaries: no reason/title/names', !/점검사유|점검대상|QA B/.test(t), t);
    // block + reservation spans: other (removed) not retried
  });

  await scenario('S6 membership events + business rollback paths', async () => {
    await setSettings();
    const getSession = await fetch(h.baseUrl + '/api/auth/session', { headers: { Origin: ORIGIN, Connection: 'close' } });
    const sj = await getSession.json();
    const cookie = `${h.security.csrfName}=${sj.csrfToken}`;
    const signup = async n => {
      const email = `${h.namespace}.${n}@space-hub.invalid`;
      const r = await fetch(h.baseUrl + '/api/auth/signup', { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie, 'X-CSRF-Token': sj.csrfToken, 'Content-Type': 'application/json', Connection: 'close' },
        body: JSON.stringify({ email, password: 'Qb6-' + randomUUID().replace(/-/g, '').slice(0, 20), name: `QA B6 ${n}`, noticeVersion: 'local-signup-v1' }) });
      const t = await r.text(); bodies.push(t);
      const u = (await db.query(`SELECT id FROM app.users WHERE email=$1`, [email])).rows[0];
      if (u) { h.owned.userIds.push(u.id); signups.push({ id: u.id, email, name: `QA B6 ${n}` }); }
      return r.status;
    };
    eq('signup 1 201', await signup('applicant1'), 201);
    eq('signup 2 201', await signup('applicant2'), 201);
    await sync();
    const submitted = (await db.query(`SELECT e.kind,e.state FROM app.outbox_events e JOIN app.membership_reviews r ON r.id=e."reviewId" WHERE r."userId"=ANY($1::uuid[])`, [signups.map(s => s.id)])).rows;
    eq('2 MEMBERSHIP_SUBMITTED PENDING stored', submitted.map(x => x.kind + ':' + x.state), ['MEMBERSHIP_SUBMITTED:PENDING', 'MEMBERSHIP_SUBMITTED:PENDING']);
    await drain();
    const adm = chPosts('CQAB6ADM01');
    eq('2 admin posts', adm.length, 2);
    check('submitted message: no name/email, has review link', adm.every(p => /새 가입 신청/.test(p.text) && /\/admin\/membership-applications/.test(p.text) && !/QA B6|applicant|@space-hub/.test(p.text)), adm);
    eq('no other channel/DM', front.state.posts.length, 2);
    // approve / reject
    const list = (await call(A, '/api/admin/membership-applications?status=PENDING')).body;
    const mine = id => list.items?.find(i => (i.userId ?? i.memberId ?? i.user?.id) === id || JSON.stringify(i).includes(id));
    const ap1 = mine(signups[0].id), ap2 = mine(signups[1].id);
    check('applications found', ap1 && ap2, JSON.stringify(list).slice(0, 300));
    front.reset();
    const a = await call(A, `/api/admin/membership-applications/${ap1.id}/approve`, 'POST', { expectedVersion: ap1.version });
    eq('approve 200', a.status, 200);
    const rj = await call(A, `/api/admin/membership-applications/${ap2.id}/reject`, 'POST', { expectedVersion: ap2.version, reason: '반려사유B6' });
    eq('reject 200', rj.status, 200);
    await sync();
    // failure paths create no events
    const cnt = async () => (await db.query(`SELECT count(*)::int n FROM app.outbox_events WHERE "reservationId"=ANY($1::uuid[]) OR "reviewId" IN (SELECT id FROM app.membership_reviews WHERE "userId"=ANY($2::uuid[]))`, [ownRes, signups.map(s => s.id)])).rows[0].n;
    const n0 = await cnt();
    const bad1 = await call(A, `/api/admin/membership-applications/${ap1.id}/approve`, 'POST', { expectedVersion: 9999 });
    const live = await reserve('org', B1.M1, { title: '충돌기준B6' }, { day: 27, hh: 9 }); await sync();
    const n0b = await cnt();
    const bad2 = await call(sess.get('org'), `/api/reservations/${live.id}/cancel`, 'POST', { version: 99, reason: 'x' });
    const dup = await call(sess.get('org2'), `/api/spaces/${B1.M1}/reservations`, 'POST', { title: '충돌B6', startAt: at(27, 9), endAt: at(27, 9, '30') }, { 'Idempotency-Key': randomUUID() });
    if (dup.body?.reservationId) ownRes.push(dup.body.reservationId);
    const badPatch = await patch('org', live.id, { version: 77, title: 'x' });
    check('failing business calls rejected', [bad1.status, bad2.status, dup.status, badPatch.status].every(s => s === 409), [bad1.status, bad2.status, dup.status, badPatch.status]);
    eq('failed business calls left no outbox events (AC-N11)', await cnt(), n0b);
    const key = randomUUID();
    const body = { title: '멱등B6', startAt: at(26, 9), endAt: at(26, 9, '30') };
    const c1 = await call(sess.get('org'), `/api/spaces/${B1.M1}/reservations`, 'POST', body, { 'Idempotency-Key': key });
    if (c1.body?.reservationId) ownRes.push(c1.body.reservationId);
    const c2 = await call(sess.get('org'), `/api/spaces/${B1.M1}/reservations`, 'POST', body, { 'Idempotency-Key': key });
    eq('idempotent replay creates one event', [c1.status, c2.body?.replayed, (await db.query(`SELECT count(*)::int n FROM app.outbox_events WHERE "reservationId"=$1`, [c1.body.reservationId])).rows[0].n], [201, true, 1]);
    await drain();
    const dec = chPosts('CQAB6ADM01').filter(p => /가입 심사 결과/.test(p.text));
    eq('decided: 2 admin posts, no applicant DM (not linked)', [dec.length, front.state.posts.filter(p => /가입 심사/.test(p.text) && p.channel.startsWith('D')).length], [2, 0]);
    check('decided messages: no names/reason', dec.every(p => !/QA B6|반려사유|@space-hub/.test(p.text)), dec);
    const dd = (await db.query(`SELECT d.route,d.state,d."reasonCode" r FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o.kind='MEMBERSHIP_DECIDED' AND o.id=ANY($1::uuid[])`, [scope.eventIds])).rows;
    eq('decided DM rows skipped NOT_LINKED', dd.filter(x => x.route === 'DM').map(x => x.state + ':' + x.r).sort(), ['SKIPPED:MEMBER_INACTIVE', 'SKIPPED:NOT_LINKED']);
    eq('decided admin rows SENT', dd.filter(x => x.route === 'ADMIN').map(x => x.state), ['SENT', 'SENT']);
  });

  // ============ 2. delivery engine ============
  const chanOnly = async (extra = {}) => setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0], ...extra } });
  const oneChan = async (title = 'B6엔진') => { const r = await reserve('org', B1.M1, { title }); await sync(); return r; };

  await scenario('D1 two workers in parallel: each delivery sent once', async () => {
    await chanOnly();
    const rs = []; for (let i = 0; i < 4; i++) rs.push(await oneChan());
    await Promise.all([svcA.runOnce(), svcB.runOnce()]);
    const ds = []; for (const r of rs) ds.push(...await rowsOf(r.id, 'RESERVATION_CREATED'));
    eq('4 deliveries SENT attempts=1', ds.map(x => x.state + x.a), ['SENT1', 'SENT1', 'SENT1', 'SENT1']);
    eq('exactly 4 posts', chPosts('CQAB6BLD01').length, 4);
    await Promise.all([svcA.runOnce(), svcB.runOnce()]);
    eq('second pass no more posts', chPosts('CQAB6BLD01').length, 4);
  });

  await scenario('D2 interrupted worker: lease expiry recovery', async () => {
    const r = await oneChan();
    await svcA.expandBatch(false);
    const [d] = await rowsOf(r.id, 'RESERVATION_CREATED');
    await db.query(`UPDATE app.notification_deliveries SET state='PROCESSING',attempts=1,"leaseUntil"=now()+interval '30 seconds' WHERE id=$1`, [d.id]);
    await svcB.runOnce();
    eq('live lease not taken', [front.state.posts.length, (await rowOne(d.id)).state], [0, 'PROCESSING']);
    await db.query(`UPDATE app.notification_deliveries SET "leaseUntil"=now()-interval '1 second' WHERE id=$1`, [d.id]);
    await svcB.runOnce();
    const x = await rowOne(d.id);
    eq('expired lease reclaimed, sent once, attempts=2', [x.state, x.attempts, front.state.posts.length], ['SENT', 2, 1]);
    // exhausted attempts at interruption => FAILED OTHER
    const r2 = await oneChan(); await svcA.expandBatch(false);
    const [d2] = await rowsOf(r2.id, 'RESERVATION_CREATED');
    await db.query(`UPDATE app.notification_deliveries SET state='PROCESSING',attempts=5,"leaseUntil"=now()-interval '1 second' WHERE id=$1`, [d2.id]);
    await svcA.runOnce();
    const y = await rowOne(d2.id);
    eq('5th attempt interrupted => FAILED OTHER, no post', [y.state, y.reasonCode, y.attempts, front.state.posts.length], ['FAILED', 'OTHER', 5, 1]);
  });

  await scenario('D3 lease lost before send => not sent (no duplicate)', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0] } });
    const r = await reserve('orgu', B1.M1, { title: 'D3', memberParticipantIds: [U.p1.id] }); await sync();
    // variant 1: lease stolen/expired during the DM open, nobody else sends
    let once = false;
    front.state.onOpen = async () => { if (once) return; once = true; await db.query(`UPDATE app.notification_deliveries SET "leaseUntil"=now()-interval '5 seconds' WHERE "eventId"=ANY($1::uuid[]) AND state='PROCESSING'`, [scope.eventIds]); };
    await svcA.runOnce();
    let d = find(await rowsOf(r.id, 'RESERVATION_CREATED'), 'DM', U.p1);
    eq('v1: old worker did not post on its lost lease; reclaimed in a later round, exactly one post, attempts=2', [front.state.posts.length, d.state, d.a, front.state.opens.length], [1, 'SENT', 2, 2]);
    front.state.onOpen = null;
    // variant 2: lease expires, another worker reclaims and sends, then the first resumes
    const r2 = await reserve('orgu', B1.M1, { title: 'D3b', memberParticipantIds: [U.p1.id] }); await sync();
    front.reset(); let first = true;
    front.state.onOpen = async () => {
      if (!first) return; first = false;
      await db.query(`UPDATE app.notification_deliveries SET "leaseUntil"=now()-interval '5 seconds' WHERE "eventId"=ANY($1::uuid[]) AND state='PROCESSING'`, [scope.eventIds]);
      await svcB.runOnce();
    };
    await svcA.runOnce();
    d = find(await rowsOf(r2.id, 'RESERVATION_CREATED'), 'DM', U.p1);
    eq('v2: exactly one post, SENT by second worker', [front.state.posts.length, d.state, d.a], [1, 'SENT', 2]);
  });

  await scenario('D4 5xx: backoff 30s/2m/10m/30m +-20%, max 5 attempts, then FAILED + one notice', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0], DELIVERY_FAILED: [0, 0, 1] } });
    await clearNotices();
    const r = await oneChan('D4제목NOTICE');
    front.script({ http: 500 }, { http: 500 }, { http: 500 }, { http: 500 }, { http: 500 });
    const ranges = [[24, 36], [96, 144], [480, 720], [1440, 2160]];
    let d; const delays = [];
    for (let i = 0; i < 5; i++) {
      await svcA.runOnce();
      d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
      if (i < 4) {
        const wait = (new Date(d.nextAttemptAt).getTime() - Date.now()) / 1000; delays.push(Math.round(wait));
        check(`attempt ${i + 1} => RETRY_WAIT ~${ranges[i]}s`, d.state === 'RETRY_WAIT' && d.a === i + 1 && wait >= ranges[i][0] - 2 && wait <= ranges[i][1] + 1, { state: d.state, a: d.a, wait });
        await svcA.runOnce(); // not due: nothing more
        eq(`attempt ${i + 1} not retried before due`, front.state.postCalls, i + 1);
        await dueNow(d.id);
      }
    }
    eq('5 attempts => FAILED UNREACHABLE', [d.state, d.a, d.r], ['FAILED', 5, 'UNREACHABLE']);
    await svcA.runOnce(); await svcA.runOnce();
    eq('5 main post calls + 1 notice post, never 6th retry', front.state.postCalls, 6);
    const notices = (await rowsOf(r.id, 'DELIVERY_FAILED'));
    eq('one failure notice, sent to admin channel', [notices.length, notices[0]?.route, notices[0]?.state, notices[0]?.c], [1, 'ADMIN', 'SENT', 'CQAB6ADM01']);
    const nt = chPosts('CQAB6ADM01')[0]?.text ?? '';
    check('notice has no reservation info; only /admin/slack link', /\/admin\/slack/.test(nt) && !/D4제목|NOTICE|bldg|M1|장소|일시|QA B|\/reservations\//.test(nt), nt);
    results.push({ scenario: current, name: 'info: delays', ok: true, detail: delays });
  });

  await scenario('D4b failure notices do not repeat; failing notice makes no new notice', async () => {
    await clearNotices();
    const mk = [];
    for (let i = 0; i < 3; i++) mk.push(await oneChan('D4b' + i));
    // 3 main failures + the notice itself fails
    front.script({ error: 'channel_not_found' }, { error: 'channel_not_found' }, { error: 'channel_not_found' }, { error: 'channel_not_found' });
    await svcA.runOnce();
    const all = []; for (const r of mk) all.push(...await rowsOf(r.id));
    const notices = all.filter(x => x.event === 'DELIVERY_FAILED');
    const buckets = new Set((await db.query(`SELECT "dedupeKey" k FROM app.notification_deliveries WHERE id=ANY($1::uuid[])`, [notices.map(n => n.id)])).rows.map(r => r.k));
    check('3 failures within window => 1 notice (or 1 per 10-min bucket)', notices.length === buckets.size && notices.length >= 1 && notices.length <= 2, notices.length);
    eq('main deliveries FAILED CHANNEL_NOT_FOUND attempts=1', all.filter(x => x.event === 'RESERVATION_CREATED').map(x => [x.state, x.r, x.a]), [['FAILED', 'CHANNEL_NOT_FOUND', 1], ['FAILED', 'CHANNEL_NOT_FOUND', 1], ['FAILED', 'CHANNEL_NOT_FOUND', 1]]);
    eq('notice itself FAILED (4th scripted error) and made no new notice', notices.map(n => n.state), ['FAILED']);
    const total = (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE event='DELIVERY_FAILED' AND "eventId"=ANY($1::uuid[])`, [scope.eventIds])).rows[0].n;
    await svcA.runOnce(); await svcB.runOnce();
    eq('no further notices after more passes', (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE event='DELIVERY_FAILED' AND "eventId"=ANY($1::uuid[])`, [scope.eventIds])).rows[0].n, total);
    await clearNotices();
  });

  await scenario('D5 429 waits for Retry-After; counts as an attempt', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0] } });
    const r = await oneChan('D5');
    front.script({ http: 429, retryAfter: 7 });
    await svcA.runOnce();
    let d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
    const wait = (new Date(d.nextAttemptAt).getTime() - Date.now()) / 1000;
    check('RETRY_WAIT RATE_LIMITED ~7s attempts=1', d.state === 'RETRY_WAIT' && d.r === 'RATE_LIMITED' && d.a === 1 && wait > 4 && wait <= 8, { d, wait });
    await svcA.runOnce();
    eq('not retried before the wait', front.state.postCalls, 1);
    await dueNow(d.id); await svcA.runOnce();
    d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
    eq('after wait: SENT attempts=2', [d.state, d.a], ['SENT', 2]);
    const r2 = await oneChan('D5b'); front.script({ http: 429 });
    await svcA.runOnce();
    d = (await rowsOf(r2.id, 'RESERVATION_CREATED'))[0];
    const w2 = (new Date(d.nextAttemptAt).getTime() - Date.now()) / 1000;
    check('429 without header waits ~30s', w2 > 26 && w2 <= 31, w2);
    // five 429 => FAILED RATE_LIMITED
    for (let i = 1; i < 5; i++) { front.script({ http: 429, retryAfter: 1 }); await dueNow(d.id); await svcA.runOnce(); }
    d = await rowOne(d.id);
    eq('5th attempt 429 => FAILED RATE_LIMITED attempts=5', [d.state, d.reasonCode, d.attempts], ['FAILED', 'RATE_LIMITED', 5]);
    await clearNotices();
  });

  await scenario('D6 permanent errors fail immediately (no retry)', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0] } }); // failure notice rule off
    const cases = [['channel_not_found', 'CHANNEL_NOT_FOUND'], ['not_in_channel', 'NOT_IN_CHANNEL'], ['is_archived', 'ARCHIVED'], ['missing_scope', 'SCOPE_MISSING'], ['weird_error', 'OTHER'], ['invalid_auth', 'TOKEN_INVALID']];
    for (const [err, want] of cases) {
      const r = await oneChan('D6' + err);
      front.script({ error: err });
      const before = front.state.postCalls;
      await svcA.runOnce();
      const d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
      eq(`${err} => FAILED ${want} attempts=1, 1 call`, [d.state, d.r, d.a, front.state.postCalls - before], ['FAILED', want, 1, 1]);
    }
    const st = (await call(A, '/api/admin/slack/status')).body;
    eq('invalid_auth marks workspace TOKEN_INVALID', st.status, 'TOKEN_INVALID');
    // while token invalid: new deliveries FAIL without any Slack call
    const r = await oneChan('D6gate'); front.reset();
    await svcA.runOnce();
    const d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
    eq('gate TOKEN_INVALID: FAILED, 0 Slack calls', [d.state, d.r, front.state.requests.length], ['FAILED', 'TOKEN_INVALID', 0]);
    eq('slack check restores CONNECTED', (await call(A, '/api/admin/slack/check', 'POST')).body?.status, 'CONNECTED');
  });

  await scenario('D7 disconnect during send => no later sends; disconnected => 0 Slack calls', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0] } });
    const r = await reserve('orgu', B1.M1, { title: 'D7', memberParticipantIds: [U.p1.id, U.a1.id] }); await sync();
    // disconnect while the first DM is being opened
    let once = false;
    front.state.onOpen = async () => { if (once) return; once = true; const x = await call(A, '/api/admin/slack/disconnect', 'POST'); if (x.status !== 200) throw new Error('disconnect ' + x.status); };
    await svcA.runOnce();
    const ds = await rowsOf(r.id, 'RESERVATION_CREATED');
    eq('no message posted after disconnect', front.state.posts.length, 0);
    eq('all deliveries SKIPPED SLACK_DISCONNECTED', ds.map(x => x.state + ':' + x.r), ['SKIPPED:SLACK_DISCONNECTED', 'SKIPPED:SLACK_DISCONNECTED', 'SKIPPED:SLACK_DISCONNECTED']);
    front.state.onOpen = null; front.reset();
    // pending events while disconnected
    const r2 = await reserve('org', B1.M1, { title: 'D7b' }); await sync();
    await svcA.runOnce();
    eq('disconnected: event SKIPPED, no deliveries, 0 Slack calls', [(await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [r2.id])).rows[0].state, (await rowsOf(r2.id)).length, front.state.requests.length], ['SKIPPED', 0, 0]);
    eq('reconnect 200', (await call(A, '/api/admin/slack/reconnect', 'POST')).status, 200);
    eq('old skipped events not sent after reconnect', (await drain(), front.state.posts.length), 0);
    const r3 = await reserve('orgu', B1.M1, { title: 'D7c', memberParticipantIds: [U.p1.id] }); await drain();
    eq('new events after reconnect are sent', dmPosts(U.p1).length, 1);
    eq('status connected', (await call(A, '/api/admin/slack/status')).body.status, 'CONNECTED');
  });

  await scenario('D8 Slack not configured (SLACK_ENABLED=false): 0 Slack calls, events SKIPPED', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 1, 1] } });
    const r = await reserve('org', B1.M1, { title: 'D8', memberParticipantIds: [U.p1.id] }); await sync();
    front.reset();
    await svcOff.runOnce();
    eq('event SKIPPED', (await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [r.id])).rows[0].state, 'SKIPPED');
    eq('no deliveries, 0 Slack requests', [(await rowsOf(r.id)).length, front.state.requests.length], [0, 0]);
    // expanded deliveries then workspace not enabled
    const r2 = await reserve('org', B1.M1, { title: 'D8b', memberParticipantIds: [U.p1.id] }); await sync();
    await svcA.expandBatch(false);
    await svcOff.runOnce();
    eq('expanded deliveries SKIPPED SLACK_DISABLED, 0 Slack requests', [(await rowsOf(r2.id)).map(x => x.state + ':' + x.r).filter((v, i, a) => a.indexOf(v) === i), front.state.requests.length], [['SKIPPED:SLACK_DISABLED'], 0]);
  });

  await scenario('D9 skip rules: stale 24h, closed, superseded, rule/channel/pref changes', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0], RESERVATION_CHANGED: [0, 1, 0] } });
    // pending event older than 24h => SKIPPED, no deliveries
    const old = await oneChan('D9old');
    await db.query(`UPDATE app.outbox_events SET "createdAt"=now()-interval '24 hours 1 minute' WHERE "reservationId"=$1`, [old.id]);
    await svcA.runOnce();
    eq('>24h pending event SKIPPED, no posts', [(await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [old.id])).rows[0].state, front.state.posts.length], ['SKIPPED', 0]);
    // 23h59m => still sent
    const ok = await oneChan('D9ok');
    await db.query(`UPDATE app.outbox_events SET "createdAt"=now()-interval '23 hours 59 minutes' WHERE "reservationId"=$1`, [ok.id]);
    await svcA.runOnce();
    eq('23h59m event sent', front.state.posts.length, 1);
    // expanded delivery that ages before sending
    front.reset();
    const exp = await oneChan('D9exp'); await svcA.expandBatch(false);
    await db.query(`UPDATE app.outbox_events SET "createdAt"=now()-interval '25 hours' WHERE "reservationId"=$1`, [exp.id]);
    await svcA.runOnce();
    eq('expanded then >24h => SKIPPED STALE_EVENT', [(await rowsOf(exp.id))[0].state, (await rowsOf(exp.id))[0].r, front.state.posts.length], ['SKIPPED', 'STALE_EVENT', 0]);
    // cancelled before send
    front.reset();
    const cl = await oneChan('D9cl');
    await call(sess.get('org'), `/api/reservations/${cl.id}/cancel`, 'POST', { version: 1, reason: 'r' });
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0], RESERVATION_CANCELLED: [0, 1, 0] } });
    await drain();
    const cd = await rowsOf(cl.id);
    eq('created => SKIPPED RESERVATION_CLOSED; cancelled => SENT', cd.map(x => x.event + ':' + x.state + ':' + (x.r ?? '')).sort(), ['RESERVATION_CANCELLED:SENT:', 'RESERVATION_CREATED:SKIPPED:RESERVATION_CLOSED']);
    eq('only the cancel message posted', front.state.posts.length, 1);
    // ended reservation
    front.reset();
    const en = await oneChan('D9end'); await svcA.expandBatch(false);
    await db.query(`UPDATE app.reservations SET "startAt"=now()-interval '2 hours',"endAt"=now()-interval '1 hour' WHERE id=$1`, [en.id]);
    await svcA.runOnce();
    eq('ended reservation => RESERVATION_CLOSED, no post', [(await rowsOf(en.id))[0].r, front.state.posts.length], ['RESERVATION_CLOSED', 0]);
    // superseded
    front.reset();
    const su = await oneChan('D9sup'); await drain(); front.reset();
    await patch('org', su.id, { version: 1, startAt: at(su.slot.day, 19), endAt: at(su.slot.day, 19, '30') });
    await patch('org', su.id, { version: 2, startAt: at(su.slot.day, 20), endAt: at(su.slot.day, 20, '30') });
    await drain();
    const sd = (await db.query(`SELECT o.version v,d.state,d."reasonCode" r FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."reservationId"=$1 AND d.event='RESERVATION_CHANGED' ORDER BY o.version`, [su.id])).rows;
    eq('older change (3 rows) SUPERSEDED, latest (3 rows) sent', sd.map(x => x.v + ':' + x.state + ':' + (x.r ?? '')), ['2:SKIPPED:SUPERSEDED', '2:SKIPPED:SUPERSEDED', '2:SKIPPED:SUPERSEDED', '3:SENT:', '3:SENT:', '3:SENT:']);
    eq('3 posts (org DM, public, admin) only for latest', front.state.posts.length, 3);
    // rule turned off / channel changed / dm switched off / unlinked after expansion
    front.reset();
    await setSettings({ rules: { RESERVATION_CREATED: [1, 1, 0] } });
    const rc = await reserve('orgu', B1.M1, { title: 'D9chg', memberParticipantIds: [U.p1.id, U.a1.id, U.p4.id] }); await sync();
    await svcA.expandBatch(false);
    await setSettings({ bld: 'CQAB6ALT01', rules: { RESERVATION_CREATED: [0, 1, 0] } });
    await svcA.runOnce();
    const rcd = await rowsOf(rc.id, 'RESERVATION_CREATED');
    eq('DM rule off after expansion => RULE_OFF; channel changed => CHANNEL_CHANGED', [rcd.filter(x => x.route === 'DM').map(x => x.r), find(rcd, 'PUBLIC').r, front.state.posts.length], [['RULE_OFF', 'RULE_OFF', 'RULE_OFF', 'RULE_OFF'], 'CHANNEL_CHANGED', 0]);
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0] } });
    front.reset();
    const rd = await reserve('orgu', B1.M1, { title: 'D9pref', memberParticipantIds: [U.p1.id, U.a1.id, U.p4.id] }); await sync();
    await svcA.expandBatch(false);
    await call(sess.get('a1'), '/api/account/notification-prefs', 'PUT', { dmEnabled: false });
    await call(sess.get('p1'), '/api/account/slack/link', 'DELETE');
    await db.query(`UPDATE app.users SET status='SUSPENDED' WHERE id=$1`, [U.p4.id]);
    await svcA.runOnce();
    const rdd = await rowsOf(rd.id, 'RESERVATION_CREATED');
    eq('a1 DM off, p1 unlinked, p4 suspended => skipped, 0 posts', [find(rdd, 'DM', U.a1).r, find(rdd, 'DM', U.p1).r, find(rdd, 'DM', U.p4).r, front.state.posts.length], ['DM_OFF', 'NOT_LINKED', 'MEMBER_INACTIVE', 0]);
    // restore p1/p4/a1 state for later scenarios
    await db.query(`UPDATE app.users SET status='ACTIVE' WHERE id=$1`, [U.p4.id]);
    await db.query(`INSERT INTO app.slack_member_links("userId","slackUserId","slackTeamId") VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [U.p1.id, 'UQAB6PAR01', TEAM]);
    await call(sess.get('a1'), '/api/account/notification-prefs', 'PUT', { dmEnabled: true });
    await setSettings();
  });


  // ============ R2. Codex r1 fixes (R01 recheck, R02 disconnect/reconnect, R03 roster at event time) ============
  const prefs = (u, on) => db.query(`INSERT INTO app.member_notification_prefs("userId","dmEnabled") VALUES($1,$2) ON CONFLICT ("userId") DO UPDATE SET "dmEnabled"=$2`, [u.id, on]);
  const dmRes = (title, extra = {}) => reserve('orgu', B1.M1, { title, publicSummary: true, memberParticipantIds: [U.p1.id], ...extra });
  const hookOnce = fn => { let once = false; front.state.onOpen = async () => { if (once) return; once = true; await sleep(200); await fn(); }; };
  const discon = () => call(A, '/api/admin/slack/disconnect', 'POST');
  const recon = () => call(A, '/api/admin/slack/reconnect', 'POST');
  const stateOf = async (id, ev, u = U.p1) => find(await rowsOf(id, ev), 'DM', u);

  await scenario('R01 recheck right before posting (DM opened slowly)', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0], RESERVATION_CHANGED: [1, 0, 0], PARTICIPANT_ADDED: [1, 0, 0], ADMIN_CANCELLED: [1, 0, 0] } });
    // (a) public -> private during open: sent without the title
    let r = await dmRes('R01공개제목'); await sync();
    hookOnce(() => db.query(`UPDATE app.reservations SET visibility='PRIVATE' WHERE id=$1`, [r.id]));
    await svcA.runOnce();
    let d = dmPosts(U.p1);
    eq('a: DM still sent once', [d.length, (await stateOf(r.id, 'RESERVATION_CREATED')).state], [1, 'SENT']);
    check('a: no title after public->private', !/R01공개제목|제목:/.test(d[0]?.text ?? ''), d[0]?.text);
    // control: stays public => title present
    front.reset();
    const ctl = await dmRes('R01대조제목'); await drain();
    check('a: control (public) keeps the title', /R01대조제목/.test(dmPosts(U.p1)[0]?.text ?? ''), dmPosts(U.p1));
    // (b) participant removed during open: CREATED / CHANGED / ADDED not sent
    front.reset();
    r = await dmRes('R01b생성'); await sync();
    hookOnce(() => db.query(`DELETE FROM app.reservation_participants WHERE "reservationId"=$1 AND "memberId"=$2`, [r.id, U.p1.id]));
    await svcA.runOnce();
    eq('b: created not sent to removed member', [dmPosts(U.p1).length, (await stateOf(r.id, 'RESERVATION_CREATED')).r], [0, 'NOT_PARTICIPANT']);
    front.reset();
    r = await dmRes('R01b변경'); await drain(); front.reset();
    await patch('orgu', r.id, { version: 1, startAt: at(r.slot.day, 19), endAt: at(r.slot.day, 19, '30') }); await sync();
    hookOnce(() => db.query(`DELETE FROM app.reservation_participants WHERE "reservationId"=$1 AND "memberId"=$2`, [r.id, U.p1.id]));
    await svcA.runOnce();
    eq('b: changed not sent to removed member', [dmPosts(U.p1).length, (await stateOf(r.id, 'RESERVATION_CHANGED')).r], [0, 'NOT_PARTICIPANT']);
    front.reset();
    r = await reserve('orgu', B1.M1, { title: 'R01b추가', publicSummary: true }); await drain(); front.reset();
    await patch('orgu', r.id, { version: 1, memberParticipantIds: [U.p1.id] }); await sync();
    hookOnce(() => db.query(`DELETE FROM app.reservation_participants WHERE "reservationId"=$1 AND "memberId"=$2`, [r.id, U.p1.id]));
    await svcA.runOnce();
    eq('b: added not sent to removed member', [dmPosts(U.p1).length, (await stateOf(r.id, 'PARTICIPANT_ADDED')).r], [0, 'NOT_PARTICIPANT']);
    // (c) DM switched off during open: ordinary skipped, mandatory still sent
    front.reset();
    r = await dmRes('R01c일반'); await sync();
    hookOnce(() => prefs(U.p1, false));
    await svcA.runOnce();
    eq('c: ordinary DM skipped DM_OFF', [dmPosts(U.p1).length, (await stateOf(r.id, 'RESERVATION_CREATED')).r], [0, 'DM_OFF']);
    front.reset();
    r = await dmRes('R01c필수'); await drain(); front.reset(); // dm off: created skipped (fine)
    await call(A, `/api/admin/reservations/${r.id}/cancel`, 'POST', { version: 1, reason: 'R01c사유' }); await sync();
    hookOnce(() => prefs(U.p1, false));
    await svcA.runOnce();
    eq('c: mandatory admin cancel still sent with DM off', [dmPosts(U.p1).length, (await stateOf(r.id, 'ADMIN_CANCELLED')).state], [1, 'SENT']);
    await prefs(U.p1, true);
    // (d) disconnect during open
    front.reset();
    r = await dmRes('R01d'); await sync();
    hookOnce(async () => { await discon(); });
    await svcA.runOnce();
    eq('d: no post after disconnect', [front.state.posts.length, (await stateOf(r.id, 'RESERVATION_CREATED')).state], [0, 'SKIPPED']);
    await recon();
    // (e) reservation cancelled during open
    front.reset();
    r = await dmRes('R01e'); await sync();
    hookOnce(() => call(sess.get('orgu'), `/api/reservations/${r.id}/cancel`, 'POST', { version: 1, reason: 'r' }));
    await svcA.runOnce();
    eq('e: no post for cancelled reservation', [front.state.posts.length, (await stateOf(r.id, 'RESERVATION_CREATED')).r], [0, 'RESERVATION_CLOSED']);
  });

  await scenario('R02 disconnect/reconnect clears queued work (only own scope)', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0] } });
    // decoy rows outside the QA scope must stay untouched
    const dec = await reserve('org', B1.M1b, { title: 'decoy' }, { day: 29, hh: 9 }); ownRes.pop(); // out of scope on purpose
    const decEvent = (await db.query(`SELECT id FROM app.outbox_events WHERE "reservationId"=$1`, [dec.id])).rows[0].id; decoyIds.push(decEvent);
    const decDel = randomUUID();
    await db.query(`INSERT INTO app.notification_deliveries(id,"eventId",event,route,"channelId","dedupeKey",state,"nextAttemptAt") VALUES($1,$2,'RESERVATION_CREATED','PUBLIC','CQAB6DECOY',$3,'RETRY_WAIT',now()+interval '1 hour')`, [decDel, decEvent, 'qa-b6-decoy:' + decDel]);
    // (a) event created while disconnected, reconnect before the worker runs
    await discon();
    let r = await dmRes('R02a'); await sync();
    await recon();
    await drain();
    eq('a: event of the disconnected period never sent', [front.state.posts.length, (await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [r.id])).rows[0].state], [0, 'SKIPPED']);
    // (b) RETRY_WAIT, disconnect -> reconnect, pull the time forward
    front.reset();
    r = await dmRes('R02b'); await sync();
    front.script({ http: 500 }); await svcA.runOnce();
    let d = await stateOf(r.id, 'RESERVATION_CREATED');
    eq('b: RETRY_WAIT after 5xx', d.state, 'RETRY_WAIT');
    await discon(); await recon(); await dueNow(d.id); front.reset();
    await svcA.runOnce(); await svcB.runOnce();
    d = await stateOf(r.id, 'RESERVATION_CREATED');
    eq('b: not sent after reconnect, SKIPPED SLACK_DISCONNECTED', [front.state.posts.length, d.state, d.r], [0, 'SKIPPED', 'SLACK_DISCONNECTED']);
    // (c1) disconnect + reconnect during openDm
    front.reset();
    r = await dmRes('R02c1'); await sync();
    hookOnce(async () => { await discon(); await recon(); });
    await svcA.runOnce();
    d = await stateOf(r.id, 'RESERVATION_CREATED');
    eq('c1: no post, closed as SKIPPED (no RETRY_WAIT/PROCESSING)', [front.state.posts.length, d.state, d.r], [0, 'SKIPPED', 'SLACK_DISCONNECTED']);
    await svcA.runOnce(); await svcB.runOnce();
    eq('c1: nothing sent later', front.state.posts.length, 0);
    // (c2) during the pacing wait before the second post to the same channel
    front.reset();
    await setSettings({ rules: { RESERVATION_CREATED: [0, 1, 0] } });
    const x1 = await oneChan('R02c2a'), x2 = await oneChan('R02c2b');
    let cycle = null;
    front.state.onPost = async () => { if (!cycle) cycle = new Promise(res => setTimeout(async () => { await discon(); await recon(); res(); }, 300)); };
    await svcA.runOnce(); await cycle; front.state.onPost = null;
    const st = [...await rowsOf(x1.id, 'RESERVATION_CREATED'), ...await rowsOf(x2.id, 'RESERVATION_CREATED')].map(x => x.state + ':' + (x.r ?? '')).sort();
    eq('c2: first sent, second (paced) not sent, no RETRY_WAIT', [chPosts('CQAB6BLD01').length, st], [1, ['SENT:', 'SKIPPED:SLACK_DISCONNECTED']]);
    await svcA.runOnce(); eq('c2: nothing sent later', chPosts('CQAB6BLD01').length, 1);
    // (d) 5xx while processing, then a status check keeps RETRY_WAIT and sends later
    front.reset();
    r = await oneChan('R02d');
    front.state.onPost = async () => { front.state.onPost = null; const c = await call(A, '/api/admin/slack/check', 'POST'); if (c.status !== 200) throw new Error('check ' + c.status); };
    front.script({ http: 500 });
    await svcA.runOnce();
    d = (await rowsOf(r.id, 'RESERVATION_CREATED'))[0];
    eq('d: check during processing keeps RETRY_WAIT', [d.state, d.a], ['RETRY_WAIT', 1]);
    await dueNow(d.id); await svcA.runOnce();
    eq('d: sent after the retry', [(await rowOne(d.id)).state, chPosts('CQAB6BLD01').length], ['SENT', 1]);
    // (e) reconnect while connected keeps queued work
    front.reset();
    const e1 = await oneChan('R02e1'); const e2 = await oneChan('R02e2');
    await svcA.expandBatch(false);
    front.script({ http: 500 }); await svcA.runOnce();
    const mid = (await rowsOf(e1.id, 'RESERVATION_CREATED'))[0]; // sent or retry
    const e3 = await oneChan('R02e3');
    const retry = [...await rowsOf(e1.id), ...await rowsOf(e2.id)].find(x => x.state === 'RETRY_WAIT');
    check('e: setup has a RETRY_WAIT delivery', !!retry, [mid]);
    const rc = await recon();
    eq('e: reconnect 200 CONNECTED', [rc.status, rc.body?.status], [200, 'CONNECTED']);
    eq('e: queued event stays PENDING, RETRY_WAIT stays', [(await db.query(`SELECT state FROM app.outbox_events WHERE "reservationId"=$1`, [e3.id])).rows[0].state, (await rowOne(retry.id)).state], ['PENDING', 'RETRY_WAIT']);
    await dueNow(retry.id); await drain();
    const all = [...await rowsOf(e1.id), ...await rowsOf(e2.id), ...await rowsOf(e3.id)];
    check('e: all three eventually SENT', all.length >= 3 && all.every(x => x.state === 'SENT'), all.map(x => x.state));
    // (f) concurrency
    front.reset();
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0] } });
    const statuses = []; const started = Date.now(); let errors = 0;
    for (let i = 0; i < 22; i++) {
      await dmRes('R02f' + i); await sync();
      const res = await Promise.all([discon(), recon(), svcA.runOnce(), svcB.runOnce(), svcA.expandBatch(false), discon(), recon()].map(p => p.catch?.(e => { errors++; return { status: 599 }; }) ?? p));
      for (const x of res) if (x && typeof x.status === 'number') statuses.push(x.status);
    }
    check('f: 22 rounds finished (no deadlock) within 150s', Date.now() - started < 150000, Date.now() - started);
    check('f: no 5xx from disconnect/reconnect, no worker errors', statuses.every(c => c < 500) && errors === 0, { statuses: [...new Set(statuses)], errors });
    check('f: no worker error logs', !/NOTIFICATION_WORKER_FAILED|deadlock/i.test(captured.join('')), captured.join('').match(/NOTIFICATION_[A-Z_]+|deadlock/gi));
    await recon();
    eq('f: ends connected', (await call(A, '/api/admin/slack/status')).body.status, 'CONNECTED');
    const bad = (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE "eventId"=ANY($1::uuid[]) AND state IN ('PROCESSING')`, [scope.eventIds])).rows[0].n;
    eq('f: no stuck PROCESSING deliveries', bad, 0);
    // decoy untouched
    const dd = (await db.query(`SELECT state FROM app.notification_deliveries WHERE id=$1`, [decDel])).rows[0];
    const de = (await db.query(`SELECT state FROM app.outbox_events WHERE id=$1`, [decEvent])).rows[0];
    eq('rows outside eventIds untouched by disconnect/reconnect cleanup', [dd.state, de.state], ['RETRY_WAIT', 'PENDING']);
  });

  await scenario('R03 roster restored to the time of each event', async () => {
    await setSettings({ rules: { RESERVATION_CREATED: [1, 0, 0], RESERVATION_CHANGED: [1, 0, 0], PARTICIPANT_ADDED: [1, 0, 0], PARTICIPANT_REMOVED: [1, 0, 0] } });
    const byVer = async id => (await db.query(`SELECT o.version v,d.event,d.state,d."reasonCode" r,d."recipientUserId" u FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."reservationId"=$1 AND d.route='DM' ORDER BY o.version,d.event`, [id])).rows;
    const who = (rows, v, ev) => rows.filter(x => x.v === v && x.event === ev).map(x => x.u).sort();
    // (a) title change (v2) then roster add (v3), expanded together
    let r = await reserve('org', B1.M1, { title: 'R03a', publicSummary: true, memberParticipantIds: [U.p1.id] }); await sync();
    await patch('org', r.id, { version: 1, title: 'R03a변경' });
    await patch('org', r.id, { version: 2, memberParticipantIds: [U.p1.id, U.a1.id], guestParticipants: [] }); await drain();
    let rows = await byVer(r.id);
    eq('a: v1 CREATED to org,p1 only', who(rows, 1, 'RESERVATION_CREATED'), [U.org.id, U.p1.id].sort());
    eq('a: v2 CHANGED to org,p1 only (a1 not yet a member)', who(rows, 2, 'RESERVATION_CHANGED'), [U.org.id, U.p1.id].sort());
    eq('a: v3 ADDED to a1 only', [who(rows, 3, 'PARTICIPANT_ADDED'), who(rows, 3, 'RESERVATION_CHANGED')], [[U.a1.id], []]);
    eq('a: a1 received exactly 1 DM (the add notice)', [dmPosts(U.a1).length, /추가되었습니다/.test(dmPosts(U.a1)[0]?.text ?? '')], [1, true]);
    // (b) roster change right after create
    front.reset();
    r = await reserve('org', B1.M1, { title: 'R03b', publicSummary: true, memberParticipantIds: [U.p1.id] }); await sync();
    await patch('org', r.id, { version: 1, memberParticipantIds: [U.p1.id, U.a1.id], guestParticipants: [] }); await drain();
    rows = await byVer(r.id);
    eq('b: CREATED has no a1; ADDED only a1', [who(rows, 1, 'RESERVATION_CREATED'), who(rows, 2, 'PARTICIPANT_ADDED')], [[U.org.id, U.p1.id].sort(), [U.a1.id]]);
    eq('b: a1 got 1 DM', dmPosts(U.a1).length, 1);
    // (c) removed then re-added, expanded together
    front.reset();
    r = await reserve('org', B1.M1, { title: 'R03c', publicSummary: true, memberParticipantIds: [U.p1.id] }); await sync();
    await patch('org', r.id, { version: 1, memberParticipantIds: [], guestParticipants: [] });
    await patch('org', r.id, { version: 2, memberParticipantIds: [U.p1.id], guestParticipants: [] }); await drain();
    rows = await byVer(r.id);
    eq('c: v1 CREATED org,p1; v2 REMOVED p1; v3 ADDED p1', [who(rows, 1, 'RESERVATION_CREATED'), who(rows, 2, 'PARTICIPANT_REMOVED'), who(rows, 3, 'PARTICIPANT_ADDED')], [[U.org.id, U.p1.id].sort(), [U.p1.id], [U.p1.id]]);
    eq('c: no CHANGED rows (roster-only)', rows.filter(x => x.event === 'RESERVATION_CHANGED').length, 0);
    eq('c: p1 got 3 DMs (created, removed, added)', dmPosts(U.p1).length, 3);
    // (d) remove then later events, member removed at v2 not told about v3 change
    front.reset();
    r = await reserve('org', B1.M1, { title: 'R03d', publicSummary: true, memberParticipantIds: [U.p1.id, U.a1.id] }); await sync();
    await patch('org', r.id, { version: 1, memberParticipantIds: [U.p1.id], guestParticipants: [] });
    await patch('org', r.id, { version: 2, title: 'R03d변경' }); await drain();
    rows = await byVer(r.id);
    eq('d: v1 CREATED includes a1 (member then); v2 REMOVED a1; v3 CHANGED org,p1 only', [who(rows, 1, 'RESERVATION_CREATED'), who(rows, 2, 'PARTICIPANT_REMOVED'), who(rows, 3, 'RESERVATION_CHANGED')], [[U.org.id, U.p1.id, U.a1.id].sort(), [U.a1.id], [U.org.id, U.p1.id].sort()]);
  });

  // ============ 3. summary API ============
  await scenario('V summary API', async () => {
    const P = '/api/admin/slack/delivery-summary';
    eq('anonymous 401', (await call(null, P)).status, 401);
    const m = await call(sess.get('org'), P);
    eq('member 403', [m.status, code(m)], [403, 'FORBIDDEN']);
    const nm = await call(NOMFA, P);
    check('admin without MFA denied', nm.status === 403 || nm.status === 401, nm.status);
    eq('query => 400 VALIDATION_FAILED', (await call(A, P + '?x=1')).body?.error?.code, 'VALIDATION_FAILED');
    const r = await call(A, P);
    eq('200 + no-store', [r.status, r.headers.get('cache-control')], [200, 'no-store']);
    eq('exact keys', Object.keys(r.body).sort(), ['since', 'sent', 'waiting', 'failed', 'skipped', 'failures', 'lastSentAt'].sort());
    const real = (await db.query(`SELECT state,count(*)::int n FROM app.notification_deliveries WHERE "createdAt">= $1::timestamptz GROUP BY 1`, [r.body.since])).rows;
    const n = s => real.filter(x => s.includes(x.state)).reduce((a, x) => a + x.n, 0);
    eq('counts match DB (24h window)', [r.body.sent, r.body.waiting, r.body.failed, r.body.skipped], [n(['SENT']), n(['PENDING', 'PROCESSING', 'RETRY_WAIT']), n(['FAILED']), n(['SKIPPED'])]);
    const win = Date.now() - Date.parse(r.body.since); check('since ~24h ago', win > 86390000 && win < 86460000, win);
    const sorted = [...r.body.failures].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
    eq('failures sorted', r.body.failures, sorted);
    check('failure reasons include scripted ones', ['CHANNEL_NOT_FOUND', 'UNREACHABLE', 'TOKEN_INVALID'].every(k => r.body.failures.some(f => f.reason === k)), r.body.failures);
    check('lastSentAt set', !!r.body.lastSentAt);
    const s = r.text;
    check('no recipient/reservation/channel/token info', !/CQAB6|UQAB6|recipient|@space-hub|xoxb|QA B/.test(s) && !scope.eventIds.some(id => s.includes(id)) && !ownRes.some(id => s.includes(id)), s);
    check('app account privileges as designed', privs.st === true && privs.ca === false && privs.del === false && privs.dk === false, privs);
  });

  // ============ 5. leak scan ============
  await scenario('X leak scan (DB rows, responses, logs, posts)', async () => {
    const sec = [FAKE_TOKEN, 'xoxb-'];
    const rowsText = JSON.stringify((await db.query(`SELECT * FROM app.notification_deliveries WHERE "eventId"=ANY($1::uuid[])`, [scope.eventIds])).rows)
      + JSON.stringify((await db.query(`SELECT * FROM app.outbox_events WHERE id=ANY($1::uuid[])`, [scope.eventIds])).rows);
    const names = ['공개회의', '비공개제목', '상담제목', '설명DESC', '외부손님', '운영자사유', '개인사정', '점검사유', '반려사유', '@space-hub.invalid', 'QA B5', 'QA B6'];
    check('DB rows: no title/name/email/reason text', names.every(n => !rowsText.includes(n)), names.filter(n => rowsText.includes(n)));
    check('DB rows: no token', sec.every(t => !rowsText.includes(t)));
    const logs = captured.join('');
    check('logs: no token/title/name/email', [...sec, ...names].every(n => !logs.includes(n)), [...sec, ...names].filter(n => logs.includes(n)));
    const resp = bodies.join('\n');
    check('API responses: no token/body text', sec.every(t => !resp.includes(t)));
    check('posts contain no token', allPosts.every(p => !sec.some(t => p.text.includes(t))));
    check('every post escapes angle brackets from user text', allPosts.every(p => !/<!(channel|here|everyone)>/.test(p.text)));
    check('worker log lines only fixed codes', !/NOTIFICATION_WORKER_FAILED|NOTIFICATION_DELIVERY_ERROR/.test(logs), logs.match(/NOTIFICATION_[A-Z_]+/g));
    results.push({ scenario: current, name: 'info: posts total', ok: true, detail: allPosts.length });
  });

  await scenario('R building deletion with outbox/delivery rows (regression)', async () => {
    const evs = (await db.query(`SELECT o.id FROM app.outbox_events o JOIN app.reservations r ON r.id=o."reservationId" JOIN app.spaces sp ON sp.id=r."spaceId" JOIN app.floors f ON f.id=sp."floorId" WHERE f."buildingId"=$1`, [B2.id])).rows.map(x => x.id);
    const dels = (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE "eventId"=ANY($1::uuid[])`, [evs])).rows[0].n;
    const pv = await call(A, `/api/admin/buildings/${B2.id}/deletion-preview`);
    eq('preview 200', pv.status, 200);
    eq('preview impact: 1 reservation, outboxEvents = its events (deliveries not counted)', [pv.body?.impact?.reservations, pv.body?.impact?.outboxEvents], [1, evs.length]);
    check('deliveries exist for that building events', dels > 0, dels);
    const del = await call(A, `/api/admin/buildings/${B2.id}`, 'DELETE', { confirmationToken: pv.body.confirmationToken });
    eq('delete 204', del.status, 204);
    eq('events and deliveries cascaded away', [(await db.query(`SELECT count(*)::int n FROM app.outbox_events WHERE id=ANY($1::uuid[])`, [evs])).rows[0].n, (await db.query(`SELECT count(*)::int n FROM app.notification_deliveries WHERE "eventId"=ANY($1::uuid[])`, [evs])).rows[0].n], [0, 0]);
  });

  // ---- other data untouched ----
  const outside1 = await outsideBefore();
  current = 'Z outside data';
  eq('other outbox/delivery rows unchanged (counts by state)', outside1, outside0);
} catch (e) {
  fatal = String(e?.stack ?? e).slice(0, 800);
  results.push({ scenario: 'fatal', name: 'harness', ok: false, detail: fatal });
}

// ---- cleanup (own data only) ----
try {
  if (h) {
    const db = h.client;
    cleanup.eventsDeleted = (await db.query(`DELETE FROM app.outbox_events WHERE id=ANY($1::uuid[])`, [scope.eventIds])).rowCount;
    // generic: own users referenced by restrict FKs (rows are all synthetic: subject/actor is a run-owned user)
    const fks = (await db.query(`SELECT cl.relname t, a.attname c FROM pg_constraint k JOIN pg_class cl ON cl.oid=k.conrelid JOIN pg_namespace n ON n.oid=cl.relnamespace
      JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=ANY(k.conkey) WHERE k.contype='f' AND k.confrelid='app.users'::regclass AND n.nspname='app' AND k.confdeltype='r' AND array_length(k.conkey,1)=1`)).rows;
    const ids = h.owned.userIds; let removed = 0;
    for (let pass = 0; pass < 8; pass++) {
      let progress = 0;
      for (const f of fks) {
        if (['sessions', 'mfa_factors', 'password_credentials'].includes(f.t)) continue;
        try { const x = await db.query(`DELETE FROM app."${f.t}" WHERE "${f.c}"=ANY($1::uuid[])`, [ids]); progress += x.rowCount; removed += x.rowCount; } catch { /* FK order; next pass */ }
      }
      if (!progress) break;
    }
    cleanup.dependentRowsDeleted = removed;
  }
} catch (e) { cleanup.error = String(e?.message ?? e).slice(0, 200); }
let closeInfo = null;
try {
  if (h2) await h2.close(null);
  if (h3) await h3.close(null);
  if (h) closeInfo = await h.close(snap);
} catch (e) { cleanup.closeError = String(e?.message ?? e).slice(0, 200); }
await front.close(); await slack.close();
const ownedBuildings = h ? [...h.owned.buildingIds] : []; const ns = h?.namespace;
try {
  const { openF22Database } = await import(pathToFileURL(join(ROOT, 'backend/scripts/f22-fixture-support.mjs')).href);
  const c2 = await openF22Database();
  const left = (await c2.query(`DELETE FROM app.buildings WHERE id=ANY($1::uuid[]) AND name LIKE $2`, [ownedBuildings, ns + ' %'])).rowCount;
  cleanup.leftoverBuildingsDeleted = left;
  closeInfo = closeInfo ? { ...closeInfo, after: await snapshotAfter(c2) } : closeInfo;
  await c2.end();
} catch (e) { cleanup.leftoverError = String(e?.message ?? e).slice(0, 150); }
const restored = snap && closeInfo?.after ? verifyRestored(snap, closeInfo.after) : null;
const countsSame = snap && closeInfo?.after ? JSON.stringify({ ...snap.counts, throttles: 0 }) === JSON.stringify({ ...closeInfo.after.counts, throttles: 0 }) : null;
const pass = results.filter(r => r.ok).length, fail = results.filter(r => !r.ok);
const summary = { pass, fail: fail.length, total: results.length, fatal, cleanup, closeProblems: closeInfo?.problems, restored, countsSame, scopeEvents: scope.eventIds.length };
writeFileSync(join(OUT, `api-${ROUND}.json`), JSON.stringify({ summary, failures: fail, results }, null, 2));
console.log(JSON.stringify(summary));
for (const f of fail) console.log('FAIL', f.scenario, '|', f.name, '|', JSON.stringify(f.detail).slice(0, 400));
process.exit(fail.length || fatal || restored === false ? 1 : 0);
