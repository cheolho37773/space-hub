import 'reflect-metadata';
import { randomBytes, randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { AccountService } from '../dist/src/modules/auth/account.service.js';
import { BuildingService } from '../dist/src/modules/buildings/building.service.js';
import { AppModule } from '../dist/src/app.module.js';
import { GoogleOidcProvider } from '../dist/src/modules/auth/google-provider.js';
import { configureHttp } from '../dist/src/common/http/configure.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadTargetEnv } from './settings.mjs';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';
import { loadMfaSettings } from './mfa-settings.mjs';
import { createPasswordResetFixture } from './f11-qa-fixture.mjs';

export async function createGoogleAuthFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createPasswordResetFixture();
  const namespace = 'f12.' + randomUUID();
  const own = new Set(), generated = new Set(), contexts = new Set(), subjects = new Set();
  const codes = new Map();
  const browsers = new WeakMap();
  const heldContexts = new Set();
  const accountReleases = new Set();
  const buildingReleases = new Set();
  // All quotas remain unchanged; a distinct HMAC domain secret isolates each sequential fixture.
  const authConfig = {
    target: 'test',
    secret: randomBytes(32).toString('base64url'),
    origin: 'http://127.0.0.1:5174',
    secure: false
  };
  const security = new AuthSecurity(authConfig);
  const config = {
    target: 'test',
    enabled: true,
    clientId: 'synthetic.apps.googleusercontent.com',
    clientSecret: 'Synthetic-client-secret',
    redirectUri: 'http://127.0.0.1:5174/api/auth/google/callback',
    encryptionKey: randomBytes(32).toString('base64url')
  };
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: namespace, alg: 'RS256', use: 'sig' };
  let app, origin, exchangeHold;
  async function snapshot() {
    const result = {};
    for (const table of ['users', 'sessions', 'password_credentials', 'mfa_factors', 'mfa_enrollments', 'mfa_recovery_codes', 'mfa_security_events',
      'member_security_events', 'membership_reviews', 'membership_review_events', 'member_status_events', 'member_role_events',
      'password_reset_requests', 'password_reset_events', 'provider_identities', 'login_method_operations', 'login_method_events', 'account_events']) {
      const column = table === 'users' ? 'id' : 'userId';
      result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`, [[...own]])).rows;
    }
    return JSON.stringify(result);
  }
  const before = await snapshot();
  async function transport(url, options) {
    if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
    if (String(url) !== 'https://oauth2.googleapis.com/token') throw new Error('Synthetic endpoint required');
    const body = new URLSearchParams(String(options?.body));
    const record = codes.get(body.get('code'));
    if (!record || record.used) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    record.used = true;
    const challenge = await import('node:crypto').then(({ createHash }) => createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url'));
    if (challenge !== record.challenge || body.get('redirect_uri') !== config.redirectUri) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const held = exchangeHold;
    if (record.fault === 'unavailable') return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
    if (held) {
      held.hasEntered = true;
      held.notifyEntered();
      await held.promise;
    }
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'https://accounts.google.com',
      sub: record.sub,
      aud: config.clientId,
      iat: now,
      exp: now + 600,
      nonce: record.nonce,
      ...(record.email === null ? {} : { email: record.email, email_verified: record.emailVerified })
    };
    if (record.fault === 'nonce') claims.nonce = 'wrong';
    if (record.fault === 'issuer') claims.iss = 'https://invalid.example';
    if (record.fault === 'expired') claims.exp = now - 120;
    const signing = [Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid })).toString('base64url'), Buffer.from(JSON.stringify(claims)).toString('base64url')].join('.');
    const jwt = signing + '.' + sign('RSA-SHA256', Buffer.from(signing), keys.privateKey).toString('base64url');
    return Response.json({ access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 600, id_token: jwt });
  }
  const api = {
    namespace,
    config,
    async startApi({ port = 0, sink = () => { }, photoConfig, onApp } = {}) {
      if (app) throw new Error('Owned API already started');
      app = await NestFactory.create(AppModule.register(readRuntimeConfig(loadTargetEnv('app', 'test')), authConfig, loadMfaSettings('test'), config, photoConfig), { bodyParser: false, logger: false, forceCloseConnections: true });
      onApp?.(app);
      app.get(GoogleOidcProvider).testTransport(transport);
      configureHttp(app, sink);
      await app.listen(port, '127.0.0.1');
      origin = `http://127.0.0.1:${app.getHttpServer().address().port}`;
      return { origin, port: app.getHttpServer().address().port };
    },
    browser(copyFrom) {
      if (!origin) throw new Error('Start owned test API first');
      if (copyFrom && !browsers.has(copyFrom)) throw new Error('Owned browser required');
      const cookies = new Map(copyFrom ? browsers.get(copyFrom) : []);
      let csrf = copyFrom?.snapshot().csrf;
      const browser = {
        async request(path, method = 'GET', body, headers = {}) {
          if (!path.startsWith('/api/') || path.includes('#')) throw new Error('Test API path required');
          const response = await fetch(origin + path, {
            method,
            redirect: 'manual',
            headers: {
              Origin: 'http://127.0.0.1:5174',
              Connection: 'close',
              ...(cookies.size ? { Cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; ') } : {}),
              ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
              ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
              ...headers
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(15000)
          });
          for (const raw of response.headers.getSetCookie()) {
            const pair = raw.split(';')[0], at = pair.indexOf('='), name = pair.slice(0, at), value = pair.slice(at + 1);
            if (value) cookies.set(name, value); else cookies.delete(name);
            if (name === 'sh_browser_test' && value) contexts.add(tokenHash(value));
          }
          const value = response.status === 204 || response.status === 303 ? null : await response.json();
          const auth = value?.auth ?? value;
          if (auth?.csrfToken) csrf = auth.csrfToken;
          return { status: response.status, body: value, headers: response.headers };
        },
        auth(path, method = 'GET', body, headers = {}) {
          return browser.request('/api/auth/' + path, method, body, headers);
        },
        snapshot() {
          return { cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '), csrf };
        }
      };
      browsers.set(browser, cookies);
      return browser;
    },
    code(authorizationUrl, { subject, email, emailVerified = true, fault } = {}) {
      const url = new URL(authorizationUrl);
      if (url.origin !== 'https://accounts.google.com' || url.searchParams.get('client_id') !== config.clientId) throw new Error('Owned authorization URL required');
      const sub = subject ?? namespace + '.' + randomUUID();
      if (!sub.startsWith(namespace + '.')) throw new Error('Owned subject namespace required');
      subjects.add(sub);
      const code = randomBytes(32).toString('base64url');
      codes.set(code, {
        sub,
        email: email === undefined ? 'f12.' + randomUUID() + '@space-hub.invalid' : email,
        emailVerified,
        nonce: url.searchParams.get('nonce'),
        challenge: url.searchParams.get('code_challenge'),
        fault,
        used: false
      });
      return {
        subject: sub,
        callbackPath: '/api/auth/google/callback?' + new URLSearchParams({ code, state: url.searchParams.get('state') }).toString()
      };
    },
    holdExchange() {
      if (exchangeHold) throw new Error('Exchange already held');
      const held = { hasEntered: false, released: false };
      held.promise = new Promise(resolve => {
        held.resolve = resolve;
      });
      const entered = new Promise(resolve => {
        held.notifyEntered = resolve;
      });
      const release = () => {
        if (held.released) return;
        held.released = true;
        held.resolve();
        if (exchangeHold === held) exchangeHold = null;
      };
      release.entered = entered;
      release.waiting = () => held.hasEntered && !held.released;
      held.release = release;
      exchangeHold = held;
      return release;
    },
    otp(seed, offset = 0) {
      return base.otp(seed, offset);
    },
    ageFresh(user, seconds = 300) {
      return base.ageFresh(user, seconds);
    },
    async setRole(subject, role) {
      if (!['MEMBER', 'SUPER_ADMIN'].includes(role)) throw new Error('Synthetic role required');
      const user = await api.inspectSubject(subject);
      if (!user) throw new Error('Owned identity required');
      await client.query('UPDATE app.users SET role=$1 WHERE id=$2', [role, user.id]);
    },
    async attachIdentity(user, subject) {
      const id = typeof user === 'string' ? user : user?.id;
      if (!own.has(id) || !subjects.has(subject) || !subject.startsWith(namespace + '.')) throw new Error('Owned identity precondition required');
      await client.query('BEGIN');
      try {
        await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [id]);
        await client.query(`INSERT INTO app.provider_identities(id,"userId",provider,subject) VALUES($1,$2,'GOOGLE',$3)`, [randomUUID(), id, subject]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned identity precondition failed; values hidden');
      }
    },
    async addCredential(subject) {
      const user = await api.inspectSubject(subject);
      if (!user) throw new Error('Owned identity required');
      if (user.credentialCount !== 0) throw new Error('Owned credential already exists');
      // A synthetic legacy/dual-method precondition only, never a product linking API.
      // No password/hash is returned; use the real F11 request/approval API to set its temporary restriction.
      const passwordHash = await hashPassword('Synthetic ' + randomBytes(24).toString('base64url'));
      await client.query('BEGIN');
      try {
        await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [user.id]);
        await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [user.id, passwordHash]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned credential precondition failed; values hidden');
      }
    },
    async inspectUser(value) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!own.has(id)) throw new Error('Owned user required');
      const row = (await client.query(`SELECT u.status,u.role,u."authVersion",u."statusVersion",
        (c."userId" IS NOT NULL) AS "credentialPresent",COALESCE(c."mustChangePassword",false) AS "mustChangePassword",
        (c."temporaryExpiresAt"<=now()) AS "temporaryExpired",(c."resetRequestId" IS NOT NULL) AS "resetRequestPresent",
        COALESCE(f.state,'NONE') AS "factorState"
        FROM app.users u LEFT JOIN app.password_credentials c ON c."userId"=u.id
        LEFT JOIN app.mfa_factors f ON f."userId"=u.id WHERE u.id=$1`, [id])).rows[0];
      const counts = (await client.query(`SELECT count(*)::int AS total,
        count(*) FILTER(WHERE "revokedAt" IS NOT NULL)::int AS revoked,
        count(*) FILTER(WHERE "revokedAt" IS NULL AND "absoluteExpiresAt">now() AND "idleExpiresAt">now())::int AS "timeValidNonrevoked"
        FROM app.sessions WHERE "userId"=$1`, [id])).rows[0];
      return { ...row, sessions: counts };
    },
    async inspectBrowser(browser) {
      const cookies = browsers.get(browser);
      if (!cookies) throw new Error('Owned browser required');
      const binding = cookies.get('sh_browser_test');
      const hash = binding ? tokenHash(binding) : null;
      if (hash && !contexts.has(hash)) throw new Error('Owned browser context required');
      const context = hash ? (await client.query('SELECT generation,phase,("expiresAt"<=now()) AS expired FROM app.auth_browser_contexts WHERE "bindingHash"=$1', [hash])).rows[0] : null;
      const flows = hash ? (await client.query(`SELECT count(*)::int AS total,
        count(*) FILTER(WHERE phase='STARTED')::int AS started,
        count(*) FILTER(WHERE phase='PROCESSING')::int AS processing
        FROM app.google_auth_flows WHERE "bindingHash"=$1`, [hash])).rows[0] : { total: 0, started: 0, processing: 0 };
      const proofToken = cookies.get('sh_google_proof_test');
      const proof = proofToken && hash ? (await client.query(`SELECT generation,phase,("expiresAt"<=now()) AS expired
        FROM app.google_signup_proofs WHERE "tokenHash"=$1 AND "bindingHash"=$2`, [tokenHash(proofToken), hash])).rows[0] : null;
      const sessionToken = cookies.get('sh_session_test');
      const session = sessionToken ? (await client.query(`SELECT s."revokedAt" IS NOT NULL AS revoked,
        s."authVersion"=u."authVersion" AS "epochMatches",s."absoluteExpiresAt"<=now() OR s."idleExpiresAt"<=now() AS expired,
        s."authenticationMethod" FROM app.sessions s JOIN app.users u ON u.id=s."userId" WHERE s."tokenHash"=$1`, [tokenHash(sessionToken)])).rows[0] : null;
      return {
        context: context ? { present: true, ...context } : { present: false },
        flows,
        proof: proof ? {
          present: true,
          phase: proof.phase,
          expired: proof.expired,
          currentGeneration: proof.generation === context?.generation
        } : { present: false },
        session: session ? { present: true, ...session } : { present: false }
      };
    },
    async holdBrowserContext(browser) {
      const cookies = browsers.get(browser);
      if (!cookies) throw new Error('Owned browser required');
      const binding = cookies.get('sh_browser_test');
      const hash = binding ? tokenHash(binding) : null;
      if (!hash || !contexts.has(hash)) throw new Error('Owned browser context required');
      const sessionToken = cookies.get('sh_session_test');
      const sessionHash = sessionToken ? tokenHash(sessionToken) : null;
      const connection = createTargetClient('migrate', 'test');
      await connection.connect();
      await assertDatabaseIdentity(connection, 'test');
      const pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      await connection.query('BEGIN');
      const context = (await connection.query('SELECT generation FROM app.auth_browser_contexts WHERE "bindingHash"=$1 FOR UPDATE', [hash])).rows[0];
      if (!context) {
        await connection.query('ROLLBACK');
        await connection.end();
        throw new Error('Owned context unavailable');
      }
      let released = false;
      const release = async ({ revokeSession = false } = {}) => {
        if (released) return;
        try {
          if (typeof revokeSession !== 'boolean') throw new Error('Invalid synthetic release option');
          if (revokeSession) {
            const session = sessionHash ? (await connection.query('SELECT "userId" FROM app.sessions WHERE "tokenHash"=$1', [sessionHash])).rows[0] : null;
            if (!session || !own.has(session.userId)) throw new Error('Owned current session required');
            await connection.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [session.userId]);
            await connection.query('UPDATE app.sessions SET "revokedAt"=COALESCE("revokedAt",now()) WHERE "tokenHash"=$1 AND "userId"=$2', [sessionHash, session.userId]);
          }
          await connection.query('COMMIT');
        } catch {
          await connection.query('ROLLBACK');
          throw new Error('Owned context release failed; values hidden');
        } finally {
          released = true;
          heldContexts.delete(release);
          await connection.end();
        }
      };
      release.waiting = async () => (await client.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS waiting', [pid])).rows[0].waiting;
      heldContexts.add(release);
      return release;
    },
    async accountState(value) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!own.has(id)) throw new Error('Owned account required');
      const user = (await client.query('SELECT "authVersion","statusVersion","profileVersion" FROM app.users WHERE id=$1', [id])).rows[0];
      const families = (await client.query(`SELECT "familyId" AS id,count(*)::int AS rows,
        count(*) FILTER(WHERE "revokedAt" IS NULL AND "absoluteExpiresAt">now() AND "idleExpiresAt">now())::int AS "timeValidNonrevoked"
        FROM app.sessions WHERE "userId"=$1 GROUP BY "familyId" ORDER BY "familyId"`, [id])).rows;
      const events = (await client.query('SELECT operation,fields,"revokedCount" FROM app.account_events WHERE "userId"=$1 ORDER BY "createdAt",id', [id])).rows;
      return { ...user, families, events };
    },
    async expireFamily(value, familyId) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!own.has(id) || typeof familyId !== 'string' || !/^[0-9a-f-]{36}$/i.test(familyId)) throw new Error('Owned family required');
      const found = (await client.query('SELECT EXISTS(SELECT 1 FROM app.sessions WHERE "userId"=$1 AND "familyId"=$2) AS own', [id, familyId])).rows[0].own;
      if (!found) throw new Error('Owned family required');
      await client.query(`UPDATE app.sessions SET "idleExpiresAt"=now()-interval '1 second',
        "lastSeenAt"=LEAST("lastSeenAt",now()-interval '1 second') WHERE "userId"=$1 AND "familyId"=$2`, [id, familyId]);
    },
    async changeAccountActor(value, change = {}) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!own.has(id) || Object.keys(change).some(key => !['status', 'role'].includes(key))
        || change.status !== undefined && !['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(change.status)
        || change.role !== undefined && !['MEMBER', 'SUPER_ADMIN'].includes(change.role)) throw new Error('Owned actor change required');
      await client.query('BEGIN');
      try {
        await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [id]);
        if (change.status !== undefined) await client.query('UPDATE app.users SET status=$1 WHERE id=$2', [change.status, id]);
        if (change.role !== undefined) await client.query('UPDATE app.users SET role=$1 WHERE id=$2', [change.role, id]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Owned actor change failed; values hidden');
      }
    },
    holdAccountAction(value) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!app || !own.has(id) || accountReleases.size) throw new Error('Owned account API required');
      const service = app.get(AccountService);
      const original = service.initial;
      let notify, resolve, enteredActor = false, restored = false;
      const entered = new Promise(done => {
        notify = done;
      });
      const pending = new Promise(done => {
        resolve = done;
      });
      const release = () => {
        resolve();
        if (!restored) {
          service.initial = original;
          restored = true;
        }
        accountReleases.delete(release);
      };
      service.initial = async function (...args) {
        const actor = await original.apply(this, args);
        if (actor.id === id && !enteredActor) {
          enteredActor = true;
          service.initial = original;
          restored = true;
          notify();
          await pending;
        }
        return actor;
      };
      release.entered = entered;
      accountReleases.add(release);
      return release;
    },
    holdBuildingAction(value) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!app || !own.has(id) || buildingReleases.size) throw new Error('Owned building actor API required');
      const service = app.get(BuildingService);
      const original = service.initial;
      let notify, resume;
      let enteredActor = false;
      let restored = false;
      const entered = new Promise(done => {
        notify = done;
      });
      const pending = new Promise(done => {
        resume = done;
      });
      const release = () => {
        resume();
        if (!restored) {
          service.initial = original;
          restored = true;
        }
        buildingReleases.delete(release);
      };
      service.initial = async function (...args) {
        const actor = await original.apply(this, args);
        if (actor.id === id && !enteredActor) {
          enteredActor = true;
          service.initial = original;
          restored = true;
          notify();
          await pending;
        }
        return actor;
      };
      release.entered = entered;
      buildingReleases.add(release);
      return release;
    },
    async prepareBuildingDeadline(value, kind, milliseconds = 1000) {
      const id = typeof value === 'string' ? value : value?.id;
      if (!own.has(id) || !['IDLE', 'ABSOLUTE', 'FRESH'].includes(kind)
        || !Number.isInteger(milliseconds) || milliseconds < 1000 || milliseconds > 10000) {
        throw new Error('Owned bounded building deadline required');
      }
      const deadline = new Date(Date.now() + milliseconds);
      const where = 'WHERE "userId"=$2 AND "revokedAt" IS NULL AND "mfaVerifiedAt" IS NOT NULL';
      let result;
      if (kind === 'FRESH') {
        result = await client.query('UPDATE app.sessions SET "mfaVerifiedAt"=$1 ' + where, [new Date(deadline.getTime() - 300000), id]);
      } else if (kind === 'IDLE') {
        result = await client.query('UPDATE app.sessions SET "idleExpiresAt"=$1,"lastSeenAt"=LEAST("lastSeenAt",$1) ' + where, [deadline, id]);
      } else {
        result = await client.query('UPDATE app.sessions SET "absoluteExpiresAt"=$1,"idleExpiresAt"=LEAST("idleExpiresAt",$1),"lastSeenAt"=LEAST("lastSeenAt",$1) ' + where, [deadline, id]);
      }
      if (!result.rowCount) throw new Error('Owned verified session required');
      return { expiresAt: deadline.toISOString() };
    },
    async inspectMethodOperation(browser) {
      const cookies = browsers.get(browser);
      if (!cookies) throw new Error('Owned browser required');
      const token = cookies.get('sh_method_test');
      const binding = cookies.get('sh_browser_test');
      if (!token || !binding || !contexts.has(tokenHash(binding))) return { present: false };
      const row = (await client.query(`SELECT operation,"userId","sessionHash","bindingHash",generation,
        ("passwordUntil">now()) AS "passwordProofLive",("googleUntil">now()) AS "googleProofLive",
        ("sealedClaims" IS NOT NULL) AS "googleClaimsStored",("expiresAt"<=now()) AS expired
        FROM app.login_method_operations WHERE "tokenHash"=$1`, [tokenHash(token)])).rows[0];
      if (!row) return { present: false };
      if (!own.has(row.userId)) throw new Error('Owned method operation required');
      return {
        present: true,
        operation: row.operation,
        expired: row.expired,
        errorCookiePresent: cookies.has('sh_method_error_test'),
        passwordProofLive: row.passwordProofLive === true,
        googleProofLive: row.googleProofLive === true,
        googleClaimsStored: row.googleClaimsStored,
        currentBrowser: row.bindingHash === tokenHash(binding),
        currentSession: row.sessionHash === tokenHash(cookies.get('sh_session_test') ?? '')
      };
    },
    async expireMethodProof(browser, kind) {
      const cookies = browsers.get(browser);
      if (!cookies || !['password', 'google'].includes(kind)) throw new Error('Owned proof kind required');
      const state = await api.inspectMethodOperation(browser);
      if (!state.present) throw new Error('Owned method operation required');
      const token = cookies.get('sh_method_test');
      const field = kind === 'password' ? 'passwordUntil' : 'googleUntil';
      await client.query(`UPDATE app.login_method_operations SET "${field}"="createdAt"+interval '1 millisecond' WHERE "tokenHash"=$1 AND "${field}" IS NOT NULL`, [tokenHash(token)]);
    },
    async budget() {
      const bucket = Math.floor(Date.now() / 900000);
      const result = { resetAt: new Date((bucket + 1) * 900000).toISOString() };
      for (const [name, domain, limit] of [
        ['start', 'browser-google-start', 10], ['callback', 'browser-google-callback', 30],
        ['finish', 'browser-google-finish-ip', 30], ['bootstrap', 'browser-bootstrap', 100],
        ['signup', 'signup-ip', 10], ['mfa', 'mfa-ip', 100], ['passwordLogin', 'throttle-ip', 100]
      ]) {
        const key = tokenHash(security.hmac(domain, `${bucket}:127.0.0.1`));
        const count = (await client.query('SELECT count FROM app.auth_throttles WHERE key=$1', [key])).rows[0]?.count ?? 0;
        result[name] = { count, remaining: Math.max(0, limit - count), limit };
      }
      return result;
    },
    async create(options = {}) {
      const user = await base.create(options);
      own.add(user.id);
      return user;
    },
    async inspectSubject(subject) {
      if (!subjects.has(subject)) throw new Error('Owned subject required');
      const identity = (await client.query('SELECT "userId" FROM app.provider_identities WHERE provider=\'GOOGLE\' AND subject=$1', [subject])).rows[0];
      if (!identity) return null;
      own.add(identity.userId);
      generated.add(identity.userId);
      const user = (await client.query('SELECT id,status,role,"authVersion","statusVersion" FROM app.users WHERE id=$1', [identity.userId])).rows[0];
      const credential = (await client.query('SELECT count(*)::int AS n FROM app.password_credentials WHERE "userId"=$1', [user.id])).rows[0].n;
      const reviews = (await client.query('SELECT source,status,round FROM app.membership_reviews WHERE "userId"=$1 ORDER BY round', [user.id])).rows;
      return { ...user, credentialCount: credential, reviews };
    },
    async setStatus(subject, status) {
      if (!['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'REJECTED'].includes(status)) throw new Error('Synthetic status required');
      const user = await api.inspectSubject(subject);
      if (!user) throw new Error('Owned identity required');
      await client.query('UPDATE app.users SET status=$1 WHERE id=$2', [status, user.id]);
    },
    async expireContext(browser) {
      const value = browser.snapshot().cookie.split('; ').find(v => v.startsWith('sh_browser_test='))?.split('=')[1];
      if (!value || !contexts.has(tokenHash(value))) throw new Error('Owned context required');
      await client.query('UPDATE app.auth_browser_contexts SET "expiresAt"=now()-interval \'1 second\' WHERE "bindingHash"=$1', [tokenHash(value)]);
    },
    async close() {
      if (exchangeHold) exchangeHold.release();
      for (const release of [...accountReleases]) release();
      for (const release of [...buildingReleases]) release();
      for (const release of [...heldContexts]) await release();
      if (app) {
        await app.close();
        app = null;
      }
      for (const sub of subjects) await api.inspectSubject(sub);
      await client.query('BEGIN');
      try {
        await client.query('DELETE FROM app.login_method_operations WHERE "userId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.login_method_events WHERE "userId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.account_events WHERE "userId"=ANY($1::uuid[])', [[...own]]);
        for (const table of ['google_auth_flows', 'google_signup_proofs']) await client.query(`DELETE FROM app.${table} WHERE "bindingHash"=ANY($1::text[])`, [[...contexts]]);
        await client.query('DELETE FROM app.auth_browser_contexts WHERE "bindingHash"=ANY($1::text[])', [[...contexts]]);
        await client.query('DELETE FROM app.provider_identities WHERE "userId"=ANY($1::uuid[])', [[...own]]);
        await client.query('DELETE FROM app.password_reset_events WHERE "userId"=ANY($1::uuid[])', [[...generated]]);
        await client.query('UPDATE app.password_credentials SET "mustChangePassword"=false,"temporaryExpiresAt"=NULL,"resetRequestId"=NULL WHERE "userId"=ANY($1::uuid[])', [[...generated]]);
        await client.query('DELETE FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])', [[...generated]]);
        await client.query('DELETE FROM app.password_reset_requests WHERE "userId"=ANY($1::uuid[])', [[...generated]]);
        for (const table of [
          'mfa_security_events', 'offline_mfa_recovery_requests', 'mfa_recovery_codes', 'mfa_enrollments', 'mfa_factors',
          'member_role_events', 'member_status_events', 'membership_review_events', 'membership_reviews', 'member_security_events', 'sessions'
        ]) await client.query(`DELETE FROM app.${table} WHERE "userId"=ANY($1::uuid[])`, [[...generated]]);
        await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [[...generated]]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('F12 synthetic cleanup failed; values hidden');
      }
      await base.close();
      if (await snapshot() !== before) throw new Error('Existing baseline changed; values hidden');
      await client.end();
    }
  };
  return api;
}
