import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PROFILES } from '../../../scripts/prod-settings.mjs';
export const AUTH_CONFIG = Symbol('AUTH_CONFIG');
export type AuthConfig = Readonly<{
  target: 'dev' | 'test' | 'prod';
  profile?: 'live' | 'demo';
  secret: string;
  origin: string;
  secure: boolean
}>;
export class AuthError extends HttpException {
  constructor(
    readonly code: string,
    status: number,
    readonly retryAfter?: number,
    readonly resetOutcome?: { status: string; version: number }
  ) {
    super({ code }, status);
  }
}
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
const equal = (a: string, b: string): boolean => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export class AuthSecurity {
  readonly sessionName: string;
  readonly csrfName: string;
  constructor(readonly config: AuthConfig) {
    // dev/test support HTTP loopback only; prod supports the HTTPS origin of its profile with Secure cookies only.
    const url = new URL(config.origin);
    const expectedOrigin = config.target === 'prod'
      ? PROFILES[config.profile ?? 'live']?.origin
      : `http://127.0.0.1:${config.target === 'dev' ? '43122' : '5174'}`;
    if (!['dev', 'test', 'prod'].includes(config.target) || !/^[A-Za-z0-9_-]{43}$/.test(config.secret)
      || url.origin !== expectedOrigin || config.origin !== expectedOrigin
      || config.secure !== (config.target === 'prod')) throw new Error('Unsupported authentication deployment');
    this.sessionName = `sh_session_${config.target}`;
    this.csrfName = `sh_csrf_${config.target}`;
  }
  hmac(domain: string, value: string): string {
    return createHmac('sha256', this.config.secret).update(`${this.config.target}:${domain}:${value}`).digest('base64url');
  }
  cookie(request: Request, name: string): string | undefined {
    const raw = request.headers.cookie;
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string' || raw.length > 8192) throw new AuthError('SESSION_INVALID', 401);
    const seen = new Set<string>();
    let result: string | undefined;
    for (const part of raw.split(';')) {
      const item = part.trim(), at = item.indexOf('=');
      if (at < 1) throw new AuthError('SESSION_INVALID', 401);
      const key = item.slice(0, at), value = item.slice(at + 1);
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || seen.has(key) || !/^[\x21-\x7e]*$/.test(value)
        || /[",;\\]/.test(value)) throw new AuthError('SESSION_INVALID', 401);
      seen.add(key);
      if (key === name) result = value;
    }
    return result;
  }
  sessionToken(request: Request): string | undefined {
    const token = this.cookie(request, this.sessionName);
    if (token !== undefined
      && (!/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token)) throw new AuthError('SESSION_INVALID', 401);
    return token;
  }
  private options() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      path: '/api',
      secure: this.config.secure
    };
  }
  setSession(response: Response, token: string, absolute: Date): void {
    response.cookie(this.sessionName, token, { ...this.options(), expires: absolute });
    response.clearCookie(this.csrfName, this.options());
  }
  clearSession(response: Response): void {
    response.clearCookie(this.sessionName, this.options());
  }
  anonymous(response: Response, now = Date.now(), existingCookie?: string): string {
    if (this.validAnonymous(existingCookie, now)) return existingCookie;
    const value = `${now}.${randomBytes(32).toString('base64url')}`;
    const signed = `${value}.${this.hmac('anonymous-csrf',value)}`;
    response.cookie(this.csrfName, signed, { ...this.options(), maxAge: 900000 });
    return signed;
  }

  private validAnonymous(value: unknown, now: number): value is string {
    if (typeof value !== 'string' || value.length > 200) return false;
    const parts = value.split('.');
    return parts.length === 3
      && /^\d{13}$/.test(parts[0]!)
      && /^[A-Za-z0-9_-]{43}$/.test(parts[1]!)
      && Number(parts[0]) <= now
      && now - Number(parts[0]) < 900000
      && equal(parts[2]!, this.hmac('anonymous-csrf', `${parts[0]}.${parts[1]}`));
  }

  sessionCsrf(hash: string): string {
    return this.hmac('session-csrf', hash);
  }
  origin(request: Request): void {
    if (request.headers.origin !== this.config.origin) throw new AuthError('ORIGIN_FORBIDDEN', 403);
  }
  csrf(request: Request, hash?: string, now = Date.now()): void {
    const header = request.headers['x-csrf-token'];
    if (typeof header !== 'string' || header.length > 200) throw new AuthError('CSRF_INVALID', 403);
    if (hash) {
      if (!equal(header, this.sessionCsrf(hash))) throw new AuthError('CSRF_INVALID', 403);
      return;
    }
    const cookie = this.cookie(request, this.csrfName);
    if (!cookie || !equal(header, cookie) || !this.validAnonymous(header, now)) {
      throw new AuthError('CSRF_INVALID', 403);
    }
  }
}
