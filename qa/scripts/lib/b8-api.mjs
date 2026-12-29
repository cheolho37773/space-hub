// API helpers for the B8 release check: administrator onboarding, members, buildings, reservations. HTTPS through the NGINX stand-in.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { hex, key43, lastJson } from './b8-env.mjs';
import { freshCode } from './b7-platform-infra.mjs';

let counter = 0;
export const nextIp = () => `198.51.100.${(counter = (counter % 250) + 1)}`;
export const person = (env, label) => {
  const value = { email: `${label}-${hex(4)}@example.com`, name: `Qa ${label} ${hex(3)}`, department: `Dept ${hex(2)}`, password: `Synth-${hex(10)}-${label}` };
  for (const text of [value.email, value.name, value.department]) env.run.remember(text, 'personal');
  env.run.remember(value.password);
  return value;
};

export function bootstrapEnvVars(env, admin, password, extra = {}) {
  return { DATABASE_URL: env.ownerUrl, BOOTSTRAP_EMAIL: admin.email, BOOTSTRAP_NAME: admin.name, BOOTSTRAP_PASSWORD: password,
    BOOTSTRAP_EXPIRES_AT: new Date(Date.now() + 1_800_000).toISOString(), ...(extra.reissue ? { BOOTSTRAP_REISSUE: 'true' } : {}) };
}
export function newAdmin(env) {
  const admin = { email: `owner-${hex(4)}@example.com`, name: `Owner ${hex(3)}`, temp: key43(), pw: `Synth-${hex(10)}-adm`, mfaSecret: null, mfaState: {} };
  for (const text of [admin.email, admin.name]) env.run.remember(text, 'personal');
  for (const secret of [admin.temp, admin.pw]) env.run.remember(secret);
  return admin;
}
export function bootstrap(env, admin, reissue = false) {
  const result = env.job('dist/scripts/prod-bootstrap.js', bootstrapEnvVars(env, admin, admin.temp, { reissue }));
  assert.equal(result.status, 0, 'BOOTSTRAP ' + env.run.scrub(result.stdout + result.stderr).slice(-200));
  return lastJson(result.stdout);
}

export async function login(client, email, password) {
  assert.equal((await client.request('auth/session')).status, 200);
  return client.request('auth/login', 'POST', { email, password });
}
// API route through the first-run security steps: temporary password -> new password -> MFA enrolment.
export async function apiOnboard(env, admin) {
  const client = env.web(nextIp());
  assert.equal((await login(client, admin.email, admin.temp)).status, 200);
  assert.equal((await client.request('auth/password/change', 'POST', { currentPassword: admin.temp, newPassword: admin.pw, newPasswordConfirmation: admin.pw })).status, 200);
  const again = env.web(nextIp());
  assert.equal((await login(again, admin.email, admin.pw)).status, 200);
  const start = await again.request('auth/mfa/enrollment/start', 'POST', { password: admin.pw });
  assert.equal(start.status, 200, 'MFA_START ' + start.status);
  admin.mfaSecret = env.run.remember(start.body.secret);
  const confirm = await again.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: await freshCode(admin.mfaSecret, admin.mfaState) });
  assert.equal(confirm.status, 200, 'MFA_CONFIRM ' + confirm.status);
  return again;
}
export async function adminSession(env, admin, { autoReauth = true } = {}) {
  const client = env.web(nextIp());
  const result = await login(client, admin.email, admin.pw);
  assert.equal(result.status, 200, 'ADMIN_LOGIN ' + result.status + ' ' + result.code);
  const verified = await client.request('auth/mfa/verify', 'POST', { code: await freshCode(admin.mfaSecret, admin.mfaState) });
  assert.equal(verified.status, 200, 'MFA_VERIFY ' + verified.status + ' ' + verified.code);
  if (autoReauth) {
    // The harness session outlives the 5 minute MFA freshness window: re-authenticate once and retry, like an operator would.
    const original = client.request.bind(client);
    client.request = async (...args) => {
      const first = await original(...args);
      if (first.code !== 'MFA_FRESH_REQUIRED') return first;
      const again = await original('auth/mfa/reauth', 'POST', { password: admin.pw, code: await freshCode(admin.mfaSecret, admin.mfaState) });
      assert.equal(again.status, 200, 'REAUTH ' + again.status + ' ' + again.code);
      return original(...args);
    };
  }
  return client;
}

export async function signup(env, who) {
  const client = env.web(nextIp());
  assert.equal((await client.request('auth/session')).status, 200);
  const done = await client.request('auth/signup', 'POST', { email: who.email, name: who.name, department: who.department, password: who.password, noticeVersion: 'local-signup-v1' });
  assert.equal(done.status, 201, 'SIGNUP ' + done.status + ' ' + done.code);
  return client;
}
export async function pendingFor(adm, email, status = 'PENDING') {
  let cursor = null;
  do {
    const query = new URLSearchParams({ status, limit: '20' });
    if (cursor) query.set('cursor', cursor);
    const list = await adm.request(`admin/membership-applications?${query}`);
    assert.equal(list.status, 200, 'ADMIN_LIST ' + list.status + ' ' + list.code);
    const found = list.body.items.find(item => JSON.stringify(item).includes(email));
    if (found) return found;
    cursor = list.body.nextCursor ?? null;
  } while (cursor);
  return null;
}
export async function approve(adm, who) {
  const item = await pendingFor(adm, who.email);
  assert.ok(item, 'APPLICATION_NOT_LISTED');
  const done = await adm.request(`admin/membership-applications/${item.id ?? item.applicationId}/approve`, 'POST', { expectedVersion: item.version });
  assert.equal(done.status, 200, 'APPROVE ' + done.status + ' ' + done.code);
  return item;
}
export async function memberSession(env, who) {
  const client = env.web(nextIp());
  const result = await login(client, who.email, who.password);
  assert.equal(result.status, 200, 'MEMBER_LOGIN ' + result.status + ' ' + result.code);
  return client;
}
export function memberId(env, who) { return env.ownerSql(`SELECT id FROM app.users WHERE email='${who.email.toLowerCase()}'`).trim(); }
export async function newMember(env, adm, label) {
  const who = person(env, label);
  await signup(env, who);
  await approve(adm, who);
  who.id = memberId(env, who);
  who.client = await memberSession(env, who);
  return who;
}

export async function createBuilding(adm, name) {
  const building = await adm.request('admin/buildings', 'POST', { name });
  assert.ok([200, 201].includes(building.status), 'BUILDING ' + building.status + ' ' + building.code);
  const buildingId = building.body.id ?? building.body.building?.id;
  const floor = await adm.request(`admin/buildings/${buildingId}/floors`, 'POST', { name: '1F', sortOrder: 1 });
  assert.ok([200, 201].includes(floor.status), 'FLOOR ' + floor.status + ' ' + floor.code);
  return { buildingId, floorId: floor.body.id ?? floor.body.floor?.id, buildingBody: building.body };
}
export async function createSpace(adm, building, name, type = 'MEETING_ROOM', capacity = 6) {
  const space = await adm.request(`admin/buildings/${building.buildingId}/floors/${building.floorId}/spaces`, 'POST', { name, type, capacity, guide: null, amenityIds: [] });
  assert.ok([200, 201].includes(space.status), 'SPACE ' + space.status + ' ' + space.code);
  return space.body.id ?? space.body.space?.id;
}
export async function openAllDay(adm, building) {
  const windows = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
  const path = `admin/buildings/${building.buildingId}/operating-policy`;
  const current = await adm.request(path);
  assert.equal(current.status, 200, 'POLICY_GET ' + current.status + ' ' + current.code);
  const saved = await adm.request(path, 'PUT', { expectedVersion: current.body.version ?? 0, mode: 'WEEKLY', windows });
  assert.equal(saved.status, 200, 'POLICY_PUT ' + saved.status + ' ' + saved.code + ' ' + JSON.stringify(saved.body).slice(0, 120));
}

// Seoul wall clock helpers (the server uses Asia/Seoul).
export const seoulDay = (offsetDays, now = Date.now()) => new Date(now + 9 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);
export const slotOf = (day, from, to) => ({ startAt: `${day}T${from}:00+09:00`, endAt: `${day}T${to}:00+09:00` });
export const book = (client, spaceId, value, key = randomUUID()) => client.request(`spaces/${spaceId}/reservations`, 'POST', value, { 'Idempotency-Key': key });

// Slack settings through the admin API: both channels set, building without own channel. Returns the settings body.
export async function setupSlack(adm) {
  const status = await adm.request('admin/slack/check', 'POST');
  assert.equal(status.status, 200, 'SLACK_CHECK ' + status.status + ' ' + status.code);
  assert.equal(status.body.status, 'CONNECTED', 'SLACK_STATUS ' + status.body.status);
  const current = await adm.request('admin/notification-settings');
  assert.equal(current.status, 200, 'SETTINGS_GET ' + current.status);
  const saved = await adm.request('admin/notification-settings', 'PUT', {
    version: current.body.version, defaultPublicChannelId: 'CQAB8PUBLIC1', adminChannelId: 'CQAB8ADMIN1',
    rules: current.body.rules.map(rule => /^(RESERVATION_|PARTICIPANT_|ADMIN_CANCELLED|BLOCK_IMPACT)/.test(rule.event) ? { ...rule, publicChannel: true, adminChannel: true } : rule), buildingChannels: [], allowExternalChannelIds: []
  });
  assert.equal(saved.status, 200, 'SETTINGS_PUT ' + saved.status + ' ' + saved.code + ' ' + JSON.stringify(saved.body).slice(0, 160));
  return saved.body;
}

// Links a member to the fake Slack workspace through the real DM code flow.
export async function linkSlack(env, member, fakeMessages) {
  const start = await member.client.request('account/slack/link/start', 'POST', {});
  assert.equal(start.status, 200, 'LINK_START ' + start.status + ' ' + start.code);
  let code = null;
  for (let i = 0; i < 20 && !code; i++) {
    const posted = (await fakeMessages(env)).filter(message => /^D/.test(message.channel) && /\d{6}/.test(message.text));
    code = posted.at(-1)?.text.match(/(\d{6})/)?.[1] ?? null;
    if (!code) await new Promise(r => setTimeout(r, 500));
  }
  assert.ok(code, 'LINK_CODE_MISSING');
  const done = await member.client.request('account/slack/link/confirm', 'POST', { code });
  assert.equal(done.status, 200, 'LINK_CONFIRM ' + done.status + ' ' + done.code);
  return done.body;
}

// Request budgets are per 15 minute bucket (e.g. 60 resource writes per user). The harness clears the counters of its own
// disposable database between phases so that one phase cannot starve the next; limit checks use their own accounts.
export const resetThrottles = env => env.ownerSql('DELETE FROM app.auth_throttles WHERE true');

// Fresh MFA confirmation for the long-lived harness session (the product demands one within 5 minutes for admin writes).
export async function reauth(client, admin) {
  const done = await client.request('auth/mfa/reauth', 'POST', { password: admin.pw, code: await freshCode(admin.mfaSecret, admin.mfaState) });
  assert.equal(done.status, 200, 'REAUTH ' + done.status + ' ' + done.code);
}
