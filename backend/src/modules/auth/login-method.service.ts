import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from './rate-limits.js';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Prisma, LoginMethodOperation } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';
import { GOOGLE_CONFIG, GoogleOidcProvider, type GoogleConfig } from './google-provider.js';
import { openGoogle, sealGoogle } from './google-crypto.js';
import { verifyPassword, hashPassword } from './password.service.js';
import { methodGoogle, methodNewPassword, methodPassword, methodOperation, type MethodOperation } from './login-method-policy.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { resetPage, resetCursor } from './password-reset-policy.js';
import type { BrowserContext } from './auth-browser-context.js';

type Tx = Prisma.TransactionClient;
const WORK_LIFE = 600000;
const PROOF_LIFE = 300000;
const CALLBACK_ERRORS: Readonly<Record<string, number>> = {
  OAUTH_FLOW_INVALID: 400,
  OAUTH_PROVIDER_UNAVAILABLE: 503,
  OAUTH_NOT_CONFIGURED: 503,
  IDENTITY_UNAVAILABLE: 409,
  METHOD_STATE_CHANGED: 409,
  METHOD_PROOF_EXPIRED: 410
};

@Injectable()
export class LoginMethodService {
  readonly cookieName: string;
  readonly errorCookieName: string;
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(GOOGLE_CONFIG) private readonly config: GoogleConfig,
    @Inject(GoogleOidcProvider) private readonly provider: GoogleOidcProvider
  ) {
    this.cookieName = `sh_method_${config.target}`;
    this.errorCookieName = `sh_method_error_${config.target}`;
  }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    }
    catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw new AuthError('IDENTITY_UNAVAILABLE', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private member(actor: Actor): void {
    if (actor.status !== 'ACTIVE') throw new AuthError('FORBIDDEN', 403);
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (actor.role === 'SUPER_ADMIN') this.auth.requireFreshMfa(actor);
  }

  private async initial(request: Request, write = true): Promise<Actor> {
    const actor = await this.auth.authenticate(request, false);
    this.member(actor);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    return actor;
  }

  private async budget(
    request: Request,
    actor: Actor,
    purpose: 'start' | 'apply' | 'read'
  ): Promise<void> {
    const limits: { user: number; ip?: number } = purpose === 'read' ? RATE_LIMITS.methodRead : purpose === 'start' ? RATE_LIMITS.methodStart : RATE_LIMITS.methodApply;
    await this.auth.browser.rate('method-' + purpose + '-user', actor.id, limits.user);
    if (purpose !== 'apply' && limits.ip !== undefined) await this.auth.browser.rate('method-' + purpose + '-ip', clientIp(request), limits.ip);
  }

  private options() {
    return { path: '/api', httpOnly: true, sameSite: 'lax' as const, secure: this.auth.security.config.secure };
  }

  private clearError(response: Response): void {
    response.clearCookie(this.errorCookieName, this.options());
  }

  private async callbackError(request: Request, response: Response, error: unknown): Promise<void> {
    const code = error instanceof AuthError && Object.hasOwn(CALLBACK_ERRORS, error.code) ? error.code : 'OAUTH_PROVIDER_UNAVAILABLE';
    const url = new URL(request.originalUrl, this.config.redirectUri);
    const state = url.searchParams.get('state');
    if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) return;
    const hash = tokenHash(state);
    const cookie = this.cookie(request);
    const operation = await this.db.loginMethodOperation.findUnique({ where: { tokenHash: cookie.hash } });
    const flow = await this.db.loginMethodFlow.findUnique({ where: { stateHash: hash } });
    if (!operation || flow?.operationId !== operation.id || operation.expiresAt.getTime() <= Date.now()) return;
    const binding = this.auth.browser.binding(request);
    const session = this.auth.security.sessionToken(request);
    const context = await this.db.authBrowserContext.findUnique({ where: { bindingHash: operation.bindingHash } });
    if (binding !== operation.bindingHash || !session || tokenHash(session) !== operation.sessionHash
      || !context || context.generation !== operation.generation || context.phase !== 'SIGNED_IN') return;
    const until = Math.min(Date.now() + PROOF_LIFE, operation.expiresAt.getTime());
    const payload = `${code}.${until}.${hash}`;
    const signature = this.auth.security.hmac('method-callback-error', this.aad(operation) + ':' + payload);
    response.cookie(this.errorCookieName, payload + '.' + signature, { ...this.options(), expires: new Date(until) });
  }

  private async classifiedError(
    tx: Tx,
    request: Request,
    operation: LoginMethodOperation
  ): Promise<void> {
    const value = this.auth.security.cookie(request, this.errorCookieName);
    if (!value || value.length > 256) return;
    const [code, until, stateHash, signature, extra] = value.split('.');
    if (!code || !Object.hasOwn(CALLBACK_ERRORS, code) || !until || !/^[0-9]{13}$/.test(until)
      || !stateHash || !/^[0-9a-f]{64}$/.test(stateHash) || !signature || !/^[A-Za-z0-9_-]{43}$/.test(signature)
      || extra !== undefined || Number(until) <= Date.now() || Number(until) > operation.expiresAt.getTime()) return;
    const payload = `${code}.${until}.${stateHash}`;
    const expected = this.auth.security.hmac('method-callback-error', this.aad(operation) + ':' + payload);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return;
    const flow = await tx.loginMethodFlow.findUnique({ where: { stateHash } });
    // A superseded flow or a later successful callback cannot poison the current result.
    if (flow?.operationId !== operation.id) return;
    throw new AuthError(code, CALLBACK_ERRORS[code]!);
  }

  private cookie(request: Request): { token: string; hash: string } {
    const token = this.auth.security.cookie(request, this.cookieName);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) {
      throw new AuthError('METHOD_STATE_CHANGED', 409);
    }
    return { token, hash: tokenHash(token) };
  }

  private async context(tx: Tx, request: Request, generation?: number): Promise<BrowserContext> {
    return this.auth.browser.lock(tx, this.auth.browser.binding(request)!, generation, true);
  }

  private async actor(tx: Tx, request: Request, expected: Actor): Promise<Actor> {
    await tx.$queryRaw`SELECT id FROM app.users WHERE id=${expected.id}::uuid FOR UPDATE`;
    await this.auth.lockMfaRows(tx, expected.id);
    await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${expected.id}::uuid ORDER BY id FOR UPDATE`;
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    const current = await this.auth.actorInTransaction(tx, tokenHash(token));
    if (current.id !== expected.id || current.tokenHash !== expected.tokenHash || current.authVersion !== expected.authVersion) {
      throw new AuthError('METHOD_STATE_CHANGED', 409);
    }
    this.member(current);
    return current;
  }

  private async subLock(tx: Tx, sub: string): Promise<void> {
    const key = parseInt(tokenHash(sub).slice(0, 8), 16) | 0;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193675,${key}::int)`;
  }

  private async methods(tx: Tx, actor: Actor) {
    const credential = await tx.passwordCredential.findUnique({ where: { userId: actor.id }, select: { mustChangePassword: true } });
    const identity = await tx.providerIdentity.findUnique({ where: { userId_provider: { userId: actor.id, provider: 'GOOGLE' } } });
    return { credential, identity };
  }

  private async available(tx: Tx, actor: Actor, operation: MethodOperation): Promise<void> {
    const { credential, identity } = await this.methods(tx, actor);
    if (credential?.mustChangePassword) throw new AuthError('PASSWORD_CHANGE_REQUIRED', 403);
    if (operation === 'GOOGLE_LINK') {
      if (identity) throw new AuthError('METHOD_ALREADY_LINKED', 409);
      if (!credential) throw new AuthError('LAST_LOGIN_METHOD', 409);
    } else if (operation === 'GOOGLE_UNLINK') {
      if (!identity) throw new AuthError('METHOD_STATE_CHANGED', 409);
      if (!credential) throw new AuthError('LAST_LOGIN_METHOD', 409);
    } else if (operation === 'PASSWORD_ADD') {
      if (credential) throw new AuthError('METHOD_ALREADY_LINKED', 409);
      if (!identity) throw new AuthError('LAST_LOGIN_METHOD', 409);
    } else {
      if (actor.role === 'SUPER_ADMIN') throw new AuthError('ADMIN_PASSWORD_REQUIRED', 409);
      if (!credential || !identity) throw new AuthError('LAST_LOGIN_METHOD', 409);
    }
    if (operation !== 'GOOGLE_UNLINK' && !this.config.enabled) throw new AuthError('OAUTH_NOT_CONFIGURED', 503);
  }

  private aad(operation: LoginMethodOperation): string {
    return ['method', this.config.target, operation.id, operation.operation, operation.userId, operation.sessionHash,
      operation.authVersion, operation.bindingHash, operation.generation].join(':');
  }

  private claims(operation: LoginMethodOperation): { sub: string; email: string | null } {
    if (!operation.sealedClaims || !operation.googleUntil || operation.googleUntil.getTime() <= Date.now()) {
      throw new AuthError('METHOD_PROOF_EXPIRED', 410);
    }
    const value = openGoogle(operation.sealedClaims, this.config.encryptionKey, this.aad(operation));
    if (typeof value.sub !== 'string' || !value.sub || value.sub.length > 255 || value.email !== null && typeof value.email !== 'string') {
      throw new AuthError('METHOD_STATE_CHANGED', 409);
    }
    return { sub: value.sub, email: value.email };
  }

  private passwordProof(operation: LoginMethodOperation): void {
    if (!operation.passwordUntil || operation.passwordUntil.getTime() <= Date.now()) throw new AuthError('METHOD_PROOF_EXPIRED', 410);
  }

  private async operation(
    tx: Tx,
    hash: string,
    context: BrowserContext,
    actor: Actor,
    expected?: MethodOperation
  ): Promise<LoginMethodOperation> {
    await tx.$queryRaw`SELECT id FROM app.login_method_operations WHERE "tokenHash"=${hash} FOR UPDATE`;
    const operation = await tx.loginMethodOperation.findUnique({ where: { tokenHash: hash } });
    if (!operation || operation.userId !== actor.id || operation.sessionHash !== actor.tokenHash
      || operation.authVersion !== actor.authVersion || operation.bindingHash !== context.bindingHash
      || operation.generation !== context.generation || context.phase !== 'SIGNED_IN'
      || expected && operation.operation !== expected) throw new AuthError('METHOD_STATE_CHANGED', 409);
    if (operation.expiresAt.getTime() <= Date.now()) throw new AuthError('METHOD_PROOF_EXPIRED', 410);
    return operation;
  }

  private async newOperation(
    tx: Tx,
    context: BrowserContext,
    actor: Actor,
    operation: MethodOperation,
    password = false
  ) {
    const next = await this.auth.browser.advance(tx, context, 'SIGNED_IN');
    const token = randomBytes(32).toString('base64url');
    const createdAt = new Date();
    const expiresAt = new Date(Math.min(createdAt.getTime() + WORK_LIFE, actor.absoluteExpiresAt.getTime(), actor.idleExpiresAt.getTime()));
    const row = await tx.loginMethodOperation.create({
      data: {
        id: randomUUID(),
        tokenHash: tokenHash(token),
        userId: actor.id,
        sessionHash: actor.tokenHash,
        authVersion: actor.authVersion,
        bindingHash: next.bindingHash,
        generation: next.generation,
        operation,
        createdAt,
        expiresAt,
        passwordUntil: password ? new Date(Math.min(createdAt.getTime() + PROOF_LIFE, expiresAt.getTime())) : null
      }
    });
    return { token, row };
  }

  async read(request: Request) {
    const initial = await this.initial(request, false);
    await this.budget(request, initial, 'read');
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial);
      const { credential, identity } = await this.methods(tx, actor);
      return {
        methods: { password: Boolean(credential), google: Boolean(identity) },
        canAddPassword: !credential && Boolean(identity) && this.config.enabled,
        canRemovePassword: Boolean(credential && identity) && actor.role === 'MEMBER' && this.config.enabled,
        canLinkGoogle: Boolean(credential) && !identity && this.config.enabled,
        canUnlinkGoogle: Boolean(credential && identity)
      };
    }));
  }

  async events(request: Request, query: unknown) {
    const initial = await this.initial(request, false);
    await this.budget(request, initial, 'read');
    const page = resetPage(query, 'login-method-events:' + initial.id, this.auth.security);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial);
      const rows = await tx.loginMethodEvent.findMany({
        where: {
          userId: actor.id,
          ...(page.boundary ? {
            OR: [
              { createdAt: { lt: page.boundary.at } }, { createdAt: page.boundary.at, id: { lt: page.boundary.id } }
            ]
          } : {})
        },
        select: { id: true, operation: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async reauthenticate(request: Request, response: Response, value: unknown) {
    const input = methodPassword(value);
    const initial = await this.initial(request);
    await this.budget(request, initial, 'start');
    const credential = await this.db.passwordCredential.findUnique({ where: { userId: initial.id }, select: { passwordHash: true } });
    if (!credential || !await verifyPassword(input.currentPassword, credential.passwordHash)) throw new AuthError('INVALID_CREDENTIALS', 401);
    const result = await this.safe(() => this.db.$transaction(async tx => {
      const context = await this.context(tx, request);
      const actor = await this.actor(tx, request, initial);
      await this.available(tx, actor, input.operation);
      const current = await tx.passwordCredential.findUnique({ where: { userId: actor.id }, select: { passwordHash: true } });
      if (current?.passwordHash !== credential.passwordHash) throw new AuthError('METHOD_STATE_CHANGED', 409);
      return this.newOperation(tx, context, actor, input.operation, true);
    }));
    this.clearError(response);
    response.cookie(this.cookieName, result.token, { ...this.options(), expires: result.row.expiresAt });
    return { expiresAt: result.row.passwordUntil!.toISOString() };
  }

  async start(request: Request, response: Response, value: unknown) {
    const input = methodGoogle(value);
    const initial = await this.initial(request);
    await this.budget(request, initial, 'start');
    if (!this.config.enabled) throw new AuthError('OAUTH_NOT_CONFIGURED', 503);
    const cookie = input.operation === 'PASSWORD_ADD' ? null : this.cookie(request);
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const stateHash = tokenHash(state);
    const authorizationUrl = await this.provider.authorization(state, nonce, verifier);
    const result = await this.safe(() => this.db.$transaction(async tx => {
      const context = await this.context(tx, request);
      const actor = await this.actor(tx, request, initial);
      await this.available(tx, actor, input.operation);
      const work = input.operation === 'PASSWORD_ADD'
        ? await this.newOperation(tx, context, actor, input.operation)
        : {
          token: cookie!.token,
          row: await this.operation(tx, cookie!.hash, context, actor, input.operation)
        };
      if (input.operation !== 'PASSWORD_ADD') this.passwordProof(work.row);
      await tx.loginMethodFlow.deleteMany({ where: { operationId: work.row.id } });
      await tx.loginMethodOperation.update({ where: { id: work.row.id }, data: { googleUntil: null, sealedClaims: null } });
      await tx.loginMethodFlow.create({
        data: {
          stateHash,
          operationId: work.row.id,
          purpose: input.purpose,
          sealed: sealGoogle({ nonce, verifier }, this.config.encryptionKey, `method-flow:${this.config.target}:${stateHash}:${work.row.id}`),
          expiresAt: work.row.expiresAt
        }
      });
      return work;
    }));
    this.clearError(response);
    response.cookie(this.cookieName, result.token, { ...this.options(), expires: result.row.expiresAt });
    return { authorizationUrl };
  }

  async ownsCallback(request: Request): Promise<boolean> {
    const url = new URL(request.originalUrl, this.config.redirectUri);
    const state = url.searchParams.get('state');
    if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) return false;
    return Boolean(await this.db.loginMethodFlow.findUnique({ where: { stateHash: tokenHash(state) }, select: { stateHash: true } }));
  }

  async callback(request: Request, response: Response): Promise<void> {
    try {
      if (!this.config.enabled) throw new AuthError('OAUTH_NOT_CONFIGURED', 503);
      await this.auth.browser.rate('method-callback-ip', clientIp(request), RATE_LIMITS.methodCallback.ip);
      const url = new URL(request.originalUrl, this.config.redirectUri);
      const keys = [...url.searchParams.keys()];
      if (url.origin !== new URL(this.config.redirectUri).origin || url.pathname !== '/api/auth/google/callback'
        || url.search.length > 4096 || new Set(keys).size !== keys.length
        || keys.some(key => !['code', 'state', 'error', 'error_description', 'error_uri', 'scope', 'authuser', 'prompt', 'iss'].includes(key))
        || url.searchParams.has('error') || !url.searchParams.get('code') || url.searchParams.get('code')!.length > 2048) {
        throw new AuthError('OAUTH_FLOW_INVALID', 400);
      }
      const cookie = this.cookie(request);
      const stateHash = tokenHash(url.searchParams.get('state')!);
      const initial = await this.auth.authenticate(request, false);
      this.member(initial);
      const captured = await this.db.$transaction(async tx => {
        const context = await this.context(tx, request);
        const actor = await this.actor(tx, request, initial);
        const operation = await this.operation(tx, cookie.hash, context, actor);
        const flow = await tx.loginMethodFlow.findUnique({ where: { stateHash } });
        if (!flow || flow.operationId !== operation.id || flow.phase !== 'STARTED' || flow.expiresAt.getTime() <= Date.now()) throw new AuthError('METHOD_STATE_CHANGED', 409);
        methodGoogle({ operation: operation.operation, purpose: flow.purpose });
        if (operation.operation === 'GOOGLE_LINK' || operation.operation === 'PASSWORD_REMOVE') this.passwordProof(operation);
        await tx.loginMethodFlow.update({ where: { stateHash }, data: { phase: 'PROCESSING' } });
        return { flow, operation };
      });
      const material = openGoogle(captured.flow.sealed, this.config.encryptionKey, `method-flow:${this.config.target}:${stateHash}:${captured.operation.id}`);
      if (typeof material.nonce !== 'string' || typeof material.verifier !== 'string') throw new AuthError('OAUTH_FLOW_INVALID', 400);
      const claims = await this.provider.exchange(url, url.searchParams.get('state')!, material.nonce, material.verifier);
      await this.db.$transaction(async tx => {
        const context = await this.context(tx, request, captured.operation.generation);
        await this.subLock(tx, claims.sub);
        const actor = await this.actor(tx, request, initial);
        const operation = await this.operation(tx, cookie.hash, context, actor);
        const flow = await tx.loginMethodFlow.findUnique({ where: { stateHash } });
        if (!flow || flow.operationId !== operation.id || flow.phase !== 'PROCESSING') throw new AuthError('METHOD_STATE_CHANGED', 409);
        await this.available(tx, actor, methodOperation(operation.operation));
        const linked = await tx.providerIdentity.findUnique({ where: { provider_subject: { provider: 'GOOGLE', subject: claims.sub } } });
        if (captured.flow.purpose === 'REAUTH' && linked?.userId !== actor.id) throw new AuthError('IDENTITY_UNAVAILABLE', 409);
        if (captured.flow.purpose === 'LINK' && linked) throw new AuthError('IDENTITY_UNAVAILABLE', 409);
        if (operation.operation === 'GOOGLE_LINK' || operation.operation === 'PASSWORD_REMOVE') this.passwordProof(operation);
        const googleUntil = new Date(Math.min(Date.now() + PROOF_LIFE, operation.expiresAt.getTime(), claims.expiresAt));
        await tx.loginMethodOperation.update({
          where: { id: operation.id },
          data: {
            googleUntil,
            sealedClaims: sealGoogle({ sub: claims.sub, email: claims.email }, this.config.encryptionKey, this.aad(operation))
          }
        });
        await tx.loginMethodFlow.delete({ where: { stateHash } });
      });
      this.clearError(response);
      response.cookie(this.cookieName, cookie.token, { ...this.options(), expires: captured.operation.expiresAt });
    } catch (error) {
      try {
        await this.callbackError(request, response, error);
      } catch {
        // No error classification is trusted unless it is bound to a live server operation.
      }
    }
    response.redirect(303, '/security/login-methods/complete');
  }

  async inspect(request: Request, value: unknown) {
    reviewObject(value, [], []);
    const initial = await this.initial(request);
    await this.budget(request, initial, 'read');
    const cookie = this.cookie(request);
    return this.safe(() => this.db.$transaction(async tx => {
      const context = await this.context(tx, request);
      const actor = await this.actor(tx, request, initial);
      const operation = await this.operation(tx, cookie.hash, context, actor);
      await this.classifiedError(tx, request, operation);
      const claims = this.claims(operation);
      if (operation.operation === 'GOOGLE_LINK' || operation.operation === 'PASSWORD_REMOVE') this.passwordProof(operation);
      return {
        purpose: operation.operation === 'GOOGLE_LINK' ? 'LINK' as const : 'REAUTH' as const,
        googleEmail: claims.email,
        expiresAt: operation.googleUntil!.toISOString()
      };
    }));
  }

  async apply(request: Request, response: Response, value: unknown, action: MethodOperation) {
    const nextPassword = action === 'PASSWORD_ADD' ? methodNewPassword(value) : (reviewObject(value, [], []), undefined);
    const initial = await this.initial(request);
    await this.budget(request, initial, 'apply');
    const cookie = this.cookie(request);
    const snapshot = await this.db.loginMethodOperation.findUnique({ where: { tokenHash: cookie.hash } });
    if (!snapshot) throw new AuthError('METHOD_STATE_CHANGED', 409);
    const google = action === 'GOOGLE_UNLINK' ? null : this.claims(snapshot);
    const passwordHash = nextPassword === undefined ? undefined : await hashPassword(nextPassword);
    await this.safe(() => this.db.$transaction(async tx => {
      const context = await this.context(tx, request, snapshot.generation);
      const sub = google?.sub ?? (await tx.providerIdentity.findUnique({ where: { userId_provider: { userId: initial.id, provider: 'GOOGLE' } } }))?.subject;
      if (sub) await this.subLock(tx, sub);
      const actor = await this.actor(tx, request, initial);
      const operation = await this.operation(tx, cookie.hash, context, actor, action);
      await this.available(tx, actor, action);
      if (action === 'GOOGLE_LINK' || action === 'GOOGLE_UNLINK' || action === 'PASSWORD_REMOVE') this.passwordProof(operation);
      if (action !== 'GOOGLE_UNLINK') {
        const current = this.claims(operation);
        const linked = await tx.providerIdentity.findUnique({ where: { provider_subject: { provider: 'GOOGLE', subject: current.sub } } });
        if (action === 'GOOGLE_LINK' && linked) throw new AuthError('IDENTITY_UNAVAILABLE', 409);
        if (action !== 'GOOGLE_LINK' && linked?.userId !== actor.id) throw new AuthError('IDENTITY_UNAVAILABLE', 409);
      }
      if (action === 'GOOGLE_LINK') {
        await tx.providerIdentity.create({ data: { userId: actor.id, provider: 'GOOGLE', subject: google!.sub }, select: { id: true } });
      } else if (action === 'GOOGLE_UNLINK') {
        const removed = await tx.providerIdentity.deleteMany({ where: { userId: actor.id, provider: 'GOOGLE' } });
        if (removed.count !== 1) throw new AuthError('METHOD_STATE_CHANGED', 409);
      } else if (action === 'PASSWORD_ADD') {
        await tx.passwordCredential.create({ data: { userId: actor.id, passwordHash: passwordHash! }, select: { userId: true } });
      } else {
        const removed = await tx.passwordCredential.deleteMany({ where: { userId: actor.id } });
        if (removed.count !== 1) throw new AuthError('METHOD_STATE_CHANGED', 409);
      }
      const updated = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { authVersion: true } });
      if (updated.authVersion !== actor.authVersion + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      await tx.loginMethodEvent.create({ data: { userId: actor.id, operation: action, operationId: operation.id }, select: { id: true } });
      await tx.session.updateMany({ where: { userId: actor.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.loginMethodOperation.delete({ where: { id: operation.id } });
    }));
    this.auth.security.clearSession(response);
    this.auth.browser.clearBinding(response);
    response.clearCookie(this.cookieName, this.options());
    this.clearError(response);
    return { reauthenticationRequired: true as const };
  }

  async cancel(request: Request, response: Response, value: unknown) {
    reviewObject(value, [], []);
    const initial = await this.initial(request);
    await this.budget(request, initial, 'read');
    await this.safe(() => this.db.$transaction(async tx => {
      const context = await this.context(tx, request);
      await this.actor(tx, request, initial);
      await this.auth.browser.advance(tx, context, 'SIGNED_IN');
    }));
    response.clearCookie(this.cookieName, this.options());
    this.clearError(response);
    return { cancelled: true as const };
  }
}
