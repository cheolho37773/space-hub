import { randomBytes, randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from './rate-limits.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { normalizeEmail } from '../members/member-policy.js';
import { verifyPassword } from './password.service.js';
import { AUTH_CONFIG, AuthError, AuthSecurity, tokenHash, type AuthConfig } from './auth-security.js';
import { APP_CONFIG, isDemo, type RuntimeConfig } from '../../common/config/runtime.js';
import { mfaFreshUntil, requireFreshMfa, validMfa, type MfaFreshnessPolicy } from './mfa-freshness.js';
import { AuthBrowserContextService } from './auth-browser-context.js';
import { requireAuthCapability, type AuthCapability } from './auth-capability.js';
import { nextResetAt } from '../demo/demo-policy.js';
import { TARGETS } from '../../../scripts/settings.mjs';

type Tx = Prisma.TransactionClient;

export type Actor = {
  id: string;
  email: string;
  name: string;
  status: string;
  role: string;
  authVersion: number;
  absoluteExpiresAt: Date;
  idleExpiresAt: Date;
  tokenHash: string;
  revokedAt: Date | null;
  issuedVersion: number;
  mfaVerifiedAt: Date | null;
  mfaFactorVersion?: string | null;
  mfaRecoveryUntil?: Date | null;
  factorState?: string | null;
  factorVersion?: string | null;
  familyId?: string;
  authenticationMethod?: 'PASSWORD' | 'GOOGLE';
  passwordLoginAvailable?: boolean;
  googleLoginAvailable?: boolean;
  mustChangePassword?: boolean;
  temporaryExpiresAt?: Date | null;
  resetRequestId?: string | null;
  bootstrapTemporary?: boolean;
};

const IDLE = 1800000,
  ABSOLUTE = 28800000,
  WINDOW = 900000;

// A valid PHC with the identical F05 work factors; never represents an account.
export const UNUSABLE_PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

@Injectable()
export class AuthService {
  readonly security: AuthSecurity;
  readonly freshnessPolicy: MfaFreshnessPolicy;
  private readonly demo: boolean;
  private readonly runtimeTarget?: RuntimeConfig["target"];
  readonly browser: AuthBrowserContextService;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AUTH_CONFIG) config: AuthConfig,
    @Optional() @Inject(APP_CONFIG) runtime?: RuntimeConfig
  ) {
    this.security = new AuthSecurity(config);
    this.browser = new AuthBrowserContextService(db, config);
    this.freshnessPolicy = runtime?.mfaFreshnessPolicy ?? 'RECENT';
    this.runtimeTarget = runtime?.target;
    this.demo = isDemo(runtime);
    if (runtime && (runtime.target !== config.target
      || !['RECENT', 'DEV_SESSION', 'DEMO_SESSION'].includes(this.freshnessPolicy))) {
      throw new Error('Authentication runtime policy mismatch; values hidden');
    }
    if (this.freshnessPolicy === 'DEV_SESSION'
      && (runtime?.target !== 'dev' || runtime.host !== '127.0.0.1' || runtime.port !== Number(TARGETS.dev.apiPort))) {
      throw new Error('Session MFA freshness requires loopback development; values hidden');
    }
    // The demo profile and its relaxed MFA policy only ever appear together.
    if ((this.freshnessPolicy === 'DEMO_SESSION') !== isDemo(runtime) || isDemo(runtime) !== (config.profile === 'demo')) {
      throw new Error('Demo MFA freshness requires the demo profile; values hidden');
    }
  }

  requireFreshMfa(actor: Actor, now = Date.now()): void {
    requireFreshMfa(actor, now, this.freshnessPolicy);
  }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError)
        throw error;

      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private async actor(tx: Tx, hash: string, touch: boolean): Promise<Actor | null> {
    // Discover without locking, then always lock User before Session.
    const owner = await tx.$queryRaw<{
      id: string
    }[]>`SELECT "userId" AS id FROM app.sessions WHERE "tokenHash"=${hash}`;

    if (!owner[0])
      return null;

    await tx.$queryRaw`SELECT id FROM app.users WHERE id=${owner[0].id}::uuid FOR UPDATE`;
    await this.lockMfaRows(tx, owner[0].id);

    const rows = await tx.$queryRaw<Actor[]>`SELECT u.id,u.email,u.name,u.status,u.role,u."authVersion",s."absoluteExpiresAt",s."idleExpiresAt",s."tokenHash",s."revokedAt",s."authVersion" AS "issuedVersion",s."mfaVerifiedAt",s."mfaFactorVersion",s."mfaRecoveryUntil",f.state AS "factorState",f."factorVersion",COALESCE(c."mustChangePassword",false) AS "mustChangePassword",c."temporaryExpiresAt",c."resetRequestId",COALESCE(c."bootstrapTemporary",false) AS "bootstrapTemporary",s."familyId",s."authenticationMethod",(c."userId" IS NOT NULL) AS "passwordLoginAvailable",EXISTS(SELECT 1 FROM app.provider_identities i WHERE i."userId"=u.id AND i.provider='GOOGLE') AS "googleLoginAvailable" FROM app.sessions s JOIN app.users u ON u.id=s."userId" LEFT JOIN app.mfa_factors f ON f."userId"=u.id LEFT JOIN app.password_credentials c ON c."userId"=u.id WHERE s."tokenHash"=${hash} FOR UPDATE OF s`;
    const row = rows[0],
      now = new Date();

    if (
      !row ||
      row.revokedAt ||
      row.authVersion !== row.issuedVersion ||
      row.absoluteExpiresAt <= now ||
      row.idleExpiresAt <= now ||
      (row.mfaRecoveryUntil && row.mfaRecoveryUntil <= now) ||
      (row.mustChangePassword && ((!row.resetRequestId && !row.bootstrapTemporary) || !row.temporaryExpiresAt || row.temporaryExpiresAt <= now
        || row.mfaVerifiedAt || row.mfaFactorVersion || row.mfaRecoveryUntil)) ||
      !['ACTIVE', 'PENDING', 'REJECTED'].includes(row.status)
    )
      return null;

    if (touch) {
      const idle = new Date(
        Math.min(
          now.getTime() + IDLE,
          row.absoluteExpiresAt.getTime(),
          row.mfaRecoveryUntil?.getTime() ?? Infinity
        )
      );
      const updated = await tx.$executeRaw`UPDATE app.sessions SET "lastSeenAt"=${now},"idleExpiresAt"=${idle} WHERE "tokenHash"=${hash} AND "revokedAt" IS NULL AND "idleExpiresAt">${now} AND "absoluteExpiresAt">${now} AND "authVersion"=${row.authVersion}`;

      if (updated !== 1)
        return null;

      row.idleExpiresAt = idle;
    }

    return row;
  }

  async lockMfaRows(tx: Tx, userId: string): Promise<void> {
    await tx.$queryRaw`SELECT "userId" FROM app.mfa_factors WHERE "userId"=${userId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM app.mfa_enrollments WHERE "userId"=${userId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM app.mfa_recovery_codes WHERE "userId"=${userId}::uuid ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM app.offline_mfa_recovery_requests WHERE "userId"=${userId}::uuid ORDER BY id FOR UPDATE`;
  }

  async actorInTransaction(tx: Tx, hash: string, capability: AuthCapability = 'APPLICATION'): Promise<Actor> {
    const actor = await this.actor(tx, hash, false);

    if (!actor)
      throw new AuthError('SESSION_INVALID', 401);

    requireAuthCapability(actor, capability);
    return actor;
  }

  private state(actor: Actor | null, csrfToken: string) {
    const state = this.authState(actor, csrfToken);
    return this.demo ? { ...state, demo: { nextResetAt: nextResetAt() } } : state;
  }

  private authState(actor: Actor | null, csrfToken: string) {
    if (actor) requireAuthCapability(actor, 'SESSION_READ');
    const required = actor?.status === 'ACTIVE' && actor.role === 'SUPER_ADMIN',
      recovery = Boolean(actor?.mfaRecoveryUntil);
    const now = Date.now();
    const verified = actor ? validMfa(actor, now) : false;
    const mfa = {
      required,
      factorState: required ? (actor?.factorState ?? 'NONE') : 'NONE',
      verified,
      freshUntil: mfaFreshUntil(actor, this.freshnessPolicy, now)?.toISOString() ?? null,
      freshnessPolicy: this.freshnessPolicy
    };
    const access: 'PASSWORD_CHANGE_ONLY' | 'MEMBER' | 'SELF_ONLY' = actor?.mustChangePassword
      ? 'PASSWORD_CHANGE_ONLY'
      : actor?.status === 'ACTIVE' ? 'MEMBER' : 'SELF_ONLY';
    const assurance: 'RECOVERY_ONLY' | 'PASSWORD_TOTP' | 'PASSWORD_ONLY' | 'GOOGLE_ONLY' | 'GOOGLE_TOTP' = recovery
      ? 'RECOVERY_ONLY'
      : actor?.authenticationMethod === 'GOOGLE'
        ? verified ? 'GOOGLE_TOTP' : 'GOOGLE_ONLY'
        : verified ? 'PASSWORD_TOTP' : 'PASSWORD_ONLY';

    return actor
      ? {
        user: {
          id: actor.id,
          email: actor.email,
          name: actor.name,
          status: actor.status,
          role: actor.role
        },
        session: {
          absoluteExpiresAt: actor.absoluteExpiresAt.toISOString(),
          idleExpiresAt: actor.idleExpiresAt.toISOString()
        },
        access,
        authenticationMethod: actor.authenticationMethod ?? 'PASSWORD',
        loginMethods: { password: actor.passwordLoginAvailable ?? true, google: actor.googleLoginAvailable ?? false },
        passwordChangeRequired: Boolean(actor.mustChangePassword),
        passwordChangeExpiresAt: actor.mustChangePassword ? actor.temporaryExpiresAt!.toISOString() : null,
        assurance,
        mfa,
        csrfToken
      }
      : {
        user: null,
        session: null,
        access: 'ANONYMOUS',
        authenticationMethod: null,
        loginMethods: { password: false, google: false },
        passwordChangeRequired: false,
        passwordChangeExpiresAt: null,
        assurance: 'NONE',
        mfa,
        csrfToken
      };
  }

  stateFor(actor: Actor) {
    return this.state(actor, this.security.sessionCsrf(actor.tokenHash));
  }

  async authenticate(request: Request, touch = true, capability: AuthCapability = 'APPLICATION'): Promise<Actor> {
    const token = this.security.sessionToken(request);

    if (!token)
      throw new AuthError('SESSION_REQUIRED', 401);

    const actor = await this.safe(
      () => this.db.$transaction(tx => this.actor(tx, tokenHash(token), touch))
    );

    if (!actor)
      throw new AuthError('SESSION_INVALID', 401);

    requireAuthCapability(actor, capability);
    return actor;
  }

  async session(request: Request, response: Response) {
    const token = this.security.sessionToken(request);

    // Even anonymous bootstrap probes the database: an outage must never look logged out.
    const actor = await this.safe(() => this.db.$transaction(async tx => {
      const binding = this.browser.binding(request, false);
      const contexts = binding ? await tx.$queryRaw<{ bindingHash: string; generation: number; phase: string; expiresAt: Date }[]>`SELECT * FROM app.auth_browser_contexts WHERE "bindingHash"=${binding} FOR UPDATE` : [];
      if (token) {
        const current = await this.actor(tx, tokenHash(token), false);
        if (!current && contexts[0]?.phase === 'SIGNED_IN') await this.browser.advance(tx, contexts[0], 'OPEN');
        return current;
      }
      // A lost login response must not reopen a still-authenticated browser intent.


      await tx.$queryRaw`SELECT 1 FROM app.auth_throttles LIMIT 1`;
      return null;
    }));

    if (actor) requireAuthCapability(actor, 'SESSION_READ');
    if (!actor && token)
      this.security.clearSession(response);

    await this.safe(() => this.browser.bootstrap(request, response));

    return this.state(
      actor,
      actor ? this.security.sessionCsrf(actor.tokenHash) : this.security.anonymous(
        response,
        Date.now(),
        this.security.cookie(request, this.security.csrfName)
      )
    );
  }

  async me(request: Request) {
    const actor = await this.authenticate(request, true, 'SESSION_READ');
    return this.state(actor, this.security.sessionCsrf(actor.tokenHash));
  }

  async publicCsrf(request: Request): Promise<void> {
    this.security.origin(request);
    const token = this.security.sessionToken(request);
    const actor = token
      ? await this.safe(() => this.db.$transaction(tx => this.actor(tx, tokenHash(token), false)))
      : null;
    if (actor) requireAuthCapability(actor, 'SESSION_READ');
    this.security.csrf(request, actor?.tokenHash);
  }

  async requireAnonymousSignup(request: Request): Promise<void> {
    this.security.origin(request);
    const token = this.security.sessionToken(request);
    const actor = token
      ? await this.safe(() => this.db.$transaction(tx => this.actor(tx, tokenHash(token), false)))
      : null;

    if (actor)
      throw new AuthError('SIGNUP_NOT_ALLOWED', 409);

    this.security.csrf(request);
    if (this.runtimeTarget === 'prod') await this.requireInitialAdmin();
  }

  // Production accepts sign-ups only after the first administrator exists; otherwise a stranger could register first.
  private async requireInitialAdmin(): Promise<void> {
    const rows = await this.safe(() => this.db.$queryRaw<{ initializedAt: Date | null }[]>`SELECT "initializedAt" FROM app.bootstrap_state WHERE id='INITIAL_ADMIN'`);
    if (!rows[0]?.initializedAt) throw new AuthError('SERVICE_NOT_READY', 503);
  }

  async reserveSignup(email: string, ip: string): Promise<void> {
    await this.reserve(email, ip, true);
  }

  async reserveMfa(userId: string, ip: string): Promise<string> {
    return this.reserve(userId, ip, false, true);
  }

  private throttleKey(domain: string, value: string, bucket: number): string {
    return tokenHash(this.security.hmac(domain, `${bucket}:${value}`));
  }

  private async reserve(email: string, ip: string, signup = false, mfa = false): Promise<string> {
    const now = Date.now(),
      bucket = Math.floor(now / WINDOW),
      expires = new Date((bucket + 1) * WINDOW);
    const emailKey = this.throttleKey(
      mfa ? 'mfa-account' : signup ? 'signup-email' : 'throttle-email',
      email,
      bucket
    );
    const keys = [
      { key: emailKey, limit: signup ? RATE_LIMITS.signup.email : mfa ? RATE_LIMITS.mfa.account : RATE_LIMITS.login.account },
      {
        key: this.throttleKey(
          mfa ? 'mfa-ip' : signup ? 'signup-ip' : 'throttle-ip',
          ip,
          bucket
        ),
        limit: signup ? RATE_LIMITS.signup.ip : mfa ? RATE_LIMITS.mfa.ip : RATE_LIMITS.login.ip
      }
    ].sort((a, b) => a.key.localeCompare(b.key));
    const blocked = await this.safe(() => this.db.$transaction(async tx => {
      let blocked = false;

      for (const item of keys) {
        const row = await tx.$queryRaw<{
          count: number
        }[]>`INSERT INTO app.auth_throttles(key,count,"expiresAt") VALUES(${item.key},1,${expires}) ON CONFLICT(key) DO UPDATE SET count=LEAST(app.auth_throttles.count+1,${item.limit+1}) RETURNING count`;

        if (row[0]!.count > item.limit)
          blocked = true;
      }

      await tx.$executeRaw`DELETE FROM app.auth_throttles WHERE key IN (SELECT key FROM app.auth_throttles WHERE "expiresAt"<${new Date(now)} ORDER BY key LIMIT 100)`;
      return blocked;
    }));

    if (blocked)
      throw new AuthError(
        'AUTH_RATE_LIMITED',
        429,
        Math.max(1, Math.ceil((expires.getTime() - Date.now()) / 1000))
      );

    return emailKey;
  }

  async issueSession(
    tx: Tx,
    userId: string,
    method: 'PASSWORD' | 'GOOGLE',
    previousHash?: string,
    expected?: { authVersion: number; passwordHash: string },
    expectedPrevious?: Pick<Actor, 'id' | 'tokenHash' | 'issuedVersion'>
  ): Promise<{ actor: Actor; token: string }> {
    const prior = previousHash ? await tx.$queryRaw<{ id: string }[]>`SELECT "userId" AS id FROM app.sessions WHERE "tokenHash"=${previousHash}` : [];
    const priorId = prior[0]?.id ?? userId;
    await tx.$queryRaw`SELECT id FROM app.users WHERE id IN (${userId}::uuid,${priorId}::uuid) ORDER BY id FOR UPDATE`;
    for (const id of [...new Set([userId, priorId])].sort()) await this.lockMfaRows(tx, id);

    // Re-login's initial proof only permits the context phase. Recheck the old
    // session after both User/MFA locks so revocation/expiry/epoch changes cannot
    // turn a delayed authenticated request into a fresh anonymous login.
    if (expectedPrevious) {
      if (method !== 'PASSWORD' || previousHash !== expectedPrevious.tokenHash || priorId !== expectedPrevious.id) {
        throw new AuthError('SESSION_INVALID', 401);
      }
      const previousRows = await tx.$queryRaw<{ userId: string }[]>`SELECT "userId" FROM app.sessions
        WHERE "tokenHash"=${expectedPrevious.tokenHash} FOR UPDATE`;
      if (previousRows[0]?.userId !== expectedPrevious.id) throw new AuthError('SESSION_INVALID', 401);
      const currentPrevious = await this.actor(tx, expectedPrevious.tokenHash, false);
      if (!currentPrevious || currentPrevious.id !== expectedPrevious.id
        || currentPrevious.tokenHash !== expectedPrevious.tokenHash
        || currentPrevious.issuedVersion !== expectedPrevious.issuedVersion) {
        throw new AuthError('SESSION_INVALID', 401);
      }
    }
    const rows = await tx.$queryRaw<{
      id: string; status: string; role: string; authVersion: number; passwordHash: string | null;
      mustChangePassword: boolean | null; temporaryExpiresAt: Date | null
    }[]>`SELECT u.id,u.status,u.role,u."authVersion",c."passwordHash",c."mustChangePassword",c."temporaryExpiresAt"
      FROM app.users u LEFT JOIN app.password_credentials c ON c."userId"=u.id WHERE u.id=${userId}::uuid FOR UPDATE OF u`;
    const row = rows[0];
    if (!row || expected && (row.authVersion !== expected.authVersion || row.passwordHash !== expected.passwordHash)) {
      throw new AuthError('INVALID_CREDENTIALS', 401);
    }
    if (!['ACTIVE', 'PENDING', 'REJECTED'].includes(row.status)) throw new AuthError('MEMBER_UNAVAILABLE', 403);
    if (method === 'GOOGLE' && (row.mustChangePassword || row.role === 'SUPER_ADMIN' && !row.passwordHash)) {
      throw new AuthError('OAUTH_LOGIN_METHOD_UNSUPPORTED', 403);
    }
    if (row.mustChangePassword && (!row.temporaryExpiresAt || row.temporaryExpiresAt.getTime() <= Date.now())) throw new AuthError('INVALID_CREDENTIALS', 401);
    const now = new Date();
    const absolute = new Date(Math.min(now.getTime() + ABSOLUTE, row.mustChangePassword ? row.temporaryExpiresAt!.getTime() : Infinity));
    const idle = new Date(Math.min(now.getTime() + IDLE, absolute.getTime()));
    const token = randomBytes(32).toString('base64url');
    const hash = tokenHash(token);
    if (previousHash) await tx.$executeRaw`UPDATE app.sessions SET "revokedAt"=${now} WHERE "tokenHash"=${previousHash} AND "revokedAt" IS NULL`;
    await tx.$executeRaw`INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","authenticationMethod","lastSeenAt","idleExpiresAt","absoluteExpiresAt")
      VALUES(${randomUUID()}::uuid,${row.id}::uuid,${hash},${row.authVersion},${method},${now},${idle},${absolute})`;
    const actor = await this.actor(tx, hash, false);
    if (!actor) throw new AuthError('SESSION_INVALID', 401);
    return { actor, token };
  }

  async login(request: Request, response: Response, body: unknown) {
    this.security.origin(request);
    const previous = this.security.sessionToken(request);

    // A valid authenticated browser must use its session-bound token on re-login.
    const old = previous
      ? await this.safe(() => this.db.$transaction(tx => this.actor(tx, tokenHash(previous), false)))
      : null;
    this.security.csrf(request, old?.tokenHash);

    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      Object.keys(body).some(k => !['email', 'password'].includes(k))
    )
      throw new AuthError('VALIDATION_FAILED', 400);

    const data = body as Record<string, unknown>;
    let email: string;

    try {
      email = normalizeEmail(data.email);
    } catch {
      throw new AuthError('VALIDATION_FAILED', 400);
    }

    if (
      typeof data.password !== 'string' ||
      Buffer.byteLength(data.password, 'utf8') < 1 ||
      Buffer.byteLength(data.password, 'utf8') > 1024 ||
      data.password.includes('\0')
    )
      throw new AuthError('VALIDATION_FAILED', 400);

    const context = await this.safe(() => this.browser.snapshot(request, old !== null));
    const emailKey = await this.reserve(email, clientIp(request));
    const rows = await this.safe(() => this.db.$queryRaw<{
      id: string;
      passwordHash: string;
      authVersion: number
    }[]>`SELECT u.id,u."authVersion",c."passwordHash" FROM app.users u JOIN app.password_credentials c ON c."userId"=u.id WHERE u.email=${email}`);
    const found = rows[0];
    const valid = await verifyPassword(data.password, found?.passwordHash ?? UNUSABLE_PASSWORD_HASH);

    if (!found || !valid)
      throw new AuthError('INVALID_CREDENTIALS', 401);

    const issued = await this.safe(() => this.db.$transaction(async tx => {
      const locked = await this.browser.lock(tx, context.bindingHash, context.generation, old !== null);
      const issued = await this.issueSession(
        tx,
        found.id,
        'PASSWORD',
        previous ? tokenHash(previous) : undefined,
        found,
        old ?? undefined
      );
      await this.browser.advance(tx, locked, 'SIGNED_IN');
      await tx.$executeRaw`UPDATE app.auth_throttles SET count=0 WHERE key=${emailKey}`;
      return issued;
    }));

    this.security.setSession(response, issued.token, issued.actor.absoluteExpiresAt);
    return this.state(issued.actor, this.security.sessionCsrf(issued.actor.tokenHash));
  }

  async logout(request: Request, response: Response): Promise<void> {
    this.security.origin(request);
    const token = this.security.sessionToken(request);

    await this.safe(() => this.db.$transaction(async tx => {
      await this.browser.invalidateForLogout(tx, request);
      if (!token) {
        await tx.$queryRaw`SELECT 1 FROM app.auth_throttles LIMIT 1`;
        return;
      }

      const hash = tokenHash(token),
        actor = await this.actor(tx, hash, false);

      if (actor) {
        requireAuthCapability(actor, 'LOGOUT');
        this.security.csrf(request, hash);
      }

      await tx.$executeRaw`UPDATE app.sessions SET "revokedAt"=COALESCE("revokedAt",${new Date()}) WHERE "tokenHash"=${hash}`;
    }));

    this.security.clearSession(response);
  }
}
