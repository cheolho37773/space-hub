// B5 QA harness: in-process backend (real DB) + loopback fake Slack. Synthetic data only, prefix qa-b5-<uuid>.
// Slack config is passed to AppModule.register (its DI seam) because loadSlackSettings rejects process-env injection when no .env.slack.* file exists.
import { createRequire } from 'node:module';
import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../../../', import.meta.url).pathname;
const BACKEND = join(ROOT, 'backend');
const require = createRequire(join(BACKEND, 'package.json'));
require('reflect-metadata');
const imp = rel => import(pathToFileURL(join(BACKEND, rel)).href);
export const RUN_DIR = join(ROOT, '.cache/runs/B5');
export const SNAPSHOT = join(RUN_DIR, 'shared-snapshot.json');
export const FAKE_TOKEN = 'xoxb-qab5-' + randomBytes(12).toString('hex');
export const TEAM = 'TQAB5TEAM';
export const ORIGIN = 'http://127.0.0.1:43122';

// ---- fake Slack ---------------------------------------------------------------------------------
export function createFakeSlack() {
  const state = {
    requests: [], posts: [], authHeaders: new Set(),
    auth: { mode: 'ok', team: TEAM, name: 'qa-b5-team', scopes: ['chat:write', 'im:write', 'users:read', 'users:read.email', 'channels:read', 'groups:read'] },
    userDelay: 0, channels: new Map(), usersByEmail: new Map(), usersById: new Map(), postError: null, openError: null
  };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const ext = /^\/__qa\/ext\?id=(\w+)&on=([01])$/.exec(req.url);
      if (ext) { const c = state.channels.get(ext[1]); if (c) c.is_ext_shared = ext[2] === '1'; res.writeHead(200); return res.end('{}'); }
      if (req.url === '/__qa/posts') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(state.posts)); }
      const method = req.url.replace(/^\//, '').split('?')[0];
      const params = Object.fromEntries(new URLSearchParams(raw));
      state.requests.push({ method, params, at: Date.now() });
      if (state.userDelay && method.startsWith('users.')) { const d = state.userDelay; state.userDelay = 0; return setTimeout(() => handle(req, res, method, params), d); }
      handle(req, res, method, params);
    });
  });
  function handle(req, res, method, params) {
    {
      state.authHeaders.add(req.headers.authorization ?? '');
      const send = (body, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
      const fail = error => send({ ok: false, error });
      if (method === 'auth.test') {
        if (state.auth.mode === 'http500') return send({}, 500);
        if (state.auth.mode === 'http429') return send({}, 429, { 'retry-after': '7' });
        if (state.auth.mode === 'invalid') return fail('invalid_auth');
        return send({ ok: true, team_id: state.auth.team, team: state.auth.name, user_id: 'UQAB5BOT01' }, 200, { 'x-oauth-scopes': state.auth.scopes.join(',') });
      }
      if (method === 'conversations.info') {
        const ch = state.channels.get(params.channel);
        return ch ? send({ ok: true, channel: ch }) : fail('channel_not_found');
      }
      if (method === 'users.lookupByEmail') {
        const u = state.usersByEmail.get(params.email);
        return u ? send({ ok: true, user: u }) : fail('users_not_found');
      }
      if (method === 'users.info') {
        const u = state.usersById.get(params.user);
        return u ? send({ ok: true, user: u }) : fail('user_not_found');
      }
      if (method === 'conversations.open') return state.openError ? fail(state.openError) : send({ ok: true, channel: { id: 'D' + params.users.slice(1) } });
      if (method === 'chat.postMessage') {
        if (state.postError) return fail(state.postError);
        state.posts.push({ channel: params.channel, text: params.text });
        return send({ ok: true });
      }
      return fail('unknown_method');
    }
  }
  return {
    state,
    async listen(port = 0) { await new Promise(r => server.listen(port, '127.0.0.1', r)); return `http://127.0.0.1:${server.address().port}`; },
    close: () => new Promise(r => server.close(() => r())),
    addChannel(id, name, over = {}) { state.channels.set(id, { id, name, is_archived: false, is_member: true, is_ext_shared: false, ...over }); },
    addUser(id, email, over = {}) {
      const u = { id, team_id: TEAM, deleted: false, is_bot: false, is_restricted: false, is_ultra_restricted: false, ...over };
      state.usersById.set(id, u);
      if (email) state.usersByEmail.set(email, u);
    },
    lastCode(slackUserId) {
      const dm = 'D' + slackUserId.slice(1);
      const post = [...state.posts].reverse().find(p => p.channel === dm);
      return post ? /: (\d{6}) /.exec(post.text)?.[1] ?? null : null;
    }
  };
}

// ---- shared-row snapshot / restore (single rows shared with the dev DB) -----------------------------
export async function snapshotShared(client) {
  const snap = {
    savedAt: new Date().toISOString(),
    workspace: (await client.query('SELECT * FROM app.slack_workspace_state WHERE id=1')).rows[0],
    settings: (await client.query('SELECT * FROM app.notification_settings WHERE id=1')).rows[0],
    rules: (await client.query('SELECT * FROM app.notification_event_rules ORDER BY event')).rows,
    buildingChannels: (await client.query('SELECT * FROM app.building_slack_channels ORDER BY "buildingId"')).rows,
    counts: (await client.query(`SELECT (SELECT count(*)::int FROM app.users) users,(SELECT count(*)::int FROM app.sessions) sessions,
      (SELECT count(*)::int FROM app.buildings) buildings,(SELECT count(*)::int FROM app.auth_throttles) throttles,
      (SELECT count(*)::int FROM app.notification_setting_events) events,(SELECT count(*)::int FROM app.slack_member_links) links,
      (SELECT count(*)::int FROM app.slack_link_challenges) challenges,(SELECT count(*)::int FROM app.member_notification_prefs) prefs,
      (SELECT count(*)::int FROM app.mfa_factors) factors`)).rows[0]
  };
  mkdirSync(RUN_DIR, { recursive: true });
  if (!existsSync(SNAPSHOT)) writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 2));
  return snap;
}
export async function restoreShared(client, snap) {
  const w = snap.workspace, s = snap.settings;
  await client.query('BEGIN');
  try {
    await client.query(`UPDATE app.slack_workspace_state SET status=$1,"teamId"=$2,"teamName"=$3,"botUserId"=$4,"missingScopes"=$5,disconnected=$6,"checkedAt"=$7,version=$8 WHERE id=1`,
      [w.status, w.teamId, w.teamName, w.botUserId, w.missingScopes, w.disconnected, w.checkedAt, w.version]);
    await client.query(`UPDATE app.notification_settings SET "defaultPublicChannelId"=$1,"defaultPublicChannelName"=$2,"defaultPublicChannelExtShared"=$3,
      "adminChannelId"=$4,"adminChannelName"=$5,"adminChannelExtShared"=$6,version=$7,"updatedBy"=$8,"updatedAt"=$9 WHERE id=1`,
      [s.defaultPublicChannelId, s.defaultPublicChannelName, s.defaultPublicChannelExtShared, s.adminChannelId, s.adminChannelName, s.adminChannelExtShared, s.version, s.updatedBy, s.updatedAt]);
    for (const r of snap.rules) await client.query('UPDATE app.notification_event_rules SET dm=$2,"publicChannel"=$3,"adminChannel"=$4 WHERE event=$1', [r.event, r.dm, r.publicChannel, r.adminChannel]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; }
}
export function verifyRestored(a, b) {
  const norm = x => JSON.stringify(x, (k, v) => v);
  return norm(a.workspace) === norm(b.workspace) && norm(a.settings) === norm(b.settings) && norm(a.rules) === norm(b.rules)
    && norm(a.buildingChannels) === norm(b.buildingChannels);
}

// ---- harness -------------------------------------------------------------------------------------
export async function createHarness({ port = 0, enabled = true, slackBase, label = 'main', prefix = 'qa-b5-', worker = { eventIds: [], timer: false } } = {}) {
  const { Test } = require('@nestjs/testing');
  const { AppModule } = await imp('dist/src/app.module.js');
  const { AuthSecurity, tokenHash } = await imp('dist/src/modules/auth/auth-security.js');
  const { MfaCrypto } = await imp('dist/src/modules/auth/mfa-crypto.js');
  const { hashPassword } = await imp('dist/src/modules/auth/password.service.js');
  const { GoogleAuthService } = await imp('dist/src/modules/auth/google.service.js');
  const { PhotoStorageService } = await imp('dist/src/modules/buildings/photo-storage.service.js');
  const { configureHttp } = await imp('dist/src/common/http/configure.js');
  const { readRuntimeConfig } = await imp('dist/src/common/config/runtime.js');
  const { loadTargetEnv } = await imp('scripts/settings.mjs');
  const { openF22Database } = await imp('scripts/f22-fixture-support.mjs');
  const { validateSlackSettings } = await imp('scripts/slack-settings.mjs');

  const client = await openF22Database();
  const namespace = prefix + randomUUID().slice(0, 8);
  const authConfig = { target: 'dev', secret: randomBytes(32).toString('base64url'), origin: ORIGIN, secure: false };
  const mfaConfig = { target: 'dev', keyId: 'local-dev-v1', encryptionKey: randomBytes(32).toString('base64url'), recoverySecret: randomBytes(32).toString('base64url') };
  const security = new AuthSecurity(authConfig);
  const crypto = new MfaCrypto(mfaConfig);
  const owned = { userIds: [], sessionIds: [], buildingIds: [] };
  const users = new Map();
  const slackConfig = validateSlackSettings(enabled
    ? { SLACK_ENABLED: 'true', SLACK_BOT_TOKEN: FAKE_TOKEN, SLACK_TEAM_ID: TEAM, SLACK_ENV_LABEL: 'TEST', SLACK_API_BASE: slackBase }
    : { SLACK_ENABLED: 'false', SLACK_ENV_LABEL: 'TEST', SLACK_API_BASE: slackBase }, 'dev', {});
  let app, baseUrl;

  async function createUser(name, status = 'ACTIVE', role = 'MEMBER') {
    const id = randomUUID();
    const credential = await hashPassword(randomBytes(32).toString('base64url'));
    await client.query('BEGIN');
    try {
      await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,now())', [id, `${namespace}.${name}@space-hub.invalid`, `QA B5 ${name}`, status, role]);
      await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, credential]);
      const authVersion = (await client.query('SELECT "authVersion" FROM app.users WHERE id=$1', [id])).rows[0].authVersion;
      const user = { id, authVersion, factorVersion: null, email: `${namespace}.${name}@space-hub.invalid` };
      if (role === 'SUPER_ADMIN') {
        user.factorVersion = randomUUID();
        const sealed = crypto.encrypt(crypto.seed(), id, 'factor:' + user.factorVersion);
        await client.query(`INSERT INTO app.mfa_factors("userId",state,"factorVersion","recoveryGeneration",ciphertext,nonce,tag,"keyId","enabledAt","lastAcceptedStep")
          VALUES($1,'ACTIVE',$2,$3,$4,$5,$6,$7,now(),0)`, [id, user.factorVersion, randomUUID(), sealed.ciphertext, sealed.nonce, sealed.tag, sealed.keyId]);
      }
      await client.query('COMMIT');
      owned.userIds.push(id);
      users.set(name, user);
      return user;
    } catch (e) { await client.query('ROLLBACK'); throw e; }
  }
  async function createSession(user, kind = 'normal') {
    const id = randomUUID(), token = randomBytes(32).toString('base64url'), now = Date.now();
    let verified = user.factorVersion && kind !== 'noMfa' ? new Date(now) : null;
    if (kind === 'stale') verified = new Date(now - 600000);
    await client.query(`INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","createdAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt","mfaVerifiedAt","mfaFactorVersion","mfaRecoveryUntil","familyId","authenticationMethod")
      VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,NULL,$1,'PASSWORD')`, [id, user.id, tokenHash(token), user.authVersion, new Date(now), new Date(now + 1800000), new Date(now + 28800000), verified, verified ? user.factorVersion : null]);
    owned.sessionIds.push(id);
    return { cookie: 'sh_session_dev=' + token, csrf: security.sessionCsrf(tokenHash(token)) };
  }
  // role: session or null (anonymous). opts: origin/csrf override (null = omit).
  async function request(role, path, method = 'GET', body, opts = {}) {
    const headers = { Connection: 'close' };
    const origin = 'origin' in opts ? opts.origin : ORIGIN;
    if (origin !== null) headers.Origin = origin;
    if (role) { headers.Cookie = role.cookie; const csrf = 'csrf' in opts ? opts.csrf : role.csrf; if (csrf !== null) headers['X-CSRF-Token'] = csrf; }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(baseUrl + path, { method, redirect: 'manual', signal: AbortSignal.timeout(20000), headers, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: response.status, body: json, text, headers: response.headers };
  }

  const module = await Test.createTestingModule({ imports: [AppModule.register(
    readRuntimeConfig({ ...loadTargetEnv('app', 'dev'), DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true', DEV_MFA_SESSION_FRESHNESS: 'false' }), authConfig, mfaConfig,
    { target: 'dev', enabled: false, clientId: '', clientSecret: '', redirectUri: ORIGIN + '/api/auth/google/callback', encryptionKey: '' }, undefined, slackConfig, worker
  )] }).overrideProvider(GoogleAuthService).useValue({}).overrideProvider(PhotoStorageService).useValue({ cleanupBatch: async () => {} }).compile();
  app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
  configureHttp(app, () => {});
  await app.listen(port, '127.0.0.1');
  baseUrl = await app.getUrl();

  async function createBuilding(name, admin) {
    const created = await request(admin, '/api/admin/buildings', 'POST', { name: `${namespace} ${name}` });
    if (created.status !== 201) throw new Error('BUILDING_SETUP_FAILED ' + created.status);
    owned.buildingIds.push(created.body.building.id);
    return created.body.building;
  }

  async function close(snap) {
    const problems = [];
    const step = async (name, fn) => { try { await fn(); } catch (e) { problems.push(name + ': ' + (e?.message ?? e).toString().slice(0, 120)); } };
    await step('buildings', async () => {
      const admin = users.get('admin');
      if (!admin) return;
      const s = await createSession(admin);
      for (const id of [...owned.buildingIds].reverse()) {
        const path = '/api/admin/buildings/' + id;
        const preview = await request(s, path + '/deletion-preview');
        if (preview.status === 404) continue;
        if (preview.status !== 200) throw new Error('preview ' + preview.status);
        const del = await request(s, path, 'DELETE', { confirmationToken: preview.body.confirmationToken });
        if (del.status !== 204) throw new Error('delete ' + del.status);
      }
    });
    if (app) await step('app', () => app.close());
    await step('rows', async () => {
      await client.query('BEGIN');
      try {
        await client.query('DELETE FROM app.notification_setting_events WHERE "actorUserId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.sessions WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.mfa_factors WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])', [owned.userIds]);
        await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[]) AND email LIKE $2', [owned.userIds, namespace + '.%@space-hub.invalid']);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
    });
    if (snap) await step('restore', () => restoreShared(client, snap));
    const after = snap ? await snapshotAfter(client) : null;
    await client.end().catch(() => {});
    return { problems, after };
  }
  return { client, namespace, owned, app, module, users, slackConfig, get baseUrl() { return baseUrl; }, createUser, createSession, request, createBuilding, close, security };
}

async function snapshotAfter(client) {
  const snap = {
    workspace: (await client.query('SELECT * FROM app.slack_workspace_state WHERE id=1')).rows[0],
    settings: (await client.query('SELECT * FROM app.notification_settings WHERE id=1')).rows[0],
    rules: (await client.query('SELECT * FROM app.notification_event_rules ORDER BY event')).rows,
    buildingChannels: (await client.query('SELECT * FROM app.building_slack_channels ORDER BY "buildingId"')).rows,
    counts: (await client.query(`SELECT (SELECT count(*)::int FROM app.users) users,(SELECT count(*)::int FROM app.sessions) sessions,
      (SELECT count(*)::int FROM app.buildings) buildings,(SELECT count(*)::int FROM app.auth_throttles) throttles,
      (SELECT count(*)::int FROM app.notification_setting_events) events,(SELECT count(*)::int FROM app.slack_member_links) links,
      (SELECT count(*)::int FROM app.slack_link_challenges) challenges,(SELECT count(*)::int FROM app.member_notification_prefs) prefs,
      (SELECT count(*)::int FROM app.mfa_factors) factors`)).rows[0]
  };
  return snap;
}
export { snapshotAfter };
