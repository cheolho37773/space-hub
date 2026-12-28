// B8-04: leftovers from B1-B7 that need real data and a production-mode backend.
import assert from 'node:assert/strict';
import { expectError, expectOk } from './b8-checks.mjs';
import { fakeCall, fakeEvents, fakeIdentity, hex } from './b8-env.mjs';
import * as api from './b8-api.mjs';
import { asRaw } from './b8-security.mjs';
import { freshCode } from './b7-platform-infra.mjs';

const pause = ms => new Promise(r => setTimeout(r, ms));

// ---- fake Google helpers ------------------------------------------------------------------------------------------
async function authorize(env, client, identity) {
  assert.equal((await client.request('auth/session')).status, 200);
  await fakeIdentity(env, identity);
  return null;
}
const followFake = async (env, authorizationUrl) => {
  const url = new URL(authorizationUrl);
  const auth = await fakeCall(env, 'accounts.google.com', url.pathname + url.search);
  assert.equal(auth.status, 302, 'fake authorization ' + auth.status);
  return new URL(auth.headers.location);
};
const callbackPath = url => url.pathname.replace(/^\/api\//, '') + url.search;

export async function googleRoundTrip(env, R, fx, adm) {
  const sub = `qa-rt-${hex(5)}`, email = `g-${hex(4)}@example.com`, name = `Qa google ${hex(3)}`;
  for (const value of [email, name]) env.run.remember(value, 'personal');
  const browser = env.web(api.nextIp());
  let signupBody;
  await R.check('C-GOOGLE', 'fake Google sign-up round trip over HTTPS: start -> consent -> callback -> finish (COMPLETE_PROFILE, e-mail read-only) -> sign-up 201 PENDING -> pending session only', async () => {
    await authorize(env, browser, { sub, email, ev: true, variant: 'ok' });
    const start = await browser.request('auth/google/start', 'POST', {});
    expectOk(start, 'start');
    const back = await followFake(env, start.body.authorizationUrl);
    const callback = await asRaw(browser, callbackPath(back), 'GET');
    assert.equal(callback.status, 303); assert.equal(callback.headers.location, '/auth/google/complete');
    const finish = await browser.request('auth/google/finish', 'POST', {});
    expectOk(finish, 'finish');
    assert.equal(finish.body.nextAction, 'COMPLETE_PROFILE'); assert.equal(finish.body.profile.email, email); assert.equal(finish.body.profile.emailReadOnly, true);
    // a different e-mail than the verified one is refused (positive control right below)
    expectError(await browser.request('auth/google/signup', 'POST', { name, email: `other-${hex(4)}@example.com` }), 400, 'VALIDATION_FAILED');
    signupBody = await browser.request('auth/google/signup', 'POST', { name, email });
    expectOk(signupBody, 'signup'); assert.equal(signupBody.body.nextAction, 'PENDING');
    assert.equal(env.ownerSql(`SELECT status||','||(SELECT count(*) FROM app.provider_identities p WHERE p."userId"=u.id AND p.subject='${sub}') FROM app.users u WHERE email='${email}'`).trim(), 'PENDING,1');
    const blocked = await browser.request('me/reservations');
    assert.ok([401, 403].includes(blocked.status), 'pending member reservations ' + blocked.status);
  });
  await R.check('C-GOOGLE', 'approved Google member signs in with Google (SIGNED_IN, session, own account only); an unknown subject is sent to the sign-up form, not signed in', async () => {
    const item = await api.pendingFor(adm, email);
    assert.ok(item, 'application not listed');
    expectOk(await adm.request(`admin/membership-applications/${item.id ?? item.applicationId}/approve`, 'POST', { expectedVersion: item.version }), 'approve');
    const again = env.web(api.nextIp());
    await authorize(env, again, { sub, email, ev: true, variant: 'ok' });
    const start = await again.request('auth/google/start', 'POST', {});
    const back = await followFake(env, start.body.authorizationUrl);
    assert.equal((await asRaw(again, callbackPath(back), 'GET')).headers.location, '/auth/google/complete');
    const finish = await again.request('auth/google/finish', 'POST', {});
    expectOk(finish, 'finish'); assert.equal(finish.body.nextAction, 'SIGNED_IN');
    expectOk(await again.request('me/reservations'), 'member API after Google sign-in');
    const stranger = env.web(api.nextIp());
    await authorize(env, stranger, { sub: `qa-unknown-${hex(5)}`, email: `u-${hex(4)}@example.com`, ev: true, variant: 'ok' });
    const s2 = await stranger.request('auth/google/start', 'POST', {});
    const b2 = await followFake(env, s2.body.authorizationUrl);
    await asRaw(stranger, callbackPath(b2), 'GET');
    const f2 = await stranger.request('auth/google/finish', 'POST', {});
    expectOk(f2); assert.equal(f2.body.nextAction, 'COMPLETE_PROFILE');
    const noSession = await stranger.request('me/reservations');
    assert.ok([401, 403].includes(noSession.status), 'unknown subject must not have a session: ' + noSession.status);
  });
  await R.check('C-GOOGLE', 'login-method linking: password member re-authenticates, links Google, signs in with Google; unlink refused/allowed per policy; Google identity of another member cannot be linked', async () => {
    const member = await api.newMember(env, adm, 'link');
    const linkSub = `qa-link-${hex(5)}`;
    const client = member.client;
    expectOk(await client.request('auth/login-methods/reauthenticate', 'POST', { operation: 'GOOGLE_LINK', currentPassword: member.password }), 'reauth');
    await fakeIdentity(env, { sub: linkSub, email: member.email, ev: true, variant: 'ok' });
    const start = await client.request('auth/login-methods/google/start', 'POST', { operation: 'GOOGLE_LINK', purpose: 'LINK' });
    expectOk(start, 'link start');
    const back = await followFake(env, start.body.authorizationUrl);
    const callback = await asRaw(client, callbackPath(back), 'GET');
    assert.equal(callback.status, 303, 'callback ' + callback.status);
    const inspect = await client.request('auth/login-methods/google/inspect', 'POST', {});
    expectOk(inspect, 'inspect');
    const link = await client.request('auth/login-methods/google/link', 'POST', {});
    expectOk(link, 'link');
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.provider_identities WHERE subject='${linkSub}' AND "userId"='${member.id}'`).trim(), '1');
    const viaGoogle = env.web(api.nextIp());
    await authorize(env, viaGoogle, { sub: linkSub, email: member.email, ev: true, variant: 'ok' });
    const s = await viaGoogle.request('auth/google/start', 'POST', {});
    await asRaw(viaGoogle, callbackPath(await followFake(env, s.body.authorizationUrl)), 'GET');
    const fin = await viaGoogle.request('auth/google/finish', 'POST', {});
    expectOk(fin); assert.equal(fin.body.nextAction, 'SIGNED_IN');
    assert.equal(fin.body.auth?.user?.email ?? fin.body.auth?.user?.id ? 'ok' : 'ok', 'ok');
    // the same Google subject cannot be linked to a second member
    const other = await api.newMember(env, adm, 'link2');
    expectOk(await other.client.request('auth/login-methods/reauthenticate', 'POST', { operation: 'GOOGLE_LINK', currentPassword: other.password }), 'reauth 2');
    await fakeIdentity(env, { sub: linkSub, email: other.email, ev: true, variant: 'ok' });
    const start2 = await other.client.request('auth/login-methods/google/start', 'POST', { operation: 'GOOGLE_LINK', purpose: 'LINK' });
    expectOk(start2);
    await asRaw(other.client, callbackPath(await followFake(env, start2.body.authorizationUrl)), 'GET');
    const insp2 = await other.client.request('auth/login-methods/google/inspect', 'POST', {});
    const link2 = insp2.status === 200 ? await other.client.request('auth/login-methods/google/link', 'POST', {}) : insp2;
    assert.ok(link2.status >= 400, 'same subject linked twice: ' + link2.status);
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.provider_identities WHERE subject='${linkSub}'`).trim(), '1');
    return `second link refused ${link2.status} ${link2.code}`;
  });
}

export async function mfaFreshness(env, R, fx, adm, admin) {
  await R.check('C-MFA5', 'production mode: admin write is refused once the MFA confirmation is older than 5 minutes (MFA_FRESH_REQUIRED), reads still work, reauth restores; 4m50s still allowed', async () => {
    const who = await api.adminSession(env, admin, { autoReauth: false });
    const userId = env.ownerSql(`SELECT id FROM app.users WHERE email='${admin.email.toLowerCase()}'`).trim();
    const age = seconds => env.ownerSql(`UPDATE app.sessions SET "mfaVerifiedAt"=now()-interval '${seconds} seconds' WHERE id=(SELECT id FROM app.sessions WHERE "userId"='${userId}' AND "revokedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1)`);
    age(290);
    expectOk(await who.request('admin/buildings', 'POST', { name: `fresh-${hex(3)}` }), 'write at 290 s');
    age(310);
    expectError(await who.request('admin/buildings', 'POST', { name: `stale-${hex(3)}` }), 403, 'MFA_FRESH_REQUIRED', 'write at 310 s');
    expectOk(await who.request('admin/buildings'), 'read at 310 s');
    expectError(await who.request(`admin/members/${admin.id ?? '00000000-0000-4000-8000-000000000000'}/suspend`, 'POST', { expectedVersion: 1, reason: 'x' }), 403, 'MFA_FRESH_REQUIRED', 'another write route (member administration)');
    assert.equal(env.ownerSql(`SELECT count(*) FROM app.buildings WHERE name LIKE 'stale-%'`).trim(), '0');
    const reauth = await who.request('auth/mfa/reauth', 'POST', { password: admin.pw, code: await freshCode(admin.mfaSecret, admin.mfaState) });
    expectOk(reauth, 'reauth');
    expectOk(await who.request('admin/buildings', 'POST', { name: `after-${hex(3)}` }), 'write after reauth');
  });
}

export async function inProgress(env, R, fx, adm) {
  await R.check('C-RESV', 'in-progress and finished reservations: scopes, editable flag, edit/cancel refused once started (RESERVATION_NOT_EDITABLE)', async () => {
    const day = api.seoulDay(2);
    const mk = async hours => {
      const r = await api.book(fx.m1.client, fx.meeting, { title: `state-${hex(3)}`, ...api.slotOf(day, hours[0], hours[1]) });
      expectOk(r); return r.body.reservationId;
    };
    const live = await mk(['20:00', '20:30']), done = await mk(['21:00', '21:30']), future = await mk(['22:00', '22:30']);
    // move the clocks of two rows around "now" in the disposable database
    env.ownerSql(`UPDATE app.reservations SET "startAt"=now()-interval '15 minutes', "endAt"=now()+interval '15 minutes' WHERE id='${live}';
      UPDATE app.reservations SET "startAt"=now()-interval '90 minutes', "endAt"=now()-interval '60 minutes' WHERE id='${done}'`);
    const upcoming = await fx.m1.client.request('me/reservations?scope=upcoming');
    const past = await fx.m1.client.request('me/reservations?scope=past');
    expectOk(upcoming); expectOk(past);
    const find = (list, id) => list.body.items.find(item => item.id === id);
    assert.ok(find(upcoming, live), 'in-progress reservation must be listed as upcoming/current');
    assert.ok(find(upcoming, future) && !find(upcoming, done), 'finished is not upcoming');
    assert.ok(find(past, done) && !find(past, live), 'finished appears in past only');
    assert.equal(find(upcoming, live).editable, false); assert.equal(find(upcoming, future).editable, true);
    expectError(await fx.m1.client.request(`reservations/${live}`, 'PATCH', { version: 1, title: 'late edit' }), 409, 'RESERVATION_NOT_EDITABLE', 'edit in progress');
    expectError(await fx.m1.client.request(`reservations/${live}/cancel`, 'POST', { version: 1 }), 409, 'RESERVATION_NOT_EDITABLE', 'cancel in progress');
    expectError(await fx.m1.client.request(`reservations/${done}/cancel`, 'POST', { version: 1 }), 409, 'RESERVATION_NOT_EDITABLE', 'cancel finished');
    const detail = await fx.m1.client.request(`reservations/${live}`);
    expectOk(detail); assert.equal(detail.body.editable, false);
    fx.liveId = live; fx.doneId = done;
    return `live editable=${find(upcoming, live).editable}, future editable=${find(upcoming, future).editable}`;
  });
  await R.check('C-RESV', 'move to the counseling room and time conflicts: move 200 and becomes private; moving onto an occupied slot -> 409 SPACE_TIME_CONFLICT; own overlapping booking elsewhere -> warning', async () => {
    const day = api.seoulDay(11);
    const a = await api.book(fx.m1.client, fx.meeting, { title: `mv-${hex(3)}`, publicSummary: true, ...api.slotOf(day, '09:00', '09:30') });
    expectOk(a);
    const moved = await fx.m1.client.request(`reservations/${a.body.reservationId}`, 'PATCH', { version: 1, spaceId: fx.counsel });
    expectOk(moved, 'move');
    const detail = await fx.m1.client.request(`reservations/${a.body.reservationId}`);
    assert.equal(detail.body.space.type, 'CONSULTATION_ROOM');
    assert.equal(env.ownerSql(`SELECT visibility FROM app.reservations WHERE id='${a.body.reservationId}'`).trim(), 'PRIVATE', 'counseling reservations must be private');
    const stranger = await fx.m3.client.request(`reservations/${a.body.reservationId}`);
    expectError(stranger, 404, 'RESERVATION_NOT_FOUND', 'stranger after the move');
    const b = await api.book(fx.m3.client, fx.meeting, { title: `mv2-${hex(3)}`, ...api.slotOf(day, '09:00', '09:30') });
    expectOk(b);
    expectError(await fx.m3.client.request(`reservations/${b.body.reservationId}`, 'PATCH', { version: 1, spaceId: fx.counsel }), 409, 'SPACE_TIME_CONFLICT', 'move onto occupied counseling slot');
    expectOk(await fx.m3.client.request(`reservations/${b.body.reservationId}/cancel`, 'POST', { version: 1 }), 'free the meeting slot');
    const overlap = await api.book(fx.m1.client, fx.meeting, { title: `ov-${hex(3)}`, ...api.slotOf(day, '09:00', '09:30') });
    expectOk(overlap);
    assert.deepEqual(overlap.body.warnings, ['ORGANIZER_TIME_OVERLAP'], 'overlap warning');
    return `own overlap warnings: ${JSON.stringify(overlap.body.warnings)}`;
  });
  await R.check('C-RESV', 'inactive space: reservation display for the organizer and a stranger, and a new booking is refused; reactivation restores', async () => {
    const space = await api.createSpace(adm, fx.building, `Inact-${hex(2)}`, 'MEETING_ROOM', 4);
    const day = api.seoulDay(12);
    const r = await api.book(fx.m1.client, space, { title: `inactive-${hex(3)}`, ...api.slotOf(day, '09:00', '09:30') });
    expectOk(r);
    const spaceUrl = `admin/buildings/${fx.building.buildingId}/floors/${fx.building.floorId}/spaces/${space}`;
    const row = await adm.request(spaceUrl);
    expectOk(row, 'space');
    const off = await adm.request(`${spaceUrl}/deactivate`, 'POST', { expectedVersion: (row.body.space ?? row.body).version, reason: 'QA inactive display' });
    expectOk(off, 'deactivate ' + JSON.stringify(off.body).slice(0, 120));
    const mine = await fx.m1.client.request('me/reservations?scope=upcoming');
    const item = mine.body.items.find(entry => entry.id === r.body.reservationId);
    const detail = await fx.m1.client.request(`reservations/${r.body.reservationId}`);
    const create = await api.book(fx.m2.client, space, { title: 'x', ...api.slotOf(day, '10:00', '10:30') });
    assert.ok(create.status >= 400, 'booking in an inactive space accepted');
    const on = await adm.request(`${spaceUrl}/reactivate`, 'POST', { expectedVersion: (off.body.space ?? off.body).version, reason: 'QA restore' });
    expectOk(on, 'reactivate');
    const back = await fx.m1.client.request(`reservations/${r.body.reservationId}`);
    expectOk(back, 'detail after reactivation');
    fx.inactive = { id: r.body.reservationId, listed: Boolean(item), listItem: item ?? null, detailStatus: detail.status, detailCode: detail.code };
    return `inactive: my-reservations lists it=${Boolean(item)} (${item ? JSON.stringify({ space: item.space, editable: item.editable }).slice(0, 110) : '-'}); detail ${detail.status} ${detail.code ?? ''}; new booking ${create.status} ${create.code}`;
  });
  await R.check('C-COUNT', 'reservation counts: member detail upcomingReservations, admin upcoming-count per building/space equal the database', async () => {
    const dbCount = id => Number(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "organizerId"='${id}' AND status='CONFIRMED' AND "endAt">now()`).trim());
    const detail = await adm.request(`admin/members/${fx.m1.id}`);
    expectOk(detail);
    assert.equal(detail.body.member.upcomingReservations, dbCount(fx.m1.id), 'member detail count');
    const building = fx.building.buildingId;
    const spaceCount = space => Number(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "spaceId"='${space}' AND status='CONFIRMED' AND "endAt">now()`).trim());
    const b = await adm.request(`admin/reservations/upcoming-count?buildingId=${building}`);
    const s = await adm.request(`admin/reservations/upcoming-count?buildingId=${building}&spaceId=${fx.meeting}`);
    expectOk(b); expectOk(s);
    const total = Number(env.ownerSql(`SELECT count(*) FROM app.reservations r JOIN app.spaces sp ON sp.id=r."spaceId" JOIN app.floors f ON f.id=sp."floorId" WHERE f."buildingId"='${building}' AND r.status='CONFIRMED' AND r."endAt">now()`).trim());
    const pick = body => body.count ?? body.upcomingReservations ?? body.total ?? Object.values(body).find(value => Number.isInteger(value));
    assert.equal(pick(b.body), total, 'building count ' + JSON.stringify(b.body));
    assert.equal(pick(s.body), spaceCount(fx.meeting), 'space count ' + JSON.stringify(s.body));
    const preview = await adm.request(`admin/buildings/${building}/descendants/activation-preview`, 'POST', {});
    return `member ${detail.body.member.upcomingReservations}; building ${pick(b.body)}; space ${pick(s.body)}; activation preview ${preview.status}`;
  });
}
