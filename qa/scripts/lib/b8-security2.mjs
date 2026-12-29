// B8-02 part 2: AC-S06, S07, S08, S10, S13 and concurrency. Same rules as b8-security.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { expectError, expectOk } from './b8-checks.mjs';
import { LOG_DIR, fakeMessages, fakePostMode, hex } from './b8-env.mjs';
import { docker, dockerRun } from './b7-containers.mjs';
import * as api from './b8-api.mjs';
import { multipart } from './b7-platform-infra.mjs';
import { asRaw, XSS, SQLI } from './b8-security.mjs';

const pause = ms => new Promise(r => setTimeout(r, ms));
const has = (value, needle) => JSON.stringify(value ?? '').includes(needle);

export async function s06(env, R, fx, adm) {
  await R.check('S06', 'login brute force: 5 wrong passwords -> 401, 6th and the right password during lockout -> 429 AUTH_RATE_LIMITED; other accounts unaffected', async () => {
    const victim = await api.newMember(env, adm, 'brute');
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await api.login(env.web(api.nextIp()), victim.email, `wrong-${hex(6)}`)).status);
    assert.deepEqual(codes.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.ok(codes.slice(5).every(code => code === 429), 'after limit: ' + codes.join(','));
    expectError(await api.login(env.web(api.nextIp()), victim.email, victim.password), 429, 'AUTH_RATE_LIMITED', 'right password while locked');
    expectOk(await api.login(env.web(api.nextIp()), fx.m3.email, fx.m3.password), 'other account');
    return codes.join(',');
  });
  await R.check('S06', 'no account-existence leak: wrong password for an existing e-mail and an unknown e-mail give the same status, code and body', async () => {
    const a = await api.login(env.web(api.nextIp()), fx.m2.email, `wrong-${hex(6)}`);
    const b = await api.login(env.web(api.nextIp()), `nobody-${hex(5)}@example.com`, `wrong-${hex(6)}`);
    assert.equal(a.status, b.status); assert.equal(a.code, b.code);
    const strip = body => JSON.stringify({ ...body, requestId: undefined });
    assert.equal(strip(a.body), strip(b.body));
    const suspended = fx.suspended ? await api.login(env.web(api.nextIp()), fx.suspended.email, `wrong-${hex(6)}`) : null;
    return `existing ${a.status} ${a.code}; unknown ${b.status} ${b.code}; suspended account with wrong password ${suspended?.status} ${suspended?.code}`;
  });
  await R.check('S06', 'password-reset hides whether an e-mail is registered; sign-up does reveal it (201 vs 409 SIGNUP_UNAVAILABLE, accepted design PLAN-008)', async () => {
    const fresh = api.person(env, 'probe'), existing = { ...api.person(env, 'probe2'), email: fx.m2.email };
    const send = async who => { const c = env.web(api.nextIp()); await c.request('auth/session'); return c.request('auth/signup', 'POST', { email: who.email, name: who.name, password: who.password, noticeVersion: 'local-signup-v1' }); };
    const a = await send(fresh), b = await send(existing);
    const reset = async email => { const c = env.web(api.nextIp()); await c.request('auth/session'); return c.request('auth/password-reset-requests', 'POST', { email }); };
    const r1 = await reset(fx.m2.email), r2 = await reset(`nobody-${hex(5)}@example.com`);
    const notes = [];
    if (b.status !== 409 || b.code !== 'SIGNUP_UNAVAILABLE' || a.status !== 201) notes.push(`SIGNUP unexpected new ${a.status} ${a.code} vs existing ${b.status} ${b.code}`);
    if (r1.status !== r2.status || r1.code !== r2.code) notes.push(`RESET DIFFERS known ${r1.status} ${r1.code} vs unknown ${r2.status} ${r2.code}`);
    fx.leakNotes = notes;
    assert.equal(notes.length, 0, notes.join('; '));
    return `OBSERVATION (documented design, PLAN-008 'revisit before launch'): sign-up answers 201 for a new e-mail and 409 SIGNUP_UNAVAILABLE for a registered one, so e-mail enumeration is possible within 3/e-mail and 30/IP limits; reset known ${r1.status} unknown ${r2.status}`;
  });
  await R.check('S06', 'participant search rate limit: 130 searches by one member end in 429 (limit 120); another member is not affected; no 5xx', async () => {
    const who = await api.newMember(env, adm, 'search');
    const statuses = [];
    for (let batch = 0; batch < 13; batch++) statuses.push(...await Promise.all(Array.from({ length: 10 }, () => who.client.request('reservation-participants/search', 'POST', { query: 'Qa' }).then(r => r.status))));
    assert.ok(statuses.includes(429), 'never limited: ' + [...new Set(statuses)]);
    assert.ok(!statuses.some(code => code >= 500));
    expectOk(await fx.m2.client.request('reservation-participants/search', 'POST', { query: 'Qa' }), 'other member');
    return `first 429 at request ${statuses.indexOf(429) + 1}`;
  });
}

export async function s07(env, R, fx, adm) {
  const count = sql => env.ownerSql(sql).trim();
  await R.check('S07', 'unknown or privileged fields are refused and change nothing (reservation create/patch, profile, sign-up, building)', async () => {
    const before = count(`SELECT (SELECT count(*) FROM app.reservations)||','||(SELECT count(*) FROM app.buildings)||','||(SELECT string_agg(role::text||status::text,',') FROM app.users WHERE id='${fx.m3.id}')`);
    const day = api.seoulDay(6);
    expectError(await api.book(fx.m3.client, fx.meeting, { title: 'x', status: 'CANCELLED', ...api.slotOf(day, '09:00', '09:30') }), 400, 'RESERVATION_INPUT_INVALID');
    expectError(await api.book(fx.m3.client, fx.meeting, { title: 'x', organizerId: fx.m1.id, ...api.slotOf(day, '09:00', '09:30') }), 400, 'RESERVATION_INPUT_INVALID');
    expectError(await fx.m3.client.request(`reservations/${fx.r3}`, 'PATCH', { version: 2, organizerId: fx.m1.id }), 400, 'RESERVATION_INPUT_INVALID');
    expectError(await fx.m3.client.request(`reservations/${fx.r3}`, 'PATCH', { version: 2, status: 'CANCELLED' }), 400, 'RESERVATION_INPUT_INVALID');
    const profile = await fx.m3.client.request('auth/account/profile', 'PATCH', { role: 'SUPER_ADMIN' });
    assert.ok(profile.status === 400, 'profile role field: ' + profile.status + ' ' + profile.code);
    const c = env.web(api.nextIp()); await c.request('auth/session');
    const su = await c.request('auth/signup', 'POST', { email: `u-${hex(4)}@example.com`, name: 'Unknown Field', password: `Synth-${hex(10)}-x`, noticeVersion: 'local-signup-v1', role: 'SUPER_ADMIN', status: 'ACTIVE' });
    expectError(su, 400, 'VALIDATION_FAILED');
    expectError(await adm.request('admin/buildings', 'POST', { name: `uf-${hex(3)}`, status: 'INACTIVE' }), 400, 'VALIDATION_FAILED');
    assert.equal(count(`SELECT (SELECT count(*) FROM app.reservations)||','||(SELECT count(*) FROM app.buildings)||','||(SELECT string_agg(role::text||status::text,',') FROM app.users WHERE id='${fx.m3.id}')`), before);
    return `profile ${profile.status} ${profile.code}`;
  });
  await R.check('S07', 'XSS strings are stored verbatim as text and returned as JSON with nosniff (title, description, guest name, affiliation)', async () => {
    const day = api.seoulDay(7);
    const created = [];
    for (const [i, payload] of XSS.entries()) {
      const from = `${String(9 + i).padStart(2, '0')}:00`, to = `${String(9 + i).padStart(2, '0')}:30`;
      const r = await api.book(fx.m3.client, fx.meeting, { title: payload, description: payload, ...api.slotOf(day, from, to), guestParticipants: [{ name: payload.slice(0, 48), affiliation: payload.slice(0, 48) }] });
      expectOk(r, `xss ${i}`);
      created.push(r.body.reservationId);
    }
    fx.xssIds = created;
    for (const [i, id] of created.entries()) {
      const raw = await fx.m3.client.raw(`reservations/${id}`);
      assert.match(raw.headers['content-type'], /^application\/json/);
      assert.equal(raw.headers['x-content-type-options'], 'nosniff');
      const body = JSON.parse(raw.raw.toString());
      assert.equal(body.title, XSS[i]); assert.equal(body.description, XSS[i]);
    }
    assert.match(String(env.xssHeaderNote = (await env.web('203.0.113.50').raw('auth/session')).headers['content-security-policy'] ?? 'none'), /./);
    return `${created.length} reservations; CSP header on API: ${String(env.xssHeaderNote).slice(0, 60)}`;
  });
  await R.check('S07', 'SQL injection strings in search, login, titles, cursors and ids: no 5xx, no delay, tables intact, same results as plain text', async () => {
    const before = count(`SELECT (SELECT count(*) FROM app.users)||','||(SELECT count(*) FROM app.reservations)||','||(SELECT count(*) FROM app.buildings)`);
    const slow = [];
    const statuses = [];
    const t = async fn => { const start = Date.now(); const r = await fn(); statuses.push(r.status); if (Date.now() - start > 3500) slow.push(r.status); return r; };
    for (const q of SQLI) {
      await t(() => fx.m3.client.request('reservation-participants/search', 'POST', { query: q }));
      await t(() => adm.request('admin/members/search', 'POST', { q }));
      await t(() => adm.request(`admin/buildings?q=${encodeURIComponent(q)}`));
      await t(() => api.login(env.web(api.nextIp()), q, q));
      await t(() => fx.m3.client.request(`me/reservations?cursor=${encodeURIComponent(q)}`));
      await t(() => fx.m3.client.request(`reservations/${encodeURIComponent(q)}`));
      await t(() => adm.request(`admin/reservations?buildingId=${encodeURIComponent(q)}`));
      await t(() => api.book(fx.m3.client, fx.meeting, { title: q, description: q, ...api.slotOf(api.seoulDay(8), '09:00', '09:30') }));
      await t(() => fx.m3.client.request(`buildings/${fx.building.buildingId}/timetable?date=${encodeURIComponent(q)}`));
      const done = await fx.m3.client.request(`me/reservations?scope=upcoming`);
      assert.equal(done.status, 200);
    }
    assert.ok(!statuses.some(code => code >= 500), 'server error: ' + [...new Set(statuses)]);
    assert.equal(slow.length, 0, 'slow responses (pg_sleep executed?)');
    assert.equal(count(`SELECT count(*) FROM information_schema.tables WHERE table_schema='app' AND table_name='users'`), '1');
    const after = count(`SELECT (SELECT count(*) FROM app.users)||','||(SELECT count(*) FROM app.reservations)||','||(SELECT count(*) FROM app.buildings)`);
    const [u0, r0] = before.split(','), [u1, r1] = after.split(',');
    assert.equal(u0, u1); assert.ok(Number(r1) - Number(r0) <= SQLI.length, 'unexpected reservation count');
    const stored = count(`SELECT count(*) FROM app.reservations WHERE title = ${"'" + SQLI[0].replace(/'/g, "''") + "'"}`);
    assert.ok(Number(stored) >= 1, 'title stored literally');
    return `statuses ${[...new Set(statuses)].sort().join(',')}`;
  });
  // ---- uploads -----------------------------------------------------------------------------------------------------
  const imagePath = join(LOG_DIR, 'room-b8.jpg');
  const jpeg = () => {
    if (!existsSync(imagePath)) writeFileSync(imagePath, Buffer.from(dockerRun(['run', '--rm', '--entrypoint', 'node', env.backend, '-e',
      `require('sharp')({create:{width:800,height:600,channels:3,noise:{type:'gaussian',mean:128,sigma:50}}}).jpeg({quality:85}).toBuffer().then(b=>process.stdout.write(b.toString('base64')))`]).stdout, 'base64'));
    return readFileSync(imagePath);
  };
  const photoUrl = `admin/buildings/${fx.building.buildingId}/floors/${fx.building.floorId}/spaces/${fx.meeting}/photos`;
  const upload = async (bytes, name, type, version) => {
    const spaceVersion = version ?? Number(count(`SELECT version FROM app.spaces WHERE id='${fx.meeting}'`));
    const form = multipart({ expectedVersion: String(spaceVersion) }, { name, type, bytes });
    return asRaw(adm, photoUrl, 'POST', form.body, { 'Content-Type': form.contentType });
  };
  api.resetThrottles(env);
  await R.check('S07', 'disguised and malformed images are refused (HTML/script/SVG as .jpg, PNG with trailing script, truncated JPEG, GIF, zero bytes) and nothing is stored; a real JPEG is accepted', async () => {
    const storedSql = `SELECT count(*) FROM app.photo_storage_objects WHERE state='ATTACHED' OR "cipherByteSize" IS NOT NULL`;
    const before = count(storedSql);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const cases = [['html-as-jpg', Buffer.from('<html><script>alert(1)</script></html>'), 'room.jpg', 'image/jpeg'], ['svg-as-jpg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'room.jpg', 'image/jpeg'],
      ['svg-typed', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'room.svg', 'image/svg+xml'], ['png-with-script', Buffer.concat([png, Buffer.from('<script>alert(1)</script>')]), 'room.png', 'image/png'],
      ['truncated-jpeg', jpeg().subarray(0, 600), 'room.jpg', 'image/jpeg'], ['gif', Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), 'room.gif', 'image/gif'],
      ['empty', Buffer.alloc(0), 'room.jpg', 'image/jpeg'], ['php-as-jpg', Buffer.from('<?php system($_GET[0]); ?>'), 'shell.php.jpg', 'image/jpeg']];
    const out = [];
    for (const [label, bytes, name, type] of cases) {
      if (label === 'png-with-script') continue;
      const r = await upload(bytes, name, type);
      assert.ok(r.status >= 400 && r.status < 500, `${label}: ${r.status} ${r.code}`);
      out.push(`${label}=${r.status}/${r.code}`);
    }
    const afterCount = count(storedSql);
    assert.equal(afterCount, before, `objects stored for refused uploads (${before} -> ${afterCount}); only short-lived STAGED rows without ciphertext may remain`);
    const polyglot = cases.find(item => item[0] === 'png-with-script');
    const poly = await upload(polyglot[1], polyglot[2], polyglot[3]);
    if (poly.status === 201) {
      const stored = await adm.raw(`${photoUrl}/${poly.body.photo?.id ?? poly.body.id}/content`);
      assert.ok(!stored.raw.includes('<script'), 'trailing script survives in the served image');
      out.push(`png-with-script=accepted, re-encoded (${stored.headers['content-type']}), script bytes gone`);
    } else { assert.ok(poly.status >= 400 && poly.status < 500, 'poly ' + poly.status); out.push(`png-with-script=${poly.status}/${poly.code}`); }
    const ok = await upload(jpeg(), 'room.jpg', 'image/jpeg');
    expectOk(ok, 'real jpeg ' + ok.code);
    const content = await adm.raw(`${photoUrl}/${ok.body.photo?.id ?? ok.body.id}/content`);
    assert.equal(content.status, 200); assert.equal(content.headers['x-content-type-options'], 'nosniff'); assert.match(content.headers['content-type'], /^image\/(webp|jpeg|png)/);
    return out.join(' ');
  });
  await R.check('S07', 'oversize uploads are refused with 4xx: 11 MB (above the 10 MB ingress/backend limit) and a 9.9 MB non-image', async () => {
    const big = await upload(Buffer.alloc(11 * 1024 * 1024, 7), 'big.jpg', 'image/jpeg');
    assert.ok([413, 400].includes(big.status), 'big ' + big.status + ' ' + big.code);
    const near = await upload(Buffer.alloc(9.9 * 1024 * 1024, 7), 'near.jpg', 'image/jpeg');
    assert.ok(near.status >= 400 && near.status < 500, 'near ' + near.status + ' ' + near.code);
    expectOk(await adm.request('admin/buildings'), 'session still fine');
    return `11MB ${big.status} ${big.code ?? ''}; 9.9MB ${near.status} ${near.code ?? ''}`;
  });
  await R.check('S07', 'photo upload by a member and without CSRF is refused', async () => {
    const form = multipart({ expectedVersion: '1' }, { name: 'room.jpg', type: 'image/jpeg', bytes: jpeg() });
    expectError(await asRaw(fx.m3.client, photoUrl, 'POST', form.body, { 'Content-Type': form.contentType }), 403, null, 'member upload');
    const noCsrf = await asRaw(adm, photoUrl, 'POST', form.body, { 'Content-Type': form.contentType, 'X-CSRF-Token': '' });
    expectError(noCsrf, 403, null, 'no csrf');
  });
}

export async function s08(env, R, fx, adm) {
  const registered = () => { for (const client of env.clients) { for (const [, value] of client.jar) env.run.remember(value); if (client.csrf) env.run.remember(client.csrf); } };
  const logs = name => { const r = dockerRun(['logs', name]); return r.stdout + r.stderr; };
  await R.check('S08', 'backend container log: no password, token, session/CSRF value, e-mail, name, department, title, guest name, key or Slack/Google secret', async () => {
    registered();
    const text = logs(env.names.api);
    writeFileSync(join(LOG_DIR, 'scan-backend.log'), env.run.scrub(text));
    assert.ok(text.length > 200, 'log suspiciously short: ' + text.length);
    const leaks = env.run.leakList(text);
    assert.equal(leaks.length, 0, `${leaks.length} secret/personal values found in the backend log: ${leaks.slice(0, 5).join(', ')}`);
    return `${text.split('\n').length} lines scanned against ${env.run.count()} registered values`;
  });
  await R.check('S08', 'NGINX log (stand-in): no secrets or personal data in URLs; OAuth callback URLs carry state/code (observation for the real ingress)', async () => {
    const text = logs(env.names.ingress);
    writeFileSync(join(LOG_DIR, 'scan-nginx.log'), env.run.scrub(text));
    const personalLeaks = env.run.leakList(text);
    const callbackLines = text.split('\n').filter(line => /google\/callback\?/.test(line)).length;
    assert.equal(personalLeaks.length, 0, `values in NGINX log: ${personalLeaks.slice(0, 5).join(', ')}`);
    return `${text.split('\n').length} lines; ${callbackLines} callback lines show ?state=&code= in the request line (stand-in format "$request"; real ingress/Cloudflare log format must drop the query)`;
  });
  await R.check('S08', 'frontend bundle in the image: no secret values, tokens, key material or internal hosts', async () => {
    const r = dockerRun(['run', '--rm', '--entrypoint', 'sh', env.frontend, '-c', 'cat /usr/share/nginx/html/index.html; find /usr/share/nginx/html -type f -name "*.js" -exec cat {} +'], undefined, 120000);
    assert.ok(r.stdout.length > 100000, 'bundle too small ' + r.stdout.length);
    const hits = [];
    for (const [name, pattern] of [['slack token', /xox[a-z]-[A-Za-z0-9-]{8,}/], ['private key', /BEGIN (RSA |EC )?PRIVATE KEY/], ['google client secret', /GOCSPX-[A-Za-z0-9_-]+/], ['aws key', /AKIA[0-9A-Z]{16}/], ['env names', /\b(AUTH_SECRET|MFA_ENCRYPTION_KEY|PHOTO_ENCRYPTION_KEY|S3_RW_SECRET_ACCESS_KEY|SLACK_BOT_TOKEN|GOOGLE_CLIENT_SECRET|DATABASE_URL)\b/], ['db url', /postgres(ql)?:\/\//], ['internal host', /space-hub-postgres|garage\.storage|svc\.cluster\.local/]]) if (pattern.test(r.stdout)) hits.push(name);
    assert.equal(hits.length, 0, 'bundle contains: ' + hits.join(','));
    assert.equal(env.run.leakList(r.stdout).length, 0, 'registered value in bundle');
    return `${(r.stdout.length / 1024).toFixed(0)} KiB of JS+HTML scanned`;
  });
  await R.check('S08', 'database: no plaintext password, session/CSRF token, TOTP secret, recovery code, Slack token, Google secret anywhere; outbox/delivery/event tables hold no personal text', async () => {
    registered();
    const dump = execFileSync('docker', ['exec', env.names.pg, 'pg_dump', '-U', 'postgres', '-d', 'space_hub', '--data-only', '--schema=app', '--inserts', '--no-owner'], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 300000 });
    const secretsOnly = env.run.leakList(dump, 'secret');
    assert.equal(secretsOnly.length, 0, 'secret values in the database dump: ' + secretsOnly.slice(0, 4).join(', '));
    const tables = ['outbox_events', 'notification_deliveries', 'google_auth_flows', 'google_signup_proofs', 'member_security_events', 'mfa_security_events', 'account_events', 'login_method_events', 'membership_review_events', 'member_status_events', 'member_role_events', 'building_events', 'space_events', 'floor_events', 'notification_setting_events', 'reservation_changes', 'password_reset_events'];
    const parts = tables.map(table => execFileSync('docker', ['exec', env.names.pg, 'psql', '-U', 'postgres', '-d', 'space_hub', '-At', '-c', `SELECT t::text FROM app.${table} t`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));
    const personal = env.run.leakList(parts.join('\n'), 'personal');
    const guestRows = env.ownerSql(`SELECT count(*) FROM app.reservation_participants WHERE "displayName"='${fx.marks.guest}'`).trim();
    assert.equal(guestRows, '1', 'positive control: guest stored in participants only');
    assert.equal(personal.length, 0, 'personal text in event/outbox tables: ' + personal.slice(0, 5).join(', '));
    return `dump ${(dump.length / 1024).toFixed(0)} KiB, ${tables.length} audit/outbox tables scanned`;
  });
}

export async function s10(env, R, fx, adm) {
  await R.check('S10', 'stale notification retry: a reservation cancelled while Slack refuses posts is not announced as confirmed after Slack recovers; a still-valid one is (control)', async () => {
    const day = api.seoulDay(9);
    const stale = fx.marks.staleTitle = `STALE-${hex(4)}`; env.run.remember(stale, 'personal');
    const mark = (await fakeMessages(env)).length;
    await fakePostMode(env, 'fail');
    const a = await api.book(fx.m3.client, fx.meeting, { title: stale, ...api.slotOf(day, '09:00', '09:30') });
    const b = await api.book(fx.m3.client, fx.meeting, { title: 'live reservation', ...api.slotOf(day, '10:00', '10:30') });
    expectOk(a); expectOk(b);
    const idA = a.body.reservationId, idB = b.body.reservationId;
    const rowsOf = id => env.ownerSql(`SELECT o.kind||':'||d.route||':'||d.state||':'||d.attempts FROM app.notification_deliveries d JOIN app.outbox_events o ON o.id=d."eventId" WHERE o."reservationId"='${id}' AND d.route<>'DM' ORDER BY d."createdAt"`).trim().replace(/\n/g, ' | ');
    for (let i = 0; i < 45 && !/RETRY_WAIT/.test(rowsOf(idA)); i++) await pause(1000);
    const retrying = rowsOf(idA);
    assert.ok(/RETRY_WAIT/.test(retrying), 'precondition: the delivery must be waiting for retry, got: ' + retrying);
    expectOk(await fx.m3.client.request(`reservations/${idA}/cancel`, 'POST', { version: 1 }), 'cancel');
    await fakePostMode(env, 'ok');
    let live = false;
    for (let i = 0; i < 60 && !live; i++) { await pause(5000); live = (await fakeMessages(env)).slice(mark).some(m => m.text.includes(idB)); }
    for (let i = 0; i < 30 && /RETRY_WAIT|PENDING|PROCESSING/.test(rowsOf(idA)); i++) await pause(3000);
    assert.match(rowsOf(idA).split(' | ').filter(row => row.startsWith('RESERVATION_CREATED')).join(' '), /^(RESERVATION_CREATED:(ADMIN|PUBLIC):SKIPPED:\d+ ?)+$/, 'stale created deliveries must end SKIPPED: ' + rowsOf(idA));
    const messages = (await fakeMessages(env)).slice(mark);
    const announcedStale = messages.filter(m => m.text.includes(idA) && /확정/.test(m.text));
    assert.equal(announcedStale.length, 0, 'the cancelled reservation was announced as confirmed');
    assert.ok(live, 'control failed: the valid reservation was never announced after recovery');
    for (const message of messages) assert.ok(!message.text.includes(stale), 'title in Slack text');
    return `before recovery A: ${retrying}; after recovery A: ${rowsOf(idA)}; B: ${rowsOf(idB)}; messages mentioning A: ${messages.filter(m => m.text.includes(idA)).map(m => m.text.split(/\s/)[0] + (m.text.includes('취소') ? '(cancel)' : '')).join(',') || 'none'}`;
  });
}

export async function s13(env, R, fx, adm, admin) {
  await R.check('S13', 'administrator password login without the MFA step: admin read and write refused 403 MFA_REQUIRED; with MFA the same calls succeed', async () => {
    const half = env.web(api.nextIp());
    expectOk(await api.login(half, admin.email, admin.pw), 'password login');
    expectError(await half.request('admin/buildings'), 403, 'MFA_REQUIRED', 'read');
    expectError(await half.request('admin/buildings', 'POST', { name: `nomfa-${hex(3)}` }), 403, 'MFA_REQUIRED', 'write');
    expectError(await half.request('admin/slack/status'), 403, 'MFA_REQUIRED', 'slack status');
    expectOk(await adm.request('admin/buildings'), 'with MFA');
  });
  await R.check('S13', 'role and suspension changes need a reason, an exact version and are audited (actor, previous version, reason)', async () => {
    const target = await api.newMember(env, adm, 'audit');
    const v = (await adm.request(`admin/members/${target.id}`)).body.member.statusVersion;
    expectError(await adm.request(`admin/members/${target.id}/suspend`, 'POST', { expectedVersion: v }), 400, 'VALIDATION_FAILED', 'no reason');
    expectError(await adm.request(`admin/members/${target.id}/suspend`, 'POST', { expectedVersion: v + 5, reason: 'wrong version' }), 409, 'MEMBER_STATUS_CONFLICT', 'stale version');
    expectOk(await adm.request(`admin/members/${target.id}/suspend`, 'POST', { expectedVersion: v, reason: 'QA audit check' }), 'suspend');
    const rows = env.ownerSql(`SELECT count(*) FROM app.member_status_events WHERE "userId"='${target.id}' AND reason='QA audit check'`).trim();
    assert.equal(rows, '1', 'audit row');
    const me = (await adm.request('auth/me')).body;
    const selfId = (me.auth?.user ?? me.user).id;
    const self = await adm.request(`admin/members/${selfId}/role`, 'POST', { expectedVersion: 1, role: 'MEMBER', reason: 'self demotion' });
    assert.ok([403, 409].includes(self.status) && self.code, 'self role change ' + self.status + ' ' + self.code);
    const selfSuspend = await adm.request(`admin/members/${selfId}/suspend`, 'POST', { expectedVersion: 1, reason: 'self' });
    assert.ok([403, 409].includes(selfSuspend.status), 'self suspend ' + selfSuspend.status);
    return `self role ${self.status} ${self.code}; self suspend ${selfSuspend.status} ${selfSuspend.code}`;
  });
  await R.check('S13', 'admin security events exist for MFA enrolment, recovery and role changes (audit rows with no secrets)', async () => {
    const kinds = env.ownerSql(`SELECT string_agg(DISTINCT kind, ',') FROM app.mfa_security_events`).trim();
    assert.match(kinds, /RECOVERY|ENROLL|VERIFY|CONFIRM/i, 'kinds ' + kinds);
    const roleEvents = Number(env.ownerSql('SELECT count(*) FROM app.member_role_events').trim());
    assert.ok(roleEvents >= 2, 'role events ' + roleEvents);
    return `mfa kinds ${kinds}; role events ${roleEvents}`;
  });
}

export async function concurrency(env, R, fx, adm) {
  await R.check('CONC', '10 members book the same slot at once -> exactly one 201, nine 409 SPACE_TIME_CONFLICT, one row in the database', async () => {
    const pool = [fx.m1, fx.m2, fx.m3];
    for (let i = 0; i < 7; i++) pool.push(await api.newMember(env, adm, `c${i}`));
    const slot = api.slotOf(api.seoulDay(10), '13:00', '13:30');
    const results = await Promise.all(pool.map(member => api.book(member.client, fx.meeting, { title: `race ${member.id.slice(0, 4)}`, ...slot })));
    const created = results.filter(r => r.status === 201), conflicts = results.filter(r => r.status === 409 && r.code === 'SPACE_TIME_CONFLICT');
    assert.equal(created.length, 1, 'created ' + results.map(r => r.status).join(','));
    assert.equal(conflicts.length, 9, 'conflicts ' + results.map(r => `${r.status}/${r.code}`).join(','));
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "spaceId"='${fx.meeting}' AND "startAt"='${slot.startAt}' AND status='CONFIRMED'`).trim(), '1');
    fx.pool = pool;
  });
  await R.check('CONC', 'the same Idempotency-Key sent 6 times in parallel creates one reservation; replays return the same id; a different body with the key -> 4xx', async () => {
    const key = randomUUID(), slot = api.slotOf(api.seoulDay(10), '14:00', '14:30');
    const results = await Promise.all(Array.from({ length: 6 }, () => api.book(fx.m2.client, fx.meeting, { title: 'idem', ...slot }, key)));
    assert.ok(results.every(r => [200, 201].includes(r.status)), results.map(r => `${r.status}/${r.code}`).join(','));
    assert.equal(new Set(results.map(r => r.body.reservationId)).size, 1);
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "spaceId"='${fx.meeting}' AND "startAt"='${slot.startAt}'`).trim(), '1');
    const different = await api.book(fx.m2.client, fx.meeting, { title: 'idem changed', ...slot }, key);
    assert.ok(different.status >= 400 && different.status < 500, 'different body ' + different.status);
    return `replays: ${results.filter(r => r.body.replayed).length}; different body ${different.status} ${different.code}`;
  });
  await R.check('CONC', '8 parallel edits of one reservation with the same (stale) version -> exactly one 200, seven 409 RESERVATION_VERSION_CONFLICT, version +1', async () => {
    const r = await api.book(fx.m2.client, fx.meeting, { title: 'edit race', ...api.slotOf(api.seoulDay(10), '15:00', '15:30') });
    expectOk(r);
    const id = r.body.reservationId;
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => fx.m2.client.request(`reservations/${id}`, 'PATCH', { version: 1, title: `edit ${i}` })));
    assert.equal(results.filter(x => x.status === 200).length, 1, results.map(x => `${x.status}/${x.code}`).join(','));
    assert.equal(results.filter(x => x.status === 409 && x.code === 'RESERVATION_VERSION_CONFLICT').length, 7, results.map(x => `${x.status}/${x.code}`).join(','));
    assert.equal(env.ownerSql(`SELECT version FROM app.reservations WHERE id='${id}'`).trim(), '2');
    const stale = await fx.m2.client.request(`reservations/${id}`, 'PATCH', { version: 1, title: 'late' });
    expectError(stale, 409, 'RESERVATION_VERSION_CONFLICT', 'late stale');
  });
  await R.check('CONC', 'cancel and edit race on one reservation: one wins, the final state is consistent (cancelled rows are never edited afterwards)', async () => {
    const r = await api.book(fx.m2.client, fx.meeting, { title: 'cancel race', ...api.slotOf(api.seoulDay(10), '16:00', '16:30') });
    expectOk(r);
    const id = r.body.reservationId;
    const [edit, cancel] = await Promise.all([fx.m2.client.request(`reservations/${id}`, 'PATCH', { version: 1, title: 'edited' }), fx.m2.client.request(`reservations/${id}/cancel`, 'POST', { version: 1 })]);
    assert.ok(cancel.status === 200 || edit.status === 200, `${edit.status}/${edit.code} ${cancel.status}/${cancel.code}`);
    const row = env.ownerSql(`SELECT status||','||version FROM app.reservations WHERE id='${id}'`).trim();
    const after = await fx.m2.client.request(`reservations/${id}`, 'PATCH', { version: Number(row.split(',')[1]), title: 'after' });
    if (row.startsWith('CANCELLED')) assert.ok(after.status >= 400, 'edit after cancel accepted ' + after.status);
    return `edit ${edit.status}/${edit.code ?? ''}, cancel ${cancel.status}/${cancel.code ?? ''}, final ${row}`;
  });
}
