import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../src/features/auth/session.ts';
import {
  markExternal, accountMode, applyLocks, buildBody, isDirty, isVersionConflict, lookupProblem, notificationEvents, parseAccount, parseConnection,
  parseLookup, parseDeliverySummary, failureReasons, failureHelp, parseSettings, slackMessage, slackRequest, testTargetReady, toDraft, toggleRule, unconfirmedExternal,
  type NotificationSettings,
} from '../src/features/slack/slack.ts';

const building = '11111111-1111-4111-8111-111111111111';
const connection = () => ({ enabled: true, status: 'CONNECTED', envLabel: 'TEST', teamName: 'space-hub-test', missingScopes: [], disconnected: false, checkedAt: '2026-12-28T01:00:00.000Z' });
const rules = () => notificationEvents.map(event => ({ event, dm: false, publicChannel: false, adminChannel: false }));
const locks = () => [
  { event: 'MEMBERSHIP_SUBMITTED', field: 'publicChannel', value: false, reason: 'PRIVATE_EVENT' },
  { event: 'ADMIN_CANCELLED', field: 'dm', value: true, reason: 'MANDATORY_DM' },
];
const settings = (over: Record<string, unknown> = {}) => ({
  version: 1, defaultPublicChannel: null, adminChannel: { id: 'C0123ABCD', name: 'ops', extShared: false }, rules: rules(), locks: locks(),
  buildingChannels: [{ buildingId: building, buildingName: '본관', channel: null }], updatedAt: '2026-12-28T01:00:00.000Z', ...over,
});
const account = (over: Record<string, unknown> = {}) => ({
  available: true, eligible: true, link: null, pending: null, dmEnabled: true, mandatoryEvents: ['ADMIN_CANCELLED', 'BLOCK_IMPACT'], ...over,
});
const response = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

test('B5 connection parser is exact-key', () => {
  assert.equal(parseConnection(connection()).status, 'CONNECTED');
  assert.equal(parseConnection({ ...connection(), envLabel: 'PROD' }).envLabel, 'PROD');
  assert.throws(() => parseConnection({ ...connection(), envLabel: 'STAGE' }));
  assert.throws(() => parseConnection({ ...connection(), token: 'x' }));
  assert.throws(() => parseConnection({ ...connection(), status: 'BROKEN' }));
  assert.equal(parseConnection({ ...connection(), teamName: null, checkedAt: null, enabled: false, status: 'NOT_CONFIGURED' }).teamName, null);
});

test('B5 lookup and settings parsers reject extra or malformed data', () => {
  assert.equal(parseLookup({ id: 'C0123ABCD', name: 'a', archived: false, isMember: true, extShared: false }).isMember, true);
  assert.throws(() => parseLookup({ id: 'c0123', name: 'a', archived: false, isMember: true, extShared: false }));
  assert.equal(parseSettings(settings()).rules.length, 10);
  assert.throws(() => parseSettings(settings({ rules: rules().slice(1) })));
  assert.throws(() => parseSettings(settings({ rules: [...rules().reverse()] })));
  assert.throws(() => parseSettings(settings({ extra: 1 })));
  assert.throws(() => parseSettings(settings({ buildingChannels: [{ buildingId: 'x', buildingName: 'a', channel: null }] })));
  assert.throws(() => parseSettings(settings({ locks: [{ event: 'X', field: 'dm', value: true, reason: 'MANDATORY_DM' }] })));
});

test('B5 account parser', () => {
  assert.equal(parseAccount(account()).dmEnabled, true);
  assert.equal(parseAccount(account({ link: { slackUserIdSuffix: 'AB12', linkedAt: '2026-12-28T01:00:00.000Z' } })).link?.slackUserIdSuffix, 'AB12');
  assert.throws(() => parseAccount(account({ pending: { expiresAt: '2026-12-28T01:00:00.000Z' } })));
  assert.throws(() => parseAccount(account({ link: { slackUserIdSuffix: 'AB12', linkedAt: '2026-12-28T01:00:00.000Z', slackUserId: 'U1' } })));
  assert.throws(() => parseAccount({ ...account(), extra: true }));
});

test('B5 account mode follows eligibility, availability, link and pending', () => {
  assert.equal(accountMode(parseAccount(account({ eligible: false }))), 'PENDING_APPROVAL');
  assert.equal(accountMode(parseAccount(account({ available: false }))), 'UNAVAILABLE');
  assert.equal(accountMode(parseAccount(account())), 'IDLE');
  assert.equal(accountMode(parseAccount(account({ pending: { expiresAt: '2026-12-28T01:00:00.000Z', remainingAttempts: 5 } }))), 'CODE');
  assert.equal(accountMode(parseAccount(account({ available: false, link: { slackUserIdSuffix: 'AB12', linkedAt: '2026-12-28T01:00:00.000Z' } }))), 'LINKED');
});

test('B5 locks come from the server response and cannot be toggled', () => {
  const parsed = parseSettings(settings());
  const locked = applyLocks(parsed.rules, parsed.locks);
  assert.equal(locked.find(rule => rule.event === 'ADMIN_CANCELLED')!.dm, true);
  assert.equal(toggleRule(locked, parsed.locks, 'ADMIN_CANCELLED', 'dm'), locked);
  const next = toggleRule(locked, parsed.locks, 'RESERVATION_CREATED', 'dm');
  assert.equal(next.find(rule => rule.event === 'RESERVATION_CREATED')!.dm, true);
});

test('B5 save body: only changed buildings, external channels need confirmation', () => {
  const parsed: NotificationSettings = parseSettings(settings());
  const draft = toDraft(parsed);
  assert.equal(isDirty(parsed, draft), false);
  const external = { id: 'C9999XYZ', name: 'shared', extShared: true };
  const changed = { ...draft, buildingChannels: { [building]: external }, defaultPublicChannel: { id: 'C1111AAA', name: 'pub', extShared: false } };
  assert.equal(isDirty(parsed, changed), true);
  assert.deepEqual(unconfirmedExternal(changed).map(channel => channel.id), ['C9999XYZ']);
  let body = buildBody(parsed, changed);
  assert.deepEqual(body.buildingChannels, [{ buildingId: building, channelId: 'C9999XYZ' }]);
  assert.deepEqual(body.allowExternalChannelIds, []);
  assert.equal(body.version, 1);
  body = buildBody(parsed, { ...changed, confirmedExternal: ['C9999XYZ'] });
  assert.deepEqual(body.allowExternalChannelIds, ['C9999XYZ']);
  assert.equal(buildBody(parsed, draft).buildingChannels.length, 0);
  assert.equal(body.rules.length, 10);
});

test('B5 test target readiness uses saved channels only', () => {
  const parsed = parseSettings(settings());
  assert.equal(testTargetReady(parsed, 'DEFAULT_PUBLIC', ''), false);
  assert.equal(testTargetReady(parsed, 'ADMIN', ''), true);
  assert.equal(testTargetReady(parsed, 'BUILDING', building), false);
  assert.equal(testTargetReady({ ...parsed, defaultPublicChannel: { id: 'C1111AAA', name: 'p', extShared: false } }, 'BUILDING', building), true);
});

test('B5 channel lookup problems', () => {
  assert.match(lookupProblem({ id: 'C0123ABCD', name: 'a', archived: true, isMember: true, extShared: false })!, /보관/);
  assert.match(lookupProblem({ id: 'C0123ABCD', name: 'a', archived: false, isMember: false, extShared: false })!, /앱/);
  assert.equal(lookupProblem({ id: 'C0123ABCD', name: 'a', archived: false, isMember: true, extShared: false }), null);
});

test('B5 request keeps error details and sends csrf only for writes', async () => {
  const seen: { path: string; init: RequestInit }[] = [];
  const failing = async (path: string, init: RequestInit) => { seen.push({ path, init }); return response(400, { error: { code: 'SLACK_LINK_CODE_INVALID', message: 'm', details: { remainingAttempts: 2 } } }); };
  await assert.rejects(slackRequest('/api/account/slack/link/confirm', { method: 'POST', csrfToken: 'tok', body: { code: '123456' } }, failing), (error: unknown) => {
    assert.ok(error instanceof AuthError);
    assert.equal(slackMessage(error), '코드가 올바르지 않습니다. 남은 시도 2회입니다.');
    return true;
  });
  assert.equal((seen[0].init.headers as Record<string, string>)['X-CSRF-Token'], 'tok');
  await slackRequest('/api/admin/slack/status', {}, async (path, init) => { seen.push({ path, init }); return response(200, connection()); });
  assert.equal(seen[1].init.headers, undefined);
  const retry = async () => response(429, { error: { code: 'SLACK_TEST_RATE_LIMITED', message: 'm', retryAfter: 40 } });
  await assert.rejects(slackRequest('/x', { method: 'POST', csrfToken: 't' }, retry), (error: unknown) => {
    assert.match(slackMessage(error), /1분에 1회.*40초/);
    return true;
  });
});

test('B5 messages: every contract error code has Korean text', () => {
  const codes: [number, string][] = [
    [409, 'SLACK_DISCONNECTED'], [409, 'SLACK_NOT_READY'], [400, 'SLACK_CHANNEL_ID_INVALID'], [404, 'SLACK_CHANNEL_NOT_FOUND'],
    [429, 'SLACK_RATE_LIMITED'], [400, 'NOTIFICATION_SETTINGS_INVALID'], [400, 'NOTIFICATION_RULE_LOCKED'], [400, 'SLACK_CHANNEL_INVALID'],
    [400, 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED'], [409, 'NOTIFICATION_SETTINGS_VERSION_CONFLICT'], [409, 'SLACK_CHANNEL_NOT_SET'],
    [429, 'SLACK_TEST_RATE_LIMITED'], [502, 'SLACK_SEND_FAILED'], [403, 'MEMBER_NOT_APPROVED'], [409, 'SLACK_ALREADY_LINKED'],
    [404, 'SLACK_USER_NOT_FOUND'], [400, 'SLACK_USER_NOT_ELIGIBLE'], [409, 'SLACK_USER_TAKEN'], [429, 'SLACK_LINK_RATE_LIMITED'],
    [409, 'SLACK_LINK_NOT_PENDING'], [410, 'SLACK_LINK_CODE_EXPIRED'], [400, 'SLACK_LINK_CODE_INVALID'],
    [403, 'MFA_FRESH_REQUIRED'], [401, 'UNAUTHENTICATED'], [403, 'FORBIDDEN'],
  ];
  for (const [status, code] of codes) {
    const text = slackMessage(new AuthError(status, code));
    assert.match(text, /[가-힣]/, code);
    assert.doesNotMatch(text, /SLACK_|xox/, code);
  }
  assert.ok(isVersionConflict(new AuthError(409, 'NOTIFICATION_SETTINGS_VERSION_CONFLICT')));
  assert.match(slackMessage(new AuthError(409, 'NOTIFICATION_SETTINGS_VERSION_CONFLICT')), /다시 불러/);
  assert.match(slackMessage(new AuthError(401, 'UNAUTHENTICATED')), /로그인/);
  assert.match(slackMessage(new Error('boom')), /Slack/);
});

test('B5 kept channel reported as external gets a confirmation again; rate limit shows wait', () => {
  const parsed = parseSettings(settings({ defaultPublicChannel: { id: 'C1111AAA', name: 'pub', extShared: false } }));
  const draft = markExternal(toDraft(parsed), 'C1111AAA');
  assert.equal(draft.defaultPublicChannel?.extShared, true);
  assert.deepEqual(unconfirmedExternal(draft).map(channel => channel.id), ['C1111AAA']);
  assert.equal(buildBody(parsed, { ...draft, confirmedExternal: ['C1111AAA'] }).allowExternalChannelIds[0], 'C1111AAA');
  const limited = new AuthError(429, 'SLACK_LINK_RATE_LIMITED', 45);
  assert.match(slackMessage(limited), /1분에 1회.*45초/);
});

test('B6 delivery summary parser is exact-key and covers every reason', () => {
  const summary = { since: '2026-12-27T01:00:00.000Z', sent: 1, waiting: 0, failed: 2, skipped: 3, failures: [{ reason: 'NOT_IN_CHANNEL', count: 2 }], lastSentAt: null };
  assert.equal(parseDeliverySummary(summary).failures[0].count, 2);
  assert.throws(() => parseDeliverySummary({ ...summary, extra: 1 }));
  assert.throws(() => parseDeliverySummary({ ...summary, failed: -1 }));
  assert.throws(() => parseDeliverySummary({ ...summary, failures: [{ reason: 'NOPE', count: 1 }] }));
  assert.throws(() => parseDeliverySummary({ ...summary, failures: [{ reason: 'OTHER', count: 1, to: 'x' }] }));
  assert.equal(failureReasons.length, 9);
  for (const reason of failureReasons) assert.ok(failureHelp[reason].action.length > 0);
});
