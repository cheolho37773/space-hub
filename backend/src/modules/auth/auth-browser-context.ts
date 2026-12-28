import { randomBytes } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from './rate-limits.js';
import type { Request, Response } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError, AuthSecurity, tokenHash, type AuthConfig } from './auth-security.js';

export type BrowserContext = { bindingHash: string; generation: number; phase: string; expiresAt: Date };
type Tx = Prisma.TransactionClient;
const LIFE = 1200000;

export class AuthBrowserContextService {
  readonly security: AuthSecurity;
  readonly name: string;
  constructor(private readonly db: PrismaService, config: AuthConfig) {
    this.security = new AuthSecurity(config);
    this.name = `sh_browser_${config.target}`;
  }

  clearBinding(response: Response): void {
    response.clearCookie(this.name, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.security.config.secure,
      path: '/api'
    });
  }

  binding(request: Request, required = true): string | null {
    const value = this.security.cookie(request, this.name);
    if (!value && !required) return null;
    if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)
      || Buffer.from(value, 'base64url').toString('base64url') !== value) {
      throw new AuthError('OAUTH_RESTART_REQUIRED', 409);
    }
    return tokenHash(value);
  }

  async rate(purpose: string, identity: string, limit: number): Promise<void> {
    const bucket = Math.floor(Date.now() / 900000);
    const expires = new Date((bucket + 1) * 900000);
    const key = tokenHash(this.security.hmac('browser-' + purpose, `${bucket}:${identity}`));
    const rows = await this.db.$queryRaw<{ count: number }[]>`INSERT INTO app.auth_throttles(key,count,"expiresAt")
      VALUES(${key},1,${expires}) ON CONFLICT(key) DO UPDATE SET count=LEAST(app.auth_throttles.count+1,${limit + 1}) RETURNING count`;
    if (rows[0]!.count > limit) throw new AuthError('AUTH_RATE_LIMITED', 429, Math.max(1, Math.ceil((expires.getTime() - Date.now()) / 1000)));
  }

  async bootstrap(request: Request, response: Response): Promise<void> {
    const binding = this.binding(request, false);
    if (binding) {
      const found = await this.db.authBrowserContext.findUnique({ where: { bindingHash: binding } });
      if (found && found.expiresAt.getTime() > Date.now()) return;
    }
    await this.rate('bootstrap', clientIp(request), RATE_LIMITS.browserBootstrap.ip);
    const token = randomBytes(32).toString('base64url');
    await this.db.authBrowserContext.create({ data: { bindingHash: tokenHash(token), expiresAt: new Date(Date.now() + LIFE) } });
    response.cookie(this.name, token, { httpOnly: true, sameSite: 'lax', secure: this.security.config.secure, path: '/api', maxAge: LIFE });
  }

  async lock(tx: Tx, hash: string, generation?: number, allowSignedIn = false): Promise<BrowserContext> {
    const rows = await tx.$queryRaw<BrowserContext[]>`SELECT * FROM app.auth_browser_contexts WHERE "bindingHash"=${hash} FOR UPDATE`;
    const row = rows[0];
    if (!row || row.expiresAt.getTime() <= Date.now()) throw new AuthError('OAUTH_RESTART_REQUIRED', 409);
    if (generation !== undefined && row.generation !== generation) throw new AuthError('OAUTH_RESTART_REQUIRED', 409);
    if (!allowSignedIn && row.phase === 'SIGNED_IN') throw new AuthError('SIGNIN_NOT_ALLOWED', 409);
    return row;
  }

  async snapshot(request: Request, allowSignedIn = false): Promise<BrowserContext> {
    const hash = this.binding(request)!;
    return this.db.$transaction(tx => this.lock(tx, hash, undefined, allowSignedIn));
  }

  async advance(tx: Tx, row: BrowserContext, phase: 'OPEN' | 'OAUTH' | 'SIGNED_IN'): Promise<BrowserContext> {
    await tx.loginMethodOperation.deleteMany({ where: { bindingHash: row.bindingHash } });
    await tx.googleAuthFlow.deleteMany({ where: { bindingHash: row.bindingHash } });
    await tx.googleSignupProof.deleteMany({ where: { bindingHash: row.bindingHash } });
    return tx.authBrowserContext.update({
      where: { bindingHash: row.bindingHash },
      data: { generation: { increment: 1 }, phase, expiresAt: new Date(Date.now() + LIFE) }
    });
  }

  async invalidateForLogout(tx: Tx, request: Request): Promise<void> {
    const hash = this.binding(request, false);
    if (!hash) return;
    const rows = await tx.$queryRaw<BrowserContext[]>`SELECT * FROM app.auth_browser_contexts WHERE "bindingHash"=${hash} FOR UPDATE`;
    if (rows[0]) await this.advance(tx, rows[0], 'OPEN');
  }

  async cleanup(): Promise<void> {
    await this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ bindingHash: string }[]>`SELECT "bindingHash" FROM app.auth_browser_contexts
        WHERE "expiresAt"<=now() ORDER BY "bindingHash" LIMIT 100 FOR UPDATE SKIP LOCKED`;
      for (const row of rows) {
        await tx.loginMethodOperation.deleteMany({ where: { bindingHash: row.bindingHash } });
        await tx.googleAuthFlow.deleteMany({ where: { bindingHash: row.bindingHash } });
        await tx.googleSignupProof.deleteMany({ where: { bindingHash: row.bindingHash } });
        await tx.authBrowserContext.delete({ where: { bindingHash: row.bindingHash } });
      }
      // Erase the short-lived Google email payload when its proof expires,
      // independently of the enclosing operation's longer technical lifetime.
      await tx.loginMethodOperation.updateMany({
        where: { googleUntil: { lte: new Date() } },
        data: { googleUntil: null, sealedClaims: null }
      });
      await tx.loginMethodOperation.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      await tx.googleAuthFlow.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      await tx.googleSignupProof.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    });
  }
}
