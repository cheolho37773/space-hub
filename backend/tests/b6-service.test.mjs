import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';
import { rosterAtEvent, planDeliveries, retryOutcome, skipReason, workspaceGate, raisesFailureNotice, RETRY_DELAY_SECONDS } from '../dist/src/modules/notifications/notification-policy.js';
import { buildMessage, escapeSlack, formatPeriod } from '../dist/src/modules/notifications/notification-message.js';
import { changeSummary } from '../dist/src/modules/notifications/outbox-writer.js';
import { NotificationDeliveryService, DEFAULT_NOTIFICATION_WORKER } from '../dist/src/modules/notifications/notification-delivery.service.js';
import { SlackWorkspaceService } from '../dist/src/modules/slack/slack-workspace.service.js';
import { DeliverySummaryService, failureList, summaryNoQuery } from '../dist/src/modules/notifications/delivery-summary.service.js';

const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222', U3 = '33333333-3333-4333-8333-333333333333';
const EV = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', BATCH = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const rule = (dm, publicChannel = false, adminChannel = false) => ({ dm, publicChannel, adminChannel });
const plan = (patch = {}) => planDeliveries({
  eventId: EV, kind: 'RESERVATION_CREATED', notifyChanged: false, addedMemberIds: [], removedMemberIds: [], batchId: null, cancelSource: null,
  organizerId: U1, memberIds: [U1, U2], reviewUserId: null, rules: {}, publicChannelId: 'C0PUBLIC1', adminChannelId: 'C0ADMIN01', ...patch
});

test('B6 plan: organizer who is also a participant gets one DM; off rules plan nothing', () => {
  const rows = plan({ rules: { RESERVATION_CREATED: rule(true) } });
  assert.deepEqual(rows.map(row => [row.route, row.recipientUserId]).sort(), [['DM', U1], ['DM', U2]]);
  assert.deepEqual(plan({ rules: { RESERVATION_CREATED: rule(false) } }), []);
  assert.deepEqual(plan(), []);
});

test('B6 plan: same public and admin channel collapse to one row; dedupe keys are stable', () => {
  const rules = { RESERVATION_CREATED: rule(false, true, true) };
  assert.equal(plan({ rules, adminChannelId: 'C0PUBLIC1' }).length, 1);
  const rows = plan({ rules });
  assert.deepEqual(rows.map(row => row.route), ['PUBLIC', 'ADMIN']);
  assert.deepEqual(plan({ rules }).map(row => row.dedupeKey), rows.map(row => row.dedupeKey));
  assert.equal(new Set(rows.map(row => row.dedupeKey)).size, 2);
});

test('B6 plan: change event skips new members, add and remove go to their own members only', () => {
  const rules = { RESERVATION_CHANGED: rule(true), PARTICIPANT_ADDED: rule(true), PARTICIPANT_REMOVED: rule(true) };
  const rows = plan({ kind: 'RESERVATION_UPDATED', notifyChanged: true, memberIds: [U1, U2, U3], addedMemberIds: [U3], removedMemberIds: [U2], rules });
  const pick = event => rows.filter(row => row.event === event).map(row => row.recipientUserId).sort();
  assert.deepEqual(pick('RESERVATION_CHANGED'), [U1, U2].sort());
  assert.deepEqual(pick('PARTICIPANT_ADDED'), [U3]);
  assert.deepEqual(pick('PARTICIPANT_REMOVED'), [U2]);
  // description or guest-only edits set notifyChanged=false: no change notice, but the roster notices remain.
  const quiet = plan({ kind: 'RESERVATION_UPDATED', notifyChanged: false, memberIds: [U1, U3], addedMemberIds: [U3], rules });
  assert.deepEqual(quiet.map(row => row.event), ['PARTICIPANT_ADDED']);
});

test('B6 plan: admin cancel and block impact DM even when the rule says off', () => {
  const rules = { ADMIN_CANCELLED: rule(false), BLOCK_IMPACT: rule(false, false, true) };
  assert.equal(plan({ kind: 'RESERVATION_CANCELLED', cancelSource: 'ADMIN', rules }).filter(row => row.route === 'DM').length, 2);
  assert.equal(plan({ kind: 'RESERVATION_CANCELLED', cancelSource: 'SELF', rules: { RESERVATION_CANCELLED: rule(false) } }).length, 0);
  assert.equal(plan({ kind: 'RESERVATION_CANCELLED', cancelSource: 'BLOCK', batchId: BATCH, rules }).filter(row => row.route === 'DM').length, 2);
});

test('B6 plan: a block batch shares one channel summary across its reservation events', () => {
  const rules = { BLOCK_IMPACT: rule(true, false, true) };
  const first = plan({ eventId: EV, kind: 'RESERVATION_CANCELLED', cancelSource: 'BLOCK', batchId: BATCH, rules }).filter(row => row.route === 'ADMIN');
  const second = plan({ eventId: U3, kind: 'RESERVATION_CANCELLED', cancelSource: 'BLOCK', batchId: BATCH, rules }).filter(row => row.route === 'ADMIN');
  assert.equal(first[0].dedupeKey, second[0].dedupeKey);
  const dmFirst = plan({ eventId: EV, kind: 'RESERVATION_CANCELLED', cancelSource: 'BLOCK', batchId: BATCH, rules }).find(row => row.route === 'DM');
  const dmSecond = plan({ eventId: U3, kind: 'RESERVATION_CANCELLED', cancelSource: 'BLOCK', batchId: BATCH, rules }).find(row => row.route === 'DM');
  assert.notEqual(dmFirst.dedupeKey, dmSecond.dedupeKey);
});

test('B6 plan: membership events use the admin channel and the applicant only', () => {
  const submitted = plan({ kind: 'MEMBERSHIP_SUBMITTED', organizerId: null, memberIds: [], rules: { MEMBERSHIP_SUBMITTED: rule(false, false, true) } });
  assert.deepEqual(submitted.map(row => row.route), ['ADMIN']);
  const decided = plan({ kind: 'MEMBERSHIP_DECIDED', organizerId: null, memberIds: [], reviewUserId: U1, rules: { MEMBERSHIP_DECIDED: rule(true) } });
  assert.deepEqual(decided.map(row => [row.route, row.recipientUserId]), [['DM', U1]]);
});

test('B6 change summary: only time, space or title changes notify; roster diff is separate', () => {
  const before = { spaceId: 's', startAt: new Date('2027-01-05T01:00:00Z'), endAt: new Date('2027-01-05T02:00:00Z'), title: 'A', memberIds: [U2] };
  const same = { spaceId: 's', startAt: before.startAt, endAt: before.endAt, title: 'A', memberIds: [U2, U3] };
  assert.deepEqual(changeSummary(before, same), { addedMemberIds: [U3], removedMemberIds: [], notifyChanged: false });
  assert.equal(changeSummary(before, { ...same, title: 'B' }).notifyChanged, true);
  assert.equal(changeSummary(before, { ...same, spaceId: 't' }).notifyChanged, true);
  assert.equal(changeSummary(before, { ...same, endAt: new Date('2027-01-05T03:00:00Z') }).notifyChanged, true);
  assert.deepEqual(changeSummary(before, { ...same, memberIds: [] }).removedMemberIds, [U2]);
});

const reservation = (patch = {}) => ({
  id: 'r1', title: '주간 <!channel> & 회의', visibility: 'PUBLIC', spaceType: 'MEETING_ROOM', cancelReason: '점검 <@U1>',
  startAt: new Date('2027-01-05T01:00:00Z'), endAt: new Date('2027-01-05T02:30:00Z'), building: '본관', floor: '3층', space: 'A<1>', ...patch
});
const message = (patch = {}) => buildMessage({ event: 'RESERVATION_CREATED', route: 'DM', label: null, origin: 'http://127.0.0.1:43122', reservation: reservation(), blockSummary: null, ...patch });

test('B6 message: DM of a public meeting room has the escaped title; Seoul time has no zone label', () => {
  const text = message();
  assert.match(text, /제목: 주간 &lt;!channel&gt; &amp; 회의/);
  assert.ok(!text.includes('<!channel>'));
  assert.match(text, /장소: 본관 · 3층 · A&lt;1&gt;/);
  assert.match(text, /일시: 2027-01-05 10:00~11:30/);
  assert.match(text, /상세: http:\/\/127\.0\.0\.1:43122\/reservations\/r1/);
  assert.ok(!/KST|UTC|GMT/.test(text));
});

test('B6 message: private and consultation reservations never show the title; channels show no title, reason or names', () => {
  assert.ok(!message({ reservation: reservation({ visibility: 'PRIVATE' }) }).includes('제목'));
  assert.ok(!message({ reservation: reservation({ spaceType: 'CONSULTATION_ROOM' }) }).includes('제목'));
  const channel = message({ route: 'PUBLIC', event: 'ADMIN_CANCELLED' });
  assert.ok(!channel.includes('제목') && !channel.includes('사유') && !channel.includes('주간'));
  assert.match(message({ event: 'ADMIN_CANCELLED' }), /사유: 점검 &lt;@U1&gt;/);
  assert.ok(!message({ event: 'RESERVATION_CANCELLED' }).includes('사유'));
});

test('B6 message: removed members get neither link nor title; block channel summary counts reservations', () => {
  const removed = message({ event: 'PARTICIPANT_REMOVED' });
  assert.ok(!removed.includes('상세') && !removed.includes('제목') && !removed.includes('http'));
  const summary = buildMessage({ event: 'BLOCK_IMPACT', route: 'ADMIN', label: 'TEST', origin: 'http://x', reservation: null, blockSummary: { count: 37, building: '본관' } });
  assert.match(summary, /^\[space-hub TEST\] 점검·공사로 예약 37건이 취소되었습니다\./);
  assert.ok(!summary.includes('제목'));
  assert.equal(escapeSlack('<!here>&'), '&lt;!here&gt;&amp;');
  assert.equal(formatPeriod(new Date('2027-01-05T14:30:00Z'), new Date('2027-01-05T15:30:00Z')), '2027-01-05 23:30 ~ 2027-01-06 00:30');
});

test('B6 retry: 30s/2m/10m/30m with +-20% jitter, five attempts at most', () => {
  RETRY_DELAY_SECONDS.forEach((base, index) => {
    for (const random of [0, 0.5, 0.999]) {
      const result = retryOutcome('UNREACHABLE', index + 1, undefined, () => random);
      assert.equal(result.state, 'RETRY_WAIT');
      assert.ok(result.delaySeconds >= base * 0.8 - 0.001 && result.delaySeconds <= base * 1.2 + 0.001);
    }
  });
  assert.deepEqual(retryOutcome('UNREACHABLE', 5, undefined), { state: 'FAILED', reason: 'UNREACHABLE' });
  assert.deepEqual(retryOutcome('RATE_LIMITED', 2, 45), { state: 'RETRY_WAIT', delaySeconds: 45, reason: 'RATE_LIMITED' });
  assert.deepEqual(retryOutcome('RATE_LIMITED', 5, 45), { state: 'FAILED', reason: 'RATE_LIMITED' });
  for (const kind of ['TOKEN_INVALID', 'SCOPE_MISSING', 'CHANNEL_NOT_FOUND', 'NOT_IN_CHANNEL', 'ARCHIVED', 'USER_NOT_FOUND', 'OTHER']) {
    assert.deepEqual(retryOutcome(kind, 1, undefined), { state: 'FAILED', reason: kind });
  }
});

const ready = (patch = {}) => ({
  event: 'RESERVATION_CREATED', route: 'DM', stale: false, rule: rule(true), currentChannelId: null, plannedChannelId: null,
  recipient: { active: true, linked: true, sameWorkspace: true, dmEnabled: true }, reservation: { status: 'CONFIRMED', endsAtMs: 2000 },
  nowMs: 1000, recipientIsParticipant: true, superseded: false, ...patch
});
test('B6 skip: each condition before sending maps to a fixed reason', () => {
  assert.equal(skipReason(ready()), null);
  assert.equal(skipReason(ready({ stale: true })), 'STALE_EVENT');
  assert.equal(skipReason(ready({ rule: rule(false) })), 'RULE_OFF');
  assert.equal(skipReason(ready({ rule: undefined })), 'RULE_OFF');
  assert.equal(skipReason(ready({ recipient: null })), 'MEMBER_INACTIVE');
  assert.equal(skipReason(ready({ recipient: { active: false, linked: true, sameWorkspace: true, dmEnabled: true } })), 'MEMBER_INACTIVE');
  assert.equal(skipReason(ready({ recipient: { active: true, linked: false, sameWorkspace: false, dmEnabled: true } })), 'NOT_LINKED');
  assert.equal(skipReason(ready({ recipient: { active: true, linked: true, sameWorkspace: true, dmEnabled: false } })), 'DM_OFF');
  assert.equal(skipReason(ready({ reservation: { status: 'CANCELLED', endsAtMs: 2000 } })), 'RESERVATION_CLOSED');
  assert.equal(skipReason(ready({ reservation: { status: 'CONFIRMED', endsAtMs: 1000 } })), 'RESERVATION_CLOSED');
  assert.equal(skipReason(ready({ recipientIsParticipant: false })), 'NOT_PARTICIPANT');
  assert.equal(skipReason(ready({ event: 'RESERVATION_CHANGED', rule: rule(true), superseded: true })), 'SUPERSEDED');
  assert.equal(skipReason(ready({ route: 'PUBLIC', rule: rule(false, true), recipient: null, currentChannelId: 'C0A', plannedChannelId: 'C0B' })), 'CHANNEL_CHANGED');
  assert.equal(skipReason(ready({ route: 'PUBLIC', rule: rule(false, true), recipient: null, currentChannelId: 'C0A', plannedChannelId: 'C0A' })), null);
});
test('B6 skip: mandatory DM ignores the rule and the member DM switch; cancellations ignore a closed reservation', () => {
  const cancelled = { event: 'ADMIN_CANCELLED', rule: rule(false), reservation: { status: 'CANCELLED', endsAtMs: 500 }, recipient: { active: true, linked: true, sameWorkspace: true, dmEnabled: false } };
  assert.equal(skipReason(ready(cancelled)), null);
  assert.equal(skipReason(ready({ ...cancelled, event: 'BLOCK_IMPACT' })), null);
  assert.equal(skipReason(ready({ ...cancelled, event: 'RESERVATION_CANCELLED' })), 'RULE_OFF');
  assert.equal(skipReason(ready({ ...cancelled, event: 'ADMIN_CANCELLED', recipient: { active: false, linked: true, sameWorkspace: true, dmEnabled: true } })), 'MEMBER_INACTIVE');
});

test('B6 workspace gate and failure-notice loop guard', () => {
  assert.deepEqual(workspaceGate(false, false, 'CONNECTED'), { action: 'SKIP', reason: 'SLACK_DISABLED' });
  assert.deepEqual(workspaceGate(true, true, 'CONNECTED'), { action: 'SKIP', reason: 'SLACK_DISCONNECTED' });
  assert.deepEqual(workspaceGate(true, false, 'CONNECTED'), { action: 'SEND' });
  assert.deepEqual(workspaceGate(true, false, 'TOKEN_INVALID'), { action: 'FAIL', reason: 'TOKEN_INVALID' });
  assert.deepEqual(workspaceGate(true, false, 'WRONG_WORKSPACE'), { action: 'SKIP', reason: 'SLACK_NOT_READY' });
  assert.equal(raisesFailureNotice('DELIVERY_FAILED'), false);
  assert.equal(raisesFailureNotice('RESERVATION_CREATED'), true);
});

function worker(scope, queries = []) {
  const db = {
    $queryRaw: async query => { queries.push(query); return []; },
    $executeRaw: async () => 0,
    $transaction: async work => work({ $queryRaw: db.$queryRaw, $executeRaw: db.$executeRaw, notificationDelivery: {}, outboxEvent: {} })
  };
  const workspace = { state: async () => ({ status: 'CONNECTED', disconnected: false }), client: {}, noteTokenInvalid: async () => { } };
  return new NotificationDeliveryService(db, workspace, { enabled: true, teamId: 'T1', envLabel: null }, { origin: 'http://x' }, scope);
}
test('B6 worker: id scope is applied to claims, default has none, and the timer can be disabled', async () => {
  const scoped = [];
  await worker({ eventIds: [EV], timer: false }, scoped).runOnce();
  assert.ok(scoped.length > 0 && scoped.every(query => !query.sql.includes('ANY') || query.values.some(value => Array.isArray(value) && value[0] === EV)));
  assert.ok(scoped.some(query => query.sql.includes('ANY')));
  const open = [];
  await worker(DEFAULT_NOTIFICATION_WORKER, open).runOnce();
  assert.ok(open.length > 0 && open.every(query => !query.sql.includes('ANY')));
  const idle = worker({ eventIds: null, timer: false });
  idle.onApplicationBootstrap();
  assert.equal(idle.timer, undefined);
  const live = worker(DEFAULT_NOTIFICATION_WORKER);
  live.onApplicationBootstrap();
  assert.ok(live.timer);
  await live.onApplicationShutdown();
});

test('B6 worker: results are written only for the claimed lease', async () => {
  const queries = [];
  const service = worker(DEFAULT_NOTIFICATION_WORKER, queries);
  await service.settle({ id: U1, leaseUntil: new Date('2027-01-01T00:00:00Z') }, { state: 'SENT' });
  const update = queries.find(query => query.sql.includes('UPDATE app.notification_deliveries'));
  assert.match(update.sql, /state='PROCESSING' AND "leaseUntil"=/);
  assert.ok(update.values.some(value => value instanceof Date));
});

test('B6 summary: validates query, groups failures and counts waiting states', async () => {
  assert.throws(() => summaryNoQuery({ query: { a: '1' } }), error => error instanceof AuthError && error.code === 'VALIDATION_FAILED');
  summaryNoQuery({ query: {} });
  assert.deepEqual(failureList([{ reasonCode: 'NOT_IN_CHANNEL', count: 2 }, { reasonCode: 'ARCHIVED', count: 2 }, { reasonCode: 'weird', count: 1 }, { reasonCode: null, count: 1 }]),
    [{ reason: 'ARCHIVED', count: 2 }, { reason: 'NOT_IN_CHANNEL', count: 2 }, { reason: 'OTHER', count: 2 }]);
  const since = new Date('2027-01-01T00:00:00Z'), sent = new Date('2027-01-01T05:00:00Z');
  const db = {
    $queryRaw: async () => [{ since }],
    notificationDelivery: {
      groupBy: async args => args.by[0] === 'state'
        ? [{ state: 'SENT', _count: { _all: 4 } }, { state: 'PENDING', _count: { _all: 1 } }, { state: 'RETRY_WAIT', _count: { _all: 2 } }, { state: 'FAILED', _count: { _all: 1 } }, { state: 'SKIPPED', _count: { _all: 3 } }]
        : [{ reasonCode: 'ARCHIVED', _count: { _all: 1 } }],
      aggregate: async () => ({ _max: { sentAt: sent } })
    }
  };
  const gate = { initial: async () => ({}), safe: work => work() };
  const result = await new DeliverySummaryService(db, gate).summary({ query: {} });
  assert.deepEqual(result, { since: since.toISOString(), sent: 4, waiting: 3, failed: 1, skipped: 3, failures: [{ reason: 'ARCHIVED', count: 1 }], lastSentAt: sent.toISOString() });
});

test('B6 message: failure notice has no reservation details, only the check link; public block summary has no link', () => {
  const notice = message({ event: 'DELIVERY_FAILED', route: 'ADMIN' });
  assert.ok(!notice.includes('장소') && !notice.includes('일시') && !notice.includes('/reservations/'));
  assert.match(notice, /확인: http:\/\/127\.0\.0\.1:43122\/admin\/slack/);
  const block = route => buildMessage({ event: 'BLOCK_IMPACT', route, label: null, origin: 'http://x', reservation: null, blockSummary: { count: 2, building: '본관' } });
  assert.ok(!block('PUBLIC').includes('http'));
  assert.match(block('ADMIN'), /http:\/\/x\/admin\/reservations/);
});

function sendHarness({ renewed = true, disconnected = [false, false] } = {}) {
  const posts = [];
  let reads = 0;
  const delivery = {
    id: U1, event: 'MEMBERSHIP_SUBMITTED', route: 'ADMIN', recipientUserId: null, channelId: 'C0ADMIN01', attempts: 1,
    outbox: { reservationId: null, version: 1, batchId: null, createdAt: new Date() }
  };
  const db = {
    $queryRaw: async query => {
      const sql = Array.isArray(query) ? query.join('') : query.sql;
      if (sql.includes('clock_timestamp() AS now')) return [{ now: new Date() }];
      if (sql.includes('RETURNING "leaseUntil"')) return renewed ? [{ leaseUntil: new Date(Date.now() + 60000) }] : [];
      return [];
    },
    notificationEventRule: { findMany: async () => [{ event: 'MEMBERSHIP_SUBMITTED', dm: false, publicChannel: false, adminChannel: true }] },
    notificationSettings: { findUnique: async () => ({ adminChannelId: 'C0ADMIN01', defaultPublicChannelId: null }) },
    outboxEvent: { count: async () => 0 }
  };
  const workspace = {
    state: async () => ({ status: 'CONNECTED', disconnected: disconnected[Math.min(reads++, disconnected.length - 1)] }),
    client: { postMessage: async (channel, text) => { posts.push([channel, text]); }, openDm: async () => 'D1' }, noteTokenInvalid: async () => { }
  };
  const service = new NotificationDeliveryService(db, workspace, { enabled: true, teamId: 'T1', envLabel: null }, { origin: 'http://x' }, DEFAULT_NOTIFICATION_WORKER);
  return { service, delivery, posts };
}
test('B6 worker: sends only while the lease can be renewed; a lost lease posts nothing', async () => {
  const ok = sendHarness();
  assert.deepEqual(await ok.service.decide(ok.delivery, { id: U1, leaseUntil: new Date() }), { state: 'SENT' });
  assert.equal(ok.posts.length, 1);
  const lost = sendHarness({ renewed: false });
  assert.deepEqual(await lost.service.decide(lost.delivery, { id: U1, leaseUntil: new Date() }), { state: 'LOST' });
  assert.equal(lost.posts.length, 0);
});
test('B6 worker: workspace state is re-read right before posting (disconnect mid-run stops the send)', async () => {
  const run = sendHarness({ disconnected: [false, true] });
  assert.deepEqual(await run.service.decide(run.delivery, { id: U1, leaseUntil: new Date() }), { state: 'SKIPPED', reason: 'SLACK_DISCONNECTED' });
  assert.equal(run.posts.length, 0);
});
test('B6 worker: deliveries are claimed one at a time', async () => {
  const queries = [];
  await worker(DEFAULT_NOTIFICATION_WORKER, queries).runOnce();
  const claim = queries.find(query => query.sql.includes('WITH due AS'));
  assert.ok(claim.values.includes(1));
});

test('B6 roster: plan uses the roster as of the event, undoing later adds and removes newest first', () => {
  // v2 added U3, v3 removed U2, v4 added U2 back and removed U3; current roster is [U1, U2].
  const later = [
    { version: 3, addedMemberIds: [], removedMemberIds: [U2] },
    { version: 4, addedMemberIds: [U2], removedMemberIds: [U3] },
    { version: 2, addedMemberIds: [U3], removedMemberIds: [] }
  ];
  assert.deepEqual(rosterAtEvent([U1, U2], later).sort(), [U1, U2].sort());
  assert.deepEqual(rosterAtEvent([U1, U2], later.filter(event => event.version >= 3)).sort(), [U1, U2, U3].sort());
  assert.deepEqual(rosterAtEvent([U1, U2], later.filter(event => event.version === 4)).sort(), [U1, U3].sort());
  assert.deepEqual(rosterAtEvent([U1], []), [U1]);
});

function dmHarness(onOpenDm) {
  const posts = [];
  const world = {
    reservation: {
      id: 'r1', status: 'CONFIRMED', title: '공개 회의', visibility: 'PUBLIC', startAt: new Date(Date.now() + 3600000), endAt: new Date(Date.now() + 7200000),
      cancelReason: null, organizerId: U1,
      space: { name: 'A', type: 'MEETING_ROOM', floor: { name: '3층', buildingId: 'b1', building: { name: '본관' } } },
      participants: [{ memberId: U1 }, { memberId: U2 }]
    },
    user: { status: 'ACTIVE', slackLink: { slackUserId: 'U0AAAAAAA', slackTeamId: 'T1' }, notificationPref: { dmEnabled: true } }
  };
  const db = {
    $queryRaw: async query => {
      const sql = Array.isArray(query) ? query.join('') : query.sql;
      if (sql.includes('clock_timestamp() AS now')) return [{ now: new Date() }];
      if (sql.includes('RETURNING "leaseUntil"')) return [{ leaseUntil: new Date(Date.now() + 60000) }];
      return [];
    },
    notificationEventRule: { findMany: async () => [{ event: 'RESERVATION_CREATED', dm: true, publicChannel: false, adminChannel: false }] },
    notificationSettings: { findUnique: async () => ({ adminChannelId: null, defaultPublicChannelId: null }) },
    reservation: { findUnique: async () => world.reservation },
    buildingSlackChannel: { findUnique: async () => null },
    user: { findUnique: async () => world.user },
    outboxEvent: { count: async () => 0 }
  };
  const workspace = {
    state: async () => ({ status: 'CONNECTED', disconnected: false, version: 1 }),
    client: { openDm: async id => { onOpenDm(world, id); return 'D1'; }, postMessage: async (channel, text) => { posts.push(text); } }, noteTokenInvalid: async () => { }
  };
  const delivery = {
    id: U1, event: 'RESERVATION_CREATED', route: 'DM', recipientUserId: U2, channelId: null, attempts: 1,
    outbox: { reservationId: 'r1', version: 1, batchId: null, createdAt: new Date() }
  };
  const service = new NotificationDeliveryService(db, workspace, { enabled: true, teamId: 'T1', envLabel: null }, { origin: 'http://x' }, DEFAULT_NOTIFICATION_WORKER);
  return { service, delivery, posts, run: () => service.decide(delivery, { id: U1, leaseUntil: new Date() }) };
}
test('B6 recheck: facts changed while opening the DM are applied to the message or stop the send', async () => {
  const stable = dmHarness(() => { });
  assert.deepEqual(await stable.run(), { state: 'SENT' });
  assert.match(stable.posts[0], /제목: 공개 회의/);
  // The reservation became private during openDm: the title is no longer sent.
  const privateNow = dmHarness(world => { world.reservation.visibility = 'PRIVATE'; });
  assert.deepEqual(await privateNow.run(), { state: 'SENT' });
  assert.ok(!privateNow.posts[0].includes('제목'));
  const removed = dmHarness(world => { world.reservation.participants = [{ memberId: U1 }]; });
  assert.deepEqual(await removed.run(), { state: 'SKIPPED', reason: 'NOT_PARTICIPANT' });
  const dmOff = dmHarness(world => { world.user.notificationPref = { dmEnabled: false }; });
  assert.deepEqual(await dmOff.run(), { state: 'SKIPPED', reason: 'DM_OFF' });
  const unlinked = dmHarness(world => { world.user.slackLink = null; });
  assert.deepEqual(await unlinked.run(), { state: 'SKIPPED', reason: 'NOT_LINKED' });
  const relinked = dmHarness(world => { world.user.slackLink = { slackUserId: 'U0BBBBBBB', slackTeamId: 'T1' }; });
  assert.deepEqual(await relinked.run(), { state: 'SKIPPED', reason: 'NOT_LINKED' });
  const cancelled = dmHarness(world => { world.reservation.status = 'CANCELLED'; });
  assert.deepEqual(await cancelled.run(), { state: 'SKIPPED', reason: 'RESERVATION_CLOSED' });
  for (const harness of [removed, dmOff, unlinked, relinked, cancelled]) assert.equal(harness.posts.length, 0);
});
test('B6 recheck: a workspace disconnect during openDm stops the post', async () => {
  const run = dmHarness(() => { });
  let reads = 0;
  run.service.workspace.state = async () => ({ status: 'CONNECTED', disconnected: ++reads > 2, version: 1 });
  assert.deepEqual(await run.run(), { state: 'SKIPPED', reason: 'SLACK_DISCONNECTED' });
  assert.equal(run.posts.length, 0);
});

function workspaceWithQueries(scope) {
  const sqls = [];
  const state = { id: 1, status: 'CONNECTED', teamName: null, missingScopes: [], disconnected: false, checkedAt: null, version: 1 };
  const db = {
    slackWorkspaceState: { upsert: async ({ update }) => { Object.assign(state, update.disconnected === undefined ? {} : { disconnected: update.disconnected }); sqls.push('state:' + state.disconnected); return state; } },
    $executeRaw: async query => { sqls.push(query.sql.replace(/\s+/g, ' ').trim()); return 0; },
    $queryRaw: async () => { sqls.push('lock'); return [{ disconnected: state.disconnected }]; },
    $transaction: async work => work(db)
  };
  const gate = { initial: async () => ({ id: U1 }), safe: work => work() };
  const config = { target: 'dev', enabled: false, botToken: '', teamId: 'T1', envLabel: null, apiBase: 'x' };
  return { service: new SlackWorkspaceService(db, gate, config, {}, scope), sqls, state };
}
test('B6 disconnect and reconnect clear queued notifications in the same transaction, scoped to QA ids', async () => {
  const open = workspaceWithQueries(undefined);
  await open.service.disconnect({ body: {} });
  assert.match(open.sqls[0], /state:true/);
  assert.ok(open.sqls[1].includes("UPDATE app.outbox_events SET state='SKIPPED' WHERE state='PENDING'") && !open.sqls[1].includes('ANY'));
  assert.ok(open.sqls[2].includes("state IN ('PENDING','RETRY_WAIT','PROCESSING')") && open.sqls[2].includes('SLACK_DISCONNECTED'));
  assert.ok(open.sqls[2].includes("'PROCESSING'"));
  const reopen = workspaceWithQueries(undefined);
  reopen.state.disconnected = true;
  await reopen.service.reconnect({ body: {} });
  // State row is locked first, queued rows are cleared (in-flight included), then the flag is released.
  assert.deepEqual(reopen.sqls.slice(0, 2), ['state:true', 'lock']);
  assert.ok(reopen.sqls[2].includes('app.outbox_events') && reopen.sqls[3].includes('app.notification_deliveries') && reopen.sqls[3].includes("'PROCESSING'"));
  assert.equal(reopen.sqls[4], 'state:false');
  // Reconnecting while already connected keeps queued notifications.
  const connected = workspaceWithQueries(undefined);
  await connected.service.reconnect({ body: {} });
  assert.ok(!connected.sqls.some(sql => sql.includes('app.outbox_events') || sql.includes('app.notification_deliveries')));
  const scoped = workspaceWithQueries({ eventIds: [EV], timer: false });
  await scoped.service.disconnect({ body: {} });
  assert.ok(scoped.sqls[1].includes('ANY') && scoped.sqls[2].includes('ANY'));
});

test('B6 settle: results need the claimed lease; a closed (disconnect-cleared) delivery is never rewritten to RETRY_WAIT', async () => {
  const statements = [];
  let cleared = false;
  const db = {
    $transaction: async work => work({
      $queryRaw: async query => {
        statements.push(query.sql);
        // The lease-conditional UPDATE matches nothing once the row was cleared to SKIPPED.
        return cleared ? [] : [{ id: U1, event: 'RESERVATION_CREATED' }];
      },
      $executeRaw: async () => 0
    })
  };
  const service = new NotificationDeliveryService(db, { state: async () => ({}), client: {} }, { enabled: true, teamId: 'T1', envLabel: null }, { origin: 'http://x' }, DEFAULT_NOTIFICATION_WORKER);
  await service.settle({ id: U1, leaseUntil: new Date() }, { state: 'RETRY_WAIT', reason: 'UNREACHABLE', delaySeconds: 30 });
  assert.equal(statements.length, 1);
  assert.match(statements[0], /state='PROCESSING' AND "leaseUntil"=/);
  assert.ok(!statements[0].includes('slack_workspace_state'));
  cleared = true;
  await service.settle({ id: U1, leaseUntil: new Date() }, { state: 'RETRY_WAIT', reason: 'UNREACHABLE', delaySeconds: 30 });
  assert.equal(statements.length, 2);
});
test('B6 renew: a delivery cleared to SKIPPED while processing cannot be posted', async () => {
  const run = dmHarness(() => { });
  run.service.db.$queryRaw = async query => {
    const sql = Array.isArray(query) ? query.join('') : query.sql;
    if (sql.includes('clock_timestamp() AS now')) return [{ now: new Date() }];
    return [];
  };
  assert.deepEqual(await run.run(), { state: 'LOST' });
  assert.equal(run.posts.length, 0);
});
