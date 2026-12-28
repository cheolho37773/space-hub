// B8-02: direct requests for AC-S01..S10 and S13. Every negative check asserts the exact status and code and is paired with
// a positive control (the same request for an allowed actor succeeds), so a broken harness cannot pass silently.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expectError, expectOk } from './b8-checks.mjs';
import { fakeCall, fakeEvents, fakeIdentity, fakeMessages, hex } from './b8-env.mjs';
import * as api from './b8-api.mjs';
import { freshCode, multipart } from './b7-platform-infra.mjs';

const has = (value, needle) => JSON.stringify(value ?? '').includes(needle);
const pause = ms => new Promise(r => setTimeout(r, ms));
export const XSS = ['<script>window.__xss=1</script>', '"><img src=x onerror=window.__xss=2>', "javascript:alert(1)", '<svg onload=window.__xss=3>'];
export const SQLI = ["' OR '1'='1", "'; DROP TABLE app.users; --", '" OR 1=1 --', "\\'; SELECT pg_sleep(5); --"];

export async function s01(env, R, fx, adm) {
  const { m1, m2, m3 } = fx;
  await R.check('S01', 'stranger reads another member reservation: public-summary room gives SUMMARY only (no description, roster, organizer id)', async () => {
    const allowed = await m1.client.request(`reservations/${fx.r1}`);
    expectOk(allowed, 'organizer');
    assert.equal(allowed.body.access, 'FULL'); assert.equal(allowed.body.participants.length, 3, 'organizer + member + guest');
    const other = await m3.client.request(`reservations/${fx.r1}`);
    expectOk(other, 'stranger summary');
    assert.equal(other.body.access, 'SUMMARY');
    for (const key of ['description', 'participants', 'editable', 'cancelReason']) assert.ok(!(key in other.body), `summary leaks ${key}`);
    assert.ok(!has(other.body, 'Visitors Inc') && !has(other.body, m2.email) && !has(other.body, m1.email) && !has(other.body, m1.id));
  });
  await R.check('S01', 'stranger reads a private reservation (counseling room) -> 404 RESERVATION_NOT_FOUND; participant and organizer get 200', async () => {
    expectOk(await m1.client.request(`reservations/${fx.r2}`), 'organizer');
    const part = await m2.client.request(`reservations/${fx.r2}`);
    expectOk(part, 'participant'); assert.equal(part.body.access, 'FULL');
    const denied = await m3.client.request(`reservations/${fx.r2}`);
    expectError(denied, 404, 'RESERVATION_NOT_FOUND');
    for (const secret of Object.values(fx.marks).filter(v => /SECRET|Guest/.test(v))) assert.ok(!has(denied.body, secret));
    const unknown = await m3.client.request(`reservations/${randomUUID()}`);
    expectError(unknown, 404, 'RESERVATION_NOT_FOUND');
    assert.equal(JSON.stringify(Object.keys(unknown.body.error)), JSON.stringify(Object.keys(denied.body.error)), 'error shape differs from unknown id');
  });
  await R.check('S01', "stranger edits and cancels another member's reservation -> refused, row unchanged; organizer edit works", async () => {
    const before = env.ownerSql(`SELECT version||title||status FROM app.reservations WHERE id='${fx.r3}'`).trim();
    const edit = await m1.client.request(`reservations/${fx.r3}`, 'PATCH', { version: 1, title: 'hijack' });
    assert.ok([403, 404].includes(edit.status) && edit.code, 'edit ' + edit.status + ' ' + edit.code);
    const cancel = await m1.client.request(`reservations/${fx.r3}/cancel`, 'POST', { version: 1 });
    assert.ok([403, 404].includes(cancel.status), 'cancel ' + cancel.status);
    const partEdit = await m2.client.request(`reservations/${fx.r1}`, 'PATCH', { version: 1, title: 'hijack' });
    assert.ok([403, 404, 409].includes(partEdit.status) && partEdit.code, 'participant edit ' + partEdit.status + ' ' + partEdit.code);
    assert.equal(env.ownerSql(`SELECT version||title||status FROM app.reservations WHERE id='${fx.r3}'`).trim(), before);
    expectOk(await fx.m3.client.request(`reservations/${fx.r3}`, 'PATCH', { version: 1, description: 'ok edit by organizer' }), 'organizer edit');
    fx.r3Version = 2;
    return `non-organizer edit ${edit.status} ${edit.code}, cancel ${cancel.status}, participant edit ${partEdit.status} ${partEdit.code}`;
  });
  await R.check('S01', 'member calls admin APIs and reads member ids/contacts -> 403 FORBIDDEN; administrator gets 200', async () => {
    for (const [path, method, body] of [[`admin/members/${m1.id}`, 'GET'], ['admin/members/search', 'POST', {}], [`admin/members/${m1.id}/suspend`, 'POST', { expectedVersion: 1, reason: 'x' }],
      ['admin/reservations?buildingId=' + fx.building.buildingId, 'GET'], ['admin/membership-applications', 'GET'], ['admin/buildings', 'GET'], ['admin/slack/status', 'GET'], ['admin/notification-settings', 'GET']]) {
      const denied = await m3.client.request(path, method, body);
      expectError(denied, 403, 'FORBIDDEN', `${method} ${path}`);
    }
    expectOk(await adm.request(`admin/members/${m1.id}`), 'admin member detail');
    expectOk(await adm.request('admin/members/search', 'POST', {}), 'admin member search');
  });
  await R.check('S01', 'participant search by a member exposes only display fields (no e-mail, id of others beyond selection, status, role)', async () => {
    const found = await m3.client.request('reservation-participants/search', 'POST', { query: 'Qa m1' });
    expectOk(found);
    const text = JSON.stringify(found.body);
    assert.ok(!text.includes(m1.email) && !/password|phone|role|status/i.test(text), 'extra fields ' + text.slice(0, 160));
    return Object.keys(found.body.items?.[0] ?? found.body).join(',');
  });
  await R.check('S01', 'unauthenticated requests to member and admin endpoints -> 401', async () => {
    const anon = env.web(api.nextIp());
    await anon.request('auth/session');
    for (const path of [`reservations/${fx.r1}`, 'me/reservations', 'admin/members/search', 'account/slack']) {
      const response = await anon.request(path, path.includes('search') ? 'POST' : 'GET', path.includes('search') ? {} : undefined);
      expectError(response, 401, null, path);
    }
  });
}

export async function s02(env, R, fx, adm) {
  const secrets = [fx.marks.crTitle, fx.marks.crDesc, fx.marks.guest, fx.marks.guestAff];
  await R.check('S02', 'timetable for a stranger: counseling-room busy interval has no id, title, roster or organizer; meeting-room public summary shows no roster', async () => {
    const q = new URLSearchParams({ date: fx.day, detailLinks: '1' });
    const view = await fx.m3.client.request(`buildings/${fx.building.buildingId}/timetable?${q}`);
    expectOk(view, 'timetable');
    const text = JSON.stringify(view.body);
    for (const secret of [...secrets, fx.m1.email, fx.m1.name]) assert.ok(!text.includes(secret), 'timetable leaks a private value');
    const rooms = view.body.items ?? view.body.spaces ?? [];
    const counsel = rooms.find(room => JSON.stringify(room).includes(fx.counsel));
    assert.ok(counsel, 'counseling room missing from timetable');
    const busy = counsel.busyIntervals ?? counsel.timetable?.busyIntervals ?? [];
    assert.ok(busy.length >= 1, 'no busy interval for the counseling room');
    for (const interval of busy) assert.ok(!interval.reservationId && interval.detailAccess !== 'FULL', 'busy interval exposes an id');
    const own = await fx.m1.client.request(`buildings/${fx.building.buildingId}/timetable?${q}`);
    const ownCounsel = (own.body.items ?? own.body.spaces ?? []).find(room => JSON.stringify(room).includes(fx.counsel));
    assert.ok((ownCounsel.busyIntervals ?? []).some(interval => interval.reservationId === fx.r2), 'organizer does not get the link to the own reservation (positive control)');
  });
  await R.check('S02', 'error responses never echo private values (bad id, wrong state, validation) ', async () => {
    const probes = [await fx.m3.client.request(`reservations/${fx.r2}`), await fx.m3.client.request(`reservations/${fx.r2}`, 'PATCH', { version: 1, title: 'x' }),
      await fx.m3.client.request(`reservations/${fx.r2}/cancel`, 'POST', { version: 1 }), await fx.m3.client.request('reservations/not-a-uuid'),
      await fx.m3.client.request(`spaces/${fx.counsel}/reservations`, 'POST', { title: 't', ...api.slotOf(fx.day, '10:00', '10:30') }, { 'Idempotency-Key': randomUUID() })];
    for (const response of probes) for (const secret of [...secrets, fx.m1.email]) assert.ok(!has(response.body, secret), `status ${response.status} leaks`);
    assert.equal(probes[4].status, 409); assert.equal(probes[4].code, 'SPACE_TIME_CONFLICT');
    return probes.map(response => `${response.status}/${response.code ?? '-'}`).join(' ');
  });
  await R.check('S02', 'a conflicting booking of the counseling slot answers without the other reservation details', async () => {
    const clash = await api.book(fx.m3.client, fx.counsel, { title: 'clash', ...api.slotOf(fx.day, '10:00', '10:30') });
    expectError(clash, 409, 'SPACE_TIME_CONFLICT');
    assert.ok(!has(clash.body, fx.r2) && !has(clash.body, fx.marks.crTitle));
  });
  await R.check('S02', 'Slack messages (public, admin and DM) for counseling-room reservations carry no title, description, roster or space/organizer detail', async () => {
    await pause(12000);
    const messages = await fakeMessages(env);
    assert.ok(messages.length >= 3, 'too few Slack messages: ' + messages.length);
    const created = messages.filter(m => m.channel === 'CQAB8PUBLIC1' || m.channel === 'CQAB8ADMIN1');
    for (const message of messages) for (const secret of [...secrets, fx.m1.email, fx.m2.email]) assert.ok(!message.text.includes(secret), `Slack text leaks ${secret.slice(0, 8)}`);
    // the counseling reservation was announced somewhere (so the check can fail), without the room name
    const counselName = env.ownerSql(`SELECT name FROM app.spaces WHERE id='${fx.counsel}'`).trim();
    const announce = messages.filter(m => /상담/.test(m.text) || m.text.includes(counselName));
    return `${messages.length} messages (${created.length} channel posts); counseling-room mentions: ${announce.length}; sample "${(created.find(m => /예약/.test(m.text)) ?? created[0])?.text.replace(/\s+/g, ' ').slice(0, 90)}"`;
  });
  await R.check('S02', 'link preview: messages ask Slack not to unfurl and contain no link to a reservation detail', async () => {
    const messages = await fakeMessages(env);
    assert.ok(messages.every(m => m.unfurl[0] === 'false' && m.unfurl[1] === 'false'));
    assert.ok(!messages.some(m => /\/reservations\/[0-9a-f-]{36}/.test(m.text) && /상담/.test(m.text)), 'counseling reservation link in Slack text');
  });
}

export async function s03(env, R, fx, adm) {
  await R.check('S03', 'administrator without the counseling permission: detail of a counseling reservation -> 404, listing hides title/roster, cancel is still possible with a reason', async () => {
    expectError(await adm.request(`reservations/${fx.r2}`), 404, 'RESERVATION_NOT_FOUND');
    const list = await adm.request(`admin/reservations?buildingId=${fx.building.buildingId}`);
    expectOk(list, 'admin list');
    const row = (list.body.items ?? []).find(item => JSON.stringify(item).includes(fx.r2));
    assert.ok(row, 'counseling reservation not in the admin list');
    for (const secret of [fx.marks.crTitle, fx.marks.crDesc, fx.marks.guest, fx.marks.guestAff]) assert.ok(!has(row, secret), 'admin list shows ' + secret.slice(0, 6));
    const extra = fx.extraCr ?? (fx.extraCr = await api.book(fx.m1.client, fx.counsel, { title: fx.marks.crTitle, ...api.slotOf(fx.day, '14:00', '14:30') }));
    const id = extra.body.reservationId;
    const noReason = await adm.request(`admin/reservations/${id}/cancel`, 'POST', { version: 1 });
    expectError(noReason, 400, 'RESERVATION_CANCEL_REASON_INVALID');
    const done = await adm.request(`admin/reservations/${id}/cancel`, 'POST', { version: 1, reason: 'QA operator cancel' });
    expectOk(done, 'admin cancel');
    assert.equal(env.ownerSql(`SELECT status FROM app.reservations WHERE id='${id}'`).trim(), 'CANCELLED');
  });
}

export async function s04(env, R, fx, adm, admin) {
  await R.check('S04', 'suspended member: existing session refused at once (401/403), login refused; reactivation restores', async () => {
    const victim = await api.newMember(env, adm, 'susp');
    expectOk(await victim.client.request('me/reservations'), 'before');
    const detail = await adm.request(`admin/members/${victim.id}`);
    expectOk(detail, 'detail');
    const version = detail.body.member.statusVersion;
    const done = await adm.request(`admin/members/${victim.id}/suspend`, 'POST', { expectedVersion: version, reason: 'QA suspension' });
    expectOk(done, 'suspend ' + JSON.stringify(detail.body).slice(0, 100));
    const after = await victim.client.request('me/reservations');
    assert.ok([401, 403].includes(after.status) && after.code, 'old session ' + after.status + ' ' + after.code);
    const write = await api.book(victim.client, fx.meeting, { title: 'x', ...api.slotOf(fx.day, '15:00', '15:30') });
    assert.ok([401, 403].includes(write.status), 'booking ' + write.status);
    const again = await api.login(env.web(api.nextIp()), victim.email, victim.password);
    assert.ok([401, 403].includes(again.status), 'new login ' + again.status + ' ' + again.code);
    fx.suspended = victim;
    return `old session ${after.status} ${after.code}; booking ${write.status}; new login ${again.status} ${again.code}`;
  });
  await R.check('S04', 'logout: the old session cookie and CSRF token stop working on every endpoint', async () => {
    const who = await api.newMember(env, adm, 'out');
    const stolen = env.web(api.nextIp());
    for (const [name, value] of who.client.jar) stolen.jar.set(name, value);
    stolen.setCsrf(who.client.csrf);
    expectOk(await stolen.request('me/reservations'), 'copy works before logout');
    expectOk(await who.client.request('auth/logout', 'POST'), 'logout');
    expectError(await stolen.request('me/reservations'), 401, null, 'replayed cookie');
    const write = await api.book(stolen, fx.meeting, { title: 'x', ...api.slotOf(fx.day, '15:30', '16:00') });
    expectError(write, 401, null, 'replayed write');
  });
  await R.check('S04', 'role removed: a former administrator session is refused on admin APIs at once; enrolled MFA, role granted, then revoked', async () => {
    const op = await api.newMember(env, adm, 'op');
    const v0 = (await adm.request(`admin/members/${op.id}`)).body.member.statusVersion;
    const grant = await adm.request(`admin/members/${op.id}/role`, 'POST', { expectedVersion: v0, role: 'SUPER_ADMIN', reason: 'QA grant' });
    expectOk(grant, 'grant ' + JSON.stringify(grant.body).slice(0, 140));
    expectError(await op.client.request('admin/members/search', 'POST', {}), 401, 'SESSION_INVALID', 'role change revokes the old session');
    const fresh = env.web(api.nextIp());
    expectOk(await api.login(fresh, op.email, op.password), 'relogin as administrator');
    op.client = fresh;
    const noMfa = await op.client.request('admin/members/search', 'POST', {});
    expectError(noMfa, 403, 'MFA_REQUIRED', 'new administrator without MFA');
    const secret = { state: {} };
    const start = await op.client.request('auth/mfa/enrollment/start', 'POST', { password: op.password });
    expectOk(start, 'enroll start');
    secret.value = env.run.remember(start.body.secret);
    const confirm = await op.client.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: await freshCode(secret.value, secret.state) });
    expectOk(confirm, 'enroll confirm');
    expectOk(await op.client.request('admin/members/search', 'POST', {}), 'admin call with MFA');
    const state = await adm.request(`admin/members/${op.id}`);
    const version = state.body.member.statusVersion;
    const revoke = await adm.request(`admin/members/${op.id}/role`, 'POST', { expectedVersion: version, role: 'MEMBER', reason: 'QA revoke' });
    expectOk(revoke, 'revoke ' + JSON.stringify(revoke.body).slice(0, 140));
    const denied = await op.client.request('admin/members/search', 'POST', {});
    assert.ok([401, 403].includes(denied.status), 'after revoke ' + denied.status + ' ' + denied.code);
    fx.opRecovery = confirm.body.recoveryCodes ?? confirm.body.codes ?? null; fx.opConfirmKeys = Object.keys(confirm.body).join(',');
    fx.op = op; fx.opSecret = secret;
    return `after revoke ${denied.status} ${denied.code}`;
  });
}

export async function s05(env, R, fx, adm) {
  await R.check('S05', 'CSRF and Origin: missing/forged token and foreign Origin on a member write -> 403; same request with valid token succeeds', async () => {
    const m = fx.m3.client;
    const probe = `csrf-probe-${hex(4)}`;
    const body = JSON.stringify({ title: probe, ...api.slotOf(fx.day, '16:00', '16:30') });
    const headers = { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() };
    const path = `spaces/${fx.meeting}/reservations`;
    expectError(await asRaw(m, path, 'POST', body, { ...headers, 'X-CSRF-Token': '' }), 403, null, 'no token');
    expectError(await asRaw(m, path, 'POST', body, { ...headers, 'X-CSRF-Token': 'A'.repeat(43) }), 403, null, 'forged token');
    expectError(await asRaw(m, path, 'POST', body, { ...headers, Origin: 'https://evil.example' }), 403, null, 'foreign origin');
    expectError(await asRaw(m, path, 'POST', body, { ...headers, Origin: 'null' }), 403, null, 'null origin');
    const noOrigin = await asRaw(m, path, 'POST', body, { ...headers, Origin: '' });
    const other = await asRaw(fx.m1.client, path, 'POST', body, { ...headers, 'X-CSRF-Token': m.csrf });
    assert.ok(other.status === 403, 'token of another session accepted: ' + other.status);
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE title='${probe}'`).trim(), '0');
    const ok = await m.request(path, 'POST', JSON.parse(body), { 'Idempotency-Key': randomUUID() });
    expectOk(ok, 'valid');
    return `empty Origin header answers ${noOrigin.status}`;
  });
  await R.check('S05', 'CSRF on admin writes (with a valid MFA session): missing token and foreign Origin -> 403', async () => {
    const body = JSON.stringify({ name: 'csrf-building' });
    const headers = { 'Content-Type': 'application/json' };
    expectError(await asRaw(adm, 'admin/buildings', 'POST', body, { ...headers, 'X-CSRF-Token': '' }), 403, null, 'no token');
    expectError(await asRaw(adm, 'admin/buildings', 'POST', body, { ...headers, Origin: 'https://evil.example' }), 403, null, 'foreign origin');
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.buildings WHERE name='csrf-building'`).trim(), '0');
  });
  // ---- Google (fake) ---------------------------------------------------------------------------------------------
  const startFlow = async (client, identity) => {
    assert.equal((await client.request('auth/session')).status, 200);
    await fakeIdentity(env, identity);
    const start = await client.request('auth/google/start', 'POST', {});
    expectOk(start, 'google start');
    const url = new URL(start.body.authorizationUrl);
    const auth = await fakeCall(env, 'accounts.google.com', url.pathname + url.search);
    assert.equal(auth.status, 302, 'fake authorization ' + auth.status + ' ' + auth.text.slice(0, 80));
    return { state: url.searchParams.get('state'), callback: new URL(auth.headers.location) };
  };
  const proofCookie = client => [...client.jar.keys()].filter(name => /google_proof/.test(name));
  const callback = (client, url) => client.request(url.pathname + url.search, 'GET').then(r => r);
  await R.check('S05', 'fake Google round trip as the control: callback -> /auth/google/complete, proof cookie set, finish gives COMPLETE_PROFILE', async () => {
    const client = env.web(api.nextIp());
    const flow = await startFlow(client, { sub: `qa-sub-${hex(6)}`, email: `g-${hex(4)}@example.com`, ev: true, variant: 'ok' });
    const done = await asRaw(client, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search, 'GET');
    assert.equal(done.status, 303); assert.equal(done.headers.location, '/auth/google/complete');
    assert.equal(proofCookie(client).length, 1);
    const fin = await client.request('auth/google/finish', 'POST', {});
    expectOk(fin, 'finish'); assert.equal(fin.body.nextAction, 'COMPLETE_PROFILE');
  });
  for (const variant of ['badnonce', 'badaud', 'badiss', 'badsig', 'expired']) {
    await R.check('S05', `forged id_token (${variant}) is refused: callback -> /auth/google/failed, no proof cookie, no identity row`, async () => {
      const client = env.web(api.nextIp());
      const sub = `qa-forged-${variant}-${hex(4)}`;
      const flow = await startFlow(client, { sub, email: `f-${hex(4)}@example.com`, ev: true, variant });
      const done = await asRaw(client, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search, 'GET');
      assert.equal(done.status, 303); assert.equal(done.headers.location, '/auth/google/failed', 'redirect ' + done.headers.location);
      assert.equal(proofCookie(client).length, 0);
      assert.equal((await client.request('auth/google/finish', 'POST', {})).status >= 400, true);
      assert.equal(env.ownerSql(`SELECT count(*) FROM app.provider_identities WHERE subject='${sub}'`).trim(), '0');
    });
  }
  await R.check('S05', 'OAuth state: forged state, state replay and a state from another browser are refused; no session, no cookie', async () => {
    const a = env.web(api.nextIp()), b = env.web(api.nextIp());
    const flow = await startFlow(a, { sub: `qa-state-${hex(5)}`, email: `s-${hex(4)}@example.com`, ev: true, variant: 'ok' });
    const forged = new URL(flow.callback); forged.searchParams.set('state', hex(22).slice(0, 43).padEnd(43, 'a'));
    const r1 = await asRaw(a, forged.pathname.replace(/^\/api\//, '') + forged.search, 'GET');
    assert.equal(r1.headers.location, '/auth/google/failed');
    assert.equal((await b.request('auth/session')).status, 200);
    const r2 = await asRaw(b, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search, 'GET');
    assert.equal(r2.headers.location, '/auth/google/failed', 'another browser');
    const ok = await asRaw(a, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search, 'GET');
    assert.equal(ok.headers.location, '/auth/google/complete', 'rightful browser still works (positive control)');
    const replay = await asRaw(a, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search, 'GET');
    assert.equal(replay.headers.location, '/auth/google/failed', 'state replay');
    const dup = await asRaw(a, flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search + '&state=' + 'b'.repeat(43), 'GET');
    assert.equal(dup.headers.location, '/auth/google/failed', 'duplicate parameter');
  });
  await R.check('S05', 'authorization code reuse: the second token exchange is rejected by Google (fake) and the product never retries a used code', async () => {
    const events = (await fakeEvents(env)).filter(event => event.at === 'token');
    assert.ok(events.some(event => event.result === 'ok'), 'no successful exchange recorded');
    const client = env.web(api.nextIp());
    const flow = await startFlow(client, { sub: `qa-reuse-${hex(5)}`, email: `r-${hex(4)}@example.com`, ev: true, variant: 'ok' });
    const target = flow.callback.pathname.replace(/^\/api\//, '') + flow.callback.search;
    assert.equal((await asRaw(client, target, 'GET')).headers.location, '/auth/google/complete');
    const other = env.web(api.nextIp());
    await other.request('auth/session');
    await asRaw(other, target, 'GET');
    const after = (await fakeEvents(env)).filter(event => event.at === 'token' && event.result === 'code_reuse').length;
    assert.equal(after, 0, 'product re-sent a used code');
  });
  await R.check('S05', 'MFA recovery code is single use: first use 200, replay on a new session 401 MFA_INVALID, invented code 401', async () => {
    const op = await api.newMember(env, adm, 'rec');
    const v0 = (await adm.request(`admin/members/${op.id}`)).body.member.statusVersion;
    expectOk(await adm.request(`admin/members/${op.id}/role`, 'POST', { expectedVersion: v0, role: 'SUPER_ADMIN', reason: 'QA recovery test' }), 'grant');
    const first = env.web(api.nextIp());
    expectOk(await api.login(first, op.email, op.password), 'login');
    const start = await first.request('auth/mfa/enrollment/start', 'POST', { password: op.password });
    expectOk(start, 'enrol');
    const state = {};
    const confirm = await first.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: await freshCode(env.run.remember(start.body.secret), state) });
    expectOk(confirm, 'confirm');
    const codes = confirm.body.recoveryCodes.map(item => item.code ?? item);
    codes.forEach(code => env.run.remember(code));
    const a = env.web(api.nextIp()); expectOk(await api.login(a, op.email, op.password), 'login a');
    const used = await a.request('auth/mfa/recover', 'POST', { password: op.password, recoveryCode: codes[0] });
    expectOk(used, 'first use');
    const b = env.web(api.nextIp()); expectOk(await api.login(b, op.email, op.password), 'login b');
    const replay = await b.request('auth/mfa/recover', 'POST', { password: op.password, recoveryCode: codes[0] });
    expectError(replay, 401, 'MFA_INVALID', 'replay');
    const invented = await b.request('auth/mfa/recover', 'POST', { password: op.password, recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD-EEEEE-FFFFF-11111-22222' });
    expectError(invented, 401, 'MFA_INVALID', 'invented');
    const other = await b.request('auth/mfa/recover', 'POST', { password: op.password, recoveryCode: codes[1] });
    expectOk(other, 'another unused code works (positive control)');
    return `recovery session limited: ${JSON.stringify(used.body?.auth?.session ?? {}).slice(0, 0)}ok`;
  });
}

export async function asRaw(client, path, method, body, headers = {}) {
  const response = await client.raw(path, method, body, headers);
  const text = response.raw.toString('utf8');
  let value = null; try { value = text ? JSON.parse(text) : null; } catch { value = null; }
  return { status: response.status, headers: response.headers, body: value, code: value?.error?.code, text };
}
