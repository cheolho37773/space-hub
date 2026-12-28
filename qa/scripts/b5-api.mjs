// B5 API integration (round 1). Real DB + in-process backend + loopback fake Slack. No retries.
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createFakeSlack, createHarness, snapshotShared, snapshotAfter, verifyRestored, restoreShared, RUN_DIR, FAKE_TOKEN, SNAPSHOT, ORIGIN } from './lib/b5-harness.mjs';

const results = [];
const captured = [];
for (const s of ['stdout', 'stderr']) { const w = process[s].write.bind(process[s]); process[s].write = (c, ...r) => { captured.push(String(c)); return w(c, ...r); }; }
function check(name, cond, detail) { results.push({ name, ok: !!cond, detail: cond ? undefined : detail }); }
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const code = r => r.body?.error?.code;
const bodies = [];

const slack = createFakeSlack();
const slackBase = await slack.listen();
let h, snap, disabled, disabledSlack, fatal = null, restoredOk = null, cleanup = null;
try {
  h = await createHarness({ slackBase });
  snap = await snapshotShared(h.client);
  const R = async (...a) => { const r = await h.request(...a); bodies.push(r.text); return r; };

  const admin = await h.createUser('admin', 'ACTIVE', 'SUPER_ADMIN');
  const A = await h.createSession(admin);
  const A2 = await h.createSession(await h.createUser('admin2', 'ACTIVE', 'SUPER_ADMIN'));
  const A3 = await h.createSession(await h.createUser('admin3', 'ACTIVE', 'SUPER_ADMIN'));
  const A4 = await h.createSession(await h.createUser('admin4', 'ACTIVE', 'SUPER_ADMIN'));
  const A5 = await h.createSession(await h.createUser('admin5', 'ACTIVE', 'SUPER_ADMIN'));
  const A6 = await h.createSession(await h.createUser('admin6', 'ACTIVE', 'SUPER_ADMIN'));
  const noMfaAdmin = await h.createUser('nomfa', 'ACTIVE', 'SUPER_ADMIN');
  const NOMFA = await h.createSession(noMfaAdmin, 'noMfa');
  const STALE = await h.createSession(await h.createUser('stale', 'ACTIVE', 'SUPER_ADMIN'), 'stale');
  const mk = async n => { const u = await h.createUser(n); return { u, s: await h.createSession(u) }; };
  const m1 = await mk('m1'), m2 = await mk('m2'), m3 = await mk('m3'), m4 = await mk('m4'), m5 = await mk('m5'), m6 = await mk('m6'), m7 = await mk('m7'), m8 = await mk('m8'), m9 = await mk('m9');
  const pendU = await h.createUser('pending', 'PENDING'); const P = await h.createSession(pendU);

  const bldg = await h.createBuilding('bldg', A);
  const bldg2 = await h.createBuilding('bldg2', A);

  // Slack fixtures
  slack.addChannel('CQAB5PUB01', 'qa-b5-public'); slack.addChannel('CQAB5ADM01', 'qa-b5-admin'); slack.addChannel('CQAB5BLD01', 'qa-b5-building');
  slack.addChannel('CQAB5ARCH1', 'qa-b5-arch', { is_archived: true }); slack.addChannel('CQAB5NOMEM', 'qa-b5-nomember', { is_member: false });
  slack.addChannel('CQAB5EXT01', 'qa-b5-ext', { is_ext_shared: true });
  const su = (n, email, over) => slack.addUser(n, email, over);
  su('UQAB5M0001', m1.u.email); su('UQAB5M0002', m2.u.email); su('UQAB5M0003', m3.u.email); su('UQAB5M0004', m4.u.email);
  su('UQAB5GUEST', m5.u.email, { is_restricted: true });
  su('UQAB5BOTUS', null, { is_bot: true }); su('UQAB5DELET', null, { deleted: true }); su('UQAB5OTHER', null, { team_id: 'TOTHERTEAM' });
  su('UQAB5FREE1', null); su('UQAB5RACE1', null); su('UQAB5RACE2', null); su('UQAB5M0006', m6.u.email); su('UQAB5M0007', m7.u.email); su('UQAB5M0008', m8.u.email);
  su('UQAB5PEND1', pendU.email); su('UQAB5R02AA', null); su('UQAB5R03AA', null);
  const m10 = await mk('m10'), m11 = await mk('m11');

  // ---------------- A. auth / permission / csrf ----------------
  const adminCalls = [['GET', '/api/admin/slack/status'], ['POST', '/api/admin/slack/check', {}], ['POST', '/api/admin/slack/disconnect', {}], ['POST', '/api/admin/slack/reconnect', {}],
    ['POST', '/api/admin/slack/channels/lookup', { channelId: 'CQAB5PUB01' }], ['GET', '/api/admin/notification-settings'], ['PUT', '/api/admin/notification-settings', {}],
    ['POST', '/api/admin/slack/test-message', { target: 'ADMIN' }]];
  const before = slack.state.requests.length;
  for (const [m, p, b] of adminCalls) {
    const r = await R(m === 'GET' ? m1.s : m1.s, p, m, b);
    eq(`A member 403 ${m} ${p}`, [r.status, code(r)], [403, 'FORBIDDEN']);
    const a = await R(null, p, m, b);
    eq(`A anon 401 ${m} ${p}`, a.status, 401);
    const n = await R(NOMFA, p, m, b);
    eq(`A noMFA 403 ${m} ${p}`, [n.status, code(n)], [403, 'MFA_REQUIRED']);
  }
  eq('A no Slack call from denied requests', slack.state.requests.length, before);
  for (const [m, p, b] of adminCalls.filter(c => c[0] !== 'GET')) {
    const s = await R(STALE, p, m, b);
    eq(`A stale MFA ${m} ${p}`, [s.status, code(s)], [403, 'MFA_FRESH_REQUIRED']);
    const c = await R(A, p, m, b, { csrf: 'bad' });
    eq(`A bad csrf ${p}`, [c.status, code(c)], [403, 'CSRF_INVALID']);
    const c2 = await R(A, p, m, b, { csrf: null });
    eq(`A no csrf ${p}`, [c2.status, code(c2)], [403, 'CSRF_INVALID']);
    const o = await R(A, p, m, b, { origin: 'http://evil.example' });
    eq(`A bad origin ${p}`, [o.status, code(o)], [403, 'ORIGIN_FORBIDDEN']);
  }
  eq('A stale-MFA GET status ok', (await R(STALE, '/api/admin/slack/status')).status, 200);
  for (const [m, p, b] of [['GET', '/api/account/slack'], ['POST', '/api/account/slack/link/start', {}], ['POST', '/api/account/slack/link/confirm', { code: '123456' }], ['DELETE', '/api/account/slack/link'], ['PUT', '/api/account/notification-prefs', { dmEnabled: true }]]) {
    eq(`A anon 401 ${m} ${p}`, (await R(null, p, m, b)).status, 401);
    if (m !== 'GET') {
      eq(`A bad csrf ${p}`, (await R(m1.s, p, m, b, { csrf: 'bad' })).body?.error?.code, 'CSRF_INVALID');
      eq(`A bad origin ${p}`, (await R(m1.s, p, m, b, { origin: 'http://evil.example' })).body?.error?.code, 'ORIGIN_FORBIDDEN');
    }
  }

  // ---------------- B. workspace ----------------
  let r = await R(A, '/api/admin/slack/status');
  eq('B status keys', Object.keys(r.body ?? {}).sort(), ['checkedAt', 'disconnected', 'enabled', 'envLabel', 'missingScopes', 'status', 'teamName']);
  eq('B status enabled/env', [r.body.enabled, r.body.envLabel], [true, 'TEST']);
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B check CONNECTED', [r.status, r.body.status, r.body.teamName, r.body.missingScopes, r.body.disconnected], [200, 'CONNECTED', 'qa-b5-team', [], false]);
  check('B checkedAt iso', !Number.isNaN(Date.parse(r.body.checkedAt)));
  check('B bearer fake token sent', slack.state.authHeaders.has('Bearer ' + FAKE_TOKEN));
  r = await R(A, '/api/admin/slack/check', 'POST', { x: 1 });
  eq('B check with body 400', r.status, 400);
  slack.state.auth.scopes = ['chat:write', 'users:read'];
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B SCOPE_MISSING', [r.status, r.body.status, r.body.missingScopes], [200, 'SCOPE_MISSING', ['im:write', 'users:read.email', 'channels:read', 'groups:read']]);
  slack.state.auth.scopes = ['chat:write', 'im:write', 'users:read', 'users:read.email', 'channels:read', 'groups:read'];
  slack.state.auth.team = 'TWRONGTEAM';
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B WRONG_WORKSPACE', [r.body.status, r.body.teamName], ['WRONG_WORKSPACE', null]);
  slack.state.auth.team = 'TQAB5TEAM'; slack.state.auth.mode = 'invalid';
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B TOKEN_INVALID', [r.status, r.body.status], [200, 'TOKEN_INVALID']);
  r = await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'CQAB5PUB01' });
  eq('B lookup when TOKEN_INVALID 409', [r.status, code(r)], [409, 'SLACK_NOT_READY']);
  slack.state.auth.mode = 'http500';
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B UNREACHABLE', [r.status, r.body.status], [200, 'UNREACHABLE']);
  slack.state.auth.mode = 'http429';
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B check 429', [r.status, code(r), r.body?.error?.details?.retryAfter], [429, 'SLACK_RATE_LIMITED', 7]);
  slack.state.auth.mode = 'ok';
  r = await R(A, '/api/admin/slack/check', 'POST');
  eq('B back CONNECTED', r.body.status, 'CONNECTED');

  r = await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'CQAB5PUB01' });
  eq('B lookup ok', [r.status, r.body], [200, { id: 'CQAB5PUB01', name: 'qa-b5-public', archived: false, isMember: true, extShared: false }]);
  eq('B lookup bad id', [(await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'abc' })).body?.error?.code], ['SLACK_CHANNEL_ID_INVALID']);
  eq('B lookup not found 404', (await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'CQAB5NONE1' })).body?.error?.code, 'SLACK_CHANNEL_NOT_FOUND');
  eq('B lookup extra key 400', (await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'CQAB5PUB01', x: 1 })).status, 400);

  // disconnect: no Slack call at all
  r = await R(A, '/api/admin/slack/disconnect', 'POST');
  eq('B disconnect', [r.status, r.body.disconnected], [200, true]);
  const n0 = slack.state.requests.length;
  eq('B check disconnected 409', (await R(A, '/api/admin/slack/check', 'POST')).body?.error?.code, 'SLACK_DISCONNECTED');
  eq('B lookup disconnected 409', (await R(A, '/api/admin/slack/channels/lookup', 'POST', { channelId: 'CQAB5PUB01' })).body?.error?.code, 'SLACK_DISCONNECTED');
  eq('B test-message disconnected 409', (await R(A2, '/api/admin/slack/test-message', 'POST', { target: 'ADMIN' })).body?.error?.code, 'SLACK_DISCONNECTED');
  eq('B no Slack calls while disconnected', slack.state.requests.length, n0);
  eq('B member view available=false', (await R(m1.s, '/api/account/slack')).body.available, false);
  eq('B link start disconnected 409', (await R(m1.s, '/api/account/slack/link/start', 'POST', {})).body?.error?.code, 'SLACK_NOT_READY');
  eq('B still no Slack calls', slack.state.requests.length, n0);

  // ---------------- C. settings ----------------
  r = await R(A, '/api/admin/notification-settings');
  const g0 = r.body;
  eq('C GET keys', Object.keys(g0).sort(), ['adminChannel', 'buildingChannels', 'defaultPublicChannel', 'locks', 'rules', 'updatedAt', 'version']);
  eq('C rules order', g0.rules.map(x => x.event), ['MEMBERSHIP_SUBMITTED', 'MEMBERSHIP_DECIDED', 'RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED', 'PARTICIPANT_REMOVED', 'RESERVATION_CANCELLED', 'ADMIN_CANCELLED', 'BLOCK_IMPACT', 'DELIVERY_FAILED']);
  eq('C locks 7', g0.locks.length, 7);
  const names = g0.buildingChannels.map(b => b.buildingName);
  check('C own buildings order', g0.buildingChannels.findIndex(b => b.buildingId === bldg.id) < g0.buildingChannels.findIndex(b => b.buildingId === bldg2.id));
  check('C own buildings listed', g0.buildingChannels.some(b => b.buildingId === bldg.id) && g0.buildingChannels.some(b => b.buildingId === bldg2.id));
  const baseBody = (g, over = {}) => ({ version: g.version, defaultPublicChannelId: g.defaultPublicChannel?.id ?? null, adminChannelId: g.adminChannel?.id ?? null, rules: g.rules.map(x => ({ ...x })), buildingChannels: [], allowExternalChannelIds: [], ...over });
  const put = (body, s = A) => R(s, '/api/admin/notification-settings', 'PUT', body);
  const evCount = async () => (await h.client.query('SELECT count(*)::int c FROM app.notification_setting_events WHERE "actorUserId"=ANY($1::uuid[])', [h.owned.userIds])).rows[0].c;

  // locked rules
  for (const lock of g0.locks) {
    const b = baseBody(g0); b.rules.find(x => x.event === lock.event)[lock.field] = !lock.value;
    const rr = await put(b);
    eq(`C lock ${lock.event}.${lock.field}`, [rr.status, code(rr)], [400, 'NOTIFICATION_RULE_LOCKED']);
  }
  let b = baseBody(g0); b.rules.pop();
  eq('C 9 rules invalid', code(await put(b)), 'NOTIFICATION_SETTINGS_INVALID');
  b = baseBody(g0); b.rules[9] = { ...b.rules[0] };
  eq('C duplicate event invalid', code(await put(b)), 'NOTIFICATION_SETTINGS_INVALID');
  b = baseBody(g0, { buildingChannels: [{ buildingId: '11111111-1111-4111-8111-111111111111', channelId: null }] });
  eq('C unknown building invalid', code(await put(b)), 'NOTIFICATION_SETTINGS_INVALID');
  b = baseBody(g0, { extra: 1 });
  eq('C extra key 400', (await put(b)).status, 400);

  // rules-only save while DISCONNECTED (no channels): FIX regression
  const ev0 = await evCount();
  b = baseBody(g0); b.rules.find(x => x.event === 'RESERVATION_CREATED').publicChannel = true;
  r = await put(b);
  eq('C rules-only save while disconnected 200', [r.status, r.body?.version], [200, g0.version + 1]);
  eq('C history row +1', await evCount(), ev0 + 1);
  const ev = (await h.client.query('SELECT kind,before,after FROM app.notification_setting_events WHERE "actorUserId"=$1 ORDER BY "createdAt" DESC LIMIT 1', [admin.id])).rows[0];
  eq('C history kind/version', [ev.kind, ev.before.version, ev.after.version], ['SETTINGS_UPDATED', g0.version, g0.version + 1]);
  eq('C history rule diff', [ev.before.rules.find(x => x.event === 'RESERVATION_CREATED').publicChannel, ev.after.rules.find(x => x.event === 'RESERVATION_CREATED').publicChannel], [false, true]);
  let g1 = r.body;
  // channel while disconnected -> 409
  b = baseBody(g1, { defaultPublicChannelId: 'CQAB5PUB01' });
  r = await put(b);
  eq('C channel while disconnected 409', [r.status, code(r)], [409, 'SLACK_DISCONNECTED']);
  // reconnect
  r = await R(A, '/api/admin/slack/reconnect', 'POST');
  eq('C reconnect CONNECTED', [r.body.status, r.body.disconnected], ['CONNECTED', false]);

  // channel problems
  for (const [id, prob] of [['CQAB5NONE1', 'NOT_FOUND'], ['CQAB5ARCH1', 'ARCHIVED'], ['CQAB5NOMEM', 'NOT_MEMBER']]) {
    r = await put(baseBody(g1, { defaultPublicChannelId: id }));
    eq(`C channel ${prob}`, [r.status, code(r), r.body?.error?.details?.channelId, r.body?.error?.details?.problem], [400, 'SLACK_CHANNEL_INVALID', id, prob]);
  }
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5EXT01' }));
  eq('C external needs confirm', [r.status, code(r), r.body?.error?.details?.channelId], [400, 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED', 'CQAB5EXT01']);
  eq('C external failed save kept version', (await R(A, '/api/admin/notification-settings')).body.version, g1.version);
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5EXT01', allowExternalChannelIds: ['CQAB5EXT01'] }));
  eq('C external allowed', [r.status, r.body?.defaultPublicChannel], [200, { id: 'CQAB5EXT01', name: 'qa-b5-ext', extShared: true }]);
  g1 = r.body;
  // full save
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5PUB01', adminChannelId: 'CQAB5ADM01', buildingChannels: [{ buildingId: bldg.id, channelId: 'CQAB5BLD01' }] }));
  eq('C full save', [r.status, r.body?.defaultPublicChannel?.id, r.body?.adminChannel?.name, r.body?.buildingChannels.find(x => x.buildingId === bldg.id)?.channel?.id, r.body?.buildingChannels.find(x => x.buildingId === bldg2.id)?.channel], [200, 'CQAB5PUB01', 'qa-b5-admin', 'CQAB5BLD01', null]);
  g1 = r.body;
  const others = o => JSON.stringify(o.buildingChannels.filter(x => x.buildingId !== bldg.id && x.buildingId !== bldg2.id));
  eq('C other buildings untouched', others(g1), others(g0));
  // stale version
  r = await put(baseBody(g0));
  eq('C stale version 409', [r.status, code(r)], [409, 'NOTIFICATION_SETTINGS_VERSION_CONFLICT']);
  // race: two PUTs same version
  const rb1 = baseBody(g1); rb1.rules.find(x => x.event === 'RESERVATION_CHANGED').publicChannel = true;
  const rb2 = baseBody(g1); rb2.rules.find(x => x.event === 'PARTICIPANT_ADDED').publicChannel = true;
  const [x1, x2] = await Promise.all([put(rb1, A), put(rb2, A2)]);
  eq('C race: one 200 one 409', [x1.status, x2.status].sort(), [200, 409]);
  check('C race loser code', [x1, x2].some(x => x.status === 409 && code(x) === 'NOTIFICATION_SETTINGS_VERSION_CONFLICT'));
  g1 = (await R(A, '/api/admin/notification-settings')).body;
  eq('C race version +1 only', g1.version, x1.status === 200 ? x1.body.version : x2.body.version);
  // rules-only with stored channels while DISCONNECTED (FIX regression: unchanged channel ids not re-checked)
  await R(A, '/api/admin/slack/disconnect', 'POST');
  const n1 = slack.state.requests.length;
  b = baseBody(g1, { buildingChannels: [{ buildingId: bldg.id, channelId: 'CQAB5BLD01' }] }); b.rules.find(x => x.event === 'RESERVATION_CANCELLED').adminChannel = true;
  r = await put(b);
  eq('C rules-only w/ unchanged channels while disconnected 200', [r.status, r.body?.defaultPublicChannel?.name, r.body?.adminChannel?.name, r.body?.buildingChannels.find(x => x.buildingId === bldg.id)?.channel?.name], [200, 'qa-b5-public', 'qa-b5-admin', 'qa-b5-building']);
  eq('C no Slack call for unchanged', slack.state.requests.length, n1);
  g1 = r.body;
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5ADM01' }));
  eq('C changed channel while disconnected rejected', [r.status, code(r)], [409, 'SLACK_DISCONNECTED']);
  // TOKEN_INVALID state: rules-only ok / change channel 409 SLACK_NOT_READY
  await R(A, '/api/admin/slack/reconnect', 'POST');
  slack.state.auth.mode = 'invalid'; await R(A, '/api/admin/slack/check', 'POST');
  b = baseBody(g1); b.rules.find(x => x.event === 'RESERVATION_CANCELLED').adminChannel = false;
  r = await put(b);
  eq('C rules-only in TOKEN_INVALID 200', r.status, 200); g1 = r.body;
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5ADM01' }));
  eq('C change channel in TOKEN_INVALID 409', [r.status, code(r)], [409, 'SLACK_NOT_READY']);
  slack.state.auth.mode = 'ok'; await R(A, '/api/admin/slack/check', 'POST');
  eq('C connected again', (await R(A, '/api/admin/slack/status')).body.status, 'CONNECTED');

  // ---- R01: retained channel turning external
  g1 = (await R(A, '/api/admin/notification-settings')).body;
  const keepB = [{ buildingId: bldg.id, channelId: 'CQAB5BLD01' }];
  slack.state.channels.get('CQAB5PUB01').is_ext_shared = true;
  r = await put(baseBody(g1, { buildingChannels: keepB }));
  eq('R01 retained channel turned external needs confirm', [r.status, code(r), r.body?.error?.details?.channelId], [400, 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED', 'CQAB5PUB01']);
  eq('R01 rejected save keeps version', (await R(A, '/api/admin/notification-settings')).body.version, g1.version);
  r = await put(baseBody(g1, { buildingChannels: keepB, allowExternalChannelIds: ['CQAB5PUB01'] }));
  eq('R01 save after confirm stores extShared', [r.status, r.body?.defaultPublicChannel?.extShared], [200, true]); g1 = r.body;
  r = await put(baseBody(g1, { buildingChannels: keepB }));
  eq('R01 already-confirmed channel not asked again', [r.status, r.body?.defaultPublicChannel?.extShared], [200, true]); g1 = r.body;
  slack.state.channels.get('CQAB5BLD01').is_ext_shared = true;
  r = await put(baseBody(g1, { buildingChannels: keepB }));
  eq('R01 retained building channel turned external needs confirm', [r.status, code(r), r.body?.error?.details?.channelId], [400, 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED', 'CQAB5BLD01']);
  r = await put(baseBody(g1, { buildingChannels: keepB, allowExternalChannelIds: ['CQAB5BLD01'] }));
  eq('R01 building channel stored external after confirm', [r.status, r.body?.buildingChannels.find(x => x.buildingId === bldg.id)?.channel?.extShared], [200, true]); g1 = r.body;
  await R(A, '/api/admin/slack/disconnect', 'POST');
  const nR1 = slack.state.requests.length;
  r = await put(baseBody(g1, { buildingChannels: keepB }));
  eq('R01 disconnected retained external save 200', r.status, 200); g1 = r.body;
  eq('R01 disconnected: 0 Slack calls', slack.state.requests.length, nR1);
  await R(A, '/api/admin/slack/reconnect', 'POST');
  slack.state.channels.get('CQAB5PUB01').is_ext_shared = false; slack.state.channels.get('CQAB5BLD01').is_ext_shared = false;
  r = await put(baseBody(g1, { buildingChannels: keepB }));
  eq('R01 external removed -> stored non-external', [r.status, r.body?.defaultPublicChannel?.extShared, r.body?.buildingChannels.find(x => x.buildingId === bldg.id)?.channel?.extShared], [200, false, false]);

  // ---------------- D. test message ----------------
  slack.state.posts.length = 0;
  r = await R(A, '/api/admin/slack/test-message', 'POST', { target: 'DEFAULT_PUBLIC' });
  eq('D default public', [r.status, Object.keys(r.body)], [200, ['sentAt']]);
  eq('D fixed text', slack.state.posts.at(-1), { channel: 'CQAB5PUB01', text: '[space-hub TEST] 연결 확인용 테스트 메시지입니다.' });
  r = await R(A, '/api/admin/slack/test-message', 'POST', { target: 'ADMIN' });
  eq('D rate limited 429', [r.status, code(r), typeof r.body?.error?.details?.retryAfter], [429, 'SLACK_TEST_RATE_LIMITED', 'number']);
  eq('D no post when limited', slack.state.posts.length, 1);
  await R(A2, '/api/admin/slack/test-message', 'POST', { target: 'ADMIN' });
  eq('D admin target', slack.state.posts.at(-1).channel, 'CQAB5ADM01');
  await R(A3, '/api/admin/slack/test-message', 'POST', { target: 'BUILDING', buildingId: bldg.id });
  eq('D building target', slack.state.posts.at(-1).channel, 'CQAB5BLD01');
  await R(A4, '/api/admin/slack/test-message', 'POST', { target: 'BUILDING', buildingId: bldg2.id });
  eq('D building fallback to default', slack.state.posts.at(-1).channel, 'CQAB5PUB01');
  eq('D BUILDING w/o id 400', (await R(A5, '/api/admin/slack/test-message', 'POST', { target: 'BUILDING' })).status, 400);
  eq('D DEFAULT w/ buildingId 400', (await R(A5, '/api/admin/slack/test-message', 'POST', { target: 'DEFAULT_PUBLIC', buildingId: bldg.id })).status, 400);
  eq('D unknown target 400', (await R(A5, '/api/admin/slack/test-message', 'POST', { target: 'X' })).status, 400);
  eq('D unknown building 404', (await R(A5, '/api/admin/slack/test-message', 'POST', { target: 'BUILDING', buildingId: '11111111-1111-4111-8111-111111111111' })).status, 404);
  slack.state.postError = 'not_in_channel';
  r = await R(A5, '/api/admin/slack/test-message', 'POST', { target: 'ADMIN' });
  eq('D 502 NOT_IN_CHANNEL', [r.status, code(r), r.body?.error?.details?.reason], [502, 'SLACK_SEND_FAILED', 'NOT_IN_CHANNEL']);
  slack.state.postError = 'channel_not_found';
  r = await R(A6, '/api/admin/slack/test-message', 'POST', { target: 'ADMIN' });
  eq('D 502 CHANNEL_NOT_FOUND', [r.status, r.body?.error?.details?.reason], [502, 'CHANNEL_NOT_FOUND']);
  slack.state.postError = null;
  // NOT_SET: clear channels, new admin
  const A7 = await h.createSession(await h.createUser('admin7', 'ACTIVE', 'SUPER_ADMIN'));
  g1 = (await R(A, '/api/admin/notification-settings')).body;
  r = await put(baseBody(g1, { defaultPublicChannelId: null, adminChannelId: null, buildingChannels: [{ buildingId: bldg.id, channelId: null }] }));
  eq('D all-null save', [r.status, r.body?.defaultPublicChannel, r.body?.adminChannel], [200, null, null]);
  g1 = r.body;
  eq('D CHANNEL_NOT_SET', code(await R(A7, '/api/admin/slack/test-message', 'POST', { target: 'DEFAULT_PUBLIC' })), 'SLACK_CHANNEL_NOT_SET');
  // set default again for TOKEN_INVALID send failure
  r = await put(baseBody(g1, { defaultPublicChannelId: 'CQAB5PUB01' })); g1 = r.body;
  slack.state.postError = 'token_revoked';
  r = await R(A7, '/api/admin/slack/test-message', 'POST', { target: 'DEFAULT_PUBLIC' });
  eq('D 502 TOKEN_INVALID', [r.status, r.body?.error?.details?.reason], [502, 'TOKEN_INVALID']);
  eq('D status becomes TOKEN_INVALID', (await R(A, '/api/admin/slack/status')).body.status, 'TOKEN_INVALID');
  slack.state.postError = null; await R(A, '/api/admin/slack/check', 'POST');

  // ---------------- E. member ----------------
  const get = s => R(s, '/api/account/slack');
  const start = (s, body = {}) => R(s, '/api/account/slack/link/start', 'POST', body);
  const confirm = (s, c) => R(s, '/api/account/slack/link/confirm', 'POST', { code: c });
  r = await get(m1.s);
  eq('E GET keys', Object.keys(r.body).sort(), ['available', 'dmEnabled', 'eligible', 'link', 'mandatoryEvents', 'pending']);
  eq('E GET values', [r.body.available, r.body.eligible, r.body.link, r.body.pending, r.body.dmEnabled, r.body.mandatoryEvents], [true, true, null, null, true, ['ADMIN_CANCELLED', 'BLOCK_IMPACT']]);
  r = await get(P);
  eq('E pending member eligible=false', [r.status, r.body.eligible], [200, false]);
  r = await start(P);
  eq('E pending start 403', [r.status, code(r)], [403, 'MEMBER_NOT_APPROVED']);
  eq('E pending confirm 403', code(await confirm(P, '123456')), 'MEMBER_NOT_APPROVED');
  check('E pending: Slack not called for user lookup', !slack.state.requests.some(q => q.params.email === pendU.email));
  eq('E pending prefs allowed', (await R(P, '/api/account/notification-prefs', 'PUT', { dmEnabled: false })).status, 200);

  // m1: email lookup, no auto-link
  r = await start(m1.s);
  eq('E start ok', [r.status, Object.keys(r.body).sort(), r.body.remainingAttempts], [200, ['expiresAt', 'remainingAttempts'], 5]);
  const ttl = Date.parse(r.body.expiresAt) - Date.now();
  check('E ttl ~10min', ttl > 590000 && ttl <= 600000, ttl);
  const c1 = slack.lastCode('UQAB5M0001');
  check('E code DM received 6 digits', /^\d{6}$/.test(c1 ?? ''));
  check('E DM text prefix', slack.state.posts.at(-1).text.startsWith('[space-hub TEST] Slack 연결 확인 코드: '));
  check('E code not in start response', !r.text.includes(c1));
  eq('E email match alone no link', (await h.client.query('SELECT count(*)::int c FROM app.slack_member_links WHERE "userId"=$1', [m1.u.id])).rows[0].c, 0);
  r = await get(m1.s);
  eq('E pending shown', [r.body.link, r.body.pending?.remainingAttempts], [null, 5]);
  r = await start(m1.s);
  eq('E restart <60s 429', [r.status, code(r), typeof r.body?.error?.details?.retryAfter], [429, 'SLACK_LINK_RATE_LIMITED', 'number']);
  const wrong = c1 === '000000' ? '111111' : '000000';
  for (let i = 1; i <= 4; i++) { r = await confirm(m1.s, wrong); eq(`E wrong code #${i}`, [r.status, code(r), r.body?.error?.details?.remainingAttempts], [400, 'SLACK_LINK_CODE_INVALID', 5 - i]); }
  r = await get(m1.s); eq('E remaining 1 in GET', r.body.pending?.remainingAttempts, 1);
  r = await confirm(m1.s, wrong);
  eq('E 5th wrong -> 0', [r.status, r.body?.error?.details?.remainingAttempts], [400, 0]);
  r = await confirm(m1.s, c1);
  eq('E correct code after 5 failures rejected', [r.status, code(r)], [409, 'SLACK_LINK_NOT_PENDING']);
  eq('E pending cleared', (await get(m1.s)).body.pending, null);
  eq('E not linked after lockout', (await get(m1.s)).body.link, null);
  // R04: the invalid row is kept (not deleted) so the 60s start limit still counts; previously the row was deleted and the limit vanished
  r = await start(m1.s);
  eq('R04 restart <60s after 5 failures 429', [r.status, code(r), typeof r.body?.error?.details?.retryAfter], [429, 'SLACK_LINK_RATE_LIMITED', 'number']);
  eq('R04 invalid row kept, pending null', [(await h.client.query('SELECT "failedAttempts" f FROM app.slack_link_challenges WHERE "userId"=$1', [m1.u.id])).rows[0]?.f, (await get(m1.s)).body.pending], [5, null]);
  await h.client.query(`UPDATE app.slack_link_challenges SET "createdAt"=now()-interval '2 minutes' WHERE "userId"=$1`, [m1.u.id]);
  r = await start(m1.s);
  eq('E restart after lockout (after cooldown)', r.status, 200);
  const c1b = slack.lastCode('UQAB5M0001');
  // expiry
  await h.client.query(`UPDATE app.slack_link_challenges SET "expiresAt"=now()-interval '1 second' WHERE "userId"=$1`, [m1.u.id]);
  eq('E expired pending hidden', (await get(m1.s)).body.pending, null);
  r = await confirm(m1.s, c1b);
  eq('E expired 410', [r.status, code(r)], [410, 'SLACK_LINK_CODE_EXPIRED']);
  eq('E after expiry NOT_PENDING', code(await confirm(m1.s, c1b)), 'SLACK_LINK_NOT_PENDING');
  // restart invalidates previous code: backdate createdAt to pass cooldown
  await start(m1.s);
  const oldCode = slack.lastCode('UQAB5M0001');
  await h.client.query(`UPDATE app.slack_link_challenges SET "createdAt"=now()-interval '2 minutes' WHERE "userId"=$1`, [m1.u.id]);
  await start(m1.s);
  const newCode = slack.lastCode('UQAB5M0001');
  if (oldCode !== newCode) {
    r = await confirm(m1.s, oldCode);
    eq('E old code invalid after restart', [r.status, code(r)], [400, 'SLACK_LINK_CODE_INVALID']);
  } else check('E old code invalid after restart (codes collided, 1e-6)', true);
  r = await confirm(m1.s, newCode);
  eq('E confirm ok', [r.status, r.body.link?.slackUserIdSuffix, r.body.pending, Object.keys(r.body.link ?? {}).sort()], [200, '0001', null, ['linkedAt', 'slackUserIdSuffix']]);
  eq('E start when linked 409', code(await start(m1.s)), 'SLACK_ALREADY_LINKED');
  // taken
  r = await start(m2.s, { slackUserId: 'UQAB5M0001' });
  eq('E taken 409', [r.status, code(r)], [409, 'SLACK_USER_TAKEN']);
  // eligibility
  for (const [id, tag] of [['UQAB5BOTUS', 'bot'], ['UQAB5DELET', 'deleted'], ['UQAB5OTHER', 'other team']]) eq(`E not eligible ${tag}`, [(await start(m3.s, { slackUserId: id })).body?.error?.code], ['SLACK_USER_NOT_ELIGIBLE']);
  r = await start(m5.s);
  eq('E guest (email) not eligible', [r.status, code(r)], [400, 'SLACK_USER_NOT_ELIGIBLE']);
  r = await start(m3.s, { slackUserId: 'UQAB5NOONE' });
  eq('E unknown id 404', [r.status, code(r)], [404, 'SLACK_USER_NOT_FOUND']);
  r = await start(m9.s);
  eq('E unknown email 404', [r.status, code(r)], [404, 'SLACK_USER_NOT_FOUND']);
  eq('E bad slackUserId 400', (await start(m3.s, { slackUserId: 'bad' })).status, 400);
  eq('E extra field 400', (await start(m3.s, { foo: 1 })).status, 400);
  eq('E bad code format 400', (await confirm(m3.s, '12ab56')).status, 400);
  // DM failure removes challenge
  slack.state.openError = 'cannot_dm_bot';
  r = await start(m6.s);
  eq('E DM failure 502', [r.status, code(r), typeof r.body?.error?.details?.reason], [502, 'SLACK_SEND_FAILED', 'string']);
  eq('E DM failure leaves no pending', (await get(m6.s)).body.pending, null);
  slack.state.openError = null;
  r = await start(m6.s);
  eq('R04 restart <60s after DM failure 429', [r.status, code(r)], [429, 'SLACK_LINK_RATE_LIMITED']);
  eq('R04 pending null after DM failure restart', (await get(m6.s)).body.pending, null);
  // race: same free slack user for two members
  await start(m7.s, { slackUserId: 'UQAB5RACE1' }); const cr7 = slack.lastCode('UQAB5RACE1');
  await start(m8.s, { slackUserId: 'UQAB5RACE1' });  // second challenge for same Slack user (no link yet)
  const cr8 = slack.lastCode('UQAB5RACE1');
  const [k7, k8] = await Promise.all([confirm(m7.s, cr7), confirm(m8.s, cr8)]);
  eq('E race: one 200 one 409 TAKEN', [k7.status, k8.status].sort(), [200, 409]);
  check('E race loser code', [k7, k8].some(x => x.status === 409 && code(x) === 'SLACK_USER_TAKEN'));
  eq('E race: single link row', (await h.client.query(`SELECT count(*)::int c FROM app.slack_member_links WHERE "slackUserId"='UQAB5RACE1'`)).rows[0].c, 1);
  // R02: confirm + unlink concurrent; confirm queues first on the member row lock, unlink second -> unlink must finish last
  r = await start(m10.s, { slackUserId: 'UQAB5R02AA' });
  const cR2 = slack.lastCode('UQAB5R02AA');
  await h.client.query('BEGIN');
  await h.client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [m10.u.id]);
  const pConfirm = confirm(m10.s, cR2);
  await delay(500);
  const pUnlink = R(m10.s, '/api/account/slack/link', 'DELETE');
  await delay(500);
  await h.client.query('COMMIT');
  const [kc, ku] = await Promise.all([pConfirm, pUnlink]);
  eq('R02 confirm ok then unlink ok', [kc.status, ku.status, ku.body?.link], [200, 200, null]);
  eq('R02 no link remains after unlink-last', [(await h.client.query('SELECT count(*)::int c FROM app.slack_member_links WHERE "userId"=$1', [m10.u.id])).rows[0].c, (await get(m10.s)).body.link], [0, null]);
  // R03: user lookup is slow; disconnect meanwhile -> no DM, no code, 409 SLACK_NOT_READY
  const dm0 = slack.state.posts.length, open0 = slack.state.requests.filter(q => q.method === 'conversations.open').length;
  slack.state.userDelay = 1500;
  const pStart = start(m11.s, { slackUserId: 'UQAB5R03AA' });
  await delay(400);
  await R(A, '/api/admin/slack/disconnect', 'POST');
  r = await pStart;
  eq('R03 start during disconnect 409 SLACK_NOT_READY', [r.status, code(r)], [409, 'SLACK_NOT_READY']);
  eq('R03 no DM posted, no conversations.open', [slack.state.posts.length, slack.state.requests.filter(q => q.method === 'conversations.open').length], [dm0, open0]);
  await R(A, '/api/admin/slack/reconnect', 'POST');
  eq('R03 no pending after aborted start', (await get(m11.s)).body.pending, null);
  eq('R03 reconnected', (await R(A, '/api/admin/slack/status')).body.status, 'CONNECTED');
  // unlink
  r = await R(m1.s, '/api/account/slack/link', 'DELETE');
  eq('E unlink', [r.status, r.body.link], [200, null]);
  eq('E unlink idempotent', (await R(m1.s, '/api/account/slack/link', 'DELETE')).status, 200);
  await start(m4.s); r = await R(m4.s, '/api/account/slack/link', 'DELETE');
  eq('E unlink clears pending', [r.status, r.body.pending], [200, null]);
  eq('R04 restart <60s after unlink 429', [(await start(m4.s)).status], [429]);
  eq('R04 unlink then old code NOT_PENDING', [(await confirm(m4.s, slack.lastCode('UQAB5M0004'))).body?.error?.code], ['SLACK_LINK_NOT_PENDING']);
  eq('R04 pending null after unlink+429', (await get(m4.s)).body.pending, null);
  // prefs
  r = await R(m2.s, '/api/account/notification-prefs', 'PUT', { dmEnabled: false });
  eq('E prefs off', [r.status, r.body.dmEnabled, r.body.mandatoryEvents], [200, false, ['ADMIN_CANCELLED', 'BLOCK_IMPACT']]);
  eq('E prefs persisted', (await get(m2.s)).body.dmEnabled, false);
  eq('E prefs non-bool 400', (await R(m2.s, '/api/account/notification-prefs', 'PUT', { dmEnabled: 'no' })).status, 400);
  eq('E prefs extra 400', (await R(m2.s, '/api/account/notification-prefs', 'PUT', { dmEnabled: true, x: 1 })).status, 400);
  eq('E prefs on', (await R(m2.s, '/api/account/notification-prefs', 'PUT', { dmEnabled: true })).body.dmEnabled, true);

  // ---------------- F. secrets ----------------
  const allCodes = ['c1', 'c1b', 'oldCode', 'newCode', 'cr7', 'cr8'];
  const secrets = [FAKE_TOKEN, 'xoxb-'];
  check('F no token in any response', !bodies.some(t => t.includes(FAKE_TOKEN) || /xox[a-z]-/.test(t)));
  const codeVals = [c1, c1b, oldCode, newCode, cr7, cr8].filter(Boolean);
  check('F no confirmation code in any response body', !bodies.some(t => codeVals.some(c => t.includes(`"${c}"`) || t.includes(c))), 'code substring found (may be coincidence in ids)');
  const logs = captured.join('');
  check('F no token in logs', !logs.includes(FAKE_TOKEN));
  check('F no code in logs', !codeVals.some(c => logs.includes(c) && c.length === 6 && new RegExp(`(?<!\\d)${c}(?!\\d)`).test(logs)));
  const dbText = JSON.stringify((await h.client.query(`SELECT to_jsonb(e) FROM app.notification_setting_events e WHERE "actorUserId"=ANY($1::uuid[])`, [h.owned.userIds])).rows)
    + JSON.stringify((await h.client.query(`SELECT to_jsonb(w) FROM app.slack_workspace_state w`)).rows);
  check('F no token in DB rows', !dbText.includes(FAKE_TOKEN));
  const challRows = JSON.stringify((await h.client.query(`SELECT * FROM app.slack_link_challenges WHERE "userId"=ANY($1::uuid[])`, [h.owned.userIds])).rows);
  check('F code not stored plain', !codeVals.some(c => new RegExp(`"${c}"`).test(challRows)));

  // ---------------- G. disabled config ----------------
  disabledSlack = createFakeSlack(); const dbase = await disabledSlack.listen();
  const { createHarness: ch2 } = await import('./lib/b5-harness.mjs');
  disabled = await ch2({ slackBase: dbase, enabled: false });
  const dad = await disabled.createUser('admin', 'ACTIVE', 'SUPER_ADMIN'); const DA = await disabled.createSession(dad);
  r = await disabled.request(DA, '/api/admin/slack/status');
  eq('G disabled -> NOT_CONFIGURED', [r.body.enabled, r.body.status, r.body.teamName], [false, 'NOT_CONFIGURED', null]);
  r = await disabled.request(DA, '/api/admin/slack/check', 'POST');
  eq('G disabled check', [r.status, r.body.status], [200, 'NOT_CONFIGURED']);
  eq('G disabled: no Slack requests', disabledSlack.state.requests.length, 0);
  const dm = await disabled.createSession(await disabled.createUser('m'));
  eq('G disabled member available=false', (await disabled.request(dm, '/api/account/slack')).body.available, false);
  eq('G disabled start 409', (await disabled.request(dm, '/api/account/slack/link/start', 'POST', {})).body?.error?.code, 'SLACK_NOT_READY');
} catch (e) {
  fatal = (e?.stack ?? String(e)).split('\n').slice(0, 4).join(' | ').slice(0, 400);
} finally {
  if (disabled) { const c = await disabled.close(null); if (c.problems.length) results.push({ name: 'cleanup disabled-harness', ok: false, detail: c.problems }); }
  if (h) {
    const c = await h.close(snap);
    cleanup = c.problems;
    if (snap) {
      const after = c.after ?? await snapshotAfter(h.client).catch(() => null);
      restoredOk = after ? verifyRestored(snap, after) : null;
      const strip = c => ({ ...c, throttles: 0 }); const countsEq = after ? JSON.stringify(strip(snap.counts)) === JSON.stringify(strip(after.counts)) : null;
      results.push({ name: 'Z shared rows restored to pre-run values', ok: restoredOk === true, detail: restoredOk ? undefined : 'mismatch' });
      results.push({ name: 'Z table counts equal pre-run (auth_throttles excluded: self-expiring windows)', ok: countsEq === true, detail: countsEq ? undefined : { before: snap.counts, after: after?.counts } });
    }
  }
  await slack.close(); if (disabledSlack) await disabledSlack.close();
  mkdirSync(RUN_DIR, { recursive: true });
  const failed = results.filter(x => !x.ok);
  const out = { total: results.length, pass: results.length - failed.length, fail: failed.length, fatal, cleanupProblems: cleanup, failed, all: results.map(x => (x.ok ? 'PASS ' : 'FAIL ') + x.name) };
  writeFileSync(join(RUN_DIR, `api-${process.argv[2] ?? '1'}.json`), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ total: out.total, pass: out.pass, fail: out.fail, fatal, cleanupProblems: cleanup, failed: failed.slice(0, 12) }, null, 1));
  process.exitCode = fatal || failed.length ? 1 : 0;
}
