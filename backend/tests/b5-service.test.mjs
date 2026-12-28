import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';
import { HttpSlackClient, SlackApiError, maskSlackSecrets } from '../dist/src/modules/slack/slack-client.js';
import { settingsInput, linkStartInput, linkConfirmInput, RULE_LOCKS, NOTIFICATION_EVENTS } from '../dist/src/modules/slack/slack-policy.js';
import { SlackWorkspaceService, REQUIRED_SCOPES } from '../dist/src/modules/slack/slack-workspace.service.js';
import { NotificationSettingsService } from '../dist/src/modules/slack/notification-settings.service.js';
import { SlackLinkService } from '../dist/src/modules/slack/slack-link.service.js';
import { validateSlackSettings } from '../scripts/slack-settings.mjs';

const TOKEN = 'xoxb-1234567890-secretvalue';
const config = { target: 'dev', enabled: true, botToken: TOKEN, teamId: 'T0123ABC', envLabel: 'TEST', apiBase: 'https://slack.com/api' };
const rejects = (promise, code, status) => assert.rejects(promise, error => error instanceof AuthError && error.code === code && error.getStatus() === status);
const rule = event => ({ event, dm: ['ADMIN_CANCELLED', 'BLOCK_IMPACT'].includes(event), publicChannel: false, adminChannel: false });
const body = (patch = {}) => ({ version: 1, defaultPublicChannelId: null, adminChannelId: null, rules: NOTIFICATION_EVENTS.map(rule), buildingChannels: [], allowExternalChannelIds: [], ...patch });

function response(json, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(json), { status, headers });
}

test('B5 settings: env loader defaults, token shape, loopback-only base', () => {
  const off = validateSlackSettings({}, 'dev');
  assert.equal(off.enabled, false);
  assert.equal(off.apiBase, 'https://slack.com/api');
  assert.throws(() => validateSlackSettings({ SLACK_ENABLED: 'true' }, 'dev'));
  assert.throws(() => validateSlackSettings({ SLACK_API_BASE: 'https://evil.example/api' }, 'dev'));
  assert.equal(validateSlackSettings({ SLACK_API_BASE: 'http://127.0.0.1:9999/api' }, 'test').apiBase, 'http://127.0.0.1:9999/api');
  assert.throws(() => validateSlackSettings({ SLACK_BOT_TOKEN: 'xoxp-1234567890-abc' }, 'dev'));
});

test('B5 client: scopes header, error mapping, no token in errors', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push([url, init]);
    if (url.endsWith('auth.test')) return response({ ok: true, team_id: 'T0123ABC', team: 'ws', user_id: 'UBOT1234' }, { headers: { 'x-oauth-scopes': 'chat:write, im:write' } });
    if (url.endsWith('conversations.info')) return response({ ok: false, error: 'channel_not_found' });
    if (url.endsWith('users.lookupByEmail')) return response({ ok: false, error: 'users_not_found' });
    if (url.endsWith('chat.postMessage')) return response({}, { status: 429, headers: { 'retry-after': '12' } });
    if (url.endsWith('conversations.open')) return response({ ok: false, error: 'token_revoked' });
    throw new TypeError(`fetch failed ${TOKEN}`);
  };
  const client = new HttpSlackClient(config, fetcher);
  const info = await client.authTest();
  assert.deepEqual(info.scopes, ['chat:write', 'im:write']);
  assert.equal(calls[0][1].headers.authorization, `Bearer ${TOKEN}`);
  await assert.rejects(client.conversationInfo('C0123ABCD'), error => error instanceof SlackApiError && error.kind === 'CHANNEL_NOT_FOUND');
  assert.equal(await client.lookupByEmail('a@b.c'), null);
  await assert.rejects(client.postMessage('C0123ABCD', 'x'), error => error.kind === 'RATE_LIMITED' && error.retryAfter === 12);
  await assert.rejects(client.openDm('U0123ABCD'), error => error.kind === 'TOKEN_INVALID');
  await assert.rejects(client.userInfo('U0123ABCD'), error => error.kind === 'UNREACHABLE' && !JSON.stringify(error).includes(TOKEN) && !error.message.includes(TOKEN));
  assert.equal(maskSlackSecrets(`a ${TOKEN} b xoxp-999-abc`).includes('secret'), false);
});

test('B5 policy: rules need all 10 events once and honour the fixed locks', () => {
  assert.equal(RULE_LOCKS.length, 7);
  assert.equal(settingsInput(body()).rules.length, 10);
  assert.throws(() => settingsInput(body({ rules: NOTIFICATION_EVENTS.slice(1).map(rule) })), error => error.code === 'NOTIFICATION_SETTINGS_INVALID');
  assert.throws(() => settingsInput(body({ rules: [...NOTIFICATION_EVENTS.slice(1).map(rule), rule('BLOCK_IMPACT')] })), error => error.code === 'NOTIFICATION_SETTINGS_INVALID');
  const locked = patch => body({ rules: NOTIFICATION_EVENTS.map(event => ({ ...rule(event), ...(patch[event] ?? {}) })) });
  for (const patch of [{ MEMBERSHIP_DECIDED: { publicChannel: true } }, { ADMIN_CANCELLED: { dm: false } }, { BLOCK_IMPACT: { dm: false } },
    { MEMBERSHIP_SUBMITTED: { dm: true } }, { DELIVERY_FAILED: { dm: true } }, { DELIVERY_FAILED: { publicChannel: true } }]) {
    assert.throws(() => settingsInput(locked(patch)), error => error.code === 'NOTIFICATION_RULE_LOCKED');
  }
  assert.throws(() => settingsInput(body({ defaultPublicChannelId: 'bad' })), error => error.code === 'SLACK_CHANNEL_ID_INVALID');
  assert.throws(() => settingsInput({ ...body(), extra: 1 }));
  assert.throws(() => linkStartInput({ slackUserId: 'x' }));
  assert.deepEqual(linkStartInput({}), { slackUserId: null });
  assert.throws(() => linkConfirmInput({ code: '12345' }));
  assert.equal(linkConfirmInput({ code: '012345' }), '012345');
});

function memoryDb(initial = {}) {
  const state = { id: 1, status: 'NOT_CONFIGURED', teamName: null, missingScopes: [], disconnected: false, checkedAt: null, version: 1, ...initial };
  const links = new Map(), challenges = new Map(), prefs = new Map();
  const db = {
    state, links, challenges, prefs,
    $transaction: async work => work(db),
    $executeRaw: async () => 0,
    $queryRaw: async () => [{ disconnected: state.disconnected }],
    slackWorkspaceState: {
      upsert: async ({ create, update }) => { Object.assign(state, update.version ? { ...update, version: state.version + 1 } : update); void create; return state; },
      updateMany: async ({ data }) => { Object.assign(state, { ...data, version: state.version + 1 }); return { count: 1 }; }
    },
    slackMemberLink: {
      findUnique: async ({ where }) => where.userId ? links.get(where.userId) ?? null : [...links.values()].find(row => row.slackUserId === where.slackUserId) ?? null,
      create: async ({ data }) => { links.set(data.userId, { ...data, linkedAt: new Date() }); },
      deleteMany: async ({ where }) => { db.order.push('delete-link'); links.delete(where.userId); }
    },
    slackLinkChallenge: {
      findUnique: async ({ where }) => challenges.get(where.userId) ?? null,
      updateMany: async ({ where, data }) => { for (const row of challenges.values()) if (where.id === row.id || where.userId === row.userId) Object.assign(row, data); },
      deleteMany: async ({ where }) => { for (const [key, row] of challenges) if (where.userId === key || where.id === row.id) challenges.delete(key); },
      delete: async ({ where }) => { challenges.delete(where.userId); },
      create: async ({ data }) => { challenges.set(data.userId, { failedAttempts: 0, createdAt: new Date(), ...data }); },
      update: async ({ where, data }) => { Object.assign(challenges.get(where.userId), data); }
    },
    memberNotificationPref: {
      findUnique: async ({ where }) => prefs.get(where.userId) ?? null,
      upsert: async ({ create, update, where }) => { prefs.set(where.userId, prefs.has(where.userId) ? { ...prefs.get(where.userId), ...update } : create); }
    },
    user: { findUnique: async () => ({ status: 'ACTIVE' }) },
    order: [],
    $queryRaw: async sql => { db.order.push(String(sql.join?.('?') ?? sql).includes('FOR UPDATE') ? 'lock' : 'raw'); return []; },
    $transaction: async work => work(db)
  };
  return db;
}

function fakeClient(over = {}) {
  const sent = [];
  return {
    sent,
    authTest: async () => ({ teamId: 'T0123ABC', teamName: 'ws', botUserId: 'UBOT1234', scopes: REQUIRED_SCOPES }),
    conversationInfo: async id => ({ id, name: 'chan', archived: false, isMember: true, extShared: false }),
    lookupByEmail: async () => ({ id: 'U0AAAA1234', teamId: 'T0123ABC', deleted: false, bot: false, guest: false }),
    userInfo: async id => ({ id, teamId: 'T0123ABC', deleted: false, bot: false, guest: false }),
    openDm: async () => 'D0123ABCD',
    postMessage: async (channel, text) => { sent.push([channel, text]); },
    ...over
  };
}
const gate = { initial: async () => ({ id: 'admin' }), safe: work => work() };
const req = { body: undefined };

test('B5 workspace: check transitions, disconnect gating, disabled state makes no call', async () => {
  const db = memoryDb();
  const client = fakeClient();
  const service = new SlackWorkspaceService(db, gate, config, client);
  assert.equal((await service.check(req)).status, 'CONNECTED');
  client.authTest = async () => ({ teamId: 'T9999999', teamName: 'other', botUserId: 'U', scopes: REQUIRED_SCOPES });
  const wrong = await service.check(req);
  assert.equal(wrong.status, 'WRONG_WORKSPACE');
  assert.equal(wrong.teamName, null);
  client.authTest = async () => ({ teamId: 'T0123ABC', teamName: 'ws', botUserId: 'U', scopes: ['chat:write'] });
  const scope = await service.check(req);
  assert.equal(scope.status, 'SCOPE_MISSING');
  assert.ok(scope.missingScopes.includes('im:write'));
  client.authTest = async () => { throw new SlackApiError('TOKEN_INVALID'); };
  assert.equal((await service.check(req)).status, 'TOKEN_INVALID');
  client.authTest = async () => { throw new SlackApiError('UNREACHABLE'); };
  assert.equal((await service.check(req)).status, 'UNREACHABLE');
  client.authTest = async () => { throw new SlackApiError('RATE_LIMITED', 7); };
  await rejects(service.check(req), 'SLACK_RATE_LIMITED', 429);
  assert.equal(JSON.stringify(await service.status(req)).includes('xoxb'), false);
  await service.disconnect(req);
  await rejects(service.check(req), 'SLACK_DISCONNECTED', 409);
  await rejects(service.lookup(req, { channelId: 'C0123ABCD' }), 'SLACK_DISCONNECTED', 409);
  client.authTest = async () => ({ teamId: 'T0123ABC', teamName: 'ws', botUserId: 'U', scopes: REQUIRED_SCOPES });
  assert.equal((await service.reconnect(req)).status, 'CONNECTED');
  const off = new SlackWorkspaceService(memoryDb(), gate, { ...config, enabled: false }, { authTest: async () => { throw new Error('no external call'); } });
  const view = await off.check(req);
  assert.equal(view.status, 'NOT_CONFIGURED');
  assert.equal(view.enabled, false);
});

test('B5 workspace: channel lookup errors and test-message rules', async () => {
  const db = memoryDb({ status: 'CONNECTED' });
  db.notificationSettings = { findUnique: async () => ({ adminChannelId: 'C0ADMIN123', defaultPublicChannelId: null }) };
  db.building = { findUnique: async () => ({ id: 'b' }) };
  db.buildingSlackChannel = { findUnique: async () => null };
  const client = fakeClient();
  const service = new SlackWorkspaceService(db, gate, config, client);
  await rejects(service.lookup(req, { channelId: 'nope' }), 'SLACK_CHANNEL_ID_INVALID', 400);
  assert.equal((await service.lookup(req, { channelId: 'C0123ABCD' })).isMember, true);
  client.conversationInfo = async () => { throw new SlackApiError('CHANNEL_NOT_FOUND'); };
  await rejects(service.lookup(req, { channelId: 'C0123ABCD' }), 'SLACK_CHANNEL_NOT_FOUND', 404);
  await rejects(service.testMessage(req, { target: 'DEFAULT_PUBLIC' }), 'SLACK_CHANNEL_NOT_SET', 409);
  const sent = await service.testMessage(req, { target: 'ADMIN' });
  assert.ok(sent.sentAt);
  assert.deepEqual(client.sent[0], ['C0ADMIN123', '[space-hub TEST] 연결 확인용 테스트 메시지입니다.']);
  await rejects(service.testMessage(req, { target: 'ADMIN' }), 'SLACK_TEST_RATE_LIMITED', 429);
  db.state.status = 'TOKEN_INVALID';
  await rejects(service.lookup(req, { channelId: 'C0123ABCD' }), 'SLACK_NOT_READY', 409);
});

function linkHarness({ status = 'ACTIVE', state = { status: 'CONNECTED' }, client = fakeClient() } = {}) {
  const db = memoryDb(state);
  const workspace = new SlackWorkspaceService(db, gate, config, client);
  const actor = { id: 'user-1', email: 'u@example.com', status, tokenHash: 'h' };
  const auth = {
    authenticate: async () => actor,
    security: { origin() { }, csrf() { }, hmac: (domain, value) => createHmac('sha256', 'k').update(domain + value).digest('hex') },
    browser: { rate: async () => { } }
  };
  return { service: new SlackLinkService(db, auth, workspace), db, client, actor };
}
const lastCode = client => /(\d{6})/.exec(client.sent.at(-1)[1])[1];

test('B5 link: start gating errors', async () => {
  await rejects(linkHarness({ status: 'PENDING' }).service.start(req, {}), 'MEMBER_NOT_APPROVED', 403);
  await rejects(linkHarness({ state: { status: 'TOKEN_INVALID' } }).service.start(req, {}), 'SLACK_NOT_READY', 409);
  await rejects(linkHarness({ state: { status: 'CONNECTED', disconnected: true } }).service.start(req, {}), 'SLACK_NOT_READY', 409);
  await rejects(linkHarness({ client: fakeClient({ lookupByEmail: async () => null }) }).service.start(req, {}), 'SLACK_USER_NOT_FOUND', 404);
  for (const patch of [{ guest: true }, { bot: true }, { deleted: true }, { teamId: 'T9999999' }]) {
    const client = fakeClient({ lookupByEmail: async () => ({ id: 'U0AAAA1234', teamId: 'T0123ABC', deleted: false, bot: false, guest: false, ...patch }) });
    await rejects(linkHarness({ client }).service.start(req, {}), 'SLACK_USER_NOT_ELIGIBLE', 400);
  }
  const taken = linkHarness();
  taken.db.links.set('other', { userId: 'other', slackUserId: 'U0AAAA1234' });
  await rejects(taken.service.start(req, {}), 'SLACK_USER_TAKEN', 409);
  const linked = linkHarness();
  linked.db.links.set('user-1', { userId: 'user-1', slackUserId: 'U0BBBB1234', linkedAt: new Date() });
  await rejects(linked.service.start(req, {}), 'SLACK_ALREADY_LINKED', 409);
  const failing = linkHarness({ client: fakeClient({ openDm: async () => { throw new SlackApiError('NOT_IN_CHANNEL'); } }) });
  await assert.rejects(failing.service.start(req, {}), error => error.code === 'SLACK_SEND_FAILED' && error.getStatus() === 502 && error.details.reason === 'NOT_IN_CHANNEL');
  assert.equal(failing.db.challenges.get('user-1').failedAttempts, 5);
  assert.equal((await failing.service.get(req)).pending, null);
  await rejects(failing.service.start(req, {}), 'SLACK_LINK_RATE_LIMITED', 429);
});

test('B5 link: code flow, wrong codes lock out, restart invalidates, 60s cooldown, no code in view', async () => {
  const h = linkHarness();
  const started = await h.service.start(req, {});
  assert.equal(started.remainingAttempts, 5);
  assert.equal(JSON.stringify(started).includes(lastCode(h.client)), false);
  assert.ok(!('codeHash' in started));
  await assert.rejects(h.service.start(req, {}), error => error.code === 'SLACK_LINK_RATE_LIMITED' && error.getStatus() === 429 && error.details.retryAfter > 0);
  const pendingView = await h.service.get(req);
  assert.equal(pendingView.pending.remainingAttempts, 5);
  assert.equal(JSON.stringify(h.db.challenges.get('user-1')).includes(lastCode(h.client)), false);
  const code = lastCode(h.client);
  const wrong = code === '000000' ? '000001' : '000000';
  await assert.rejects(h.service.confirm(req, { code: wrong }), error => error.code === 'SLACK_LINK_CODE_INVALID' && error.details.remainingAttempts === 4);
  const done = await h.service.confirm(req, { code });
  assert.deepEqual(Object.keys(done.link).sort(), ['linkedAt', 'slackUserIdSuffix']);
  assert.equal(done.link.slackUserIdSuffix, '1234');
  assert.equal(done.pending, null);
  await rejects(h.service.confirm(req, { code }), 'SLACK_LINK_NOT_PENDING', 409);
  const after = await h.service.unlink(req);
  assert.equal(after.link, null);
  assert.equal((await h.service.unlink(req)).link, null);

  const lock = linkHarness();
  await lock.service.start(req, {});
  const real = lastCode(lock.client);
  const bad = real === '000000' ? '000001' : '000000';
  for (let i = 4; i >= 0; i -= 1) {
    await assert.rejects(lock.service.confirm(req, { code: bad }), error => error.code === 'SLACK_LINK_CODE_INVALID' && error.details.remainingAttempts === i);
  }
  await rejects(lock.service.confirm(req, { code: real }), 'SLACK_LINK_NOT_PENDING', 409);

  const expired = linkHarness();
  await expired.service.start(req, {});
  expired.db.challenges.get('user-1').expiresAt = new Date(Date.now() - 1000);
  assert.equal((await expired.service.get(req)).pending, null);
  await rejects(expired.service.confirm(req, { code: '123456' }), 'SLACK_LINK_CODE_EXPIRED', 410);

  const race = linkHarness();
  await race.service.start(req, {});
  race.db.links.set('other', { userId: 'other', slackUserId: 'U0AAAA1234' });
  await rejects(race.service.confirm(req, { code: lastCode(race.client) }), 'SLACK_USER_TAKEN', 409);
});

test('B5 prefs: boolean only, saved without a link, mandatory events listed', async () => {
  const h = linkHarness({ status: 'PENDING' });
  const view = await h.service.prefs(req, { dmEnabled: false });
  assert.equal(view.dmEnabled, false);
  assert.equal(view.eligible, false);
  assert.deepEqual(view.mandatoryEvents, ['ADMIN_CANCELLED', 'BLOCK_IMPACT']);
  await assert.rejects(h.service.prefs(req, { dmEnabled: 'no' }), error => error.code === 'VALIDATION_FAILED');
});

function settingsHarness(stateOver = { status: 'TOKEN_INVALID', disconnected: true }) {
  const row = { id: 1, version: 1, defaultPublicChannelId: 'C0PUBLIC1', defaultPublicChannelName: 'pub', defaultPublicChannelExtShared: true,
    adminChannelId: 'C0ADMIN123', adminChannelName: 'adm', adminChannelExtShared: false, updatedAt: new Date() };
  const rules = NOTIFICATION_EVENTS.map(event => ({ event, ...rule(event) }));
  const building = { id: 'b1111111-1111-4111-8111-111111111111', name: 'Main', status: 'ACTIVE' };
  const buildingRows = new Map([[building.id, { buildingId: building.id, channelId: 'C0BUILD12', channelName: 'bld', extShared: false }]]);
  const calls = [];
  const db = {
    ...memoryDb(stateOver),
    notificationSettings: {
      upsert: async () => row, findUniqueOrThrow: async () => row,
      update: async ({ data }) => { const { version, ...rest } = data; Object.assign(row, rest, { version: row.version + version.increment }); }
    },
    notificationEventRule: { findMany: async () => rules, update: async ({ where, data }) => { Object.assign(rules.find(item => item.event === where.event), data); } },
    building: { count: async () => 1, findMany: async () => [{ ...building, slackChannel: buildingRows.get(building.id) ?? null }] },
    buildingSlackChannel: {
      findMany: async () => [...buildingRows.values()],
      deleteMany: async ({ where }) => { buildingRows.delete(where.buildingId); },
      upsert: async ({ create }) => { buildingRows.set(create.buildingId, create); }
    },
    notificationSettingEvent: { create: async ({ data }) => { calls.push(['history', data.kind]); } },
    $executeRaw: async () => 0,
    $queryRaw: async () => [{ version: row.version }]
  };
  db.$transaction = async work => work(db);
  const client = fakeClient({ conversationInfo: async id => { calls.push(['info', id]); return { id, name: 'new', archived: false, isMember: true, extShared: false }; } });
  const workspace = new SlackWorkspaceService(db, gate, config, client);
  const service = new NotificationSettingsService(db, { ...gate, actor: async () => ({ id: 'admin' }) }, workspace);
  const same = (patch = {}) => body({ defaultPublicChannelId: 'C0PUBLIC1', adminChannelId: 'C0ADMIN123',
    buildingChannels: [{ buildingId: building.id, channelId: 'C0BUILD12' }], ...patch });
  return { service, row, rules, buildingRows, calls, same, building };
}

test('B5 settings save: unchanged channels need no Slack call, so rules save even when disconnected', async () => {
  const h = settingsHarness();
  const changed = NOTIFICATION_EVENTS.map(event => ({ ...rule(event), ...(event === 'RESERVATION_CREATED' ? { adminChannel: true } : {}) }));
  const view = await h.service.update(req, h.same({ rules: changed }));
  assert.deepEqual(h.calls.filter(call => call[0] === 'info'), []);
  assert.equal(view.version, 2);
  assert.equal(view.rules.find(item => item.event === 'RESERVATION_CREATED').adminChannel, true);
  assert.deepEqual(view.defaultPublicChannel, { id: 'C0PUBLIC1', name: 'pub', extShared: true });
  assert.deepEqual(view.adminChannel, { id: 'C0ADMIN123', name: 'adm', extShared: false });
  assert.equal(view.buildingChannels[0].channel.name, 'bld');
  assert.deepEqual(h.calls.at(-1), ['history', 'SETTINGS_UPDATED']);
  const cleared = await h.service.update(req, h.same({ version: 2, defaultPublicChannelId: null, adminChannelId: null, buildingChannels: [{ buildingId: h.building.id, channelId: null }] }));
  assert.equal(cleared.defaultPublicChannel, null);
  assert.equal(h.buildingRows.size, 0);
  assert.deepEqual(h.calls.filter(call => call[0] === 'info'), []);
  await rejects(h.service.update(req, h.same({ version: 2 })), 'NOTIFICATION_SETTINGS_VERSION_CONFLICT', 409);
});

test('B5 settings save: only changed channel ids are checked; changing one while disconnected is refused', async () => {
  const blocked = settingsHarness();
  await rejects(blocked.service.update(req, blocked.same({ adminChannelId: 'C0NEWADM1' })), 'SLACK_DISCONNECTED', 409);
  assert.equal(blocked.row.version, 1);
  const h = settingsHarness({ status: 'CONNECTED' });
  const view = await h.service.update(req, h.same({ adminChannelId: 'C0NEWADM1' }));
  // Connected: the changed id and the retained ids are all read from Slack again.
  assert.deepEqual(h.calls.filter(call => call[0] === 'info').map(call => call[1]).sort(), ['C0BUILD12', 'C0NEWADM1', 'C0PUBLIC1']);
  assert.deepEqual(view.adminChannel, { id: 'C0NEWADM1', name: 'new', extShared: false });
  assert.deepEqual(view.defaultPublicChannel, { id: 'C0PUBLIC1', name: 'new', extShared: false });
  await h.service.update(req, h.same({ version: 2, adminChannelId: 'C0NEWADM1', buildingChannels: [{ buildingId: h.building.id, channelId: 'C0OTHER12' }] }));
  assert.equal(h.buildingRows.get(h.building.id).channelId, 'C0OTHER12');
});

test('B5 R01: connected save rechecks retained channels; newly external needs confirm, already confirmed does not', async () => {
  const h = settingsHarness({ status: 'CONNECTED' });
  h.row.defaultPublicChannelExtShared = false;
  const external = async id => { h.calls.push(['info', id]); return { id, name: 'ext', archived: false, isMember: true, extShared: true }; };
  const workspaceClient = h.service.workspace.client;
  workspaceClient.conversationInfo = id => id === 'C0PUBLIC1' ? external(id) : Promise.resolve({ id, name: 'plain', archived: false, isMember: true, extShared: false });
  await assert.rejects(h.service.update(req, h.same()), error => error.code === 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED' && error.details.channelId === 'C0PUBLIC1');
  assert.equal(h.row.version, 1);
  const view = await h.service.update(req, h.same({ allowExternalChannelIds: ['C0PUBLIC1'] }));
  assert.deepEqual(view.defaultPublicChannel, { id: 'C0PUBLIC1', name: 'ext', extShared: true });
  assert.equal(view.adminChannel.name, 'plain');
  // Already stored as external: a retained save does not ask again.
  await h.service.update(req, h.same({ version: 2 }));
  assert.equal(h.row.version, 3);
  workspaceClient.conversationInfo = async () => { throw new SlackApiError('CHANNEL_NOT_FOUND'); };
  await assert.rejects(h.service.update(req, h.same({ version: 3 })), error => error.code === 'SLACK_CHANNEL_INVALID' && error.details.problem === 'NOT_FOUND');
});

test('B5 R02: unlink takes the member row lock before deleting the link', async () => {
  const h = linkHarness();
  h.db.links.set('user-1', { userId: 'user-1', slackUserId: 'U0BBBB1234', linkedAt: new Date() });
  await h.service.unlink(req);
  const order = h.db.order;
  assert.ok(order.indexOf('lock') >= 0 && order.indexOf('lock') < order.indexOf('delete-link'));
});

test('B5 R03: disconnect between staged Slack calls stops the flow before DM', async () => {
  const h = linkHarness();
  let opened = 0;
  h.client.lookupByEmail = async () => { h.db.state.disconnected = true; return { id: 'U0AAAA1234', teamId: 'T0123ABC', deleted: false, bot: false, guest: false }; };
  h.client.openDm = async () => { opened += 1; return 'D1'; };
  await rejects(h.service.start(req, {}), 'SLACK_NOT_READY', 409);
  assert.equal(opened, 0);
  assert.equal(h.client.sent.length, 0);
  const g = linkHarness();
  g.client.openDm = async () => { g.db.state.disconnected = true; return 'D1'; };
  await rejects(g.service.start(req, {}), 'SLACK_NOT_READY', 409);
  assert.equal(g.client.sent.length, 0);
  assert.equal(g.db.challenges.get('user-1').failedAttempts, 5);
});

test('B5 R04: five wrong codes, unlink and failed DM keep the 60s start limit', async () => {
  const h = linkHarness();
  await h.service.start(req, {});
  const bad = lastCode(h.client) === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i += 1) await assert.rejects(h.service.confirm(req, { code: bad }));
  assert.equal((await h.service.get(req)).pending, null);
  await rejects(h.service.confirm(req, { code: bad }), 'SLACK_LINK_NOT_PENDING', 409);
  await assert.rejects(h.service.start(req, {}), error => error.code === 'SLACK_LINK_RATE_LIMITED' && error.getStatus() === 429);
  const u = linkHarness();
  await u.service.start(req, {});
  await u.service.unlink(req);
  assert.equal((await u.service.get(req)).pending, null);
  await assert.rejects(u.service.start(req, {}), error => error.code === 'SLACK_LINK_RATE_LIMITED');
  u.db.challenges.get('user-1').createdAt = new Date(Date.now() - 61000);
  assert.ok((await u.service.start(req, {})).expiresAt);
});
