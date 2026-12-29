import { randomBytes, randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from './rate-limits.js';
import { Inject, Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';
import { GoogleOidcProvider, GOOGLE_CONFIG, type GoogleConfig, type GoogleClaims } from './google-provider.js';
import { openGoogle, sealGoogle } from './google-crypto.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { pendingMemberInput, normalizeEmail } from '../members/member-policy.js';
import { createPendingMemberWithinTransaction } from '../members/pending-member.js';
import type { BrowserContext } from './auth-browser-context.js';

type Tx = Prisma.TransactionClient;
const LIFE = 600000;
@Injectable()
export class GoogleAuthService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  readonly proofName: string;
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(GOOGLE_CONFIG) private readonly config: GoogleConfig,
    @Inject(GoogleOidcProvider) private readonly provider: GoogleOidcProvider
  ) {
    if (config.target !== auth.security.config.target) throw new Error('Google target mismatch');
    this.proofName = `sh_google_proof_${config.target}`; }

  async onModuleInit(): Promise<void> {
    // A database outage at startup must not stop the process: live stays up, ready reports it, and the timer retries.
    await this.auth.browser.cleanup().catch(() => {});
    this.timer = setInterval(() => { void this.auth.browser.cleanup().catch(() => {}); }, 60000);
    this.timer.unref();
  }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }

  private enabled(): void { if (!this.config.enabled) throw new AuthError('OAUTH_NOT_CONFIGURED', 503); }
  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw new AuthError('SIGNUP_UNAVAILABLE', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }
  private empty(value: unknown): void { reviewObject(value, [], []); }
  private options() { return { httpOnly: true, sameSite: 'lax' as const, secure: this.auth.security.config.secure, path: '/api/auth/google' }; }
  private clear(response: Response): void { response.clearCookie(this.proofName, this.options()); }
  private async anonymous(request: Request): Promise<BrowserContext> {
    await this.auth.requireAnonymousSignup(request);
    return this.auth.browser.snapshot(request);
  }
  private async noSession(_tx: Tx, request: Request): Promise<void> {
    // Bootstrap clears stale session cookies. Never acquire User before the provider/sub lock.
    if (this.auth.security.sessionToken(request)) throw new AuthError('SIGNIN_NOT_ALLOWED', 409);
  }
  private async subLock(tx: Tx, sub: string): Promise<void> {
    const key = tokenHash(sub).slice(0, 8);
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193675,${parseInt(key, 16) | 0}::int)`;
  }
  private claims(sealed: string, hash: string): GoogleClaims {
    const raw = openGoogle(sealed, this.config.encryptionKey, `proof:${hash}`);
    if (typeof raw.sub !== 'string' || !raw.sub || raw.sub.length > 255 || typeof raw.expiresAt !== 'number'
      || typeof raw.emailVerified !== 'boolean' || raw.email !== null && typeof raw.email !== 'string') throw new AuthError('OAUTH_FLOW_INVALID', 400);
    return { sub: raw.sub, email: raw.email, emailVerified: raw.emailVerified, expiresAt: raw.expiresAt };
  }
  private proofHash(request: Request): string {
    const token = this.auth.security.cookie(request, this.proofName);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) throw new AuthError('OAUTH_FLOW_INVALID', 400);
    return tokenHash(token);
  }
  private async proof(tx: Tx, hash: string, context: BrowserContext) {
    const proof = await tx.googleSignupProof.findUnique({ where: { tokenHash: hash } });
    if (!proof || proof.bindingHash !== context.bindingHash || proof.generation !== context.generation) throw new AuthError('OAUTH_FLOW_INVALID', 400);
    if (proof.expiresAt.getTime() <= Date.now()) throw new AuthError('OAUTH_EXPIRED', 400);
    const claims = this.claims(proof.sealed, hash);
    if (claims.expiresAt <= Date.now()) throw new AuthError('OAUTH_EXPIRED', 400);
    return { proof, claims };
  }

  async start(request: Request, response: Response, body: unknown) {
    this.enabled(); this.empty(body);
    const context = await this.anonymous(request);
    await this.auth.browser.rate('google-start-binding', context.bindingHash, RATE_LIMITS.googleStart.binding);
    await this.auth.browser.rate('google-start', clientIp(request), RATE_LIMITS.googleStart.ip);
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const stateHash = tokenHash(state);
    const authorizationUrl = await this.provider.authorization(state, nonce, verifier);
    await this.safe(() => this.db.$transaction(async tx => {
      const current = await this.auth.browser.lock(tx, context.bindingHash, context.generation);
      await this.noSession(tx, request);
      const next = await this.auth.browser.advance(tx, current, 'OAUTH');
      await tx.googleAuthFlow.create({ data: {
        stateHash, bindingHash: next.bindingHash, generation: next.generation,
        sealed: sealGoogle({ nonce, verifier }, this.config.encryptionKey, `flow:${stateHash}`), expiresAt: new Date(Date.now() + LIFE)
      } });
    }));
    this.clear(response);
    return { authorizationUrl };
  }

  async callback(request: Request, response: Response): Promise<void> {
    let success = false;
    try {
      this.enabled();
      await this.auth.browser.rate('google-callback', clientIp(request), RATE_LIMITS.googleCallback.ip);
      const url = new URL(request.originalUrl, this.config.redirectUri);
      const params = url.searchParams;
      const keys = [...params.keys()];
      if (url.origin !== new URL(this.config.redirectUri).origin || url.pathname !== '/api/auth/google/callback' || url.search.length > 4096
        || new Set(keys).size !== keys.length || keys.some(key => !['state', 'code', 'error', 'error_description', 'error_uri', 'scope', 'authuser', 'prompt', 'iss'].includes(key))) throw new AuthError('OAUTH_FLOW_INVALID', 400);
      const state = params.get('state');
      if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) throw new AuthError('OAUTH_FLOW_INVALID', 400);
      const hash = tokenHash(state);
      const binding = this.auth.browser.binding(request)!;
      const flow = await this.db.$transaction(async tx => {
        const context = await this.auth.browser.lock(tx, binding);
        const current = await tx.googleAuthFlow.findUnique({ where: { stateHash: hash } });
        if (!current || current.bindingHash !== binding || current.generation !== context.generation || current.phase !== 'STARTED' || current.expiresAt.getTime() <= Date.now()) throw new AuthError('OAUTH_FLOW_INVALID', 400);
        if (params.has('error') || !params.get('code') || params.get('code')!.length > 2048) {
          await this.auth.browser.advance(tx, context, 'OPEN');
          return null;
        }
        return tx.googleAuthFlow.update({ where: { stateHash: hash }, data: { phase: 'PROCESSING' } });
      });
      if (!flow) throw new AuthError('OAUTH_FLOW_INVALID', 400);
      const material = openGoogle(flow.sealed, this.config.encryptionKey, `flow:${hash}`);
      if (typeof material.nonce !== 'string' || typeof material.verifier !== 'string') throw new AuthError('OAUTH_FLOW_INVALID', 400);
      const claims = await this.provider.exchange(url, state, material.nonce, material.verifier);
      const token = randomBytes(32).toString('base64url');
      const proofHash = tokenHash(token);
      const expiry = new Date(Math.min(Date.now() + LIFE, claims.expiresAt, flow.expiresAt.getTime()));
      await this.db.$transaction(async tx => {
        await this.auth.browser.lock(tx, binding, flow.generation);
        const exists = await tx.googleAuthFlow.findUnique({ where: { stateHash: hash } });
        if (!exists || exists.phase !== 'PROCESSING' || exists.expiresAt.getTime() <= Date.now() || expiry.getTime() <= Date.now()) throw new AuthError('OAUTH_FLOW_INVALID', 400);
        await tx.googleSignupProof.create({ data: {
          tokenHash: proofHash, bindingHash: binding, generation: flow.generation,
          sealed: sealGoogle(claims, this.config.encryptionKey, `proof:${proofHash}`), expiresAt: expiry
        } });
        await tx.googleAuthFlow.delete({ where: { stateHash: hash } });
      });
      response.cookie(this.proofName, token, { ...this.options(), expires: expiry });
      success = true;
    } catch { /* Fixed redirect only; provider/callback data must never be reflected. */ }
    response.redirect(303, success ? '/auth/google/complete' : '/auth/google/failed');
  }

  async finish(request: Request, response: Response, body: unknown) {
    this.enabled(); this.empty(body);
    const context = await this.anonymous(request);
    await this.auth.browser.rate('google-finish-ip', clientIp(request), RATE_LIMITS.googleFinish.ip);
    await this.auth.browser.rate('google-finish-binding', context.bindingHash, RATE_LIMITS.googleFinish.binding);
    const hash = this.proofHash(request);
    const result = await this.safe(() => this.db.$transaction(async tx => {
      const locked = await this.auth.browser.lock(tx, context.bindingHash, context.generation);
      await this.noSession(tx, request);
      const { proof, claims } = await this.proof(tx, hash, locked);
      await this.subLock(tx, claims.sub);
      const identity = await tx.providerIdentity.findUnique({ where: { provider_subject: { provider: 'GOOGLE', subject: claims.sub } } });
      if (identity) {
        const issued = await this.auth.issueSession(tx, identity.userId, 'GOOGLE');
        await this.auth.browser.advance(tx, locked, 'SIGNED_IN');
        return { kind: 'SIGNED_IN' as const, issued };
      }
      if (proof.phase !== 'VERIFIED' && proof.phase !== 'REGISTER_PENDING') throw new AuthError('OAUTH_FLOW_INVALID', 400);
      await tx.googleSignupProof.update({ where: { tokenHash: hash }, data: { phase: 'REGISTER_PENDING' } });
      let email: string | null = null;
      if (claims.emailVerified && claims.email) {
        try { email = normalizeEmail(claims.email); } catch { /* Unsupported email becomes explicit contact input. */ }
      }
      return { kind: 'COMPLETE_PROFILE' as const, profile: { email, emailReadOnly: email !== null }, expiresAt: proof.expiresAt.toISOString() };
    }));
    if (result.kind === 'COMPLETE_PROFILE') return { nextAction: result.kind, profile: result.profile, expiresAt: result.expiresAt };
    this.auth.security.setSession(response, result.issued.token, result.issued.actor.absoluteExpiresAt);
    this.clear(response);
    return { nextAction: 'SIGNED_IN' as const, auth: this.auth.stateFor(result.issued.actor) };
  }

  async signup(request: Request, response: Response, body: unknown) {
    this.enabled();
    const input = reviewObject(body, ['name', 'email', 'department'], ['name', 'email']);
    let member: ReturnType<typeof pendingMemberInput>;
    try {
      const department = typeof input.department === 'string' && !input.department.trim() ? undefined : input.department;
      member = pendingMemberInput({ name: input.name, email: input.email, ...(department === undefined ? {} : { department }) });
    } catch { throw new AuthError('VALIDATION_FAILED', 400); }
    const context = await this.anonymous(request);
    await this.auth.reserveSignup(member.email, clientIp(request));
    const hash = this.proofHash(request);
    const issued = await this.safe(() => this.db.$transaction(async tx => {
      const locked = await this.auth.browser.lock(tx, context.bindingHash, context.generation);
      await this.noSession(tx, request);
      const { proof, claims } = await this.proof(tx, hash, locked);
      if (proof.phase !== 'REGISTER_PENDING') throw new AuthError('OAUTH_FLOW_INVALID', 400);
      await this.subLock(tx, claims.sub);
      if (await tx.providerIdentity.count({ where: { provider: 'GOOGLE', subject: claims.sub } })) throw new AuthError('OAUTH_RESTART_REQUIRED', 409);
      if (claims.emailVerified && claims.email) {
        try { if (normalizeEmail(claims.email) !== member.email) throw new AuthError('VALIDATION_FAILED', 400); }
        catch (error) { if (error instanceof AuthError) throw error; }
      }
      const id = response.locals.requestId;
      const trace = typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) ? id : randomUUID();
      const created = await createPendingMemberWithinTransaction(tx, member, 'SIGNUP_PENDING_APPROVAL', undefined, trace, 'GOOGLE_SIGNUP');
      await tx.providerIdentity.create({ data: { userId: created.id, provider: 'GOOGLE', subject: claims.sub }, select: { id: true } });
      const session = await this.auth.issueSession(tx, created.id, 'GOOGLE');
      await this.auth.browser.advance(tx, locked, 'SIGNED_IN');
      return session;
    }));
    this.auth.security.setSession(response, issued.token, issued.actor.absoluteExpiresAt);
    this.clear(response);
    return { nextAction: 'PENDING' as const, auth: this.auth.stateFor(issued.actor) };
  }

  async cancel(request: Request, response: Response, body: unknown): Promise<void> {
    this.empty(body);
    await this.auth.publicCsrf(request);
    await this.safe(() => this.db.$transaction(async tx => {
      const hash = this.auth.browser.binding(request, false);
      if (!hash) return;
      const context = await this.auth.browser.lock(tx, hash, undefined, true);
      // A cancellation never reopens an intent that has already signed in.
      await this.auth.browser.advance(tx, context, context.phase === 'SIGNED_IN' ? 'SIGNED_IN' : 'OPEN');
    }));
    this.clear(response);
  }
}
